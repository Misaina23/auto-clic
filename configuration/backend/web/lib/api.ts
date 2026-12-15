import type { AuthSession } from '../types.ts';

// Keep tokens strictly in JS memory (never in localStorage or sessionStorage)
let inMemorySession: AuthSession | null = null;
let onSessionChange: ((session: AuthSession | null) => void) | null = null;

export function setSessionListener(cb: (session: AuthSession | null) => void) {
  onSessionChange = cb;
}

export function setMemorySession(session: AuthSession | null) {
  inMemorySession = session;
  onSessionChange?.(session);
}

export function getMemorySession(): AuthSession | null {
  return inMemorySession;
}

export async function apiRequest<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const exec = (token?: string) =>
    fetch(path, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {}),
      },
    });

  let res = await exec(inMemorySession?.accessToken);

  if (res.status === 401 && inMemorySession?.refreshToken) {
    const refreshRes = await fetch('/api/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: inMemorySession.refreshToken }),
    });
    if (refreshRes.ok) {
      const refreshed = (await refreshRes.json()) as AuthSession;
      setMemorySession(refreshed);
      res = await exec(refreshed.accessToken);
    } else {
      setMemorySession(null);
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error((data as { error?: string }).error || 'Erreur serveur.') as Error & {
      status?: number;
      code?: string;
      previewVerificationToken?: string;
    };
    err.status = res.status;
    err.code = (data as { code?: string }).code;
    err.previewVerificationToken = (data as { previewVerificationToken?: string }).previewVerificationToken;
    throw err;
  }

  return data as T;
}
