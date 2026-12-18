import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { UNAUTHORIZED_EVENT, readError } from '../lib/api';

export type PermissionLevel = 'none' | 'view' | 'manage';

export interface AuthUser {
  id: string;
  name: string;
  username: string;
  email?: string | null;
  department?: string | null;
  role: string;
  permissions?: Record<string, PermissionLevel>;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  isAdmin: boolean;
  can: (feature: string, level?: 'view' | 'manage') => boolean;
  canAccessSystem: boolean;
  login: (username: string, password: string) => Promise<string | null>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/auth/me')
      .then(async (res) => setUser(res.ok ? await res.json() : null))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
    const onUnauthorized = () => setUser(null);
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      if (!res.ok) return await readError(res, '登入失敗');
      setUser(await res.json());
      return null;
    } catch {
      return '無法連線到伺服器,請稍後再試。';
    }
  }, []);

  const logout = useCallback(async () => {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    setUser(null);
  }, []);

  const isAdmin = user?.role === 'SUPERADMIN';
  const can = useCallback(
    (feature: string, level: 'view' | 'manage' = 'view') => {
      const l = user?.permissions?.[feature];
      return l === 'manage' || (level === 'view' && l === 'view');
    },
    [user],
  );
  const canAccessSystem = Object.values(user?.permissions ?? {}).some((l) => l !== 'none');

  return (
    <AuthContext.Provider value={{ user, loading, isAdmin, can, canAccessSystem, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
