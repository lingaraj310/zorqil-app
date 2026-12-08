import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { endpoints } from "../api/endpoints";
import { getStoredToken, setStoredToken } from "../api/httpClient";
import type { AuthUser, StoreSettings } from "../types/inventra";

interface AuthContextValue {
  user: AuthUser | null;
  settings: StoreSettings | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  refreshSettings: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const refreshSettings = useCallback(async () => {
    try {
      const s = await endpoints.settings();
      setSettings(s);
    } catch {
      // ignore if logged out
    }
  }, []);

  useEffect(() => {
    const init = async () => {
      const token = getStoredToken();
      if (!token) {
        setLoading(false);
        return;
      }
      try {
        const me = await endpoints.me();
        setUser(me);
        await refreshSettings();
      } catch {
        setStoredToken(null);
        setUser(null);
      } finally {
        setLoading(false);
      }
    };
    void init();
  }, [refreshSettings]);

  const login = async (username: string, password: string) => {
    const res = await endpoints.login(username, password);
    setStoredToken(res.access_token);
    setUser(res.user);
    await refreshSettings();
  };

  const logout = () => {
    setStoredToken(null);
    setUser(null);
    setSettings(null);
  };

  return (
    <AuthContext.Provider value={{ user, settings, loading, login, logout, refreshSettings }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

