import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { pb } from '../lib/pocketbase';

export interface AdminIdentity {
  id: string;
  email: string;
  isSuperuser: boolean;
}

interface AuthContextValue {
  admin: AdminIdentity | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function extractAdmin(): AdminIdentity | null {
  if (!pb.authStore.isValid || !pb.authStore.model) return null;
  const model: any = pb.authStore.model;
  // PocketBase 0.21+: _superusers collection or legacy isAdmin
  const isSuperuser =
    Boolean((pb.authStore as any).isSuperuser) ||
    Boolean((pb.authStore as any).isAdmin) ||
    model.collectionName === '_superusers';
  if (!isSuperuser) return null;
  return {
    id: String(model.id || ''),
    email: String(model.email || 'admin@risev.app'),
    isSuperuser: true,
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [admin, setAdmin] = useState<AdminIdentity | null>(() => extractAdmin());
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    const verifySession = async () => {
      try {
        if (pb.authStore.isValid) {
          // Verify token is still valid against server
          await pb.collection('_superusers').authRefresh({ requestKey: null });
          if (active) setAdmin(extractAdmin());
        } else {
          if (active) setAdmin(null);
        }
      } catch {
        pb.authStore.clear();
        if (active) setAdmin(null);
      } finally {
        if (active) setLoading(false);
      }
    };

    verifySession();

    const unsub = pb.authStore.onChange(() => {
      if (active) setAdmin(extractAdmin());
    });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const cleanEmail = email.trim();
    try {
      await pb.collection('_superusers').authWithPassword(cleanEmail, password, { requestKey: null });
    } catch (err: any) {
      // Fallback for older PB SDK builds if _superusers endpoint differs
      if (err?.status === 404 && (pb as any).admins?.authWithPassword) {
        await (pb as any).admins.authWithPassword(cleanEmail, password);
      } else {
        throw err;
      }
    }
    const next = extractAdmin();
    if (!next) {
      pb.authStore.clear();
      throw new Error('This account does not have superuser privileges.');
    }
    setAdmin(next);
  }, []);

  const logout = useCallback(() => {
    pb.authStore.clear();
    setAdmin(null);
  }, []);

  return (
    <AuthContext.Provider value={{ admin, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
