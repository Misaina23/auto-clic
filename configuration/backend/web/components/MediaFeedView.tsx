import { useState } from 'react';
import { Film, Heart, MessageCircle, Play } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { MediaItem } from '../types.ts';

interface MediaFeedViewProps {
  media: MediaItem[];
  onMediaUpdated: (item: MediaItem) => void;
}

function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function MediaFeedView({ media, onMediaUpdated }: MediaFeedViewProps) {
  const [filter, setFilter] = useState<'all' | 'short' | 'video'>('all');
  const [activePreview, setActivePreview] = useState<MediaItem | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const filtered = media.filter((m) => (filter === 'all' ? true : m.kind === filter));

  async function toggleLike(item: MediaItem) {
    setBusyId(item.id);
    try {
      const endpoint = item.isLikedByMe
        ? `/api/media/${item.id}/unlike`
        : `/api/media/${item.id}/like`;
      const res = await apiRequest<{ item: MediaItem }>(endpoint, { method: 'POST' });
      onMediaUpdated(res.item);
      if (activePreview?.id === res.item.id) {
        setActivePreview(res.item);
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#17253D] tracking-tight">Médias</h1>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
          {(
            [
              { id: 'all', label: 'Tous' },
              { id: 'short', label: 'Shorts' },
              { id: 'video', label: 'Vidéos' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === tab.id
                  ? 'bg-white text-[#17253D] shadow-sm'
                  : 'text-slate-600 hover:text-[#17253D]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-3xl bg-white border border-slate-200/80 p-10 text-center text-sm text-slate-500">
          Aucun média disponible dans cette catégorie.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((item) => (
            <article
              key={item.id}
              className="rounded-3xl bg-white border border-slate-200/80 overflow-hidden flex flex-col justify-between"
            >
              <button
                type="button"
                onClick={() => setActivePreview(item)}
                className="relative h-44 w-full text-left overflow-hidden group cursor-pointer"
                style={{
                  background: `radial-gradient(circle at 25% 25%, ${item.accentHue}cc, #0F172A 80%)`,
                }}
              >
                {isSafeHttpUrl(item.thumbnailUrl) ? (
                  <img
                    src={item.thumbnailUrl}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover opacity-85 group-hover:scale-105 transition-transform duration-300"
                  />
                ) : null}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent p-4 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-[11px] text-white/80 font-mono">
                    <span>{item.kind === 'short' ? 'Short' : 'Vidéo'}</span>
                    <span className="tabular-nums">{item.durationSec}s</span>
                  </div>
                  <div className="flex items-end justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-orange-300 truncate">
                        {item.creatorHandle}
                      </p>
                      <h3 className="text-sm font-bold text-white truncate mt-0.5">{item.title}</h3>
                    </div>
                    <div className="w-10 h-10 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center text-white shrink-0">
                      <Play className="w-4 h-4 fill-current" />
                    </div>
                  </div>
                </div>
              </button>

              <div className="p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span>{item.storageProvider.toUpperCase()}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{item.commentsCount} com.</span>
                </div>

                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => void toggleLike(item)}
                  className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                    item.isLikedByMe
                      ? 'bg-[#F25C2A] text-white'
                      : 'bg-slate-100 text-[#17253D] hover:bg-slate-200'
                  }`}
                >
                  <Heart
                    className="w-3.5 h-3.5"
                    fill={item.isLikedByMe ? 'currentColor' : 'none'}
                  />
                  <span className="tabular-nums">{item.likesCount}</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {activePreview && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white overflow-hidden shadow-xl">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#F25C2A]">
                  {activePreview.creatorHandle}
                </p>
                <h3 className="text-sm font-bold text-[#17253D] truncate">{activePreview.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setActivePreview(null)}
                className="min-h-[40px] px-3 rounded-xl bg-slate-100 text-xs font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                Fermer
              </button>
            </div>

            <div className="bg-slate-950 aspect-video flex items-center justify-center text-white">
              {isSafeHttpUrl(activePreview.mediaUrl) ? (
                <video
                  src={activePreview.mediaUrl}
                  controls
                  autoPlay
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="text-center p-6 space-y-2">
                  <Film className="w-10 h-10 text-[#F25C2A] mx-auto" />
                  <p className="text-sm font-semibold">{activePreview.title}</p>
                </div>
              )}
            </div>

            <div className="p-4 flex items-center justify-between">
              <div className="flex items-center gap-3 text-xs text-slate-500">
                <span className="flex items-center gap-1 tabular-nums">
                  <MessageCircle className="w-4 h-4" />
                  {activePreview.commentsCount}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{activePreview.durationSec} secondes</span>
              </div>
              <button
                type="button"
                onClick={() => void toggleLike(activePreview)}
                className={`min-h-[42px] px-4 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                  activePreview.isLikedByMe
                    ? 'bg-[#F25C2A] text-white'
                    : 'bg-slate-100 text-[#17253D]'
                }`}
              >
                <Heart
                  className="w-4 h-4"
                  fill={activePreview.isLikedByMe ? 'currentColor' : 'none'}
                />
                <span className="tabular-nums">{activePreview.likesCount} likes</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
