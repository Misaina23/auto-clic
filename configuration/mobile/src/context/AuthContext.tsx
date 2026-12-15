import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiFetch, clearTokens, saveTokens, type UserProfile } from '../services/api';

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  applySession: (accessToken: string, refreshToken: string, user: UserProfile) => Promise<void>;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  async function refreshProfile() {
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/auth/me');
      setUser(res.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshProfile();
  }, []);

  async function applySession(accessToken: string, refreshToken: string, nextUser: UserProfile) {
    await saveTokens(accessToken, refreshToken);
    setUser(nextUser);
  }

  async function signIn(email: string, password: string) {
    const res = await apiFetch<{
      accessToken: string;
      refreshToken: string;
      user: UserProfile;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    await applySession(res.accessToken, res.refreshToken, res.user);
  }

  async function signOut() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    await clearTokens();
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, loading, signIn, applySession, refreshProfile, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
