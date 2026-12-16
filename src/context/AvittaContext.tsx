import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { DISCIPLINE_CONFIG } from '../config/disciplineConfig';
import { buildOptionalExampleRoutine } from '../data/exampleData';
import {
  CompletionResult,
  genId,
  opActivateEmergencyExit,
  opConfirmCompletion,
  opCreateSeries,
  opDeleteWithScope,
  opRescheduleOccurrence,
  opSaveDraftEvidence,
  opUpdateSeriesWithScope,
  SeriesInput,
} from '../domain/avittaOperations';
import { getElapsedMs } from '../domain/evidenceRules';
import {
  createEmptyOccurrenceRecord,
  resolveAllPendingUpToNow,
  resolveOccurrenceById,
  resolveOccurrencesInRange,
  toLocalDateKey,
} from '../domain/scheduleEngine';
import {
  ActiveReminderAlert,
  evaluateActiveReminders,
  tryShowLocalBrowserNotification,
} from '../services/notificationsService';
import {
  RestrictionEvaluation,
  restrictionController,
} from '../services/restrictionService';
import { avittaDb, DEFAULT_SETTINGS } from '../storage/db';
import type {
  ActiveOverlay,
  AppSettings,
  AppTab,
  HistoryEvent,
  OccurrenceRecord,
  ResolvedOccurrence,
  RoutineSeries,
} from '../types/avitta';

export type { CompletionResult, SeriesInput };

