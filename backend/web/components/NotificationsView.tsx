import { Bell, CheckCheck } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { NotificationItem } from '../types.ts';

interface NotificationsViewProps {
  notifications: NotificationItem[];
  onAllRead: () => void;
}

export function NotificationsView({ notifications, onAllRead }: NotificationsViewProps) {
  async function markAllRead() {
    await apiRequest('/api/notifications/read-all', { method: 'POST' });
    onAllRead();
  }

  return (
    <div className="max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-[#17253D] tracking-tight">Notifications</h1>

        {notifications.some((n) => !n.read) && (
          <button
            type="button"
            onClick={() => void markAllRead()}
            className="min-h-[42px] px-4 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-[#17253D] hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
          >
            <CheckCheck className="w-4 h-4 text-[#F25C2A]" />
            <span>Tout marquer comme lu</span>
          </button>
        )}
      </div>

      <div className="rounded-3xl bg-white border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
        {notifications.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Bell className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-medium text-slate-600">Aucune notification pour le moment</p>
          </div>
        ) : (
          notifications.map((n) => (
            <div
              key={n.id}
              className={`p-5 flex items-start justify-between gap-4 ${
                n.read ? 'bg-white' : 'bg-orange-50/40'
              }`}
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="font-semibold text-[#17253D]">{n.title}</span>
                  <span aria-hidden="true">·</span>
                  <span>{n.read ? 'Lu' : 'Nouveau'}</span>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">{n.body}</p>
              </div>
              <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap shrink-0 tabular-nums">
                {new Date(n.createdAt).toLocaleDateString('fr-FR')}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
