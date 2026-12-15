import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import express, { NextFunction, Request, Response } from 'express';
import nodemailer from 'nodemailer';
import { createServer as createViteServer } from 'vite';
import type {
  AccountStatus,
  AuditLogEntry,
  AutomationConfig,
  MediaItem,
  NotificationItem,
  UserProfile,
  UserRole,
} from './configuration/backend/web/types.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

const ACCESS_SECRET = process.env.JWT_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

const ACCESS_TTL_SEC = 15 * 60; // 15 minutes
const REFRESH_TTL_SEC = 7 * 24 * 60 * 60; // 7 days

interface StoredUser extends UserProfile {
  passwordHash: string;
  passwordSalt: string;
  verificationToken: string | null;
}

interface StoredRefreshToken {
  tokenHash: string;
  userId: string;
  expiresAt: number;
}

interface StoreState {
  users: StoredUser[];
  configs: Record<string, AutomationConfig>;
  likedMediaByUser: Record<string, string[]>;
  sessionLikesByUser: Record<string, number>;
  media: MediaItem[];
  notifications: NotificationItem[];
  auditLogs: AuditLogEntry[];
  refreshTokens: StoredRefreshToken[];
}

const DEFAULT_CONFIG: AutomationConfig = {
  packageName: 'com.around.afree',
  likesLimit: 5000,
  shortsBeforeRefresh: 20,
  skipToVideosIfFirstLiked: true,
  alreadyLikedVideosBeforeReopen: 100,
  heartX: 676,
  heartY: 984,
  accessibilityEnabled: false,
};

const SEED_MEDIA: MediaItem[] = [];

function ensureStoreFile(): StoreState {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    const initial: StoreState = {
      users: [],
      configs: {},
      likedMediaByUser: {},
      sessionLikesByUser: {},
      media: SEED_MEDIA,
      notifications: [],
      auditLogs: [],
      refreshTokens: [],
    };
    fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  const raw = fs.readFileSync(STORE_PATH, 'utf8');
  return JSON.parse(raw) as StoreState;
}

let store: StoreState = ensureStoreFile();

function saveStore() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const usedSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, usedSalt, 64).toString('hex');
  return { hash: derived, salt: usedSalt };
}

function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(storedHash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const padLen = (4 - (input.length % 4)) % 4;
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  return Buffer.from(padded, 'base64').toString('utf8');
}

interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  iat: number;
  exp: number;
  type: 'access' | 'refresh';
  jti?: string;
}

function signJwt(
  payload: Omit<JwtPayload, 'iat' | 'exp'>,
  secret: string,
  ttlSeconds: number
): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64UrlEncode(
    JSON.stringify({
      ...payload,
      iat: now,
      exp: now + ttlSeconds,
    })
  );
  const signature = base64UrlEncode(
    crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest()
  );
  return `${header}.${body}.${signature}`;
}

function verifyJwt(token: string, secret: string): JwtPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest()
  );
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(base64UrlDecode(body)) as JwtPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!parsed.exp || parsed.exp < now) return null;
    return parsed;
  } catch {
    return null;
  }
}

function sanitizeUser(u: StoredUser): UserProfile {
  return {
    id: u.id,
    email: u.email,
    role: u.role,
    status: u.status,
    emailVerified: u.emailVerified,
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt,
    deviceLabel: u.deviceLabel,
  };
}

function computeRedirectRoute(user: StoredUser): 'admin' | 'pending' | 'session' {
  if (user.role === 'ADMIN' && user.status === 'approved') {
    return 'admin';
  }
  if (user.status !== 'approved') {
    return 'pending';
  }
  return 'session';
}

function issueTokenPair(user: StoredUser) {
  const accessToken = signJwt(
    { sub: user.id, email: user.email, role: user.role, type: 'access' },
    ACCESS_SECRET,
    ACCESS_TTL_SEC
  );
  const jti = crypto.randomUUID();
  const refreshToken = signJwt(
    { sub: user.id, email: user.email, role: user.role, type: 'refresh', jti },
    REFRESH_SECRET,
    REFRESH_TTL_SEC
  );
  const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
  const nowSec = Math.floor(Date.now() / 1000);
  store.refreshTokens = store.refreshTokens
    .filter((t) => t.expiresAt > nowSec)
    .slice(-200);
  store.refreshTokens.push({
    tokenHash,
    userId: user.id,
    expiresAt: nowSec + REFRESH_TTL_SEC,
  });
  saveStore();
  return { accessToken, refreshToken };
}

function getEnvAdminCredentials(): { email: string; password: string } | null {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD?.trim();
  if (email && password) {
    return { email, password };
  }
  return null;
}

function syncEnvAdminIfConfigured(): StoredUser | null {
  const envAdmin = getEnvAdminCredentials();
  if (!envAdmin) return null;
  let existing = store.users.find(
    (u) => u.email.toLowerCase() === envAdmin.email && u.role === 'ADMIN'
  );
  const { hash, salt } = hashPassword(envAdmin.password);
  if (!existing) {
    existing = {
      id: `admin-${crypto.randomUUID().slice(0, 8)}`,
      email: envAdmin.email,
      role: 'ADMIN',
      status: 'approved',
      emailVerified: true,
      createdAt: new Date().toISOString(),
      lastLoginAt: null,
      deviceLabel: 'Serveur Principal',
      passwordHash: hash,
      passwordSalt: salt,
      verificationToken: null,
    };
    store.users.push(existing);
    store.configs[existing.id] = { ...DEFAULT_CONFIG };
    saveStore();
  } else {
    existing.passwordHash = hash;
    existing.passwordSalt = salt;
    existing.status = 'approved';
    existing.emailVerified = true;
    saveStore();
  }
  return existing;
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 180;
}

function isSafeHttpUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function resolvePublicAppUrl(req: Request): string {
  const candidates = [process.env.APP_URL?.trim(), process.env.RENDER_EXTERNAL_URL?.trim()];
  for (const candidate of candidates) {
    if (candidate && candidate !== 'MY_APP_URL' && isSafeHttpUrl(candidate)) {
      return candidate.replace(/\/+$/, '');
    }
  }
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || `localhost:${PORT}`)
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

function hasEmailProviderConfigured(): boolean {
  return Boolean(
    process.env.RESEND_API_KEY?.trim() ||
      process.env.BREVO_API_KEY?.trim() ||
      (process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim())
  );
}

async function sendVerificationEmail(
  toEmail: string,
  verifyUrl: string
): Promise<{ sent: boolean; provider: 'resend' | 'brevo' | 'smtp' | 'none' }> {
  const subject = 'Verify your email for MISAINA Auto Like';
  const textBody = [
    'Hello,',
    '',
    'Follow this link to verify your email address.',
    verifyUrl,
    '',
    "If you didn't ask to verify this address, you can ignore this email.",
    '',
    'Thanks,',
    'Your MISAINA Auto Like team',
  ].join('\n');

  const senderRaw =
    process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim() || 'no-reply@misaina.app';

  // 1. HTTPS APIs (port 443 — compatible Render Free)
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: senderRaw,
          to: [toEmail],
          subject,
          text: textBody,
        }),
      });
      if (res.ok) {
        return { sent: true, provider: 'resend' };
      }
    } catch (err) {
      console.error('[Email Resend] Erreur d’envoi:', err);
    }
  }

  const brevoKey = process.env.BREVO_API_KEY?.trim();
  if (brevoKey) {
    try {
      const emailMatch = senderRaw.match(/<([^>]+)>/);
      const senderEmail = emailMatch ? emailMatch[1] : senderRaw;
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender: { name: 'MISAINA Auto Like', email: senderEmail },
          to: [{ email: toEmail }],
          subject,
          textContent: textBody,
        }),
      });
      if (res.ok) {
        return { sent: true, provider: 'brevo' };
      }
    } catch (err) {
      console.error('[Email Brevo] Erreur d’envoi:', err);
    }
  }

  // 2. Fallback SMTP (timeout court)
  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  if (smtpHost && smtpUser && smtpPass) {
    try {
      const port = Number(process.env.SMTP_PORT || 587);
      const secure = process.env.SMTP_SECURE === 'true' || port === 465;
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port,
        secure,
        auth: { user: smtpUser, pass: smtpPass },
        connectionTimeout: 7000,
        greetingTimeout: 7000,
        socketTimeout: 8000,
      });
      await transporter.sendMail({
        from: senderRaw,
        to: toEmail,
        subject,
        text: textBody,
      });
      return { sent: true, provider: 'smtp' };
    } catch (err) {
      console.error('[Email SMTP] Erreur d’envoi:', err);
    }
  }

  return { sent: false, provider: 'none' };
}

