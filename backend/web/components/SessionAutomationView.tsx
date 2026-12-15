import { useEffect, useState } from 'react';
import { Bell, Code2, LogOut, RotateCcw, Save, Users } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { AppRoute, AutomationConfig, UserRole } from '../types.ts';
import { AfreeLogo } from './AfreeLogo.tsx';

interface SessionAutomationViewProps {
  config: AutomationConfig;
  sessionLikes: number;
  userRole: UserRole;
  onConfigSaved: (config: AutomationConfig) => void;
  onSessionLikesChange: (count: number) => void;
  onNavigate: (route: AppRoute) => void;
  onLogout: () => void;
}

const SOCIAL_NETWORK_TARGETS: { label: string; packageName: string }[] = [
  { label: 'AFREE', packageName: 'com.around.afree' },
  { label: 'TikTok', packageName: 'com.zhiliaoapp.musically' },
  { label: 'TikTok Lite', packageName: 'com.zhiliaoapp.musically.go' },
  { label: 'Instagram', packageName: 'com.instagram.android' },
  { label: 'YouTube', packageName: 'com.google.android.youtube' },
  { label: 'Facebook', packageName: 'com.facebook.katana' },
  { label: 'Facebook Lite', packageName: 'com.facebook.lite' },
  { label: 'Kwai', packageName: 'com.kwai.video' },
];

