import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { apiClient, ApiError, setCsrfToken, setSchoolContext } from './api';
import { closeRealtime } from './realtime';

export interface AuthUser {
  id: string;
  username: string;
  fullName: string;
  email: string;
  schoolId: string | null;
  roles: string[];
  permissions: string[];
  isSuperAdmin: boolean;
  mustChangePassword?: boolean;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  setUser: (user: AuthUser | null) => void;
  can: (permission: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await apiClient.get<{ user: AuthUser; csrfToken: string }>('/auth/me');
      setCsrfToken(data.csrfToken);
      if (data.user.schoolId) setSchoolContext(data.user.schoolId);
      setUser(data.user);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status === 401) setUser(null);
    }
  }, []);

  useEffect(() => {
    void refresh().finally(() => setLoading(false));
  }, [refresh]);

  const login = useCallback(async (username: string, password: string) => {
    const data = await apiClient.post<{ user: AuthUser; csrfToken: string }>('/auth/login', {
      username,
      password,
    });
    setCsrfToken(data.csrfToken);
    if (data.user.schoolId) setSchoolContext(data.user.schoolId);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiClient.post('/auth/logout');
    } finally {
      closeRealtime();
      setUser(null);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      login,
      logout,
      refresh,
      setUser,
      can: (permission: string) =>
        Boolean(user?.isSuperAdmin || user?.permissions.includes('*') || user?.permissions.includes(permission)),
    }),
    [user, loading, login, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth harus dipakai di dalam AuthProvider');
  return context;
}