function renderVerifyEmailHtml(hasValidTokenShape: boolean): string {
  return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Verify your email — MISAINA Auto Like</title>
  <style>
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    body { margin: 0; min-height: 100vh; background: #F4F5F7; display: flex; align-items: center; justify-content: center; padding: 20px; color: #17253D; }
    .card { width: 100%; max-width: 420px; background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 14px; padding: 26px 24px; box-shadow: 0 6px 24px rgba(15, 23, 42, 0.06); }
    .brand { display: flex; align-items: center; gap: 10px; margin-bottom: 16px; }
    .badge { width: 38px; height: 38px; border-radius: 10px; background: linear-gradient(135deg, #FF8A2B, #F25C2A, #E12D39); color: #FFF; font-weight: 800; font-size: 11px; display: flex; align-items: center; justify-content: center; letter-spacing: 0.4px; }
    .brand-name { font-size: 15px; font-weight: 700; color: #17253D; }
    h1 { font-size: 17px; font-weight: 700; margin: 0 0 8px 0; color: #17253D; }
    p { font-size: 14px; line-height: 1.5; color: #475569; margin: 0 0 20px 0; }
    .btn { width: 100%; min-height: 44px; border: 0; border-radius: 8px; background: #3B5998; color: #FFFFFF; font-size: 13px; font-weight: 700; letter-spacing: 0.6px; cursor: pointer; text-transform: uppercase; display: inline-flex; align-items: center; justify-content: center; text-decoration: none; }
    .btn:hover { background: #2F4980; }
    .btn:disabled { opacity: 0.6; cursor: wait; }
    .btn-orange { background: #F25C2A; margin-top: 10px; text-transform: none; font-size: 14px; letter-spacing: 0; }
    .btn-orange:hover { background: #dc4e1f; }
    .btn-ghost { background: #FFFFFF; color: #17253D; border: 1px solid #CBD5E1; margin-top: 8px; text-transform: none; font-size: 13px; letter-spacing: 0; }
    .btn-ghost:hover { background: #F8FAFC; }
    .err { color: #B91C1C; background: #FEF2F2; border: 1px solid #FECACA; padding: 10px 12px; border-radius: 8px; font-size: 13px; margin-bottom: 14px; display: none; }
    .hidden { display: none; }
  </style>
</head>
<body>
  <div class="card">
    <div class="brand">
      <div class="badge">MLIKE</div>
      <div class="brand-name">MISAINA Auto Like</div>
    </div>

    ${
      hasValidTokenShape
        ? `
    <div id="pending-box">
      <p id="lead-text">Secure your account by verifying your email address.</p>
      <div id="err-box" class="err"></div>
      <button id="verify-btn" class="btn" type="button">COMPLETE VERIFICATION</button>
    </div>

    <div id="done-box" class="hidden">
      <h1>Votre adresse e-mail a été vérifiée.</h1>
      <p>Vous pouvez maintenant vous connecter avec votre nouveau compte.</p>
      <a class="btn btn-orange" href="misaina-autolike:///(auth)/login">Ouvrir MISAINA Auto Like</a>
      <a class="btn btn-ghost" href="/">Retour à la connexion</a>
    </div>

    <script>
      (function () {
        var params = new URLSearchParams(window.location.search);
        var token = params.get('token') || '';
        var btn = document.getElementById('verify-btn');
        var errBox = document.getElementById('err-box');
        var pendingBox = document.getElementById('pending-box');
        var doneBox = document.getElementById('done-box');

        btn.addEventListener('click', function () {
          btn.disabled = true;
          btn.textContent = 'VERIFICATION...';
          errBox.style.display = 'none';
          fetch('/api/auth/verify-email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: token })
          })
            .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
            .then(function (res) {
              if (!res.ok) {
                errBox.textContent = (res.d && res.d.error) || 'Lien de vérification invalide ou expiré.';
                errBox.style.display = 'block';
                btn.disabled = false;
                btn.textContent = 'COMPLETE VERIFICATION';
                return;
              }
              pendingBox.classList.add('hidden');
              doneBox.classList.remove('hidden');
            })
            .catch(function () {
              errBox.textContent = 'Erreur réseau lors de la vérification.';
              errBox.style.display = 'block';
              btn.disabled = false;
              btn.textContent = 'COMPLETE VERIFICATION';
            });
        });
      })();
    </script>
    `
        : `
    <div>
      <h1>Lien de vérification invalide</h1>
      <p>Ce lien est manquant ou expiré. Revenez dans l'application pour demander un nouveau lien.</p>
      <a class="btn btn-orange" href="misaina-autolike:///(auth)/login">Ouvrir MISAINA Auto Like</a>
      <a class="btn btn-ghost" href="/">Retour à la connexion</a>
    </div>
    `
    }
  </div>
</body>
</html>`;
}

function addNotification(
  userId: string,
  title: string,
  body: string,
  category: NotificationItem['category']
) {
  store.notifications.unshift({
    id: `notif-${crypto.randomUUID().slice(0, 8)}`,
    userId,
    title,
    body,
    category,
    read: false,
    createdAt: new Date().toISOString(),
  });
  store.notifications = store.notifications.slice(0, 200);
}

function addAudit(actorEmail: string, action: string, targetEmail?: string) {
  store.auditLogs.unshift({
    id: `audit-${crypto.randomUUID().slice(0, 8)}`,
    actorEmail,
    action,
    targetEmail,
    createdAt: new Date().toISOString(),
  });
  store.auditLogs = store.auditLogs.slice(0, 200);
}

interface AuthedRequest extends Request {
  authUser?: StoredUser;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const payload = verifyJwt(token, ACCESS_SECRET);
  if (!payload || payload.type !== 'access') {
    res.status(401).json({ error: 'Jeton invalide ou expiré.' });
    return;
  }
  const user = store.users.find((u) => u.id === payload.sub);
  if (!user) {
    res.status(401).json({ error: 'Utilisateur introuvable.' });
    return;
  }
  if (user.status === 'rejected' || user.status === 'suspended') {
    res.status(403).json({ error: 'Compte refusé ou suspendu par l’administrateur.' });
    return;
  }
  req.authUser = user;
  next();
}

function requireApproved(req: AuthedRequest, res: Response, next: NextFunction) {
  const user = req.authUser;
  if (!user) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  if (user.status !== 'approved') {
    res.status(403).json({ error: 'Compte en attente d’approbation administrateur.' });
    return;
  }
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  const user = req.authUser;
  if (!user) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  if (user.role !== 'ADMIN' || user.status !== 'approved') {
    res.status(403).json({ error: 'Accès réservé aux administrateurs.' });
    return;
  }
  next();
}

async function startServer() {
  syncEnvAdminIfConfigured();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.get('/verify-email', (req, res) => {
    const rawToken = String(req.query?.token || '').trim();
    const isValidShape = /^[a-f0-9]{16,128}$/i.test(rawToken);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(renderVerifyEmailHtml(isValidShape));
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'misaina-auto-like-api' });
  });

  // Check whether first-run Admin setup is needed (when ADMIN_PASSWORD env var is unset and no ADMIN exists)
  app.get('/api/auth/bootstrap-status', (_req, res) => {
    const envAdmin = getEnvAdminCredentials();
    const hasAdminInDb = store.users.some((u) => u.role === 'ADMIN');
    res.json({
      needsAdminSetup: !envAdmin && !hasAdminInDb,
      envConfigured: Boolean(envAdmin),
    });
  });

  // One-time atomic ADMIN bootstrap (locks permanently once claimed or when env var is set)
  app.post('/api/auth/bootstrap-admin', (req, res) => {
    const envAdmin = getEnvAdminCredentials();
    const hasAdminInDb = store.users.some((u) => u.role === 'ADMIN');
    if (envAdmin || hasAdminInDb) {
      res.status(403).json({ error: 'Le compte administrateur est déjà configuré.' });
      return;
    }
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Adresse e-mail invalide.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Le mot de passe doit contenir au moins 8 caractères.' });
      return;
    }
    const { hash, salt } = hashPassword(password);
    const adminUser: StoredUser = {
      id: `admin-${crypto.randomUUID().slice(0, 8)}`,
      email,
      role: 'ADMIN',
      status: 'approved',
      emailVerified: true,
      createdAt: new Date().toISOString(),
      lastLoginAt: new Date().toISOString(),
      deviceLabel: 'Console Admin',
      passwordHash: hash,
      passwordSalt: salt,
      verificationToken: null,
    };
    store.users.push(adminUser);
    store.configs[adminUser.id] = { ...DEFAULT_CONFIG };
    addNotification(
      adminUser.id,
      'Compte Administrateur activé',
      'Votre compte administrateur principal a été créé avec accès complet à la gestion des utilisateurs et des médias.',
      'system'
    );
    addAudit(adminUser.email, 'Initialisation du compte Administrateur');
    saveStore();

    const tokens = issueTokenPair(adminUser);
    res.status(201).json({
      ...tokens,
      user: sanitizeUser(adminUser),
      redirectTo: computeRedirectRoute(adminUser),
    });
  });

  // Public account request (strictly creates standard USER, never ADMIN)
  app.post('/api/auth/register', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const deviceLabel = String(req.body?.deviceLabel || 'Android Expo Client').trim().slice(0, 60);

    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Adresse e-mail invalide.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Le mot de passe doit contenir au moins 8 caractères.' });
      return;
    }
    const existing = store.users.find((u) => u.email.toLowerCase() === email);
    if (existing) {
      res.status(409).json({ error: 'Un compte existe déjà avec cette adresse e-mail.' });
      return;
    }

    const { hash, salt } = hashPassword(password);
    const verificationToken = crypto.randomBytes(16).toString('hex');
    const newUser: StoredUser = {
      id: `usr-${crypto.randomUUID().slice(0, 8)}`,
      email,
      role: 'USER',
      status: 'pending_verification',
      emailVerified: false,
      createdAt: new Date().toISOString(),
      lastLoginAt: null,
      deviceLabel: deviceLabel || 'Android Expo Client',
      passwordHash: hash,
      passwordSalt: salt,
      verificationToken,
    };
    store.users.push(newUser);
    store.configs[newUser.id] = { ...DEFAULT_CONFIG };
    addNotification(
      newUser.id,
      'Vérification e-mail requise',
      `Confirmez votre adresse ${email} pour soumettre votre demande à l'administrateur.`,
      'approval'
    );
    for (const admin of store.users.filter((u) => u.role === 'ADMIN')) {
      addNotification(
        admin.id,
        'Nouvelle demande de compte',
        `${email} a demandé un accès MISAINA Auto Like.`,
        'approval'
      );
    }
    addAudit(email, 'Demande de création de compte utilisateur');
    saveStore();

    const verificationUrl = `${resolvePublicAppUrl(req)}/verify-email?token=${verificationToken}`;
    const delivery = await sendVerificationEmail(newUser.email, verificationUrl);
    const allowPreviewVerification =
      !delivery.sent && process.env.NODE_ENV !== 'production';

    res.status(201).json({
      message: `Compte créé. Ouvrez le lien de vérification envoyé à ${newUser.email}, puis connectez-vous pour envoyer votre demande d'approbation.`,
      email: newUser.email,
      emailSent: delivery.sent,
      emailProvider: delivery.provider,
      ...(allowPreviewVerification
        ? { verificationUrl, previewVerificationToken: verificationToken }
        : {}),
    });
  });

  app.post('/api/auth/resend-verification', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Adresse e-mail invalide.' });
      return;
    }
    const user = store.users.find((u) => u.email.toLowerCase() === email);
    if (!user || user.emailVerified) {
      res.json({ ok: true, message: 'Si ce compte attend une vérification, un lien a été envoyé.' });
      return;
    }
    if (!user.verificationToken) {
      user.verificationToken = crypto.randomBytes(16).toString('hex');
      saveStore();
    }
    const verificationUrl = `${resolvePublicAppUrl(req)}/verify-email?token=${user.verificationToken}`;
    const delivery = await sendVerificationEmail(user.email, verificationUrl);
    const allowPreviewVerification =
      !delivery.sent && process.env.NODE_ENV !== 'production';
    res.json({
      ok: true,
      emailSent: delivery.sent,
      ...(allowPreviewVerification
        ? { verificationUrl, previewVerificationToken: user.verificationToken }
        : {}),
      message: `Lien de vérification renvoyé vers ${user.email}.`,
    });
  });

  app.post('/api/auth/verify-email', (req, res) => {
    const token = String(req.body?.token || '').trim();
    if (!token) {
      res.status(400).json({ error: 'Jeton de vérification manquant.' });
      return;
    }
    const user = store.users.find((u) => u.verificationToken === token);
    if (!user) {
      res.status(404).json({ error: 'Lien de vérification invalide ou déjà utilisé.' });
      return;
    }
    user.emailVerified = true;
    user.verificationToken = null;
    if (user.status === 'pending_verification') {
      user.status = 'pending_approval';
    }
    addNotification(
      user.id,
      'Adresse e-mail vérifiée',
      'Votre demande est désormais en attente de validation par l’administrateur.',
      'approval'
    );
    addAudit(user.email, 'Adresse e-mail vérifiée');
    saveStore();
    res.json({
      message: 'Votre adresse e-mail a été vérifiée. Vous pouvez maintenant vous connecter.',
      status: user.status,
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!isValidEmail(email) || !password) {
      res.status(400).json({ error: 'Identifiants requis.' });
      return;
    }

    const envAdmin = getEnvAdminCredentials();
    if (envAdmin && email === envAdmin.email) {
      syncEnvAdminIfConfigured();
    }

    const user = store.users.find((u) => u.email.toLowerCase() === email);
    if (!user || !verifyPassword(password, user.passwordHash, user.passwordSalt)) {
      res.status(401).json({ error: 'Adresse e-mail ou mot de passe incorrect.' });
      return;
    }

    if (!user.emailVerified) {
      const allowPreviewVerification =
        !hasEmailProviderConfigured() && process.env.NODE_ENV !== 'production';
      const verificationUrl =
        allowPreviewVerification && user.verificationToken
          ? `${resolvePublicAppUrl(req)}/verify-email?token=${user.verificationToken}`
          : undefined;
      res.status(403).json({
        error: 'Veuillez d’abord vérifier votre adresse e-mail avant de vous connecter.',
        code: 'EMAIL_NOT_VERIFIED',
        ...(allowPreviewVerification && user.verificationToken
          ? { verificationUrl, previewVerificationToken: user.verificationToken }
          : {}),
      });
      return;
    }

    if (user.status === 'rejected' || user.status === 'suspended') {
      res.status(403).json({
        error:
          user.status === 'rejected'
            ? 'Votre demande de compte a été refusée par l’administrateur.'
            : 'Votre compte est actuellement suspendu.',
      });
      return;
    }

    user.lastLoginAt = new Date().toISOString();
    addAudit(user.email, 'Connexion réussie');
    saveStore();

    const tokens = issueTokenPair(user);
    res.json({
      ...tokens,
      user: sanitizeUser(user),
      redirectTo: computeRedirectRoute(user),
    });
  });

  app.post('/api/auth/refresh', (req, res) => {
    const refreshToken = String(req.body?.refreshToken || '').trim();
    if (!refreshToken) {
      res.status(400).json({ error: 'Refresh token manquant.' });
      return;
    }
    const payload = verifyJwt(refreshToken, REFRESH_SECRET);
    if (!payload || payload.type !== 'refresh') {
      res.status(401).json({ error: 'Refresh token invalide ou expiré.' });
      return;
    }
    const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
    const existingIndex = store.refreshTokens.findIndex((t) => t.tokenHash === tokenHash);
    if (existingIndex === -1) {
      res.status(401).json({ error: 'Session révoquée.' });
      return;
    }
    const user = store.users.find((u) => u.id === payload.sub);
    if (!user) {
      res.status(401).json({ error: 'Utilisateur introuvable.' });
      return;
    }
    if (user.status === 'rejected' || user.status === 'suspended') {
      store.refreshTokens.splice(existingIndex, 1);
      saveStore();
      res.status(403).json({ error: 'Session révoquée : compte refusé ou suspendu.' });
      return;
    }
    // Rotate refresh token
    store.refreshTokens.splice(existingIndex, 1);
    const tokens = issueTokenPair(user);
    res.json({
      ...tokens,
      user: sanitizeUser(user),
      redirectTo: computeRedirectRoute(user),
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    const refreshToken = String(req.body?.refreshToken || '').trim();
    if (refreshToken) {
      const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
      store.refreshTokens = store.refreshTokens.filter((t) => t.tokenHash !== tokenHash);
      saveStore();
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    res.json({
      user: sanitizeUser(user),
      redirectTo: computeRedirectRoute(user),
    });
  });

  // User automation config & session stats (approved users + admin)
  app.get('/api/config', requireAuth, requireApproved, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const config = store.configs[user.id] || { ...DEFAULT_CONFIG };
    const sessionLikes = store.sessionLikesByUser[user.id] || 0;
    res.json({ config, sessionLikes });
  });

  app.put('/api/config', requireAuth, requireApproved, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const current = store.configs[user.id] || { ...DEFAULT_CONFIG };
    const body = req.body || {};

    const packageName =
      typeof body.packageName === 'string' && /^[a-zA-Z0-9_.]{3,80}$/.test(body.packageName.trim())
        ? body.packageName.trim()
        : current.packageName;

    const clampInt = (val: unknown, fallback: number, min: number, max: number) => {
      const n = Number(val);
      if (!Number.isFinite(n)) return fallback;
      return Math.max(min, Math.min(max, Math.round(n)));
    };

    const nextConfig: AutomationConfig = {
      packageName,
      likesLimit: clampInt(body.likesLimit, current.likesLimit, 0, 1000000),
      shortsBeforeRefresh: clampInt(body.shortsBeforeRefresh, current.shortsBeforeRefresh, 0, 500),
      skipToVideosIfFirstLiked:
        typeof body.skipToVideosIfFirstLiked === 'boolean'
          ? body.skipToVideosIfFirstLiked
          : current.skipToVideosIfFirstLiked,
      alreadyLikedVideosBeforeReopen: clampInt(
        body.alreadyLikedVideosBeforeReopen,
        current.alreadyLikedVideosBeforeReopen,
        0,
        5000
      ),
      heartX: clampInt(body.heartX, current.heartX, 0, 2500),
      heartY: clampInt(body.heartY, current.heartY, 0, 4000),
      accessibilityEnabled:
        typeof body.accessibilityEnabled === 'boolean'
          ? body.accessibilityEnabled
          : current.accessibilityEnabled,
    };

    store.configs[user.id] = nextConfig;
    saveStore();
    res.json({ config: nextConfig });
  });

  app.post('/api/session/reset', requireAuth, requireApproved, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    store.sessionLikesByUser[user.id] = 0;
    saveStore();
    res.json({ sessionLikes: 0 });
  });

  app.post('/api/session/sync', requireAuth, requireApproved, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const body = req.body || {};
    const current = store.configs[user.id] || { ...DEFAULT_CONFIG };

    const clampInt = (val: unknown, fallback: number, min: number, max: number) => {
      const n = Number(val);
      if (!Number.isFinite(n)) return fallback;
      return Math.max(min, Math.min(max, Math.round(n)));
    };

    const nextConfig: AutomationConfig = {
      ...current,
      packageName:
        typeof body.packageName === 'string' &&
        /^[a-zA-Z0-9_.]{3,80}$/.test(body.packageName.trim())
          ? body.packageName.trim()
          : current.packageName,
      heartX: clampInt(body.heartX, current.heartX, 0, 2500),
      heartY: clampInt(body.heartY, current.heartY, 0, 4000),
      accessibilityEnabled:
        typeof body.accessibilityEnabled === 'boolean'
          ? body.accessibilityEnabled
          : current.accessibilityEnabled,
    };

    const nextSessionLikes = clampInt(
      body.sessionLikes,
      store.sessionLikesByUser[user.id] || 0,
      0,
      1000000
    );

    store.configs[user.id] = nextConfig;
    store.sessionLikesByUser[user.id] = nextSessionLikes;
    saveStore();
    res.json({ config: nextConfig, sessionLikes: nextSessionLikes });
  });

  // Media stream & auto-like interaction
  app.get('/api/media', requireAuth, requireApproved, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const likedSet = new Set(store.likedMediaByUser[user.id] || []);
    const items = store.media.map((m) => ({
      ...m,
      isLikedByMe: likedSet.has(m.id),
    }));
    res.json({ items });
  });

  app.post('/api/media/:id/like', requireAuth, requireApproved, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const mediaId = req.params.id;
    const item = store.media.find((m) => m.id === mediaId);
    if (!item) {
      res.status(404).json({ error: 'Contenu introuvable.' });
      return;
    }

    const config = store.configs[user.id] || DEFAULT_CONFIG;
    const currentSessionLikes = store.sessionLikesByUser[user.id] || 0;
    if (config.likesLimit > 0 && currentSessionLikes >= config.likesLimit) {
      res.status(429).json({
        error: `Limite de ${config.likesLimit} likes atteinte pour cette session.`,
      });
      return;
    }

    const likedList = store.likedMediaByUser[user.id] || [];
    const alreadyLiked = likedList.includes(mediaId);
    if (!alreadyLiked) {
      likedList.push(mediaId);
      store.likedMediaByUser[user.id] = likedList;
      item.likesCount += 1;
      store.sessionLikesByUser[user.id] = currentSessionLikes + 1;
      saveStore();
    }

    res.json({
      item: { ...item, isLikedByMe: true },
      alreadyLiked,
      sessionLikes: store.sessionLikesByUser[user.id] || 0,
    });
  });

  app.post('/api/media/:id/unlike', requireAuth, requireApproved, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const mediaId = req.params.id;
    const item = store.media.find((m) => m.id === mediaId);
    if (!item) {
      res.status(404).json({ error: 'Contenu introuvable.' });
      return;
    }
    const likedList = store.likedMediaByUser[user.id] || [];
    if (likedList.includes(mediaId)) {
      store.likedMediaByUser[user.id] = likedList.filter((id) => id !== mediaId);
      item.likesCount = Math.max(0, item.likesCount - 1);
      saveStore();
    }
    res.json({ item: { ...item, isLikedByMe: false } });
  });

  // Notifications (Expo Notifications feed)
  app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const items = store.notifications.filter((n) => n.userId === user.id);
    res.json({ items });
  });

  app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    for (const n of store.notifications) {
      if (n.userId === user.id) n.read = true;
    }
    saveStore();
    res.json({ ok: true });
  });

  // ================= ADMIN-ONLY ROUTES (Strict Backend RBAC) =================
  app.get('/api/admin/users', requireAuth, requireAdmin, (_req, res) => {
    const users = store.users.map(sanitizeUser);
    res.json({
      users,
      summary: {
        total: users.length,
        pending: users.filter(
          (u) => u.status === 'pending_approval' || u.status === 'pending_verification'
        ).length,
        approved: users.filter((u) => u.status === 'approved').length,
        rejectedOrSuspended: users.filter(
          (u) => u.status === 'rejected' || u.status === 'suspended'
        ).length,
      },
    });
  });

  app.patch('/api/admin/users/:id/status', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const admin = req.authUser!;
    const targetId = req.params.id;
    const nextStatus = String(req.body?.status || '') as AccountStatus;
    const allowedStatuses: AccountStatus[] = ['approved', 'rejected', 'suspended', 'pending_approval'];
    if (!allowedStatuses.includes(nextStatus)) {
      res.status(400).json({ error: 'Statut non autorisé.' });
      return;
    }
    const target = store.users.find((u) => u.id === targetId);
    if (!target) {
      res.status(404).json({ error: 'Compte introuvable.' });
      return;
    }
    if (target.id === admin.id || target.role === 'ADMIN') {
      res.status(403).json({ error: 'Impossible de modifier le statut d’un administrateur.' });
      return;
    }
    target.status = nextStatus;
    if (nextStatus === 'approved') {
      target.emailVerified = true;
      addNotification(
        target.id,
        'Demande approuvée',
        'Votre compte MISAINA Auto Like a été validé par l’administrateur. Votre session est prête.',
        'approval'
      );
    } else if (nextStatus === 'rejected') {
      addNotification(
        target.id,
        'Demande refusée',
        'Votre demande d’accès a été refusée par l’administrateur.',
        'approval'
      );
    } else if (nextStatus === 'suspended') {
      addNotification(
        target.id,
        'Compte suspendu',
        'Votre accès à MISAINA Auto Like a été suspendu temporairement.',
        'approval'
      );
    }
    addAudit(admin.email, `Statut modifié vers ${nextStatus}`, target.email);
    saveStore();
    res.json({ user: sanitizeUser(target) });
  });

  app.post('/api/admin/media', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const admin = req.authUser!;
    const title = String(req.body?.title || '').trim().slice(0, 120);
    const creatorHandle = String(req.body?.creatorHandle || '@afree_creator').trim().slice(0, 50);
    const kind = req.body?.kind === 'video' ? 'video' : 'short';
    const storageProvider =
      req.body?.storageProvider === 's3' || req.body?.storageProvider === 'stream'
        ? req.body.storageProvider
        : 'cloudinary';
    const mediaUrl = String(req.body?.mediaUrl || '').trim();
    const thumbnailUrl = String(req.body?.thumbnailUrl || '').trim();
    const durationSec = Math.max(5, Math.min(3600, Number(req.body?.durationSec) || 20));

    if (!title) {
      res.status(400).json({ error: 'Le titre du média est requis.' });
      return;
    }
    if (mediaUrl && !isSafeHttpUrl(mediaUrl)) {
      res.status(400).json({ error: 'URL vidéo invalide (http/https uniquement).' });
      return;
    }
    if (thumbnailUrl && !isSafeHttpUrl(thumbnailUrl)) {
      res.status(400).json({ error: 'URL miniature invalide (http/https uniquement).' });
      return;
    }

    const newItem: MediaItem = {
      id: `med-${crypto.randomUUID().slice(0, 8)}`,
      title,
      creatorHandle: creatorHandle.startsWith('@') ? creatorHandle : `@${creatorHandle}`,
      kind,
      storageProvider,
      mediaUrl,
      thumbnailUrl,
      likesCount: 0,
      commentsCount: 0,
      isLikedByMe: false,
      durationSec,
      accentHue: kind === 'short' ? '#EA580C' : '#1E293B',
      createdAt: new Date().toISOString(),
    };
    store.media.unshift(newItem);
    addAudit(admin.email, `Ajout média ${kind} (${storageProvider})`, newItem.title);
    saveStore();
    res.status(201).json({ item: newItem });
  });

  app.delete('/api/admin/media/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const admin = req.authUser!;
    const targetId = req.params.id;
    const item = store.media.find((m) => m.id === targetId);
    if (!item) {
      res.status(404).json({ error: 'Média introuvable.' });
      return;
    }
    store.media = store.media.filter((m) => m.id !== targetId);
    addAudit(admin.email, 'Suppression média', item.title);
    saveStore();
    res.json({ ok: true });
  });

  app.get('/api/admin/audit', requireAuth, requireAdmin, (_req, res) => {
    res.json({ logs: store.auditLogs });
  });

  app.patch('/api/admin/account', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const admin = req.authUser!;
    if (getEnvAdminCredentials()) {
      res.status(403).json({
        error: 'Identifiants gérés par les variables serveur ADMIN_EMAIL / ADMIN_PASSWORD.',
      });
      return;
    }

    const currentPassword = String(req.body?.currentPassword || '');
    const rawNewEmail = typeof req.body?.newEmail === 'string' ? req.body.newEmail.trim().toLowerCase() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!currentPassword || !verifyPassword(currentPassword, admin.passwordHash, admin.passwordSalt)) {
      res.status(401).json({ error: 'Mot de passe actuel incorrect.' });
      return;
    }

    const emailChanged = Boolean(rawNewEmail && rawNewEmail !== admin.email.toLowerCase());
    const passwordChanged = Boolean(newPassword);

    if (!emailChanged && !passwordChanged) {
      res.status(400).json({ error: 'Saisissez un nouvel e-mail ou un nouveau mot de passe.' });
      return;
    }

    if (emailChanged) {
      if (!isValidEmail(rawNewEmail)) {
        res.status(400).json({ error: 'Nouvelle adresse e-mail invalide.' });
        return;
      }
      const duplicate = store.users.find(
        (u) => u.id !== admin.id && u.email.toLowerCase() === rawNewEmail
      );
      if (duplicate) {
        res.status(409).json({ error: 'Cette adresse e-mail est déjà utilisée.' });
        return;
      }
    }

    if (passwordChanged && (newPassword.length < 8 || newPassword.length > 128)) {
      res.status(400).json({
        error: 'Le nouveau mot de passe doit contenir entre 8 et 128 caractères.',
      });
      return;
    }

    const previousEmail = admin.email;
    if (emailChanged) {
      admin.email = rawNewEmail;
    }
    if (passwordChanged) {
      const { hash, salt } = hashPassword(newPassword);
      admin.passwordHash = hash;
      admin.passwordSalt = salt;
    }

    // Revoke all previous refresh tokens for this admin and rotate a fresh pair
    store.refreshTokens = store.refreshTokens.filter((t) => t.userId !== admin.id);
    const changes: string[] = [];
    if (emailChanged) changes.push('e-mail');
    if (passwordChanged) changes.push('mot de passe');
    addAudit(
      admin.email,
      `Mise à jour ${changes.join(' et ')} administrateur`,
      emailChanged ? previousEmail : undefined
    );
    const tokens = issueTokenPair(admin);

    res.json({
      ...tokens,
      user: sanitizeUser(admin),
      redirectTo: computeRedirectRoute(admin),
      message: 'Identifiants administrateur mis à jour.',
    });
  });

  // Pure Node.js STORE ZIP archive builder for exporting /mobile and /backend folders
  app.get('/api/export/zip', requireAuth, requireApproved, (_req, res) => {
    const crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      crcTable[n] = c >>> 0;
    }
    const crc32 = (buf: Buffer) => {
      let c = 0xffffffff;
      for (let i = 0; i < buf.length; i++) {
        c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
      }
      return (c ^ 0xffffffff) >>> 0;
    };

    const collected: { name: string; data: Buffer }[] = [];
    const walkDir = (baseDir: string, prefix: string) => {
      if (!fs.existsSync(baseDir)) return;
      for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
        if (
          entry.name === 'node_modules' ||
          entry.name === '.git' ||
          entry.name === 'dist' ||
          entry.name === '.data' ||
          entry.name === 'aistudio'
        ) {
          continue;
        }
        const fullPath = path.resolve(baseDir, entry.name);
        if (!fullPath.startsWith(baseDir + path.sep)) continue;
        const zipName = `${prefix}/${entry.name}`;
        if (entry.isDirectory()) {
          walkDir(fullPath, zipName);
        } else if (entry.isFile()) {
          collected.push({ name: zipName, data: fs.readFileSync(fullPath) });
        }
      }
    };

    walkDir(path.resolve(process.cwd(), 'configuration', 'mobile'), 'configuration/mobile');
    walkDir(path.resolve(process.cwd(), 'configuration', 'backend'), 'configuration/backend');

    const localParts: Buffer[] = [];
    const centralParts: Buffer[] = [];
    let offset = 0;

    for (const file of collected) {
      const nameBuf = Buffer.from(file.name, 'utf8');
      const crc = crc32(file.data);
      const size = file.data.length;

      const localHeader = Buffer.alloc(30);
      localHeader.writeUInt32LE(0x04034b50, 0);
      localHeader.writeUInt16LE(20, 4);
      localHeader.writeUInt16LE(0x0800, 6);
      localHeader.writeUInt16LE(0, 8);
      localHeader.writeUInt16LE(0, 10);
      localHeader.writeUInt16LE(0, 12);
      localHeader.writeUInt32LE(crc, 14);
      localHeader.writeUInt32LE(size, 18);
      localHeader.writeUInt32LE(size, 22);
      localHeader.writeUInt16LE(nameBuf.length, 26);
      localHeader.writeUInt16LE(0, 28);

      localParts.push(localHeader, nameBuf, file.data);

      const centralHeader = Buffer.alloc(46);
      centralHeader.writeUInt32LE(0x02014b50, 0);
      centralHeader.writeUInt16LE(20, 4);
      centralHeader.writeUInt16LE(20, 6);
      centralHeader.writeUInt16LE(0x0800, 8);
      centralHeader.writeUInt16LE(0, 10);
      centralHeader.writeUInt16LE(0, 12);
      centralHeader.writeUInt16LE(0, 14);
      centralHeader.writeUInt32LE(crc, 16);
      centralHeader.writeUInt32LE(size, 20);
      centralHeader.writeUInt32LE(size, 24);
      centralHeader.writeUInt16LE(nameBuf.length, 28);
      centralHeader.writeUInt16LE(0, 30);
      centralHeader.writeUInt16LE(0, 32);
      centralHeader.writeUInt16LE(0, 34);
      centralHeader.writeUInt16LE(0, 36);
      centralHeader.writeUInt32LE(0, 38);
      centralHeader.writeUInt32LE(offset, 42);

      centralParts.push(centralHeader, nameBuf);
      offset += 30 + nameBuf.length + size;
    }

    const centralDir = Buffer.concat(centralParts);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(collected.length, 8);
    eocd.writeUInt16LE(collected.length, 10);
    eocd.writeUInt32LE(centralDir.length, 12);
    eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(0, 20);

    const archive = Buffer.concat([...localParts, centralDir, eocd]);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="misaina-auto-like-configuration.zip"');
    res.send(archive);
  });

  // Vite middleware (dev) or static dist serving (prod)
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MISAINA Auto Like server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
