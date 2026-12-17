import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import express, { NextFunction, Request, Response } from 'express';
import nodemailer from 'nodemailer';
import { Pool } from 'pg';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const EMAIL_VERIFICATION_ENABLED =
  process.env.ENABLE_EMAIL_VERIFICATION === 'true' &&
  process.env.DISABLE_EMAIL_VERIFICATION !== 'true';
const ADMIN_BOOTSTRAP_KEY = process.env.ADMIN_BOOTSTRAP_KEY?.trim() || '';
const ADMIN_BOOTSTRAP_ENABLED = ADMIN_BOOTSTRAP_KEY.length >= 32;
const configuredAccessSecret = process.env.JWT_SECRET?.trim();
const configuredRefreshSecret = process.env.JWT_REFRESH_SECRET?.trim();
if (
  process.env.NODE_ENV === 'production' &&
  (!configuredAccessSecret ||
    configuredAccessSecret.length < 32 ||
    !configuredRefreshSecret ||
    configuredRefreshSecret.length < 32 ||
    configuredAccessSecret === configuredRefreshSecret)
) {
  throw new Error(
    'Production requires distinct JWT_SECRET and JWT_REFRESH_SECRET values of at least 32 characters.'
  );
}
const ACCESS_SECRET = configuredAccessSecret || crypto.randomBytes(32).toString('hex');
const REFRESH_SECRET = configuredRefreshSecret || crypto.randomBytes(32).toString('hex');

function buildConnectionString(url: string): string {
  if (!url) return url;
  const hasSslMode = /[?&]sslmode=/.test(url);
  if (hasSslMode) return url;
  const separator = url.includes('?') ? '&' : '?';
  // Use 'require' for cloud PostgreSQL (Render, etc.) with self-signed certs
  // The pool's ssl config with rejectUnauthorized: false handles cert validation
  return `${url}${separator}sslmode=require`;
}

const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: buildConnectionString(process.env.DATABASE_URL),
      ssl: process.env.PGSSL === 'false' ? false : { rejectUnauthorized: false },
    })
  : null;

async function runMigrations(): Promise<void> {
  if (!pool) return;
  try {
    await pool.query('SELECT 1 FROM public.users LIMIT 0');
    return;
  } catch {
    // Table doesn't exist, run migration
  }
  try {
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = path.dirname(__filename);
    const schemaPath = path.resolve(__dirname, '../supabase/schema.sql');
    const schema = fs.readFileSync(schemaPath, 'utf8');
    await pool.query(schema);
    console.log('Database schema applied automatically on startup.');
  } catch (error) {
    console.error('Automatic migration failed:', error);
  }
}

function reportDatabaseFailure(res: Response, operation: string, error: unknown) {
  console.error(`${operation} database request failed:`, error);
  res.status(503).json({ error: 'Base de données temporairement indisponible.' });
}

function hashPassword(password: string, salt?: string) {
  const usedSalt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, usedSalt, 64).toString('hex');
  return `${usedSalt}:${hash}`;
}

function verifyPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

function base64Url(input: string | Buffer) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function signJwt(payload: Record<string, unknown>, secret: string, ttlSec: number) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64Url(JSON.stringify({ ...payload, iat: now, exp: now + ttlSec }));
  const sig = base64Url(
    crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest()
  );
  return `${header}.${body}.${sig}`;
}

function verifyJwt(token: string, secret: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = base64Url(
    crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest()
  );
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const pad = (4 - (body.length % 4)) % 4;
    const decoded = JSON.parse(
      Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(pad), 'base64').toString(
        'utf8'
      )
    ) as Record<string, unknown>;
    if (typeof decoded.exp !== 'number' || decoded.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

interface AuthedRequest extends Request {
  auth?: { id: string; email: string; role: 'ADMIN' | 'USER'; status: string };
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  const payload = verifyJwt(header.slice(7).trim(), ACCESS_SECRET);
  if (!payload || payload.type !== 'access') {
    res.status(401).json({ error: 'Jeton expiré ou invalide.' });
    return;
  }
  if (!pool) {
    res.status(503).json({ error: 'Base de données temporairement indisponible.' });
    return;
  }
  let user;
  try {
    const result = await pool.query(
      'SELECT id, email, role, status FROM public.users WHERE id = $1 LIMIT 1',
      [String(payload.sub)]
    );
    user = result.rows[0];
  } catch (error) {
    reportDatabaseFailure(res, 'Authentication status check', error);
    return;
  }
  if (!user) {
    res.status(401).json({ error: 'Compte introuvable ou session révoquée.' });
    return;
  }
  if (user.status === 'rejected' || user.status === 'suspended') {
    res.status(403).json({ error: 'Accès refusé ou suspendu par l’administrateur.' });
    return;
  }
  req.auth = {
    id: user.id,
    email: user.email,
    role: user.role === 'ADMIN' ? 'ADMIN' : 'USER',
    status: user.status,
  };
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (process.env.DISABLE_ADMIN_AUTH === 'true') {
    next();
    return;
  }
  if (!req.auth || req.auth.role !== 'ADMIN') {
    res.status(403).json({ error: 'Accès strictement réservé à l’administrateur.' });
    return;
  }
  next();
}

async function requireApproved(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!pool || !req.auth) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  if (req.auth.status !== 'approved') {
    res.status(403).json({ error: 'Compte non approuvé ou suspendu.' });
    return;
  }
  next();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 180;
}

