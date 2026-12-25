import React, { useState, useEffect, useCallback } from 'react';
import {
  api,
  getToken,
  setToken,
  removeToken,
  refreshAccessToken,
  onAuthExpired,
} from '../api/client';
import { AuthContext } from './AuthContextState';
import type { User } from '../types';
import {
  getSessionStorageItem,
  removeSessionStorageItem,
  setSessionStorageItem,
} from '../utils/safeStorage';

const IS_DESKTOP = import.meta.env?.VITE_DESKTOP === 'true'
  || (typeof window !== 'undefined' && Boolean(window.eduManagerDesktop));
const JUST_LOGGED_OUT_KEY = 'edumanager_just_logged_out';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setTokenState] = useState<string | null>(getToken());
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const refreshUser = useCallback(async () => {
    try {
      if (!getToken()) {
        if (getSessionStorageItem(JUST_LOGGED_OUT_KEY) === '1') {
          removeSessionStorageItem(JUST_LOGGED_OUT_KEY);
          setUser(null);
          setTokenState(null);
          return;
        }
        // Use the client-side single-flight refresh. React StrictMode can run
        // this effect twice in development; issuing two rotations with the
        // same cookie would otherwise look like token reuse and revoke the
        // whole refresh family.
        const accessToken = await refreshAccessToken();
        if (!accessToken) throw new Error('Không có phiên đăng nhập hợp lệ.');
        const userData = await api.auth.getMe();
        setTokenState(accessToken);
        setUser(userData);
      } else {
        const userData = await api.auth.getMe();
        setUser(userData);
      }
    } catch {
      setUser(null);
      removeToken();
      setTokenState(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    return onAuthExpired(() => {
      setUser(null);
      setTokenState(null);
    });
  }, []);

  const login = async (credentials: { username: string; password: string; otp?: string }) => {
    removeSessionStorageItem(JUST_LOGGED_OUT_KEY);
    const res = await api.auth.login(credentials);
    setToken(res.access_token);
    setTokenState(res.access_token);
    setUser(res.user);
  };

  const logout = async () => {
    setSessionStorageItem(JUST_LOGGED_OUT_KEY, '1');
    try {
      await Promise.race([
        api.auth.logout().catch(() => undefined),
        new Promise<void>((resolve) => window.setTimeout(resolve, 2500)),
      ]);
    } finally {
      removeToken();
      setTokenState(null);
      setUser(null);
      if (IS_DESKTOP) {
        window.location.hash = '/login';
      } else {
        window.location.href = '/login';
      }
    }
  };

  return (
    <AuthContext.Provider value={{ user, token, isLoading, login, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
};
