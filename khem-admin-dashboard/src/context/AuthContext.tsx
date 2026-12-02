import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { ApiError, demoSettings, khemApi } from '../services/khemApi';
import { DEMO_ADMIN_USER_ID } from '../services/mockData';
import type { AdminUser } from '../types/database';
import { useDataMode } from './DataModeContext';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

export interface AuthUser {
  id: string;
  email: string | null;
}

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  admin: AdminUser | null;
  /** Live mode: Supabase email/password + admin_users verification. */
  signIn: (email: string, password: string) => Promise<void>;
  /** Demo mode only: start a local session as the mock owner. */
  signInDemo: () => Promise<void>;
  /** Updates only the Admin's Telegram/dashboard display name without changing login email. */
  updateDisplayName: (fullName: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const DEMO_SESSION_KEY = 'khem.demoSession';

const toAuthUser = (u: User): AuthUser => ({ id: u.id, email: u.email ?? null });

function friendlyAuthError(message: string): string {
  if (/invalid login credentials/i.test(message)) return 'Incorrect email or password.';
  if (/email not confirmed/i.test(message)) return 'Please confirm your email address before signing in.';
  if (/failed to fetch|network/i.test(message)) return 'Cannot reach the authentication server. Check your connection.';
  if (/rate limit|too many/i.test(message)) return 'Too many attempts. Please wait a moment and try again.';
  return message;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { mode } = useDataMode();
  const [status, setStatus] = useState<AuthStatus>(() => {
    if (mode === 'demo') {
      return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(DEMO_SESSION_KEY) === '1'
        ? 'loading'
        : 'unauthenticated';
    }
    return 'loading';
  });
  const [user, setUser] = useState<AuthUser | null>(null);
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  /** Guards against stale async results after a mode switch. */
  const epoch = useRef(0);

  const setSignedOut = useCallback(() => {
    setUser(null);
    setAdmin(null);
    setStatus('unauthenticated');
  }, []);

  const setSignedIn = useCallback((u: AuthUser, a: AdminUser) => {
    setUser(u);
    setAdmin(a);
    setStatus('authenticated');
  }, []);

  /* Bootstrap / re-bootstrap whenever the data mode changes. */
  useEffect(() => {
    const current = ++epoch.current;

    if (mode === 'demo') {
      if (sessionStorage.getItem(DEMO_SESSION_KEY) === '1') {
        khemApi
          .getCurrentAdmin(DEMO_ADMIN_USER_ID)
          .then((a) => {
            if (epoch.current !== current) return;
            if (a) setSignedIn({ id: a.user_id, email: a.email }, a);
            else setSignedOut();
          })
          .catch(() => epoch.current === current && setSignedOut());
      } else if (epoch.current > 1) {
        setSignedOut();
      }
      return;
    }

    if (epoch.current > 1) {
      setStatus('loading');
    }
    // LIVE: restore the persisted Supabase session and re-verify admin rights.
    sessionStorage.removeItem(DEMO_SESSION_KEY);
    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (epoch.current !== current) return;
        const sessionUser = data.session?.user;
        if (!sessionUser) return setSignedOut();
        try {
          const a = await khemApi.getCurrentAdmin(sessionUser.id);
          if (epoch.current !== current) return;
          if (a) setSignedIn(toAuthUser(sessionUser), a);
          else {
            await supabase.auth.signOut();
            setSignedOut();
          }
        } catch {
          if (epoch.current === current) setSignedOut();
        }
      })
      .catch(() => epoch.current === current && setSignedOut());

    // React to sign-outs / token expiry from other tabs or the SDK.
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (epoch.current !== current) return;
      if (event === 'SIGNED_OUT' || (!session && event !== 'INITIAL_SESSION')) {
        setSignedOut();
      } else if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        if (session?.user) setUser(toAuthUser(session.user));
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [mode, setSignedIn, setSignedOut]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      if (mode === 'demo') {
        throw new ApiError('You are in Demo mode. Use “Continue with demo account” or switch to Live mode.');
      }
      const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error || !data.user) throw new ApiError(friendlyAuthError(error?.message ?? 'Sign-in failed'), { code: error?.code });

      // Authorization: authenticated ≠ admin. Must exist & be active in admin_users.
      let a: AdminUser | null = null;
      try {
        a = await khemApi.getCurrentAdmin(data.user.id);
      } catch (err) {
        await supabase.auth.signOut();
        throw err;
      }
      if (!a) {
        await supabase.auth.signOut();
        throw new ApiError('This account is not authorized to access the admin dashboard.', { code: 'NOT_ADMIN' });
      }
      setSignedIn(toAuthUser(data.user), a);
    },
    [mode, setSignedIn],
  );

  const signInDemo = useCallback(async () => {
    if (mode !== 'demo') throw new ApiError('Demo sign-in is only available in Demo mode.');
    // Ensure error-simulation toggle never locks the user out of Demo Mode sign-in
    const currentDemo = demoSettings.get();
    if (currentDemo.simulateErrors) {
      demoSettings.set({ ...currentDemo, simulateErrors: false });
    }
    const a = await khemApi.getCurrentAdmin(DEMO_ADMIN_USER_ID);
    if (!a) throw new ApiError('Demo admin not found.');
    sessionStorage.setItem(DEMO_SESSION_KEY, '1');
    setSignedIn({ id: a.user_id, email: a.email }, a);
  }, [mode, setSignedIn]);

  const updateDisplayName = useCallback(
    async (fullName: string) => {
      const updated = await khemApi.updateAdminDisplayName(fullName);
      setAdmin((prev) =>
        prev
          ? { ...prev, full_name: updated.full_name }
          : updated,
      );
    },
    [],
  );

  const signOut = useCallback(async () => {
    sessionStorage.removeItem(DEMO_SESSION_KEY);
    if (mode === 'live') await supabase.auth.signOut();
    setSignedOut();
  }, [mode, setSignedOut]);

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, admin, signIn, signInDemo, updateDisplayName, signOut }),
    [status, user, admin, signIn, signInDemo, updateDisplayName, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
