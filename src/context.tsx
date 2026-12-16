import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Api, Session } from './lib/api';
import { createDemoApi } from './lib/demoApi';
import { createSupabaseApi } from './lib/supabaseApi';
import { isOfficial } from './lib/types';

export const PASSWORD_RECOVERY_KEY = 'stokvelhub.passwordRecoveryActive';
const LEGACY_PASSWORD_RESET_KEY = 'stokvelhub.passwordResetPending';
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const DEMO = import.meta.env.VITE_DEMO === 'true';
export const SUPABASE_CONFIGURED = Boolean(url?.trim() && key?.trim());
const api: Api = DEMO ? createDemoApi() : SUPABASE_CONFIGURED ? createSupabaseApi(url!, key!) : createDemoApi();

interface Ctx {
  api: Api; session: Session | null; loading: boolean; official: boolean; supabaseConfigured: boolean;
  passwordRecovery: boolean; clearPasswordRecovery: () => void;
  tick: number; refresh: () => void; reloadSession: () => Promise<void>;
  toast: (msg: string, kind?: 'ok' | 'err') => void;
  run: (f: () => Promise<unknown>, okMsg?: string) => Promise<boolean>;
}
const AppCtx = createContext<Ctx>(null!);
export const useApp = () => useContext(AppCtx);

export function AppProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [passwordRecovery, setPasswordRecovery] = useState(() => localStorage.getItem(PASSWORD_RECOVERY_KEY) === 'true');
  const [tick, setTick] = useState(0);
  const [toasts, setToasts] = useState<{ id: number; msg: string; kind: string }[]>([]);

  const refresh = useCallback(() => setTick(t => t + 1), []);
  const toast = useCallback((msg: string, kind: 'ok' | 'err' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts(t => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4200);
  }, []);
  const activatePasswordRecovery = useCallback(() => {
    localStorage.setItem(PASSWORD_RECOVERY_KEY, 'true');
    setPasswordRecovery(true);
  }, []);
  const clearPasswordRecovery = useCallback(() => {
    localStorage.removeItem(PASSWORD_RECOVERY_KEY);
    localStorage.removeItem(LEGACY_PASSWORD_RESET_KEY);
    setPasswordRecovery(false);
  }, []);
  const reloadSession = useCallback(async () => {
    if (!DEMO && !SUPABASE_CONFIGURED) {
      setSession(null);
      setLoading(false);
      return;
    }
    try { setSession(await api.session()); }
    catch (e) { setSession(null); toast((e as Error).message, 'err'); }
    finally { setLoading(false); refresh(); }
  }, [refresh, toast]);
  const run = useCallback(async (f: () => Promise<unknown>, okMsg?: string) => {
    try { await f(); if (okMsg) toast(okMsg); refresh(); return true; }
    catch (e) { toast((e as Error).message, 'err'); return false; }
  }, [toast, refresh]);

  useEffect(() => {
    localStorage.removeItem(LEGACY_PASSWORD_RESET_KEY);
    if (DEMO || !SUPABASE_CONFIGURED) return;
    return api.onPasswordRecovery(activatePasswordRecovery);
  }, [activatePasswordRecovery]);
  useEffect(() => { reloadSession(); }, [reloadSession]);
  useEffect(() => (session ? api.onLedgerChange(refresh) : undefined), [session, refresh]);

  const value = useMemo(() => ({ api, session, loading, official: isOfficial(session?.member), supabaseConfigured: SUPABASE_CONFIGURED, passwordRecovery, clearPasswordRecovery, tick, refresh, reloadSession, toast, run }),
    [session, loading, passwordRecovery, clearPasswordRecovery, tick, refresh, reloadSession, toast, run]);
  return (
    <AppCtx.Provider value={value}>
      {children}
      <div className="toasts">{toasts.map(t => <div key={t.id} className={`toast ${t.kind}`}>{t.msg}</div>)}</div>
    </AppCtx.Provider>
  );
}

/** Load data that re-fetches whenever anything changes. */
export function useLoad<T>(f: (api: Api) => Promise<T>, initial: T): [T, boolean, Error | null] {
  const { tick, session } = useApp();
  const [v, setV] = useState<T>(initial);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => {
    let live = true;
    if (!session) return;
    setBusy(true);
    setError(null);
    f(api).then(x => { if (live) setV(x); }).catch(e => { if (live) setError(e instanceof Error ? e : new Error(String(e))); }).finally(() => live && setBusy(false));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, session]);
  return [v, busy, error];
}
