import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { initializeDatabase } from '../database/dexie';
import { getAllCatalogs } from '../database/repositories/catalogRepository';
import { listUnresolvedConflicts } from '../sync/conflictResolver';
import { getOutboxStats } from '../sync/outbox';
import {
  getLastSyncAt,
  getStoredAuthSession,
  runFullSync,
  saveAuthSession,
  type SyncRunResult,
} from '../sync/syncEngine';
import type { AppConfig, AuthSession, CatalogBundle } from '../types/domain';

interface AppContextValue {
  ready: boolean;
  error: string | null;
  config: AppConfig | null;
  catalogs: CatalogBundle;
  authSession: AuthSession | null;
  outboxPending: number;
  outboxConflict: number;
  outboxError: number;
  syncing: boolean;
  lastSyncAt: string | null;
  lastSyncMessage: string | null;
  refreshState: () => Promise<void>;
  setAuthSession: (session: AuthSession | null) => Promise<void>;
  triggerSync: () => Promise<SyncRunResult>;
}

const EMPTY_CATALOGS: CatalogBundle = {
  categories: [],
  materials: [],
  purities: [],
  finishes: [],
  stoneTypes: [],
};

const AppContext = createContext<AppContextValue>({
  ready: false,
  error: null,
  config: null,
  catalogs: EMPTY_CATALOGS,
  authSession: null,
  outboxPending: 0,
  outboxConflict: 0,
  outboxError: 0,
  syncing: false,
  lastSyncAt: null,
  lastSyncMessage: null,
  refreshState: async () => {},
  setAuthSession: async () => {},
  triggerSync: async () => ({
    status: 'UNAUTHENTICATED',
    pushedAccepted: 0,
    pushedMerged: 0,
    conflictsDetected: 0,
    pulledItems: 0,
    photosSynced: 0,
    message: '',
  }),
});

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [catalogs, setCatalogs] = useState<CatalogBundle>(EMPTY_CATALOGS);
  const [authSession, setAuthSessionState] = useState<AuthSession | null>(null);
  const [outboxStats, setOutboxStats] = useState({ pending: 0, conflict: 0, error: 0 });
  const [syncing, setSyncing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [lastSyncMessage, setLastSyncMessage] = useState<string | null>(null);

  const refreshState = useCallback(async () => {
    try {
      const cfg = await initializeDatabase();
      const [cats, stats, conflicts, session, lastSync] = await Promise.all([
        getAllCatalogs(),
        getOutboxStats(),
        listUnresolvedConflicts(),
        getStoredAuthSession(),
        getLastSyncAt(),
      ]);
      setConfig(cfg);
      setCatalogs(cats);
      setAuthSessionState(session);
      setLastSyncAt(lastSync);
      setOutboxStats({
        pending: stats.pending,
        conflict: Math.max(stats.conflict, conflicts.length),
        error: stats.error,
      });
      setError(null);
      setReady(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error inicializando base de datos local.');
      setReady(true);
    }
  }, []);

  const setAuthSession = useCallback(
    async (session: AuthSession | null) => {
      await saveAuthSession(session);
      await refreshState();
    },
    [refreshState],
  );

  const triggerSync = useCallback(async (): Promise<SyncRunResult> => {
    setSyncing(true);
    try {
      const result = await runFullSync();
      setLastSyncMessage(result.message);
      await refreshState();
      return result;
    } finally {
      setSyncing(false);
    }
  }, [refreshState]);

  useEffect(() => {
    void refreshState();
  }, [refreshState]);

  // Automatic synchronization when connectivity recovers
  useEffect(() => {
    const onOnline = () => {
      if (authSession && !authSession.device_revoked) {
        void triggerSync();
      }
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [authSession, triggerSync]);

  return (
    <AppContext.Provider
      value={{
        ready,
        error,
        config,
        catalogs,
        authSession,
        outboxPending: outboxStats.pending,
        outboxConflict: outboxStats.conflict,
        outboxError: outboxStats.error,
        syncing,
        lastSyncAt,
        lastSyncMessage,
        refreshState,
        setAuthSession,
        triggerSync,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useAppContext(): AppContextValue {
  return useContext(AppContext);
}
