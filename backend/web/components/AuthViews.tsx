import { FormEvent, useEffect, useState } from 'react';
import { Clock, Eye, EyeOff, MailCheck } from 'lucide-react';
import { apiRequest, setMemorySession } from '../lib/api.ts';
import type { AuthSession, UserProfile } from '../types.ts';
import { AfreeLogo } from './AfreeLogo.tsx';

interface AuthViewsProps {
  mode: 'login' | 'register' | 'pending';
  pendingUser: UserProfile | null;
  onChangeMode: (next: 'login' | 'register' | 'pending') => void;
  onRefreshStatus: () => Promise<void>;
  onLogout: () => void;
}

export function AuthViews({
  mode,
  pendingUser,
  onChangeMode,
  onRefreshStatus,
  onLogout,
}: AuthViewsProps) {
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [bootstrapEnabled, setBootstrapEnabled] = useState(false);
  const [bootstrapKey, setBootstrapKey] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [verificationToken, setVerificationToken] = useState<string | null>(null);
  const [verificationUrl, setVerificationUrl] = useState<string | null>(null);
  const [emailSent, setEmailSent] = useState(false);
  const [lastRegisteredEmail, setLastRegisteredEmail] = useState('');

  useEffect(() => {
    let active = true;
    apiRequest<{ needsAdminSetup: boolean; bootstrapEnabled: boolean }>('/api/auth/bootstrap-status')
      .then((res) => {
        if (active) {
          setNeedsAdminSetup(res.needsAdminSetup);
          setBootstrapEnabled(res.bootstrapEnabled);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (mode !== 'pending') return;
    const timer = setInterval(() => {
      void onRefreshStatus();
    }, 4000);
    return () => clearInterval(timer);
  }, [mode, onRefreshStatus]);

  async function handleBootstrapAdmin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const session = await apiRequest<AuthSession>('/api/auth/bootstrap-admin', {
        method: 'POST',
        body: JSON.stringify({ bootstrapKey, email: adminEmail, password: adminPassword }),
      });
      setNeedsAdminSetup(false);
      setBootstrapKey('');
      setAdminPassword('');
      setMemorySession(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setLoading(false);
    }
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setLoading(true);
    try {
      const session = await apiRequest<AuthSession>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setMemorySession(session);
    } catch (err) {
      const typed = err as Error & {
        previewVerificationToken?: string;
        verificationUrl?: string;
      };
      setError(typed.message || 'Impossible de se connecter.');
      if (typed.previewVerificationToken) {
        setVerificationToken(typed.previewVerificationToken);
      }
      if (typed.verificationUrl) {
        setVerificationUrl(typed.verificationUrl);
      }
      setLastRegisteredEmail(email.trim().toLowerCase());
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    if (password !== confirmPassword) {
      setError('Les mots de passe ne correspondent pas.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{
        message: string;
        email: string;
        emailSent?: boolean;
        verificationUrl?: string;
        previewVerificationToken?: string;
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ email, password, deviceLabel: 'Android' }),
      });
      setVerificationToken(res.previewVerificationToken || null);
      setVerificationUrl(
        res.verificationUrl ||
          (res.previewVerificationToken ? `/verify-email?token=${res.previewVerificationToken}` : null)
      );
      setEmailSent(Boolean(res.emailSent));
      setLastRegisteredEmail(res.email);
      setInfoMessage(res.message);
      setPassword('');
      setConfirmPassword('');
      onChangeMode('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la demande.');
    } finally {
      setLoading(false);
    }
  }

  async function handleResendEmail() {
    const targetEmail = lastRegisteredEmail || email.trim().toLowerCase();
    if (!targetEmail) return;
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{
        message: string;
        emailSent?: boolean;
        verificationUrl?: string;
      }>('/api/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify({ email: targetEmail }),
      });
      setEmailSent(Boolean(res.emailSent));
      if (res.verificationUrl) setVerificationUrl(res.verificationUrl);
      setInfoMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyEmailToken() {
    if (!verificationToken) return;
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ token: verificationToken }),
      });
      setVerificationToken(null);
      setVerificationUrl(null);
      setInfoMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setLoading(false);
    }
  }

  if (mode === 'pending' && pendingUser) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-4 py-10 bg-[#F4F5F7]">
        <div className="w-full max-w-sm bg-white rounded-3xl border border-slate-200/80 shadow-sm p-7 text-center">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-[#F25C2A]/10 text-[#F25C2A] flex items-center justify-center mb-4">
            <Clock className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-[#17253D] tracking-tight">Demande en attente</h1>
          <p className="mt-2 text-sm text-slate-600 font-medium">{pendingUser.email}</p>
          <p className="mt-2 text-xs text-slate-500">
            Votre demande est en cours de vérification par l&apos;administrateur.
          </p>

          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => void onRefreshStatus()}
              className="w-full min-h-[44px] rounded-xl bg-[#F25C2A] text-white font-semibold text-sm hover:bg-[#dc4e1f] transition-colors cursor-pointer"
            >
              Actualiser
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-white text-[#17253D] font-medium text-sm hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Se déconnecter
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F5F7] flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm space-y-5">
        <div className="flex flex-col items-center text-center gap-3">
          <AfreeLogo size={64} className="shadow-sm" />
          <h1 className="text-xl font-bold text-[#17253D] tracking-tight">
            {mode === 'login' ? 'Connexion' : 'Demander un compte'}
          </h1>
        </div>

        {needsAdminSetup && !bootstrapEnabled && (
          <div className="bg-amber-50 text-amber-900 rounded-2xl border border-amber-200 p-4 text-xs">
            Configurez la variable secrète ADMIN_BOOTSTRAP_KEY (32 caractères minimum) sur le
            serveur pour activer la création initiale du super-administrateur.
          </div>
        )}

        {needsAdminSetup && bootstrapEnabled && (
          <form
            onSubmit={handleBootstrapAdmin}
            className="bg-[#17253D] text-white rounded-3xl p-5 shadow-sm space-y-3"
          >
            <p className="text-sm font-bold">Compte Administrateur</p>
            <input
              type="password"
              required
              minLength={32}
              value={bootstrapKey}
              onChange={(e) => setBootstrapKey(e.target.value)}
              placeholder="Clé d’initialisation"
              className="w-full min-h-[44px] rounded-xl bg-white/10 border border-white/15 px-3.5 text-sm text-white placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-[#F25C2A]"
            />
            <input
              type="email"
              required
              value={adminEmail}
              onChange={(e) => setAdminEmail(e.target.value)}
              placeholder="E-mail admin"
              className="w-full min-h-[44px] rounded-xl bg-white/10 border border-white/15 px-3.5 text-sm text-white placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-[#F25C2A]"
            />
            <input
              type="password"
              required
              minLength={8}
              value={adminPassword}
              onChange={(e) => setAdminPassword(e.target.value)}
              placeholder="Mot de passe (8+ car.)"
              className="w-full min-h-[44px] rounded-xl bg-white/10 border border-white/15 px-3.5 text-sm text-white placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-[#F25C2A]"
            />
            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[44px] rounded-xl bg-[#F25C2A] text-white text-sm font-semibold hover:bg-[#dc4e1f] disabled:opacity-60 transition-colors cursor-pointer"
            >
              Créer Admin
            </button>
          </form>
        )}

        <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-6">
          {mode === 'login' && !error && !infoMessage && (
            <p className="text-xs text-slate-500 mb-4">Vous êtes déconnecté</p>
          )}

          {error && (
            <div className="mb-4 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
              {error}
            </div>
          )}

          {infoMessage && (
            <div className="mb-4 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-800">
              {infoMessage}
            </div>
          )}

          {(verificationUrl || verificationToken) && (
            <div className="mb-4 rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#17253D]">
                <MailCheck className="w-4 h-4 text-[#F25C2A]" />
                <span>{emailSent ? 'E-mail envoyé' : 'Vérification e-mail'}</span>
              </div>
              {verificationUrl && (
                <a
                  href={verificationUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[40px] rounded-xl bg-[#3B5998] text-white text-xs font-semibold hover:bg-[#2F4980] transition-colors flex items-center justify-center"
                >
                  Ouvrir le lien e-mail
                </a>
              )}
              <div className="grid grid-cols-2 gap-2">
                {verificationToken && (
                  <button
                    type="button"
                    onClick={handleVerifyEmailToken}
                    disabled={loading}
                    className="w-full min-h-[38px] rounded-xl bg-[#17253D] text-white text-xs font-semibold hover:bg-[#243757] transition-colors cursor-pointer"
                  >
                    Valider
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleResendEmail}
                  disabled={loading}
                  className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-white text-[#17253D] text-xs font-medium hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Renvoyer
                </button>
              </div>
            </div>
          )}

          <form
            onSubmit={mode === 'login' ? handleLogin : handleRegister}
            className="space-y-3"
          >
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Adresse e-mail"
              className="w-full min-h-[46px] rounded-xl bg-slate-100 border border-slate-200 px-3.5 text-sm text-[#17253D] placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F25C2A]"
            />

            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={mode === 'register' ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mot de passe"
                className="w-full min-h-[46px] rounded-xl bg-slate-100 border border-slate-200 pl-3.5 pr-11 text-sm text-[#17253D] placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F25C2A]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-500 hover:text-[#17253D] cursor-pointer"
                aria-label="Afficher ou masquer le mot de passe"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            {mode === 'register' && (
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Confirmer le mot de passe"
                className="w-full min-h-[46px] rounded-xl bg-slate-100 border border-slate-200 px-3.5 text-sm text-[#17253D] placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F25C2A]"
              />
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[48px] rounded-xl bg-[#F25C2A] text-white font-semibold text-sm hover:bg-[#dc4e1f] active:scale-[0.99] disabled:opacity-60 transition-all cursor-pointer"
            >
              {loading
                ? 'Chargement...'
                : mode === 'login'
                  ? 'Se connecter'
                  : 'Envoyer la demande'}
            </button>

            <button
              type="button"
              onClick={() => {
                setError(null);
                setInfoMessage(null);
                onChangeMode(mode === 'login' ? 'register' : 'login');
              }}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-white text-[#17253D] font-medium text-sm hover:bg-slate-50 transition-colors cursor-pointer"
            >
              {mode === 'login' ? 'Créer un compte' : "J'ai déjà un compte"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