export function SessionAutomationView({
  config,
  sessionLikes,
  userRole,
  onConfigSaved,
  onSessionLikesChange,
  onNavigate,
  onLogout,
}: SessionAutomationViewProps) {
  const [draft, setDraft] = useState<AutomationConfig>(config);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    setDraft(config);
  }, [config]);

  async function persistConfig(next: AutomationConfig) {
    setSaving(true);
    try {
      const res = await apiRequest<{ config: AutomationConfig }>('/api/config', {
        method: 'PUT',
        body: JSON.stringify(next),
      });
      onConfigSaved(res.config);
      setStatusMessage('Configuration enregistrée.');
      setTimeout(() => setStatusMessage(null), 2200);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Erreur de sauvegarde.');
    } finally {
      setSaving(false);
    }
  }

  async function resetSessionCount() {
    const res = await apiRequest<{ sessionLikes: number }>('/api/session/reset', {
      method: 'POST',
    });
    onSessionLikesChange(res.sessionLikes);
  }

  return (
    <div className="max-w-lg mx-auto space-y-5">
      <div className="rounded-3xl bg-gradient-to-br from-[#17253D] to-[#223659] text-white p-6 flex items-center justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-4 min-w-0">
          <AfreeLogo size={54} className="shrink-0" />
          <div className="min-w-0">
            <h1 className="text-lg font-bold tracking-tight truncate">MISAINA Auto Like</h1>
            <p className="text-xs text-slate-300 mt-0.5 font-mono truncate">{draft.packageName}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void persistConfig(draft)}
          disabled={saving}
          className="min-h-[42px] px-4 rounded-xl bg-[#F25C2A] hover:bg-[#dc4e1f] text-xs font-semibold text-white whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{saving ? '...' : 'Sauvegarder'}</span>
        </button>
      </div>

      <div className="rounded-3xl bg-white border border-slate-200/80 p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">SESSION</p>
          <div className="flex items-baseline gap-2.5 mt-1">
            <span className="text-3xl font-bold text-[#17253D] tabular-nums">{sessionLikes}</span>
            <span className="text-xs font-medium text-slate-500">LIKES ENVOYÉS</span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void resetSessionCount()}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F25C2A] hover:underline cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Réinitialiser le compteur</span>
        </button>
      </div>

      {statusMessage && (
        <div className="rounded-2xl bg-slate-900 text-white px-4 py-3 text-xs font-medium flex items-center justify-between">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-slate-300 hover:text-white cursor-pointer"
          >
            Fermer
          </button>
        </div>
      )}

      {/* 01. Réseau social cible & position */}
      <section className="rounded-3xl bg-white border border-slate-200/80 p-6 space-y-4">
        <h2 className="text-base font-bold text-[#17253D]">01. Réseau social cible</h2>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {SOCIAL_NETWORK_TARGETS.map((target) => {
            const active = draft.packageName === target.packageName;
            return (
              <button
                key={target.packageName}
                type="button"
                onClick={() => setDraft({ ...draft, packageName: target.packageName })}
                className={`min-h-[40px] px-2.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer truncate ${
                  active
                    ? 'border-[#F25C2A] bg-orange-50 text-[#F25C2A]'
                    : 'border-slate-200 bg-slate-50 text-[#17253D] hover:bg-slate-100'
                }`}
              >
                {target.label}
              </button>
            );
          })}
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1.5">
            Package Android
          </label>
          <input
            type="text"
            value={draft.packageName}
            onChange={(e) => setDraft({ ...draft, packageName: e.target.value })}
            className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-mono text-[#17253D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F25C2A]"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">
              Position Like X (px)
            </label>
            <input
              type="number"
              min={0}
              max={2500}
              value={draft.heartX}
              onChange={(e) =>
                setDraft({ ...draft, heartX: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-mono tabular-nums text-[#17253D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F25C2A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">
              Position Like Y (px)
            </label>
            <input
              type="number"
              min={0}
              max={4000}
              value={draft.heartY}
              onChange={(e) =>
                setDraft({ ...draft, heartY: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-mono tabular-nums text-[#17253D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F25C2A]"
            />
          </div>
        </div>
      </section>

      {/* 02. Paramètres */}
      <section className="rounded-3xl bg-white border border-slate-200/80 p-6 space-y-4">
        <h2 className="text-base font-bold text-[#17253D]">02. Paramètres</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">
              Limite de likes (0 = illimité)
            </label>
            <input
              type="number"
              min={0}
              value={draft.likesLimit}
              onChange={(e) =>
                setDraft({ ...draft, likesLimit: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-mono tabular-nums text-[#17253D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F25C2A]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">
              Shorts avant actualisation (0 = désactivé)
            </label>
            <input
              type="number"
              min={0}
              value={draft.shortsBeforeRefresh}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  shortsBeforeRefresh: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-mono tabular-nums text-[#17253D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F25C2A]"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 mb-1.5">
              Vidéos déjà likées à la suite avant réouverture (0 = désactivé)
            </label>
            <input
              type="number"
              min={0}
              value={draft.alreadyLikedVideosBeforeReopen}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  alreadyLikedVideosBeforeReopen: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-mono tabular-nums text-[#17253D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F25C2A]"
            />
          </div>
        </div>

        <label className="flex items-start gap-3 pt-1 cursor-pointer">
          <input
            type="checkbox"
            checked={draft.skipToVideosIfFirstLiked}
            onChange={(e) =>
              setDraft({ ...draft, skipToVideosIfFirstLiked: e.target.checked })
            }
            className="mt-0.5 w-4 h-4 accent-[#F25C2A] rounded cursor-pointer"
          />
          <span className="text-xs text-slate-600 leading-relaxed">
            Passer aux Vidéos si le premier Short après actualisation est déjà liké
          </span>
        </label>

        <button
          type="button"
          onClick={() => void persistConfig(draft)}
          disabled={saving}
          className="w-full min-h-[48px] rounded-xl bg-[#F25C2A] text-white font-semibold text-sm hover:bg-[#dc4e1f] transition-colors cursor-pointer disabled:opacity-60"
        >
          {saving ? 'Enregistrement...' : 'Enregistrer pour APK Android'}
        </button>

        <div className="pt-3 border-t border-slate-100 space-y-2">
          <button
            type="button"
            onClick={() => onNavigate('blueprint')}
            className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-[#17253D] hover:bg-slate-50 flex items-center justify-center gap-2 cursor-pointer"
          >
            <Code2 className="w-4 h-4 text-[#F25C2A]" />
            <span>APK &amp; Code</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('notifications')}
            className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-[#17253D] hover:bg-slate-50 flex items-center justify-center gap-2 cursor-pointer"
          >
            <Bell className="w-4 h-4 text-[#F25C2A]" />
            <span>Notifications</span>
          </button>

          {userRole === 'ADMIN' && (
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-[#17253D] hover:bg-slate-50 flex items-center justify-center gap-2 cursor-pointer"
            >
              <Users className="w-4 h-4 text-[#17253D]" />
              <span>Comptes utilisateurs</span>
            </button>
          )}

          <button
            type="button"
            onClick={onLogout}
            className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-600 hover:bg-slate-50 flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Se déconnecter</span>
          </button>
        </div>
      </section>
    </div>
  );
}
