import { FormEvent, useEffect, useState } from 'react';
import { Check, Eye, EyeOff, KeyRound, Plus, ShieldAlert, Trash2, UserCheck, UserX } from 'lucide-react';
import { apiRequest, setMemorySession } from '../lib/api.ts';
import type { AccountStatus, AuditLogEntry, AuthSession, MediaItem, UserProfile } from '../types.ts';

interface AdminAccountsViewProps {
  currentUser: UserProfile;
  onMediaChanged: () => Promise<void>;
}

interface UsersResponse {
  users: UserProfile[];
  summary: {
    total: number;
    pending: number;
    approved: number;
    rejectedOrSuspended: number;
  };
}

const STATUS_LABELS: Record<AccountStatus, string> = {
  pending_verification: 'E-mail non vérifié',
  pending_approval: 'En attente Admin',
  approved: 'Approuvé',
  rejected: 'Refusé',
  suspended: 'Suspendu',
};

export function AdminAccountsView({ currentUser, onMediaChanged }: AdminAccountsViewProps) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [summary, setSummary] = useState({
    total: 0,
    pending: 0,
    approved: 0,
    rejectedOrSuspended: 0,
  });
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [mediaItems, setMediaItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Add media form
  const [mediaTitle, setMediaTitle] = useState('');
  const [creatorHandle, setCreatorHandle] = useState('@afree_creator');
  const [mediaKind, setMediaKind] = useState<'short' | 'video'>('short');
  const [storageProvider, setStorageProvider] = useState<'cloudinary' | 's3' | 'stream'>(
    'cloudinary'
  );
  const [mediaUrl, setMediaUrl] = useState('');
  const [durationSec, setDurationSec] = useState(20);

  // Admin credentials form
  const [showCredentialsForm, setShowCredentialsForm] = useState(false);
  const [adminNewEmail, setAdminNewEmail] = useState(currentUser.email);
  const [adminCurrentPassword, setAdminCurrentPassword] = useState('');
  const [adminNewPassword, setAdminNewPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [showAdminPasswords, setShowAdminPasswords] = useState(false);
  const [savingCredentials, setSavingCredentials] = useState(false);
  const [credentialsMessage, setCredentialsMessage] = useState<string | null>(null);

  async function loadAdminData() {
    setLoading(true);
    setError(null);
    try {
      const [usersRes, auditRes, mediaRes] = await Promise.all([
        apiRequest<UsersResponse>('/api/admin/users'),
        apiRequest<{ logs: AuditLogEntry[] }>('/api/admin/audit'),
        apiRequest<{ items: MediaItem[] }>('/api/media'),
      ]);
      setUsers(usersRes.users);
      setSummary(usersRes.summary);
      setLogs(auditRes.logs);
      setMediaItems(mediaRes.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Accès refusé.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (currentUser.role !== 'ADMIN') return;
    void loadAdminData();
  }, [currentUser.role]);

  // Extra defensive UI guard
  if (currentUser.role !== 'ADMIN') {
    return (
      <div className="rounded-3xl bg-white border border-red-200 p-8 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-red-600 mx-auto" />
        <h2 className="text-lg font-bold text-[#17253D]">Accès refusé</h2>
        <p className="text-sm text-slate-600">
          Cet écran est strictement réservé au compte administrateur.
        </p>
      </div>
    );
  }

  async function updateStatus(userId: string, status: AccountStatus) {
    setError(null);
    try {
      await apiRequest(`/api/admin/users/${userId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de mettre à jour le compte.');
    }
  }

  async function handleAddMedia(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/admin/media', {
        method: 'POST',
        body: JSON.stringify({
          title: mediaTitle,
          creatorHandle,
          kind: mediaKind,
          storageProvider,
          mediaUrl,
          durationSec,
        }),
      });
      setMediaTitle('');
      setMediaUrl('');
      await Promise.all([loadAdminData(), onMediaChanged()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur lors de l'ajout du média.");
    }
  }

  async function handleDeleteMedia(id: string) {
    try {
      await apiRequest(`/api/admin/media/${id}`, { method: 'DELETE' });
      await Promise.all([loadAdminData(), onMediaChanged()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la suppression.');
    }
  }

  async function handleUpdateAdminCredentials(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setCredentialsMessage(null);

    if (adminNewPassword && adminNewPassword !== adminConfirmPassword) {
      setError('Les nouveaux mots de passe ne correspondent pas.');
      return;
    }

    setSavingCredentials(true);
    try {
      const res = await apiRequest<AuthSession & { message?: string }>('/api/admin/account', {
        method: 'PATCH',
        body: JSON.stringify({
          currentPassword: adminCurrentPassword,
          newEmail: adminNewEmail.trim().toLowerCase(),
          newPassword: adminNewPassword,
        }),
      });
      setMemorySession({
        accessToken: res.accessToken,
        refreshToken: res.refreshToken,
        user: res.user,
        redirectTo: res.redirectTo,
      });
      setAdminNewEmail(res.user.email);
      setAdminCurrentPassword('');
      setAdminNewPassword('');
      setAdminConfirmPassword('');
      setCredentialsMessage(res.message || 'Identifiants mis à jour.');
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la mise à jour.');
    } finally {
      setSavingCredentials(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#17253D] tracking-tight">
            Comptes utilisateurs
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">{currentUser.email}</p>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowCredentialsForm((v) => !v);
            setAdminNewEmail(currentUser.email);
            setCredentialsMessage(null);
            setError(null);
          }}
          className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-[#17253D] hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
        >
          <KeyRound className="w-3.5 h-3.5 text-[#F25C2A]" />
          <span>E-mail / Mot de passe</span>
        </button>
      </div>

      {credentialsMessage && (
        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs text-emerald-800">
          {credentialsMessage}
        </div>
      )}

      {showCredentialsForm && (
        <section className="rounded-3xl bg-white border border-slate-200/80 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#17253D]">Compte administrateur</h2>
            <button
              type="button"
              onClick={() => setShowAdminPasswords((v) => !v)}
              className="text-xs font-medium text-slate-500 hover:text-[#17253D] flex items-center gap-1 cursor-pointer"
            >
              {showAdminPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showAdminPasswords ? 'Masquer' : 'Afficher'}</span>
            </button>
          </div>

          <form
            onSubmit={handleUpdateAdminCredentials}
            className="grid grid-cols-1 sm:grid-cols-2 gap-3"
          >
            <input
              type="email"
              required
              value={adminNewEmail}
              onChange={(e) => setAdminNewEmail(e.target.value)}
              placeholder="Adresse e-mail"
              className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-[#17253D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F25C2A]"
            />
            <input
              type={showAdminPasswords ? 'text' : 'password'}
              required
              value={adminCurrentPassword}
              onChange={(e) => setAdminCurrentPassword(e.target.value)}
              placeholder="Mot de passe actuel"
              className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-[#17253D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F25C2A]"
            />
            <input
              type={showAdminPasswords ? 'text' : 'password'}
              minLength={8}
              value={adminNewPassword}
              onChange={(e) => setAdminNewPassword(e.target.value)}
              placeholder="Nouveau mot de passe (optionnel)"
              className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-[#17253D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F25C2A]"
            />
            <input
              type={showAdminPasswords ? 'text' : 'password'}
              minLength={8}
              value={adminConfirmPassword}
              onChange={(e) => setAdminConfirmPassword(e.target.value)}
              placeholder="Confirmer le nouveau mot de passe"
              className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-[#17253D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F25C2A]"
            />
            <div className="sm:col-span-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCredentialsForm(false)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={savingCredentials}
                className="min-h-[40px] px-4 rounded-xl bg-[#F25C2A] text-white text-xs font-semibold hover:bg-[#dc4e1f] disabled:opacity-60 cursor-pointer"
              >
                {savingCredentials ? 'Enregistrement...' : 'Enregistrer'}
              </button>
            </div>
          </form>
        </section>
      )}

      {error && (
        <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Summary KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Comptes totaux', value: summary.total },
          { label: 'En attente', value: summary.pending },
          { label: 'Approuvés', value: summary.approved },
          { label: 'Refusés / Suspendus', value: summary.rejectedOrSuspended },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-2xl bg-white border border-slate-200/80 p-4 space-y-1"
          >
            <p className="text-xs text-slate-500">{kpi.label}</p>
            <p className="text-2xl font-bold text-[#17253D] tabular-nums">{kpi.value}</p>
          </div>
        ))}
      </div>

      {/* User Accounts Table */}
      <section className="rounded-3xl bg-white border border-slate-200/80 overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
          <h2 className="text-base font-bold text-[#17253D]">Demandes et comptes actifs</h2>
          <button
            type="button"
            onClick={() => void loadAdminData()}
            className="text-xs font-semibold text-[#F25C2A] hover:underline cursor-pointer"
          >
            Actualiser
          </button>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Chargement des comptes...</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {users.map((u) => (
              <div
                key={u.id}
                className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#17253D] truncate">
                    <span className="truncate">{u.email}</span>
                    <span className="text-xs font-mono text-slate-400">· {u.role}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>{STATUS_LABELS[u.status]}</span>
                    <span aria-hidden="true">·</span>
                    <span>{u.deviceLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      Créé le {new Date(u.createdAt).toLocaleDateString('fr-FR')}
                    </span>
                  </div>
                </div>

                {u.role !== 'ADMIN' && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {u.status !== 'approved' && (
                      <button
                        type="button"
                        onClick={() => void updateStatus(u.id, 'approved')}
                        className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 flex items-center gap-1.5 cursor-pointer"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Approuver</span>
                      </button>
                    )}
                    {u.status !== 'rejected' && u.status !== 'approved' && (
                      <button
                        type="button"
                        onClick={() => void updateStatus(u.id, 'rejected')}
                        className="min-h-[40px] px-3.5 rounded-xl border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100 flex items-center gap-1.5 cursor-pointer"
                      >
                        <UserX className="w-3.5 h-3.5" />
                        <span>Refuser</span>
                      </button>
                    )}
                    {u.status === 'approved' && (
                      <button
                        type="button"
                        onClick={() => void updateStatus(u.id, 'suspended')}
                        className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-700 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
                      >
                        Suspendre
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Media Management + Audit Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 rounded-3xl bg-white border border-slate-200/80 p-6 space-y-4">
          <h2 className="text-base font-bold text-[#17253D]">
            Catalogue Vidéos &amp; Images (Cloudinary / S3)
          </h2>

          <form onSubmit={handleAddMedia} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={mediaTitle}
              onChange={(e) => setMediaTitle(e.target.value)}
              placeholder="Titre du Short ou de la Vidéo"
              className="sm:col-span-2 min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F25C2A]"
            />
            <input
              type="text"
              value={creatorHandle}
              onChange={(e) => setCreatorHandle(e.target.value)}
              placeholder="@createur"
              className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F25C2A]"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={mediaKind}
                onChange={(e) => setMediaKind(e.target.value as 'short' | 'video')}
                className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium"
              >
                <option value="short">Short</option>
                <option value="video">Vidéo</option>
              </select>
              <select
                value={storageProvider}
                onChange={(e) =>
                  setStorageProvider(e.target.value as 'cloudinary' | 's3' | 'stream')
                }
                className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium"
              >
                <option value="cloudinary">Cloudinary</option>
                <option value="s3">Stockage S3</option>
                <option value="stream">Streaming HLS</option>
              </select>
            </div>
            <input
              type="url"
              value={mediaUrl}
              onChange={(e) => setMediaUrl(e.target.value)}
              placeholder="URL streaming HTTPS (optionnel)"
              className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F25C2A]"
            />
            <div className="flex gap-2">
              <input
                type="number"
                min={5}
                max={3600}
                value={durationSec}
                onChange={(e) => setDurationSec(Number(e.target.value) || 20)}
                className="w-24 min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-mono tabular-nums"
              />
              <button
                type="submit"
                className="flex-1 min-h-[42px] rounded-xl bg-[#F25C2A] text-white text-xs font-semibold hover:bg-[#dc4e1f] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Ajouter</span>
              </button>
            </div>
          </form>

          <div className="divide-y divide-slate-100 pt-2">
            {mediaItems.slice(0, 6).map((item) => (
              <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#17253D] truncate">{item.title}</p>
                  <p className="text-[11px] text-slate-500">
                    {item.creatorHandle} · {item.kind} · {item.storageProvider.toUpperCase()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteMedia(item.id)}
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                  aria-label="Supprimer média"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-5 rounded-3xl bg-white border border-slate-200/80 p-6 space-y-4">
          <h2 className="text-base font-bold text-[#17253D]">Journal d&apos;audit</h2>
          <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
            {logs.length === 0 ? (
              <p className="text-xs text-slate-500">Aucune action enregistrée.</p>
            ) : (
              logs.map((entry) => (
                <div key={entry.id} className="py-3 space-y-0.5">
                  <p className="text-xs font-semibold text-[#17253D] flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-[#F25C2A] shrink-0" />
                    <span>{entry.action}</span>
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {entry.actorEmail}
                    {entry.targetEmail ? ` → ${entry.targetEmail}` : ''} ·{' '}
                    <span className="tabular-nums">
                      {new Date(entry.createdAt).toLocaleTimeString('fr-FR')}
                    </span>
                  </p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