function isValidAdminBootstrapKey(candidate: unknown): boolean {
  if (!ADMIN_BOOTSTRAP_ENABLED || typeof candidate !== 'string') return false;
  const provided = Buffer.from(candidate);
  const expected = Buffer.from(ADMIN_BOOTSTRAP_KEY);
  return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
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

function resolvePublicAppUrl(): string | null {
  const candidates = [process.env.APP_URL?.trim(), process.env.RENDER_EXTERNAL_URL?.trim()];
  for (const candidate of candidates) {
    if (candidate && candidate !== 'MY_APP_URL' && isSafeHttpUrl(candidate)) {
      const parsed = new URL(candidate);
      if (parsed.username || parsed.password) continue;
      if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') continue;
      return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
    }
  }
  return process.env.NODE_ENV === 'production' ? null : `http://localhost:${PORT}`;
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

  // 1. HTTPS APIs (port 443 — compatible Render Free qui bloque les ports SMTP 25/465/587)
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from: senderRaw, to: [toEmail], subject, text: textBody }),
      });
      if (res.ok) return { sent: true, provider: 'resend' };
      console.error('[Email Resend] HTTP', res.status, await res.text());
    } catch (err) {
      console.error('[Email Resend] Erreur:', err);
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
      if (res.ok) return { sent: true, provider: 'brevo' };
      console.error('[Email Brevo] HTTP', res.status, await res.text());
    } catch (err) {
      console.error('[Email Brevo] Erreur:', err);
    }
  }

  // 2. Fallback SMTP (avec timeout court pour ne pas bloquer Render Free)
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
      await transporter.sendMail({ from: senderRaw, to: toEmail, subject, text: textBody });
      return { sent: true, provider: 'smtp' };
    } catch (err) {
      console.error('[Email SMTP] Erreur (port SMTP bloqué ou invalide):', err);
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
    .badge { width: 38px; height: 38px; border-radius: 10px; background: linear-gradient(135deg, #FF8A2B, #F25C2A, #E12D39); color: #FFF; font-weight: 800; font-size: 11px; display: flex; align-items: center; justify-content: center; }
    .brand-name { font-size: 15px; font-weight: 700; color: #17253D; }
    h1 { font-size: 17px; font-weight: 700; margin: 0 0 8px 0; color: #17253D; }
    p { font-size: 14px; line-height: 1.5; color: #475569; margin: 0 0 20px 0; }
    .btn { width: 100%; min-height: 44px; border: 0; border-radius: 8px; background: #3B5998; color: #FFFFFF; font-size: 13px; font-weight: 700; letter-spacing: 0.6px; cursor: pointer; text-transform: uppercase; display: inline-flex; align-items: center; justify-content: center; text-decoration: none; }
    .btn-orange { background: #F25C2A; margin-top: 10px; text-transform: none; font-size: 14px; letter-spacing: 0; }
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
      <p>Secure your account by verifying your email address.</p>
      <div id="err-box" class="err"></div>
      <button id="verify-btn" class="btn" type="button">COMPLETE VERIFICATION</button>
    </div>
    <div id="done-box" class="hidden">
      <h1>Votre adresse e-mail a été vérifiée.</h1>
      <p>Vous pouvez maintenant vous connecter avec votre nouveau compte.</p>
      <a class="btn btn-orange" href="misaina-autolike:///(auth)/login">Ouvrir MISAINA Auto Like</a>
    </div>
    <script>
      (function () {
        var token = new URLSearchParams(window.location.search).get('token') || '';
        var btn = document.getElementById('verify-btn');
        var errBox = document.getElementById('err-box');
        btn.addEventListener('click', function () {
          btn.disabled = true;
          btn.textContent = 'VERIFICATION...';
          errBox.style.display = 'none';
          fetch('/api/auth/verify-email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: token })
          }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
            .then(function (res) {
              if (!res.ok) {
                errBox.textContent = (res.d && res.d.error) || 'Lien invalide ou expiré.';
                errBox.style.display = 'block';
                btn.disabled = false;
                btn.textContent = 'COMPLETE VERIFICATION';
                return;
              }
              document.getElementById('pending-box').classList.add('hidden');
              document.getElementById('done-box').classList.remove('hidden');
            });
        });
      })();
    </script>`
        : `
    <div>
      <h1>Lien de vérification invalide</h1>
      <p>Ce lien est manquant ou expiré.</p>
      <a class="btn btn-orange" href="misaina-autolike:///(auth)/login">Ouvrir MISAINA Auto Like</a>
    </div>`
    }
  </div>
</body>
</html>`;
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

app.get('/verify-email', (req, res) => {
  const rawToken = String(req.query?.token || '').trim();
  const isValidShape = /^[a-f0-9]{16,128}$/i.test(rawToken);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(renderVerifyEmailHtml(isValidShape));
});

// Static public assets directory inside backend/public
const publicDir = path.resolve(process.cwd(), 'public');
if (fs.existsSync(publicDir)) {
  app.use('/public', express.static(publicDir));
}

app.get('/api/health', async (_req, res) => {
  if (!pool) {
    res.status(503).json({ status: 'error', postgresConfigured: false });
    return;
  }
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', service: 'misaina-auto-like-backend', postgresConfigured: true });
  } catch (error) {
    reportDatabaseFailure(res, 'Health check', error);
  }
});

app.get('/api/auth/bootstrap-status', async (_req, res) => {
  if (!pool) {
    res.json({
      needsAdminSetup: false,
      bootstrapEnabled: ADMIN_BOOTSTRAP_ENABLED,
      postgresConfigured: false,
    });
    return;
  }
  try {
    const result = await pool.query("SELECT COUNT(*)::int AS count FROM public.users WHERE role = 'ADMIN'");
    res.json({
      needsAdminSetup: (result.rows[0]?.count ?? 0) === 0,
      bootstrapEnabled: ADMIN_BOOTSTRAP_ENABLED,
    });
  } catch (error) {
    reportDatabaseFailure(res, 'Admin bootstrap status', error);
  }
});

app.post('/api/auth/bootstrap-admin', async (req, res) => {
  if (!pool) {
    res.status(503).json({ error: 'DATABASE_URL non configuré.' });
    return;
  }
  if (!ADMIN_BOOTSTRAP_ENABLED) {
    res.status(503).json({
      error: 'Configurez ADMIN_BOOTSTRAP_KEY (32 caractères minimum) pour initialiser l’administrateur.',
    });
    return;
  }
  if (!isValidAdminBootstrapKey(req.body?.bootstrapKey)) {
    res.status(403).json({ error: 'Clé d’initialisation administrateur invalide.' });
    return;
  }
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!isValidEmail(email) || password.length < 8) {
    res.status(400).json({ error: 'E-mail valide et mot de passe (8+ caractères) requis.' });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext('afree'), hashtext('admin-bootstrap'))"
    );
    const existing = await client.query("SELECT id FROM public.users WHERE role = 'ADMIN' LIMIT 1");
    if (existing.rows.length > 0) {
      await client.query('ROLLBACK');
      res.status(403).json({ error: 'Le compte administrateur existe déjà.' });
      return;
    }
    const existingUser = await client.query(
      'SELECT id, email, password_hash FROM public.users WHERE email = $1 LIMIT 1',
      [email]
    );
    let admin;
    if (existingUser.rows.length > 0) {
      const user = existingUser.rows[0];
      if (!verifyPassword(password, user.password_hash)) {
        await client.query('ROLLBACK');
        res.status(401).json({ error: 'Adresse e-mail ou mot de passe incorrect.' });
        return;
      }
      const promoted = await client.query(
        `UPDATE public.users
         SET role = 'ADMIN', status = 'approved', email_verified = TRUE, verification_token = NULL
         WHERE id = $1
         RETURNING id, email, role, status, email_verified`,
        [user.id]
      );
      admin = promoted.rows[0];
    } else {
      await client.query("SET LOCAL afree.allow_admin_seed = 'true'");
      const inserted = await client.query(
        `INSERT INTO public.users (email, password_hash, role, status, email_verified)
         VALUES ($1, $2, 'ADMIN', 'approved', TRUE)
         RETURNING id, email, role, status, email_verified`,
        [email, hashPassword(password)]
      );
      admin = inserted.rows[0];
    }
    await client.query(
      'INSERT INTO public.automation_configs (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING',
      [admin.id]
    );
    const accessToken = signJwt({ sub: admin.id, email: admin.email, role: 'ADMIN', type: 'access' }, ACCESS_SECRET, 900);
    const refreshToken = signJwt({ sub: admin.id, email: admin.email, role: 'ADMIN', type: 'refresh', jti: crypto.randomUUID() }, REFRESH_SECRET, 604800);
    const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
    await client.query(
      `INSERT INTO public.refresh_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '7 days')`,
      [admin.id, tokenHash]
    );
    await client.query('COMMIT');
    res.status(201).json({
      accessToken,
      refreshToken,
      redirectTo: 'admin',
      user: {
        id: admin.id,
        email: admin.email,
        role: admin.role,
        status: admin.status,
        emailVerified: admin.email_verified,
      },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: 'Erreur lors de la création administrateur.' });
  } finally {
    client.release();
  }
});

/*
// Single login endpoint: automatically redirects ADMIN vs approved USER vs pending USER
app.post('/api/auth/login', async (req, res) => {
  if (!pool) {
    res.status(503).json({ error: 'DATABASE_URL non configuré sur ce backend.' });
    return;
  }
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  let result;
  try {
    result = await pool.query(
      'SELECT id, email, password_hash, role, status, email_verified, verification_token FROM public.users WHERE email = $1 LIMIT 1',
      [email]
    );
  } catch (error) {
    reportDatabaseFailure(res, 'Login', error);
    return;
  }
  const user = result.rows[0];
  if (!user || !verifyPassword(password, user.password_hash)) {
    res.status(401).json({ error: 'Adresse e-mail ou mot de passe incorrect.' });
    return;
  }
  if (
    !EMAIL_VERIFICATION_ENABLED &&
    (!user.email_verified || user.status === 'pending_verification')
  ) {
    try {
      await pool.query(
        `UPDATE public.users
         SET email_verified = TRUE,
             verification_token = NULL,
             status = CASE WHEN status = 'pending_verification' THEN 'pending_approval' ELSE status END
         WHERE id = $1`,
        [user.id]
      );
      user.email_verified = true;
      if (user.status === 'pending_verification') user.status = 'pending_approval';
    } catch (error) {
      reportDatabaseFailure(res, 'Email verification bypass', error);
      return;
    }
  }
  if (EMAIL_VERIFICATION_ENABLED && !user.email_verified) {
    res.status(403).json({
      error: 'Veuillez d\'abord vérifier votre adresse e-mail avant de vous connecter.',
      code: 'EMAIL_NOT_VERIFIED',
    });
    return;
  }
  if (user.status === 'rejected' || user.status === 'suspended') {
    res.status(403).json({ error: 'Accès refusé ou suspendu par l’administrateur.' });
    return;
  }
  const accessToken = signJwt(
    { sub: user.id, email: user.email, role: user.role, type: 'access' },
    ACCESS_SECRET,
    900
  );
  const refreshToken = signJwt(
    { sub: user.id, email: user.email, role: user.role, type: 'refresh', jti: crypto.randomUUID() },
    REFRESH_SECRET,
    604800
  );
  const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
  try {
    await pool.query(
      `INSERT INTO public.refresh_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '7 days')`,
      [user.id, tokenHash]
    );
  } catch (error) {
    reportDatabaseFailure(res, 'Login token creation', error);
    return;
  }
  const redirectTo =
    user.role === 'ADMIN' && user.status === 'approved'
      ? 'admin'
      : user.status !== 'approved'
        ? 'pending'
        : 'session';
  res.json({
    accessToken,
    refreshToken,
    redirectTo,
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      status: user.status,
      emailVerified: user.email_verified,
    },
  });
});
*/

app.post('/api/auth/refresh', async (req, res) => {
  if (!pool) {
    res.status(503).json({ error: 'DATABASE_URL non configuré.' });
    return;
  }
  const refreshToken = String(req.body?.refreshToken || '').trim();
  const payload = verifyJwt(refreshToken, REFRESH_SECRET);
  if (!payload || payload.type !== 'refresh') {
    res.status(401).json({ error: 'Refresh token invalide.' });
    return;
  }
  const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
  const found = await pool.query(
    'SELECT id, user_id FROM public.refresh_tokens WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW() LIMIT 1',
    [tokenHash]
  );
  if (found.rows.length === 0) {
    res.status(401).json({ error: 'Session révoquée.' });
    return;
  }
  await pool.query('UPDATE public.refresh_tokens SET revoked_at = NOW() WHERE id = $1', [found.rows[0].id]);
  const userRes = await pool.query(
    'SELECT id, email, role, status, email_verified FROM public.users WHERE id = $1 LIMIT 1',
    [found.rows[0].user_id]
  );
  const user = userRes.rows[0];
  if (!user) {
    res.status(401).json({ error: 'Utilisateur introuvable.' });
    return;
  }
  if (user.status === 'rejected' || user.status === 'suspended') {
    res.status(403).json({ error: 'Session révoquée : compte refusé ou suspendu.' });
    return;
  }
  const nextAccess = signJwt({ sub: user.id, email: user.email, role: user.role, type: 'access' }, ACCESS_SECRET, 900);
  const nextRefresh = signJwt({ sub: user.id, email: user.email, role: user.role, type: 'refresh', jti: crypto.randomUUID() }, REFRESH_SECRET, 604800);
  const nextHash = crypto.createHash('sha256').update(nextRefresh).digest('hex');
  await pool.query(
    `INSERT INTO public.refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL '7 days')`,
    [user.id, nextHash]
  );
  res.json({ accessToken: nextAccess, refreshToken: nextRefresh, user });
});

app.post('/api/auth/register', async (req, res) => {
  if (!pool) {
    res.status(503).json({ error: 'DATABASE_URL non configuré.' });
    return;
  }
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!isValidEmail(email) || password.length < 8) {
    res.status(400).json({ error: 'E-mail valide et mot de passe (8+ caractères) requis.' });
    return;
  }
  const publicAppUrl = EMAIL_VERIFICATION_ENABLED ? resolvePublicAppUrl() : null;
  if (EMAIL_VERIFICATION_ENABLED && !publicAppUrl) {
    res.status(503).json({ error: 'APP_URL ou RENDER_EXTERNAL_URL HTTPS doit être configuré.' });
    return;
  }
  const existing = await pool.query('SELECT id FROM public.users WHERE email = $1 LIMIT 1', [email]);
  if (existing.rows.length > 0) {
    res.status(409).json({ error: 'Un compte existe déjà avec cette adresse e-mail.' });
    return;
  }
  const passwordHash = hashPassword(password);
  const skipEmailVerification = !EMAIL_VERIFICATION_ENABLED;
  const verificationToken = skipEmailVerification ? null : crypto.randomBytes(16).toString('hex');
  const initialStatus = skipEmailVerification ? 'pending_approval' : 'pending_verification';
  const initialEmailVerified = skipEmailVerification;
  const inserted = await pool.query(
    `INSERT INTO public.users (email, password_hash, role, status, email_verified, verification_token)
     VALUES ($1, $2, 'USER', $3, $4, $5)
     RETURNING id`,
    [email, passwordHash, initialStatus, initialEmailVerified, verificationToken]
  );
  await pool.query('INSERT INTO public.automation_configs (user_id) VALUES ($1)', [inserted.rows[0].id]);

  if (!skipEmailVerification) {
    if (!publicAppUrl) {
      res.status(503).json({ error: 'APP_URL ou RENDER_EXTERNAL_URL HTTPS doit être configuré.' });
      return;
    }
    const verificationUrl = `${publicAppUrl}/verify-email?token=${verificationToken}`;
    const delivery = await sendVerificationEmail(email, verificationUrl);
    res.status(201).json({
      message: delivery.sent
        ? `Compte créé. Vérifiez le lien envoyé à ${email}, puis attendez l'approbation de l'administrateur.`
        : 'Compte créé, mais l’e-mail de vérification n’a pas pu être envoyé. Contactez l’administrateur.',
      email,
      emailSent: delivery.sent,
      emailProvider: delivery.provider,
    });
  } else {
    res.status(201).json({
      message: 'Compte créé. Vous pouvez vous connecter immédiatement (vérification email désactivée).',
      email,
      emailSent: false,
      emailProvider: 'none',
    });
  }
});

app.post('/api/auth/verify-email', async (req, res) => {
  if (!pool) {
    res.status(503).json({ error: 'DATABASE_URL non configuré.' });
    return;
  }
  const token = String(req.body?.token || '').trim();
  if (!token) {
    res.status(400).json({ error: 'Jeton de vérification manquant.' });
    return;
  }
  const updated = await pool.query(
    `UPDATE public.users
     SET email_verified = TRUE,
         verification_token = NULL,
         status = CASE WHEN status = 'pending_verification' THEN 'pending_approval' ELSE status END
     WHERE verification_token = $1
     RETURNING id, status`,
    [token]
  );
  if (updated.rows.length === 0) {
    res.status(404).json({ error: 'Lien de vérification invalide ou déjà utilisé.' });
    return;
  }
  res.json({
    message: 'Votre adresse e-mail a été vérifiée. Vous pouvez maintenant vous connecter.',
    status: updated.rows[0].status,
  });
});

app.post('/api/auth/resend-verification', async (req, res) => {
  if (!EMAIL_VERIFICATION_ENABLED) {
    res.status(410).json({ error: 'La vérification par e-mail est désactivée.' });
    return;
  }
  if (!pool) {
    res.status(503).json({ error: 'DATABASE_URL non configuré.' });
    return;
  }
  const publicAppUrl = resolvePublicAppUrl();
  if (!publicAppUrl) {
    res.status(503).json({ error: 'APP_URL ou RENDER_EXTERNAL_URL HTTPS doit être configuré.' });
    return;
  }
  const email = String(req.body?.email || '').trim().toLowerCase();
  const found = await pool.query(
    'SELECT id, email, email_verified, verification_token FROM public.users WHERE email = $1 LIMIT 1',
    [email]
  );
  const user = found.rows[0];
  if (!user || user.email_verified) {
    res.json({ ok: true, message: 'Si ce compte peut être vérifié, un lien sera envoyé.' });
    return;
  }
  const token = user.verification_token || crypto.randomBytes(16).toString('hex');
  if (!user.verification_token) {
    await pool.query('UPDATE public.users SET verification_token = $1 WHERE id = $2', [token, user.id]);
  }
  const verificationUrl = `${publicAppUrl}/verify-email?token=${token}`;
  const delivery = await sendVerificationEmail(user.email, verificationUrl);
  if (!delivery.sent) {
    console.error('Verification email delivery failed for a resend request.');
  }
  res.json({
    ok: true,
    message: 'Si ce compte peut être vérifié, un lien sera envoyé.',
  });
});

app.get('/api/auth/me', requireAuth, async (req: AuthedRequest, res) => {
  if (!pool) {
    res.status(503).json({ error: 'DATABASE_URL non configuré.' });
    return;
  }
  const result = await pool.query(
    'SELECT id, email, role, status, email_verified FROM public.users WHERE id = $1 LIMIT 1',
    [req.auth!.id]
  );
  const user = result.rows[0];
  if (!user) {
    res.status(404).json({ error: 'Utilisateur introuvable.' });
    return;
  }
  const redirectTo =
    user.role === 'ADMIN' && user.status === 'approved'
      ? 'admin'
      : user.status !== 'approved'
        ? 'pending'
        : 'session';
  res.json({ user, redirectTo });
});

function mapDbConfig(row: Record<string, unknown> | undefined) {
  return {
    packageName: String(row?.package_name || 'com.around.afree'),
    likesLimit: Number(row?.likes_limit ?? 5000),
    shortsBeforeRefresh: Number(row?.shorts_before_refresh ?? 20),
    skipToVideosIfFirstLiked: Boolean(row?.skip_to_videos_if_first_liked ?? true),
    alreadyLikedVideosBeforeReopen: Number(row?.already_liked_videos_before_reopen ?? 100),
    heartX: Number(row?.heart_x ?? 676),
    heartY: Number(row?.heart_y ?? 984),
    accessibilityEnabled: Boolean(row?.accessibility_enabled ?? false),
  };
}

app.get('/api/config', requireAuth, requireApproved, async (req: AuthedRequest, res) => {
  if (!pool) {
    res.status(503).json({ error: 'DATABASE_URL non configuré.' });
    return;
  }
  const result = await pool.query('SELECT * FROM public.automation_configs WHERE user_id = $1', [
    req.auth!.id,
  ]);
  const row = result.rows[0];
  res.json({
    config: mapDbConfig(row),
    sessionLikes: Number(row?.session_likes ?? 0),
  });
});

app.put('/api/config', requireAuth, requireApproved, async (req: AuthedRequest, res) => {
  if (!pool) {
    res.status(503).json({ error: 'DATABASE_URL non configuré.' });
    return;
  }
  const b = req.body || {};
  const packageName =
    typeof b.packageName === 'string' && /^[a-zA-Z0-9_.]{3,80}$/.test(b.packageName.trim())
      ? b.packageName.trim()
      : null;
  const clampOpt = (val: unknown, min: number, max: number): number | null => {
    if (val === undefined || val === null) return null;
    const n = Number(val);
    if (!Number.isFinite(n)) return null;
    return Math.max(min, Math.min(max, Math.round(n)));
  };
  const updated = await pool.query(
    `UPDATE public.automation_configs
     SET package_name = COALESCE($1, package_name),
         likes_limit = COALESCE($2, likes_limit),
         shorts_before_refresh = COALESCE($3, shorts_before_refresh),
         skip_to_videos_if_first_liked = COALESCE($4, skip_to_videos_if_first_liked),
         already_liked_videos_before_reopen = COALESCE($5, already_liked_videos_before_reopen),
         heart_x = COALESCE($6, heart_x),
         heart_y = COALESCE($7, heart_y),
         accessibility_enabled = COALESCE($8, accessibility_enabled),
         updated_at = NOW()
     WHERE user_id = $9
     RETURNING *`,
    [
      packageName,
      clampOpt(b.likesLimit, 0, 1000000),
      clampOpt(b.shortsBeforeRefresh, 0, 500),
      typeof b.skipToVideosIfFirstLiked === 'boolean' ? b.skipToVideosIfFirstLiked : null,
      clampOpt(b.alreadyLikedVideosBeforeReopen, 0, 5000),
      clampOpt(b.heartX, 0, 2500),
      clampOpt(b.heartY, 0, 4000),
      typeof b.accessibilityEnabled === 'boolean' ? b.accessibilityEnabled : null,
      req.auth!.id,
    ]
  );
  res.json({ ok: true, config: mapDbConfig(updated.rows[0]) });
});

app.post('/api/session/reset', requireAuth, requireApproved, async (req: AuthedRequest, res) => {
  if (!pool) {
    res.status(503).json({ error: 'DATABASE_URL non configuré.' });
    return;
  }
  await pool.query(
    'UPDATE public.automation_configs SET session_likes = 0, updated_at = NOW() WHERE user_id = $1',
    [req.auth!.id]
  );
  res.json({ sessionLikes: 0 });
});

app.post('/api/session/sync', requireAuth, requireApproved, async (req: AuthedRequest, res) => {
  if (!pool) {
    res.status(503).json({ error: 'DATABASE_URL non configuré.' });
    return;
  }
  const b = req.body || {};
  const packageName =
    typeof b.packageName === 'string' && /^[a-zA-Z0-9_.]{3,80}$/.test(b.packageName.trim())
      ? b.packageName.trim()
      : null;
  const clampOpt = (val: unknown, min: number, max: number): number | null => {
    if (val === undefined || val === null) return null;
    const n = Number(val);
    if (!Number.isFinite(n)) return null;
    return Math.max(min, Math.min(max, Math.round(n)));
  };
  const updated = await pool.query(
    `UPDATE public.automation_configs
     SET package_name = COALESCE($1, package_name),
         heart_x = COALESCE($2, heart_x),
         heart_y = COALESCE($3, heart_y),
         accessibility_enabled = COALESCE($4, accessibility_enabled),
         session_likes = COALESCE($5, session_likes),
         updated_at = NOW()
     WHERE user_id = $6
     RETURNING *`,
    [
      packageName,
      clampOpt(b.heartX, 0, 2500),
      clampOpt(b.heartY, 0, 4000),
      typeof b.accessibilityEnabled === 'boolean' ? b.accessibilityEnabled : null,
      clampOpt(b.sessionLikes, 0, 1000000),
      req.auth!.id,
    ]
  );
  const row = updated.rows[0];
  res.json({ config: mapDbConfig(row), sessionLikes: Number(row?.session_likes ?? 0) });
});

app.get('/api/media', requireAuth, requireApproved, async (_req, res) => {
  if (!pool) {
    res.status(503).json({ error: 'DATABASE_URL non configuré.' });
    return;
  }
  const result = await pool.query(
    'SELECT id, title, creator_handle AS "creatorHandle", kind, storage_provider AS "storageProvider", media_url AS "mediaUrl", thumbnail_url AS "thumbnailUrl", likes_count AS "likesCount", duration_sec AS "durationSec", created_at AS "createdAt" FROM public.media_assets ORDER BY created_at DESC'
  );
  res.json({
    items: result.rows.map((r) => ({
      ...r,
      commentsCount: 0,
      isLikedByMe: false,
      accentHue: r.kind === 'video' ? '#1E293B' : '#EA580C',
    })),
  });
});

app.get('/api/notifications', requireAuth, async (req: AuthedRequest, res) => {
  if (!pool) {
    res.status(503).json({ error: 'DATABASE_URL non configuré.' });
    return;
  }
  const result = await pool.query(
    'SELECT id, user_id AS "userId", title, body, category, is_read AS read, created_at AS "createdAt" FROM public.notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100',
    [req.auth!.id]
  );
  res.json({ items: result.rows });
});

app.post('/api/notifications/read-all', requireAuth, async (req: AuthedRequest, res) => {
  if (!pool) {
    res.status(503).json({ error: 'DATABASE_URL non configuré.' });
    return;
  }
  await pool.query('UPDATE public.notifications SET is_read = TRUE WHERE user_id = $1', [req.auth!.id]);
  res.json({ ok: true });
});

app.get('/api/admin/users', requireAuth, requireAdmin, async (_req, res) => {
  if (!pool) {
    res.status(503).json({ error: 'DATABASE_URL non configuré.' });
    return;
  }
  const result = await pool.query(
    'SELECT id, email, role, status, email_verified, created_at FROM public.users ORDER BY created_at DESC'
  );
  const users = result.rows.map((u) => ({
    id: u.id,
    email: u.email,
    role: u.role,
    status: u.status,
    emailVerified: u.email_verified,
    createdAt: u.created_at,
    lastLoginAt: null,
    deviceLabel: 'Android',
  }));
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

app.patch('/api/admin/users/:id/status', requireAuth, requireAdmin, async (req, res) => {
  if (!pool) {
    res.status(503).json({ error: 'DATABASE_URL non configuré.' });
    return;
  }
  const status = String(req.body?.status || '');
  if (!['approved', 'rejected', 'suspended'].includes(status)) {
    res.status(400).json({ error: 'Statut invalide.' });
    return;
  }
  await pool.query("UPDATE public.users SET status = $1 WHERE id = $2 AND role <> 'ADMIN'", [
    status,
    req.params.id,
  ]);
  res.json({ ok: true });
});

app.patch('/api/admin/account', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  if (!pool) {
    res.status(503).json({ error: 'DATABASE_URL non configuré.' });
    return;
  }
  const currentPassword = String(req.body?.currentPassword || '');
  const rawNewEmail =
    typeof req.body?.newEmail === 'string' ? req.body.newEmail.trim().toLowerCase() : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  const adminRes = await pool.query(
    "SELECT id, email, password_hash, role, status, email_verified FROM public.users WHERE id = $1 AND role = 'ADMIN' LIMIT 1",
    [req.auth!.id]
  );
  const admin = adminRes.rows[0];
  if (!admin || !currentPassword || !verifyPassword(currentPassword, admin.password_hash)) {
    res.status(401).json({ error: 'Mot de passe actuel incorrect.' });
    return;
  }

  const emailChanged = Boolean(rawNewEmail && rawNewEmail !== String(admin.email).toLowerCase());
  const passwordChanged = Boolean(newPassword);
  if (!emailChanged && !passwordChanged) {
    res.status(400).json({ error: 'Saisissez un nouvel e-mail ou un nouveau mot de passe.' });
    return;
  }
  if (emailChanged && !isValidEmail(rawNewEmail)) {
    res.status(400).json({ error: 'Nouvelle adresse e-mail invalide.' });
    return;
  }
  if (passwordChanged && (newPassword.length < 8 || newPassword.length > 128)) {
    res.status(400).json({
      error: 'Le nouveau mot de passe doit contenir entre 8 et 128 caractères.',
    });
    return;
  }
  if (emailChanged) {
    const dup = await pool.query('SELECT id FROM public.users WHERE email = $1 AND id <> $2 LIMIT 1', [
      rawNewEmail,
      admin.id,
    ]);
    if (dup.rows.length > 0) {
      res.status(409).json({ error: 'Cette adresse e-mail est déjà utilisée.' });
      return;
    }
  }

  const nextEmail = emailChanged ? rawNewEmail : admin.email;
  const nextPasswordHash = passwordChanged ? hashPassword(newPassword) : admin.password_hash;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const updatedRes = await client.query(
      `UPDATE public.users
       SET email = $1, password_hash = $2
       WHERE id = $3 AND role = 'ADMIN'
       RETURNING id, email, role, status, email_verified`,
      [nextEmail, nextPasswordHash, admin.id]
    );
    const updatedAdmin = updatedRes.rows[0];
    await client.query(
      'UPDATE public.refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
      [admin.id]
    );

    const accessToken = signJwt(
      { sub: updatedAdmin.id, email: updatedAdmin.email, role: 'ADMIN', type: 'access' },
      ACCESS_SECRET,
      900
    );
    const refreshToken = signJwt(
      {
        sub: updatedAdmin.id,
        email: updatedAdmin.email,
        role: 'ADMIN',
        type: 'refresh',
        jti: crypto.randomUUID(),
      },
      REFRESH_SECRET,
      604800
    );
    const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
    await client.query(
      `INSERT INTO public.refresh_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '7 days')`,
      [updatedAdmin.id, tokenHash]
    );
    await client.query('COMMIT');

    res.json({
      accessToken,
      refreshToken,
      redirectTo: 'admin',
      user: {
        id: updatedAdmin.id,
        email: updatedAdmin.email,
        role: updatedAdmin.role,
        status: updatedAdmin.status,
        emailVerified: updatedAdmin.email_verified,
      },
      message: 'Identifiants administrateur mis à jour.',
    });
  } catch {
    await client.query('ROLLBACK');
    res.status(500).json({ error: 'Erreur lors de la mise à jour des identifiants.' });
  } finally {
    client.release();
  }
});

app.post('/api/admin/media', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  if (!pool) {
    res.status(503).json({ error: 'DATABASE_URL non configuré.' });
    return;
  }
  const { title, creatorHandle, kind, storageProvider, mediaUrl, thumbnailUrl, durationSec } =
    req.body || {};
  if (!title || (mediaUrl && !isSafeHttpUrl(mediaUrl))) {
    res.status(400).json({ error: 'Titre et URL HTTP/HTTPS valide requis.' });
    return;
  }
  const inserted = await pool.query(
    `INSERT INTO public.media_assets (title, creator_handle, kind, storage_provider, media_url, thumbnail_url, duration_sec, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, title, creator_handle AS "creatorHandle", kind, storage_provider AS "storageProvider", media_url AS "mediaUrl", thumbnail_url AS "thumbnailUrl", likes_count AS "likesCount", duration_sec AS "durationSec", created_at AS "createdAt"`,
    [
      title,
      creatorHandle || '@misaina',
      kind === 'video' ? 'video' : 'short',
      storageProvider || 'cloudinary',
      mediaUrl || '',
      thumbnailUrl || '',
      Number(durationSec) || 20,
      req.auth!.id,
    ]
  );
  res.status(201).json({ item: inserted.rows[0] });
});

app.delete('/api/admin/media/:id', requireAuth, requireAdmin, async (req, res) => {
  if (!pool) {
    res.status(503).json({ error: 'DATABASE_URL non configuré.' });
    return;
  }
  await pool.query('DELETE FROM public.media_assets WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});

app.get('/api/admin/audit', requireAuth, requireAdmin, async (_req, res) => {
  res.json({ logs: [] });
});

await runMigrations();

app.listen(PORT, '0.0.0.0', () => {
  console.log(`MISAINA Auto Like Backend listening on http://0.0.0.0:${PORT}`);
});
