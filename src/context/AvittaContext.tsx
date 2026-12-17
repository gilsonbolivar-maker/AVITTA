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
import type { ParsedIcsEvent } from '../domain/icsParser';
import {
  createEmptyOccurrenceRecord,
  formatDateBR,
  makeOccurrenceId,
  resolveAllPendingUpToNow,
  resolveOccurrenceById,
  resolveOccurrencesInRange,
  toLocalDateKey,
} from '../domain/scheduleEngine';
import {
  clearAllNativeState,
  consumeNativeLaunchRequest,
  getNativeBlockerStatus,
  isNativeAndroid,
  syncNativeBlocker,
  syncNativeReminders,
  type NativeBlockerStatus,
} from '../services/nativeBlocker';
import {
  ActiveReminderAlert,
  buildUpcomingReminderPayloads,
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
  OriginContextSnapshot,
  ResolvedOccurrence,
  RoutineSeries,
  StandaloneReminder,
  UserProfile,
} from '../types/avitta';

export type { CompletionResult, SeriesInput };

export interface CompletionFeedbackState {
  kind: 'done' | 'all_done';
  message: string;
  occurrenceId: string;
  dateKey: string;
  createdAt: number;
}

interface AvittaContextValue {
  isLoading: boolean;
  loadError: string | null;
  nowMs: number;
  todayKey: string;
  selectedDate: string;
  setSelectedDate: (dateKey: string) => void;
  series: RoutineSeries[];
  occurrences: OccurrenceRecord[];
  standaloneReminders: StandaloneReminder[];
  events: HistoryEvent[];
  settings: AppSettings;
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  overlay: ActiveOverlay;
  setOverlay: (overlay: ActiveOverlay) => void;
  originSnapshot: OriginContextSnapshot | null;
  openExecution: (
    occ: ResolvedOccurrence,
    options?: {
      fromExternal?: boolean;
      filter?: string;
      anchorOccurrenceId?: string;
    }
  ) => void;
  closeExecution: () => void;
  completionFeedback: CompletionFeedbackState | null;
  dismissCompletionFeedback: () => void;
  todayOccurrences: ResolvedOccurrence[];
  allPendingUpToNow: ResolvedOccurrence[];
  restrictionEval: RestrictionEvaluation;
  nativeStatus: NativeBlockerStatus | null;
  refreshNativeStatus: () => Promise<NativeBlockerStatus | null>;
  activeReminders: ActiveReminderAlert[];
  dismissReminder: (key: string) => void;
  refreshClock: () => void;
  saveUserProfile: (profile: UserProfile) => Promise<void>;
  completePermissionsWizard: () => Promise<void>;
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
  createStandaloneReminder: (
    title: string,
    dateKey: string,
    time: string
  ) => Promise<StandaloneReminder>;
  toggleStandaloneReminder: (id: string) => Promise<void>;
  deleteStandaloneReminder: (id: string) => Promise<void>;
  importIcsItems: (
    items: Array<{ parsed: ParsedIcsEvent; mode: 'task' | 'reminder' }>
  ) => Promise<{ importedTasks: number; importedReminders: number; skippedDuplicates: number }>;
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
  const [selectedDate, setSelectedDate] = useState(() => toLocalDateKey(new Date()));
  const [series, setSeries] = useState<RoutineSeries[]>([]);
  const [occurrences, setOccurrences] = useState<OccurrenceRecord[]>([]);
  const [standaloneReminders, setStandaloneReminders] = useState<StandaloneReminder[]>([]);
  const [events, setEvents] = useState<HistoryEvent[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [activeTab, setActiveTab] = useState<AppTab>('hoje');
  const [overlay, setOverlay] = useState<ActiveOverlay>(null);
  const [originSnapshot, setOriginSnapshot] = useState<OriginContextSnapshot | null>(
    null
  );
  const [completionFeedback, setCompletionFeedback] =
    useState<CompletionFeedbackState | null>(null);
  const [nativeStatus, setNativeStatus] = useState<NativeBlockerStatus | null>(null);
  const [dismissedReminderKeys, setDismissedReminderKeys] = useState<Set<string>>(
    () => new Set()
  );

  const loggedReminderKeysRef = useRef<Set<string>>(new Set());
  const completingIdsRef = useRef<Set<string>>(new Set());
  const pendingLaunchRef = useRef<{ requested: boolean; occurrenceId: string | null } | null>(
    null
  );

  const reloadFromDb = useCallback(async () => {
    try {
      const state = await avittaDb.loadAllState();
      setSeries(state.series);
      setOccurrences(state.occurrences);
      setStandaloneReminders(state.standaloneReminders);
      setEvents(state.events);
      setSettings(state.settings);
      setLoadError(null);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Erro ao carregar dados locais do dispositivo.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void reloadFromDb();
  }, [reloadFromDb]);

  const refreshNativeStatus = useCallback(async () => {
    if (!isNativeAndroid()) return null;
    const status = await getNativeBlockerStatus();
    setNativeStatus(status);
    return status;
  }, []);

  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const interval = window.setInterval(tick, 10_000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        tick();
        void refreshNativeStatus();
      }
    };
    const handleFocus = () => {
      tick();
      void refreshNativeStatus();
    };

    if (isNativeAndroid()) {
      void refreshNativeStatus();
    }

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
    };
  }, [refreshNativeStatus]);

  const hasRunningClockOrExit = useMemo(() => {
    if (overlay?.type === 'execucao' || activeTab === 'disciplina') return true;
    return occurrences.some(
      (o) =>
        o.status !== 'completed' &&
        (o.timerState.runningSince !== null ||
          (o.emergencyExitUntil !== undefined && nowMs < o.emergencyExitUntil))
    );
  }, [overlay, activeTab, occurrences, nowMs]);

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

  // APK Android: envia tarefas reais (sem exemplos) para o bloqueio por Acessibilidade
  useEffect(() => {
    if (isLoading || !isNativeAndroid()) return;
    void syncNativeBlocker(series, occurrences, settings, nowMs).catch(() => {
      // Será re-sincronizado na próxima alteração.
    });
  }, [isLoading, series, occurrences, settings, todayKey, nowMs]);

  // APK Android: agenda notificações locais (10 min antes, no horário e lembretes avulsos)
  useEffect(() => {
    if (isLoading || !isNativeAndroid()) return;
    const payloads = buildUpcomingReminderPayloads(
      series,
      occurrences,
      standaloneReminders,
      settings,
      nowMs
    );
    void syncNativeReminders(payloads).catch(() => {
      // Best effort
    });
  }, [isLoading, series, occurrences, standaloneReminders, settings, todayKey]);

  const handleLaunchNavigation = useCallback(
    (req: { requested: boolean; occurrenceId: string | null }) => {
      if (!req.requested && !req.occurrenceId) return;

      if (req.occurrenceId) {
        const occ = resolveOccurrenceById(series, occurrences, req.occurrenceId, Date.now());
        if (occ) {
          setOriginSnapshot({
            tab: 'hoje',
            selectedDate: occ.scheduledDate,
            scrollY: 0,
            occurrenceId: occ.id,
            fromExternal: true,
          });
          setActiveTab('hoje');
          setSelectedDate(occ.scheduledDate);
          setOverlay({ type: 'execucao', occurrenceId: occ.id });
          return;
        }
      }

      if (req.requested) {
        setOverlay(null);
        setActiveTab('disciplina');
      }
    },
    [series, occurrences]
  );

  // APK Android: detecta abertura pela tela de bloqueio ou por toque na notificação
  useEffect(() => {
    if (!isNativeAndroid()) return;
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      void consumeNativeLaunchRequest().then((req) => {
        if (!req.requested && !req.occurrenceId) return;
        if (isLoading) {
          pendingLaunchRef.current = req;
        } else {
          handleLaunchNavigation(req);
        }
      });
    };
    check();
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, [isLoading, handleLaunchNavigation]);

  useEffect(() => {
    if (isLoading || !pendingLaunchRef.current) return;
    const req = pendingLaunchRef.current;
    pendingLaunchRef.current = null;
    handleLaunchNavigation(req);
  }, [isLoading, handleLaunchNavigation]);

  // Auto-log quando saída de emergência termina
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
        message: `Saída de emergência de ${DISCIPLINE_CONFIG.EMERGENCY_EXIT_DURATION_MINUTES} min encerrada. Bloqueio retomado para esta pendência.`,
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
          // Tentará novamente no próximo ciclo se houver falha transitória.
        });
    }
  }, [occurrences, series, nowMs]);

  const activeReminders = useMemo(
    () =>
      evaluateActiveReminders(
        allPendingUpToNow,
        settings,
        dismissedReminderKeys,
        nowMs,
        standaloneReminders
      ),
    [allPendingUpToNow, settings, dismissedReminderKeys, nowMs, standaloneReminders]
  );

  useEffect(() => {
    if (activeReminders.length === 0) return;
    for (const alert of activeReminders) {
      if (loggedReminderKeysRef.current.has(alert.key)) continue;
      loggedReminderKeysRef.current.add(alert.key);

      tryShowLocalBrowserNotification(alert);

      if (alert.isStandalone) continue;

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

  const openExecution = useCallback(
    (
      occ: ResolvedOccurrence,
      options?: {
        fromExternal?: boolean;
        filter?: string;
        anchorOccurrenceId?: string;
      }
    ) => {
      const fromExternal = Boolean(options?.fromExternal);
      const scrollY = typeof window !== 'undefined' ? window.scrollY : 0;
      setOriginSnapshot({
        tab: fromExternal ? 'hoje' : activeTab,
        selectedDate: fromExternal ? occ.scheduledDate : selectedDate,
        filter: options?.filter,
        scrollY: fromExternal ? 0 : scrollY,
        occurrenceId: occ.id,
        anchorOccurrenceId: options?.anchorOccurrenceId,
        fromExternal,
      });
      setOverlay({ type: 'execucao', occurrenceId: occ.id });
    },
    [activeTab, selectedDate]
  );

  const restoreOriginAfterExecution = useCallback(
    (completedOcc: ResolvedOccurrence | null, nextOccurrencesList: OccurrenceRecord[]) => {
      const snap = originSnapshot;
      setOverlay(null);

      const targetTab: AppTab = snap
        ? snap.fromExternal
          ? 'hoje'
          : snap.tab
        : activeTab;
      const targetDate = snap
        ? snap.selectedDate
        : completedOcc
        ? completedOcc.scheduledDate
        : selectedDate;

      setActiveTab(targetTab);
      setSelectedDate(targetDate);

      if (completedOcc) {
        const now = Date.now();
        const dayOccsAfter = resolveOccurrencesInRange(
          series,
          nextOccurrencesList,
          targetDate,
          targetDate,
          now
        );
        const allDoneForDay =
          dayOccsAfter.length > 0 && dayOccsAfter.every((o) => o.status === 'completed');

        setCompletionFeedback({
          kind: allDoneForDay ? 'all_done' : 'done',
          message: allDoneForDay ? 'Tudo feito!' : 'Tarefa concluída',
          occurrenceId: completedOcc.id,
          dateKey: targetDate,
          createdAt: now,
        });
      }

      const scrollTarget = snap?.scrollY ?? 0;
      const anchorId = snap?.anchorOccurrenceId ?? snap?.occurrenceId;
      setOriginSnapshot(null);

      if (typeof window !== 'undefined') {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            if (scrollTarget > 0) {
              window.scrollTo({ top: scrollTarget, behavior: 'auto' });
            } else if (anchorId) {
              const el = document.querySelector(`[data-occ-id="${anchorId}"]`);
              if (el instanceof HTMLElement) {
                el.scrollIntoView({ block: 'nearest' });
              }
            }
          });
        });
      }
    },
    [originSnapshot, activeTab, selectedDate, series]
  );

  const closeExecution = useCallback(() => {
    const snap = originSnapshot;
    setOverlay(null);
    if (snap) {
      setActiveTab(snap.tab);
      setSelectedDate(snap.selectedDate);
      const scrollTarget = snap.scrollY;
      setOriginSnapshot(null);
      if (typeof window !== 'undefined' && scrollTarget > 0) {
        window.requestAnimationFrame(() => {
          window.scrollTo({ top: scrollTarget, behavior: 'auto' });
        });
      }
    }
  }, [originSnapshot]);

  const dismissCompletionFeedback = useCallback(() => {
    setCompletionFeedback(null);
  }, []);

  useEffect(() => {
    if (!completionFeedback) return;
    const timer = window.setTimeout(() => {
      setCompletionFeedback((prev) =>
        prev && prev.createdAt === completionFeedback.createdAt ? null : prev
      );
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [completionFeedback]);

  const updateSettings = useCallback(
    async (partial: Partial<AppSettings>) => {
      const next: AppSettings = { ...settings, ...partial };
      await avittaDb.saveSettings(next);
      setSettings(next);
    },
    [settings]
  );

  const saveUserProfile = useCallback(
    async (profile: UserProfile) => {
      await updateSettings({ userProfile: profile });
    },
    [updateSettings]
  );

  const completePermissionsWizard = useCallback(async () => {
    await updateSettings({ permissionsWizardDone: true });
  }, [updateSettings]);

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

        // Atualiza lista e histórico SOMENTE após confirmação atômica no IndexedDB
        const updatedOcc = res.updatedOccurrence;
        const exists = occurrences.some((x) => x.id === updatedOcc.id);
        const nextOccurrences = exists
          ? occurrences.map((x) => (x.id === updatedOcc.id ? updatedOcc : x))
          : [...occurrences, updatedOcc];

        setOccurrences(nextOccurrences);

        if (res.addedEvents && res.addedEvents.length > 0) {
          setEvents((prev) => {
            const existingIds = new Set(prev.map((e) => e.id));
            const fresh = res.addedEvents!.filter((e) => !existingIds.has(e.id));
            return [...fresh, ...prev].sort((a, b) => b.timestamp - a.timestamp);
          });
        }
        pruneObsoleteDismissedKeys(occ.id);
        setNowMs(now);

        // Regra Central da Conclusão: fecha execução, restaura lista de origem no mesmo ponto, nunca abre Histórico
        if (overlay?.type === 'execucao' && overlay.occurrenceId === occ.id) {
          restoreOriginAfterExecution(occ, nextOccurrences);
        }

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
    [occurrences, overlay, pruneObsoleteDismissedKeys, restoreOriginAfterExecution]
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

  const createStandaloneReminder = useCallback(
    async (title: string, dateKey: string, time: string): Promise<StandaloneReminder> => {
      const rem: StandaloneReminder = {
        id: genId('rem'),
        title: title.trim() || 'Lembrete',
        dateKey,
        time,
        enabled: true,
        createdAt: Date.now(),
      };
      await avittaDb.saveStandaloneReminder(rem);
      setStandaloneReminders((prev) =>
        [...prev, rem].sort((a, b) =>
          `${a.dateKey}_${a.time}`.localeCompare(`${b.dateKey}_${b.time}`)
        )
      );
      return rem;
    },
    []
  );

  const toggleStandaloneReminder = useCallback(
    async (id: string) => {
      const target = standaloneReminders.find((r) => r.id === id);
      if (!target) return;
      const updated: StandaloneReminder = { ...target, enabled: !target.enabled };
      await avittaDb.saveStandaloneReminder(updated);
      setStandaloneReminders((prev) => prev.map((r) => (r.id === id ? updated : r)));
    },
    [standaloneReminders]
  );

  const deleteStandaloneReminder = useCallback(async (id: string) => {
    await avittaDb.deleteStandaloneReminder(id);
    setStandaloneReminders((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const importIcsItems = useCallback(
    async (
      items: Array<{ parsed: ParsedIcsEvent; mode: 'task' | 'reminder' }>
    ): Promise<{
      importedTasks: number;
      importedReminders: number;
      skippedDuplicates: number;
    }> => {
      const existingUids = new Set(
        series.map((s) => s.icsUid).filter((u): u is string => Boolean(u))
      );
      const existingRemUids = new Set(
        standaloneReminders
          .map((r) => r.icsUid)
          .filter((u): u is string => Boolean(u))
      );

      let importedTasks = 0;
      let importedReminders = 0;
      let skippedDuplicates = 0;

      const addedSeries: RoutineSeries[] = [];
      const addedEvents: HistoryEvent[] = [];
      const addedReminders: StandaloneReminder[] = [];

      const now = Date.now();

      for (const entry of items) {
        const { parsed, mode } = entry;
        if (mode === 'task') {
          if (parsed.uid && existingUids.has(parsed.uid)) {
            skippedDuplicates += 1;
            continue;
          }
          if (parsed.uid) {
            existingUids.add(parsed.uid);
          }

          const sId = genId('ser');
          const created: RoutineSeries = {
            id: sId,
            title: parsed.summary,
            description: parsed.description,
            startDate: parsed.startDate,
            endDate: parsed.endDate,
            time: parsed.time,
            durationMinutes: parsed.durationMinutes,
            priority: 'media',
            reminderAtTime: true,
            reminder10MinBefore: true,
            evidenceRules: {
              requirePhoto: true,
              requireText: false,
              requireMinTime: false,
              minMinutes: 1,
            },
            recurrenceType: parsed.recurrenceType,
            weekdays:
              parsed.recurrenceType === 'weekly'
                ? [...parsed.weekdays].sort((a, b) => a - b)
                : [0, 1, 2, 3, 4, 5, 6],
            exdates: parsed.exdates.length > 0 ? parsed.exdates : undefined,
            icsUid: parsed.uid,
            createdAt: now,
            updatedAt: now,
          };

          const evt: HistoryEvent = {
            id: genId('evt'),
            occurrenceId: makeOccurrenceId(sId, parsed.startDate),
            seriesId: sId,
            taskTitle: created.title,
            type: 'created',
            timestamp: now,
            message: `Compromisso importado de agenda local (.ics) para ${formatDateBR(
              parsed.startDate
            )} às ${parsed.time}.`,
          };

          addedSeries.push(created);
          addedEvents.push(evt);
          importedTasks += 1;
        } else {
          const duplicateRem =
            (parsed.uid && existingRemUids.has(parsed.uid)) ||
            standaloneReminders.some(
              (r) =>
                r.title === parsed.summary &&
                r.dateKey === parsed.startDate &&
                r.time === parsed.time
            );
          if (duplicateRem) {
            skippedDuplicates += 1;
            continue;
          }
          if (parsed.uid) {
            existingRemUids.add(parsed.uid);
          }
          const rem: StandaloneReminder = {
            id: genId('rem'),
            title: parsed.summary,
            dateKey: parsed.startDate,
            time: parsed.time,
            enabled: true,
            icsUid: parsed.uid,
            createdAt: now,
          };
          await avittaDb.saveStandaloneReminder(rem);
          addedReminders.push(rem);
          importedReminders += 1;
        }
      }

      if (addedSeries.length > 0) {
        await avittaDb.commitSeriesMutationAtomic({
          saveSeries: addedSeries,
          events: addedEvents,
        });
        setSeries((prev) => [...prev, ...addedSeries]);
        setEvents((prev) =>
          [...addedEvents, ...prev].sort((a, b) => b.timestamp - a.timestamp)
        );
      }

      if (addedReminders.length > 0) {
        setStandaloneReminders((prev) =>
          [...prev, ...addedReminders].sort((a, b) =>
            `${a.dateKey}_${a.time}`.localeCompare(`${b.dateKey}_${b.time}`)
          )
        );
      }

      return { importedTasks, importedReminders, skippedDuplicates };
    },
    [series, standaloneReminders]
  );

  const clearAllData = useCallback(async () => {
    await avittaDb.clearAllLocalData();
    await clearAllNativeState();
    setSeries([]);
    setOccurrences([]);
    setStandaloneReminders([]);
    setEvents([]);
    setSettings({ ...DEFAULT_SETTINGS });
    setDismissedReminderKeys(new Set());
    loggedReminderKeysRef.current.clear();
    setOriginSnapshot(null);
    setCompletionFeedback(null);
    setOverlay(null);
    setActiveTab('hoje');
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
    selectedDate,
    setSelectedDate,
    series,
    occurrences,
    standaloneReminders,
    events,
    settings,
    activeTab,
    setActiveTab,
    overlay,
    setOverlay,
    originSnapshot,
    openExecution,
    closeExecution,
    completionFeedback,
    dismissCompletionFeedback,
    todayOccurrences,
    allPendingUpToNow,
    restrictionEval,
    nativeStatus,
    refreshNativeStatus,
    activeReminders,
    dismissReminder,
    refreshClock,
    saveUserProfile,
    completePermissionsWizard,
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
    createStandaloneReminder,
    toggleStandaloneReminder,
    deleteStandaloneReminder,
    importIcsItems,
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