interface AvittaContextValue {
  isLoading: boolean;
  loadError: string | null;
  nowMs: number;
  todayKey: string;
  series: RoutineSeries[];
  occurrences: OccurrenceRecord[];
  events: HistoryEvent[];
  settings: AppSettings;
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  overlay: ActiveOverlay;
  setOverlay: (overlay: ActiveOverlay) => void;
  todayOccurrences: ResolvedOccurrence[];
  allPendingUpToNow: ResolvedOccurrence[];
  restrictionEval: RestrictionEvaluation;
  activeReminders: ActiveReminderAlert[];
  dismissReminder: (key: string) => void;
  refreshClock: () => void;
  chooseOnboarding: (choice: 'empty' | 'examples') => Promise<void>;
  loadOptionalExamples: () => Promise<void>;
  removeExamples: () => Promise<void>;
  createSeries: (input: SeriesInput) => Promise<RoutineSeries>;
  updateSeriesWithScope: (
    seriesId: string,
    input: SeriesInput,
    scope: 'single' | 'future',
    pivotOccurrence?: ResolvedOccurrence
  ) => Promise<void>;
  deleteWithScope: (
    seriesId: string,
    scope: 'single' | 'future' | 'all',
    pivotOccurrence?: ResolvedOccurrence
  ) => Promise<void>;
  rescheduleOccurrence: (
    occ: ResolvedOccurrence,
    newDate: string,
    newTime: string,
    reason: string,
    scope: 'single' | 'future',
    updatedWeekdays?: number[]
  ) => Promise<void>;
  startOrResumeTimer: (occ: ResolvedOccurrence) => Promise<void>;
  pauseTimer: (occ: ResolvedOccurrence) => Promise<void>;
  saveDraftEvidence: (
    occ: ResolvedOccurrence,
    draft: { photoBlob?: Blob; photoMimeType?: string; note?: string }
  ) => Promise<string | undefined>;
  confirmCompletion: (
    occ: ResolvedOccurrence,
    payload?: { note?: string; photoBlob?: Blob; photoMimeType?: string }
  ) => Promise<CompletionResult>;
  activateEmergencyExit: (
    occ: ResolvedOccurrence,
    reason?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  clearAllData: () => Promise<void>;
  getOccurrenceById: (id: string) => ResolvedOccurrence | undefined;
}

const AvittaContext = createContext<AvittaContextValue | null>(null);

export const AvittaProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [series, setSeries] = useState<RoutineSeries[]>([]);
  const [occurrences, setOccurrences] = useState<OccurrenceRecord[]>([]);
  const [events, setEvents] = useState<HistoryEvent[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [activeTab, setActiveTab] = useState<AppTab>('hoje');
  const [overlay, setOverlay] = useState<ActiveOverlay>(null);
  const [dismissedReminderKeys, setDismissedReminderKeys] = useState<Set<string>>(
    () => new Set()
  );

  const loggedReminderKeysRef = useRef<Set<string>>(new Set());
  const completingIdsRef = useRef<Set<string>>(new Set());

  const reloadFromDb = useCallback(async () => {
    try {
      const state = await avittaDb.loadAllState();
      setSeries(state.series);
      setOccurrences(state.occurrences);
      setEvents(state.events);
      setSettings(state.settings);
      setLoadError(null);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Erro ao carregar dados locais do navegador.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void reloadFromDb();
  }, [reloadFromDb]);

  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const interval = window.setInterval(tick, 10_000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        tick();
      }
    };
    const handleFocus = () => tick();

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
    };
  }, []);

  const hasRunningClockOrExit = useMemo(() => {
    if (overlay?.type === 'execucao' || overlay?.type === 'disciplina') return true;
    return occurrences.some(
      (o) =>
        o.status !== 'completed' &&
        (o.timerState.runningSince !== null ||
          (o.emergencyExitUntil !== undefined && nowMs < o.emergencyExitUntil))
    );
  }, [overlay, occurrences, nowMs]);

  useEffect(() => {
    if (!hasRunningClockOrExit) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasRunningClockOrExit]);

  const todayKey = useMemo(() => toLocalDateKey(new Date(nowMs)), [nowMs]);

  const todayOccurrences = useMemo(
    () => resolveOccurrencesInRange(series, occurrences, todayKey, todayKey, nowMs),
    [series, occurrences, todayKey, nowMs]
  );

  const allPendingUpToNow = useMemo(
    () => resolveAllPendingUpToNow(series, occurrences, nowMs),
    [series, occurrences, nowMs]
  );

  const restrictionEval = useMemo(
    () => restrictionController.evaluateRestriction(allPendingUpToNow, settings, nowMs),
    [allPendingUpToNow, settings, nowMs]
  );

  // Automatically log emergency exit expiration atomically once when countdown finishes
  useEffect(() => {
    const expired = occurrences.filter(
      (o) =>
        o.status !== 'completed' &&
        o.emergencyExitUsed &&
        o.emergencyExitUntil !== undefined &&
        nowMs >= o.emergencyExitUntil &&
        !o.emergencyExitExpiredLogged
    );
    if (expired.length === 0) return;

    const seriesMap = new Map(series.map((s) => [s.id, s]));
    for (const rec of expired) {
      const updated: OccurrenceRecord = {
        ...rec,
        emergencyExitExpiredLogged: true,
      };
      const title =
        rec.titleOverride ?? seriesMap.get(rec.seriesId)?.title ?? 'Compromisso';
      const evt: HistoryEvent = {
        id: `evt_exit_exp_${rec.id}`,
        occurrenceId: rec.id,
        seriesId: rec.seriesId,
        taskTitle: title,
        type: 'emergency_exit_expired',
        timestamp: nowMs,
        message: `Saída de emergência de ${DISCIPLINE_CONFIG.EMERGENCY_EXIT_DURATION_MINUTES} min encerrada. Simulação de bloqueio retomada.`,
        isExample: rec.isExample,
      };

      void avittaDb
        .commitOccurrenceAndEventsAtomic({
          occurrence: updated,
          events: [evt],
        })
        .then(() => {
          setOccurrences((prev) => prev.map((x) => (x.id === rec.id ? updated : x)));
          setEvents((prev) => {
            if (prev.some((e) => e.id === evt.id)) return prev;
            return [evt, ...prev].sort((a, b) => b.timestamp - a.timestamp);
          });
        })
        .catch(() => {
          // Will retry on next tick if DB commit was transiently aborted
        });
    }
  }, [occurrences, series, nowMs]);

  const activeReminders = useMemo(
    () =>
      evaluateActiveReminders(
        allPendingUpToNow,
        settings,
        dismissedReminderKeys,
        nowMs
      ),
    [allPendingUpToNow, settings, dismissedReminderKeys, nowMs]
  );

  // Trigger browser notification & history entry once per reminder alert key (versioned)
  useEffect(() => {
    if (activeReminders.length === 0) return;
    for (const alert of activeReminders) {
      if (loggedReminderKeysRef.current.has(alert.key)) continue;
      loggedReminderKeysRef.current.add(alert.key);

      tryShowLocalBrowserNotification(alert);

      const evtId = `evt_rem_${alert.key}`;
      const occ = allPendingUpToNow.find((o) => o.id === alert.occurrenceId);
      if (occ && !events.some((e) => e.id === evtId)) {
        const evt: HistoryEvent = {
          id: evtId,
          occurrenceId: occ.id,
          seriesId: occ.seriesId,
          taskTitle: occ.title,
          type: alert.kind === 'due_now' ? 'reminder_due' : 'reminder_10min',
          timestamp: Date.now(),
          message:
            alert.kind === 'due_now'
              ? `Lembrete exibido no horário (${occ.scheduledTime}).`
              : `Lembrete exibido ${DISCIPLINE_CONFIG.REMINDER_LEAD_MINUTES} min antes (${occ.scheduledTime}).`,
          isExample: occ.isExample,
        };
        void avittaDb
          .addEvent(evt)
          .then(() => {
            setEvents((prev) =>
              prev.some((e) => e.id === evt.id)
                ? prev
                : [evt, ...prev].sort((a, b) => b.timestamp - a.timestamp)
            );
          })
          .catch(() => {
            loggedReminderKeysRef.current.delete(alert.key);
          });
      }
    }
  }, [activeReminders, allPendingUpToNow, events]);

  const dismissReminder = useCallback((key: string) => {
    setDismissedReminderKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  }, []);

  const pruneObsoleteDismissedKeys = useCallback((occId: string) => {
    const prefix = `${occId}@`;
    setDismissedReminderKeys((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const k of prev) {
        if (k.startsWith(prefix)) {
          changed = true;
        } else {
          next.add(k);
        }
      }
      return changed ? next : prev;
    });
    for (const k of Array.from(loggedReminderKeysRef.current)) {
      if (k.startsWith(prefix)) {
        loggedReminderKeysRef.current.delete(k);
      }
    }
  }, []);

  const refreshClock = useCallback(() => {
    setNowMs(Date.now());
  }, []);

  const updateSettings = useCallback(
    async (partial: Partial<AppSettings>) => {
      const next: AppSettings = { ...settings, ...partial };
      await avittaDb.saveSettings(next);
      setSettings(next);
    },
    [settings]
  );

  const chooseOnboarding = useCallback(
    async (choice: 'empty' | 'examples') => {
      if (choice === 'examples') {
        const { series: exSeries, events: exEvents } = buildOptionalExampleRoutine();
        await avittaDb.commitSeriesMutationAtomic({
          saveSeries: exSeries,
          events: exEvents,
        });
        setSeries((prev) => [...prev.filter((x) => !x.isExample), ...exSeries]);
        setEvents((prev) =>
          [...exEvents, ...prev.filter((x) => !x.isExample)].sort(
            (a, b) => b.timestamp - a.timestamp
          )
        );
        await updateSettings({ onboardingChoice: 'examples', examplesActive: true });
      } else {
        await updateSettings({ onboardingChoice: 'empty', examplesActive: false });
      }
    },
    [updateSettings]
  );

  const loadOptionalExamples = useCallback(async () => {
    const { series: exSeries, events: exEvents } = buildOptionalExampleRoutine();
    await avittaDb.commitSeriesMutationAtomic({
      saveSeries: exSeries,
      events: exEvents,
    });
    setSeries((prev) => [...prev.filter((x) => !x.isExample), ...exSeries]);
    setEvents((prev) =>
      [...exEvents, ...prev.filter((x) => !x.isExample)].sort(
        (a, b) => b.timestamp - a.timestamp
      )
    );
    await updateSettings({ examplesActive: true });
  }, [updateSettings]);

  const removeExamples = useCallback(async () => {
    await avittaDb.removeExampleData();
    setSeries((prev) => prev.filter((s) => !s.isExample));
    setOccurrences((prev) => prev.filter((o) => !o.isExample));
    setEvents((prev) => prev.filter((e) => !e.isExample));
    await updateSettings({ examplesActive: false });
  }, [updateSettings]);

  const createSeries = useCallback(async (input: SeriesInput): Promise<RoutineSeries> => {
    const { series: created, event } = await opCreateSeries(input, Date.now());
    setSeries((prev) => [...prev, created]);
    setEvents((prev) => [event, ...prev].sort((a, b) => b.timestamp - a.timestamp));
    return created;
  }, []);

  const updateSeriesWithScope = useCallback(
    async (
      seriesId: string,
      input: SeriesInput,
      scope: 'single' | 'future',
      pivotOccurrence?: ResolvedOccurrence
    ) => {
      const result = await opUpdateSeriesWithScope(
        series,
        occurrences,
        seriesId,
        input,
        scope,
        pivotOccurrence,
        Date.now()
      );
      setSeries(result.nextSeries);
      setOccurrences(result.nextOccurrences);
      if (result.addedEvents.length > 0) {
        setEvents((prev) =>
          [...result.addedEvents, ...prev].sort((a, b) => b.timestamp - a.timestamp)
        );
      }
      if (pivotOccurrence) {
        pruneObsoleteDismissedKeys(pivotOccurrence.id);
      }
    },
    [series, occurrences, pruneObsoleteDismissedKeys]
  );

  const deleteWithScope = useCallback(
    async (
      seriesId: string,
      scope: 'single' | 'future' | 'all',
      pivotOccurrence?: ResolvedOccurrence
    ) => {
      const result = await opDeleteWithScope(
        series,
        occurrences,
        seriesId,
        scope,
        pivotOccurrence,
        Date.now()
      );
      setSeries(result.nextSeries);
      setOccurrences(result.nextOccurrences);
      if (pivotOccurrence) {
        pruneObsoleteDismissedKeys(pivotOccurrence.id);
      }
    },
    [series, occurrences, pruneObsoleteDismissedKeys]
  );

  const rescheduleOccurrence = useCallback(
    async (
      occ: ResolvedOccurrence,
      newDate: string,
      newTime: string,
      reason: string,
      scope: 'single' | 'future',
      updatedWeekdays?: number[]
    ) => {
      const result = await opRescheduleOccurrence(
        series,
        occurrences,
        occ,
        newDate,
        newTime,
        reason,
        scope,
        updatedWeekdays,
        Date.now()
      );
      setSeries(result.nextSeries);
      setOccurrences(result.nextOccurrences);
      if (result.addedEvents.length > 0) {
        setEvents((prev) =>
          [...result.addedEvents, ...prev].sort((a, b) => b.timestamp - a.timestamp)
        );
      }
      pruneObsoleteDismissedKeys(occ.id);
      setNowMs(Date.now());
    },
    [series, occurrences, pruneObsoleteDismissedKeys]
  );

  const startOrResumeTimer = useCallback(
    async (occ: ResolvedOccurrence) => {
      if (occ.status === 'completed') return;
      const now = Date.now();
      const existing = occurrences.find((o) => o.id === occ.id);
      const base = existing ?? createEmptyOccurrenceRecord(occ);

      if (base.timerState.runningSince !== null) return;

      const wasStartedBefore =
        base.timerState.accumulatedMs > 0 || base.status === 'in_progress';
      const updated: OccurrenceRecord = {
        ...base,
        status: 'in_progress',
        timerState: {
          accumulatedMs: base.timerState.accumulatedMs,
          runningSince: now,
        },
      };

      const evt: HistoryEvent = {
        id: genId('evt'),
        occurrenceId: updated.id,
        seriesId: occ.seriesId,
        taskTitle: occ.title,
        type: 'started',
        timestamp: now,
        message: wasStartedBefore ? 'Cronômetro retomado.' : 'Atividade iniciada.',
        isExample: occ.isExample,
      };

      await avittaDb.commitOccurrenceAndEventsAtomic({
        occurrence: updated,
        events: [evt],
      });

      setOccurrences((prev) => {
        const exists = prev.some((x) => x.id === updated.id);
        return exists
          ? prev.map((x) => (x.id === updated.id ? updated : x))
          : [...prev, updated];
      });
      setEvents((prev) => [evt, ...prev].sort((a, b) => b.timestamp - a.timestamp));
      setNowMs(now);
    },
    [occurrences]
  );

  const pauseTimer = useCallback(
    async (occ: ResolvedOccurrence) => {
      if (occ.status === 'completed') return;
      const now = Date.now();
      const existing = occurrences.find((o) => o.id === occ.id);
      const base = existing ?? createEmptyOccurrenceRecord(occ);
      if (base.timerState.runningSince === null) return;

      const elapsed = getElapsedMs(base.timerState, now);
      const updated: OccurrenceRecord = {
        ...base,
        status: 'in_progress',
        timerState: {
          accumulatedMs: elapsed,
          runningSince: null,
        },
      };

      const evt: HistoryEvent = {
        id: genId('evt'),
        occurrenceId: updated.id,
        seriesId: occ.seriesId,
        taskTitle: occ.title,
        type: 'paused',
        timestamp: now,
        message: 'Cronômetro pausado.',
        details: { elapsedMs: elapsed },
        isExample: occ.isExample,
      };

      await avittaDb.commitOccurrenceAndEventsAtomic({
        occurrence: updated,
        events: [evt],
      });

      setOccurrences((prev) => {
        const exists = prev.some((x) => x.id === updated.id);
        return exists
          ? prev.map((x) => (x.id === updated.id ? updated : x))
          : [...prev, updated];
      });
      setEvents((prev) => [evt, ...prev].sort((a, b) => b.timestamp - a.timestamp));
      setNowMs(now);
    },
    [occurrences]
  );

  const saveDraftEvidence = useCallback(
    async (
      occ: ResolvedOccurrence,
      draft: { photoBlob?: Blob; photoMimeType?: string; note?: string }
    ): Promise<string | undefined> => {
      const result = await opSaveDraftEvidence(occ, occurrences, draft, Date.now());
      setOccurrences((prev) => {
        const exists = prev.some((x) => x.id === result.updatedOccurrence.id);
        return exists
          ? prev.map((x) =>
              x.id === result.updatedOccurrence.id ? result.updatedOccurrence : x
            )
          : [...prev, result.updatedOccurrence];
      });
      return result.photoId;
    },
    [occurrences]
  );

  const confirmCompletion = useCallback(
    async (
      occ: ResolvedOccurrence,
      payload?: { note?: string; photoBlob?: Blob; photoMimeType?: string }
    ): Promise<CompletionResult> => {
      if (completingIdsRef.current.has(occ.id)) {
        return { ok: false, error: 'Conclusão já em processamento.' };
      }
      completingIdsRef.current.add(occ.id);

      try {
        const now = Date.now();
        const res = await opConfirmCompletion(occ, occurrences, payload, now);
        if (!res.ok || !res.updatedOccurrence) {
          return res;
        }

        // Only update UI state AFTER atomic IndexedDB transaction completed
        const updatedOcc = res.updatedOccurrence;
        setOccurrences((prev) => {
          const exists = prev.some((x) => x.id === updatedOcc.id);
          return exists
            ? prev.map((x) => (x.id === updatedOcc.id ? updatedOcc : x))
            : [...prev, updatedOcc];
        });
        if (res.addedEvents && res.addedEvents.length > 0) {
          setEvents((prev) => {
            const existingIds = new Set(prev.map((e) => e.id));
            const fresh = res.addedEvents!.filter((e) => !existingIds.has(e.id));
            return [...fresh, ...prev].sort((a, b) => b.timestamp - a.timestamp);
          });
        }
        pruneObsoleteDismissedKeys(occ.id);
        setNowMs(now);
        return res;
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Falha ao confirmar a gravação local. Seu rascunho foi preservado.',
        };
      } finally {
        completingIdsRef.current.delete(occ.id);
      }
    },
    [occurrences, pruneObsoleteDismissedKeys]
  );

  const activateEmergencyExit = useCallback(
    async (
      occ: ResolvedOccurrence,
      reason?: string
    ): Promise<{ ok: boolean; error?: string }> => {
      try {
        const now = Date.now();
        const res = await opActivateEmergencyExit(occ, occurrences, reason, now);
        if (!res.ok || !res.updatedOccurrence) {
          return { ok: false, error: res.error };
        }
        const updated = res.updatedOccurrence;
        setOccurrences((prev) => {
          const exists = prev.some((x) => x.id === updated.id);
          return exists
            ? prev.map((x) => (x.id === updated.id ? updated : x))
            : [...prev, updated];
        });
        if (res.event) {
          setEvents((prev) =>
            [res.event!, ...prev].sort((a, b) => b.timestamp - a.timestamp)
          );
        }
        setNowMs(now);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Não foi possível salvar a saída de emergência localmente.',
        };
      }
    },
    [occurrences]
  );

  const clearAllData = useCallback(async () => {
    await avittaDb.clearAllLocalData();
    setSeries([]);
    setOccurrences([]);
    setEvents([]);
    setSettings({ ...DEFAULT_SETTINGS });
    setDismissedReminderKeys(new Set());
    loggedReminderKeysRef.current.clear();
  }, []);

  const getOccurrenceById = useCallback(
    (id: string): ResolvedOccurrence | undefined =>
      resolveOccurrenceById(series, occurrences, id, nowMs),
    [series, occurrences, nowMs]
  );

  const value: AvittaContextValue = {
    isLoading,
    loadError,
    nowMs,
    todayKey,
    series,
    occurrences,
    events,
    settings,
    activeTab,
    setActiveTab,
    overlay,
    setOverlay,
    todayOccurrences,
    allPendingUpToNow,
    restrictionEval,
    activeReminders,
    dismissReminder,
    refreshClock,
    chooseOnboarding,
    loadOptionalExamples,
    removeExamples,
    createSeries,
    updateSeriesWithScope,
    deleteWithScope,
    rescheduleOccurrence,
    startOrResumeTimer,
    pauseTimer,
    saveDraftEvidence,
    confirmCompletion,
    activateEmergencyExit,
    updateSettings,
    clearAllData,
    getOccurrenceById,
  };

  return (
    <AvittaContext.Provider value={value}>{children}</AvittaContext.Provider>
  );
};

export function useAvitta(): AvittaContextValue {
  const ctx = useContext(AvittaContext);
  if (!ctx) {
    throw new Error('useAvitta deve ser usado dentro de AvittaProvider.');
  }
  return ctx;
}
