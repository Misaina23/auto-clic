import * as SecureStore from 'expo-secure-store';

const API_URL = process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:3000';

export type UserRole = 'ADMIN' | 'USER';
export type AccountStatus =
  | 'pending_verification'
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'suspended';

export interface UserProfile {
  id: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  emailVerified: boolean;
}

export async function saveTokens(accessToken: string, refreshToken: string) {
  await SecureStore.setItemAsync('afree_access_token', accessToken);
  await SecureStore.setItemAsync('afree_refresh_token', refreshToken);
}

export async function clearTokens() {
  await SecureStore.deleteItemAsync('afree_access_token');
  await SecureStore.deleteItemAsync('afree_refresh_token');
}

export async function apiFetch<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await SecureStore.getItemAsync('afree_access_token');

  const exec = (bearer: string | null) =>
    fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        ...(options.headers || {}),
      },
    });

  let res = await exec(token);

  if (res.status === 401) {
    const refreshToken = await SecureStore.getItemAsync('afree_refresh_token');
    if (refreshToken) {
      const refreshRes = await fetch(`${API_URL}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (refreshRes.ok) {
        const refreshed = (await refreshRes.json()) as {
          accessToken: string;
          refreshToken: string;
        };
        await saveTokens(refreshed.accessToken, refreshed.refreshToken);
        res = await exec(refreshed.accessToken);
      } else {
        await clearTokens();
      }
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || 'Erreur réseau');
  }
  return data as T;
}
