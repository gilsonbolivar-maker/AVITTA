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
  getElapsedMs,
  validateEvidenceForCompletion,
} from '../domain/evidenceRules';
import {
  addDaysToKey,
  createEmptyOccurrenceRecord,
  formatDateBR,
  getEndOfDayTimestamp,
  resolveAllPendingUpToNow,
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
  EvidenceRules,
  HistoryEvent,
  OccurrenceRecord,
  PriorityLevel,
  RecurrenceType,
  ResolvedOccurrence,
  RoutineSeries,
} from '../types/avitta';

export interface SeriesInput {
  title: string;
  description?: string;
  startDate: string;
  time: string;
  durationMinutes: number;
  priority: PriorityLevel;
  reminderAtTime: boolean;
  reminder10MinBefore: boolean;
  evidenceRules: EvidenceRules;
  recurrenceType: RecurrenceType;
  weekdays: number[];
}

export interface CompletionResult {
  ok: boolean;
  error?: string;
  missingReasons?: string[];
}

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
    scope: 'single' | 'future'
  ) => Promise<void>;
  startOrResumeTimer: (occ: ResolvedOccurrence) => Promise<void>;
  pauseTimer: (occ: ResolvedOccurrence) => Promise<void>;
  saveDraftEvidence: (
    occ: ResolvedOccurrence,
    draft: { photoBlob?: Blob; photoMimeType?: string; note?: string }
  ) => Promise<string | undefined>;
  removeDraftPhoto: (occ: ResolvedOccurrence) => Promise<void>;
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

function genId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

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

  // Recalculate time and pending state on interval, window focus, and visibilitychange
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

  // Faster 1s tick when execution or discipline overlay is open (or emergency exit is counting down)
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

  // Automatically log emergency exit expiration once when countdown finishes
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
      void avittaDb.saveOccurrence(updated);
      void avittaDb.addEvent(evt);
      setOccurrences((prev) => prev.map((x) => (x.id === rec.id ? updated : x)));
      setEvents((prev) => {
        if (prev.some((e) => e.id === evt.id)) return prev;
        return [evt, ...prev].sort((a, b) => b.timestamp - a.timestamp);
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

  // Trigger browser notification & history entry once per reminder alert key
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
        void avittaDb.addEvent(evt);
        setEvents((prev) =>
          prev.some((e) => e.id === evt.id)
            ? prev
            : [evt, ...prev].sort((a, b) => b.timestamp - a.timestamp)
        );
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

  const refreshClock = useCallback(() => {
    setNowMs(Date.now());
  }, []);

  const appendEvent = useCallback(async (evt: HistoryEvent) => {
    await avittaDb.addEvent(evt);
    setEvents((prev) => {
      if (prev.some((e) => e.id === evt.id)) return prev;
      return [evt, ...prev].sort((a, b) => b.timestamp - a.timestamp);
    });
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
        for (const s of exSeries) await avittaDb.saveSeries(s);
        for (const e of exEvents) await avittaDb.addEvent(e);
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
    for (const s of exSeries) await avittaDb.saveSeries(s);
    for (const e of exEvents) await avittaDb.addEvent(e);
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

  const createSeries = useCallback(
    async (input: SeriesInput): Promise<RoutineSeries> => {
      const now = Date.now();
      const newSeries: RoutineSeries = {
        id: genId('ser'),
        title: input.title.trim(),
        description: input.description?.trim() || undefined,
        startDate: input.startDate,
        time: input.time,
        durationMinutes: input.durationMinutes,
        priority: input.priority,
        reminderAtTime: input.reminderAtTime,
        reminder10MinBefore: input.reminder10MinBefore,
        evidenceRules: { ...input.evidenceRules },
        recurrenceType: input.recurrenceType,
        weekdays:
          input.recurrenceType === 'weekly'
            ? [...input.weekdays].sort((a, b) => a - b)
            : [0, 1, 2, 3, 4, 5, 6],
        createdAt: now,
        updatedAt: now,
      };

      await avittaDb.saveSeries(newSeries);
      setSeries((prev) => [...prev, newSeries]);

      const evt: HistoryEvent = {
        id: genId('evt'),
        occurrenceId: `occ_${newSeries.id}_${newSeries.startDate}`,
        seriesId: newSeries.id,
        taskTitle: newSeries.title,
        type: 'created',
        timestamp: now,
        message: `Compromisso criado para ${formatDateBR(newSeries.startDate)} às ${newSeries.time}.`,
      };
      await appendEvent(evt);
      return newSeries;
    },
    [appendEvent]
  );

  const updateSeriesWithScope = useCallback(
    async (
      seriesId: string,
      input: SeriesInput,
      scope: 'single' | 'future',
      pivotOccurrence?: ResolvedOccurrence
    ) => {
      const targetSeries = series.find((s) => s.id === seriesId);
      if (!targetSeries) return;
      const now = Date.now();

      if (scope === 'single' && pivotOccurrence) {
        const existing = occurrences.find((o) => o.id === pivotOccurrence.id);
        const base = existing ?? createEmptyOccurrenceRecord(pivotOccurrence);
        const dateChanged = base.scheduledDate !== input.startDate;
        const timeChanged = base.scheduledTime !== input.time;

        const updatedOcc: OccurrenceRecord = {
          ...base,
          titleOverride: input.title.trim(),
          descriptionOverride: input.description?.trim() || undefined,
          durationOverride: input.durationMinutes,
          priorityOverride: input.priority,
          reminderAtTimeOverride: input.reminderAtTime,
          reminder10MinBeforeOverride: input.reminder10MinBefore,
          evidenceRulesOverride: { ...input.evidenceRules },
          scheduledDate: input.startDate,
          scheduledTime: input.time,
          rescheduleCount:
            dateChanged || timeChanged ? base.rescheduleCount + 1 : base.rescheduleCount,
        };

        await avittaDb.saveOccurrence(updatedOcc);
        setOccurrences((prev) => {
          const exists = prev.some((x) => x.id === updatedOcc.id);
          return exists
            ? prev.map((x) => (x.id === updatedOcc.id ? updatedOcc : x))
            : [...prev, updatedOcc];
        });

        if (dateChanged || timeChanged) {
          await appendEvent({
            id: genId('evt'),
            occurrenceId: updatedOcc.id,
            seriesId,
            taskTitle: updatedOcc.titleOverride ?? targetSeries.title,
            type: 'rescheduled',
            timestamp: now,
            message: `Só esta ocorrência alterada de ${formatDateBR(base.scheduledDate)} às ${base.scheduledTime} para ${formatDateBR(input.startDate)} às ${input.time}.`,
            details: {
              originalDate: base.scheduledDate,
              originalTime: base.scheduledTime,
              newDate: input.startDate,
              newTime: input.time,
            },
          });
        }
        return;
      }

      // Scope: "Esta e as próximas" (or editing series directly)
      const pivotDate = pivotOccurrence?.originalDate ?? targetSeries.startDate;
      if (
        pivotOccurrence &&
        targetSeries.recurrenceType !== 'once' &&
        pivotDate > targetSeries.startDate
      ) {
        // Close old series the day before pivotDate so past stays intact
        const closedOld: RoutineSeries = {
          ...targetSeries,
          endDate: addDaysToKey(pivotDate, -1),
          updatedAt: now,
        };
        await avittaDb.saveSeries(closedOld);

        // Remove uncompleted non-rescheduled occurrence records from pivotDate onward
        const toDeleteIds = occurrences
          .filter(
            (o) =>
              o.seriesId === targetSeries.id &&
              o.originalDate >= pivotDate &&
              o.status !== 'completed' &&
              o.rescheduleCount === 0
          )
          .map((o) => o.id);
        for (const id of toDeleteIds) {
          await avittaDb.deleteOccurrence(id);
        }

        const newSeries: RoutineSeries = {
          id: genId('ser'),
          title: input.title.trim(),
          description: input.description?.trim() || undefined,
          startDate: input.startDate >= pivotDate ? input.startDate : pivotDate,
          time: input.time,
          durationMinutes: input.durationMinutes,
          priority: input.priority,
          reminderAtTime: input.reminderAtTime,
          reminder10MinBefore: input.reminder10MinBefore,
          evidenceRules: { ...input.evidenceRules },
          recurrenceType: input.recurrenceType,
          weekdays:
            input.recurrenceType === 'weekly'
              ? [...input.weekdays].sort((a, b) => a - b)
              : [0, 1, 2, 3, 4, 5, 6],
          createdAt: now,
          updatedAt: now,
          isExample: targetSeries.isExample,
        };
        await avittaDb.saveSeries(newSeries);

        setSeries((prev) => [
          ...prev.map((s) => (s.id === closedOld.id ? closedOld : s)),
          newSeries,
        ]);
        if (toDeleteIds.length > 0) {
          setOccurrences((prev) => prev.filter((o) => !toDeleteIds.includes(o.id)));
        }

        await appendEvent({
          id: genId('evt'),
          occurrenceId: `occ_${newSeries.id}_${newSeries.startDate}`,
          seriesId: newSeries.id,
          taskTitle: newSeries.title,
          type: 'rescheduled',
          timestamp: now,
          message: `Série atualizada a partir de ${formatDateBR(newSeries.startDate)} às ${newSeries.time} (passado preservado).`,
          details: {
            originalDate: pivotOccurrence.scheduledDate,
            originalTime: pivotOccurrence.scheduledTime,
            newDate: newSeries.startDate,
            newTime: newSeries.time,
          },
        });
      } else {
        const updatedSeries: RoutineSeries = {
          ...targetSeries,
          title: input.title.trim(),
          description: input.description?.trim() || undefined,
          startDate: input.startDate,
          time: input.time,
          durationMinutes: input.durationMinutes,
          priority: input.priority,
          reminderAtTime: input.reminderAtTime,
          reminder10MinBefore: input.reminder10MinBefore,
          evidenceRules: { ...input.evidenceRules },
          recurrenceType: input.recurrenceType,
          weekdays:
            input.recurrenceType === 'weekly'
              ? [...input.weekdays].sort((a, b) => a - b)
              : [0, 1, 2, 3, 4, 5, 6],
          updatedAt: now,
        };
        await avittaDb.saveSeries(updatedSeries);
        setSeries((prev) =>
          prev.map((s) => (s.id === updatedSeries.id ? updatedSeries : s))
        );
      }
    },
    [series, occurrences, appendEvent]
  );

  const deleteWithScope = useCallback(
    async (
      seriesId: string,
      scope: 'single' | 'future' | 'all',
      pivotOccurrence?: ResolvedOccurrence
    ) => {
      const targetSeries = series.find((s) => s.id === seriesId);
      if (!targetSeries) return;

      if (scope === 'single' && pivotOccurrence) {
        const existing = occurrences.find((o) => o.id === pivotOccurrence.id);
        const rec: OccurrenceRecord = {
          ...(existing ?? createEmptyOccurrenceRecord(pivotOccurrence)),
          deleted: true,
        };
        await avittaDb.saveOccurrence(rec);
        setOccurrences((prev) => {
          const exists = prev.some((x) => x.id === rec.id);
          return exists
            ? prev.map((x) => (x.id === rec.id ? rec : x))
            : [...prev, rec];
        });
        return;
      }

      if (
        scope === 'future' &&
        pivotOccurrence &&
        pivotOccurrence.originalDate > targetSeries.startDate
      ) {
        const closed: RoutineSeries = {
          ...targetSeries,
          endDate: addDaysToKey(pivotOccurrence.originalDate, -1),
          updatedAt: Date.now(),
        };
        await avittaDb.saveSeries(closed);
        setSeries((prev) => prev.map((s) => (s.id === closed.id ? closed : s)));
        return;
      }

      // Delete entire series
      await avittaDb.deleteSeries(seriesId);
      const relatedOccs = occurrences.filter((o) => o.seriesId === seriesId);
      for (const o of relatedOccs) {
        if (o.evidence?.photoId) await avittaDb.deletePhoto(o.evidence.photoId);
        if (o.evidenceDraft?.photoId)
          await avittaDb.deletePhoto(o.evidenceDraft.photoId);
        await avittaDb.deleteOccurrence(o.id);
      }
      setSeries((prev) => prev.filter((s) => s.id !== seriesId));
      setOccurrences((prev) => prev.filter((o) => o.seriesId !== seriesId));
    },
    [series, occurrences]
  );

  const rescheduleOccurrence = useCallback(
    async (
      occ: ResolvedOccurrence,
      newDate: string,
      newTime: string,
      reason: string,
      scope: 'single' | 'future'
    ) => {
      const now = Date.now();
      const targetSeries = series.find((s) => s.id === occ.seriesId);
      if (!targetSeries) return;

      if (scope === 'single' || occ.recurrenceType === 'once') {
        const existing = occurrences.find((o) => o.id === occ.id);
        const base = existing ?? createEmptyOccurrenceRecord(occ);
        const updated: OccurrenceRecord = {
          ...base,
          scheduledDate: newDate,
          scheduledTime: newTime,
          rescheduleCount: base.rescheduleCount + 1,
          rescheduleReason: reason.trim() || base.rescheduleReason,
        };
        await avittaDb.saveOccurrence(updated);
        setOccurrences((prev) => {
          const exists = prev.some((x) => x.id === updated.id);
          return exists
            ? prev.map((x) => (x.id === updated.id ? updated : x))
            : [...prev, updated];
        });

        await appendEvent({
          id: genId('evt'),
          occurrenceId: updated.id,
          seriesId: occ.seriesId,
          taskTitle: occ.title,
          type: 'rescheduled',
          timestamp: now,
          message: `Reagendada (só esta ocorrência) de ${formatDateBR(occ.scheduledDate)} às ${occ.scheduledTime} para ${formatDateBR(newDate)} às ${newTime}.${
            reason.trim() ? ` Motivo: ${reason.trim()}` : ''
          }`,
          details: {
            originalDate: occ.scheduledDate,
            originalTime: occ.scheduledTime,
            newDate,
            newTime,
            reason: reason.trim() || undefined,
          },
          isExample: occ.isExample,
        });
        return;
      }

      // Scope: "Esta e as próximas" on recurring series
      if (occ.originalDate > targetSeries.startDate) {
        const closedOld: RoutineSeries = {
          ...targetSeries,
          endDate: addDaysToKey(occ.originalDate, -1),
          updatedAt: now,
        };
        await avittaDb.saveSeries(closedOld);

        const newSeries: RoutineSeries = {
          ...targetSeries,
          id: genId('ser'),
          startDate: newDate,
          endDate: undefined,
          time: newTime,
          createdAt: now,
          updatedAt: now,
        };
        await avittaDb.saveSeries(newSeries);

        setSeries((prev) => [
          ...prev.map((s) => (s.id === closedOld.id ? closedOld : s)),
          newSeries,
        ]);

        await appendEvent({
          id: genId('evt'),
          occurrenceId: `occ_${newSeries.id}_${newDate}`,
          seriesId: newSeries.id,
          taskTitle: occ.title,
          type: 'rescheduled',
          timestamp: now,
          message: `Esta e as próximas reagendadas de ${formatDateBR(occ.scheduledDate)} às ${occ.scheduledTime} para ${formatDateBR(newDate)} às ${newTime}.${
            reason.trim() ? ` Motivo: ${reason.trim()}` : ''
          }`,
          details: {
            originalDate: occ.scheduledDate,
            originalTime: occ.scheduledTime,
            newDate,
            newTime,
            reason: reason.trim() || undefined,
          },
          isExample: occ.isExample,
        });
      } else {
        const updatedSeries: RoutineSeries = {
          ...targetSeries,
          startDate: newDate,
          time: newTime,
          updatedAt: now,
        };
        await avittaDb.saveSeries(updatedSeries);
        setSeries((prev) =>
          prev.map((s) => (s.id === updatedSeries.id ? updatedSeries : s))
        );

        await appendEvent({
          id: genId('evt'),
          occurrenceId: occ.id,
          seriesId: occ.seriesId,
          taskTitle: occ.title,
          type: 'rescheduled',
          timestamp: now,
          message: `Série reagendada de ${formatDateBR(occ.scheduledDate)} às ${occ.scheduledTime} para ${formatDateBR(newDate)} às ${newTime}.${
            reason.trim() ? ` Motivo: ${reason.trim()}` : ''
          }`,
          details: {
            originalDate: occ.scheduledDate,
            originalTime: occ.scheduledTime,
            newDate,
            newTime,
            reason: reason.trim() || undefined,
          },
          isExample: occ.isExample,
        });
      }
    },
    [series, occurrences, appendEvent]
  );

  const startOrResumeTimer = useCallback(
    async (occ: ResolvedOccurrence) => {
      if (occ.status === 'completed') return;
      const now = Date.now();
      const existing = occurrences.find((o) => o.id === occ.id);
      const base = existing ?? createEmptyOccurrenceRecord(occ);

      if (base.timerState.runningSince !== null) return;

      const wasStartedBefore = base.timerState.accumulatedMs > 0 || base.status === 'in_progress';
      const updated: OccurrenceRecord = {
        ...base,
        status: 'in_progress',
        timerState: {
          accumulatedMs: base.timerState.accumulatedMs,
          runningSince: now,
        },
      };

      await avittaDb.saveOccurrence(updated);
      setOccurrences((prev) => {
        const exists = prev.some((x) => x.id === updated.id);
        return exists
          ? prev.map((x) => (x.id === updated.id ? updated : x))
          : [...prev, updated];
      });
      setNowMs(now);

      await appendEvent({
        id: genId('evt'),
        occurrenceId: updated.id,
        seriesId: occ.seriesId,
        taskTitle: occ.title,
        type: 'started',
        timestamp: now,
        message: wasStartedBefore ? 'Cronômetro retomado.' : 'Atividade iniciada.',
        isExample: occ.isExample,
      });
    },
    [occurrences, appendEvent]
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

      await avittaDb.saveOccurrence(updated);
      setOccurrences((prev) => {
        const exists = prev.some((x) => x.id === updated.id);
        return exists
          ? prev.map((x) => (x.id === updated.id ? updated : x))
          : [...prev, updated];
      });
      setNowMs(now);

      await appendEvent({
        id: genId('evt'),
        occurrenceId: updated.id,
        seriesId: occ.seriesId,
        taskTitle: occ.title,
        type: 'paused',
        timestamp: now,
        message: 'Cronômetro pausado.',
        details: { elapsedMs: elapsed },
        isExample: occ.isExample,
      });
    },
    [occurrences, appendEvent]
  );

  const saveDraftEvidence = useCallback(
    async (
      occ: ResolvedOccurrence,
      draft: { photoBlob?: Blob; photoMimeType?: string; note?: string }
    ): Promise<string | undefined> => {
      const existing = occurrences.find((o) => o.id === occ.id);
      const base = existing ?? createEmptyOccurrenceRecord(occ);
      let photoId = base.evidenceDraft?.photoId;

      if (draft.photoBlob) {
        const newPhotoId = genId(`photo_${occ.id}`);
        await avittaDb.savePhoto({
          id: newPhotoId,
          occurrenceId: occ.id,
          blob: draft.photoBlob,
          mimeType: draft.photoMimeType ?? 'image/jpeg',
          sizeBytes: draft.photoBlob.size,
          createdAt: Date.now(),
        });
        if (photoId && photoId !== newPhotoId) {
          await avittaDb.deletePhoto(photoId);
        }
        photoId = newPhotoId;
      }

      const updated: OccurrenceRecord = {
        ...base,
        evidenceDraft: {
          photoId,
          note: draft.note !== undefined ? draft.note : base.evidenceDraft?.note,
        },
      };

      await avittaDb.saveOccurrence(updated);
      setOccurrences((prev) => {
        const exists = prev.some((x) => x.id === updated.id);
        return exists
          ? prev.map((x) => (x.id === updated.id ? updated : x))
          : [...prev, updated];
      });

      return photoId;
    },
    [occurrences]
  );

  const removeDraftPhoto = useCallback(
    async (occ: ResolvedOccurrence) => {
      const existing = occurrences.find((o) => o.id === occ.id);
      const base = existing ?? createEmptyOccurrenceRecord(occ);
      const oldPhotoId = base.evidenceDraft?.photoId;

      if (oldPhotoId) {
        await avittaDb.deletePhoto(oldPhotoId);
      }

      const updated: OccurrenceRecord = {
        ...base,
        evidenceDraft: {
          ...base.evidenceDraft,
          photoId: undefined,
        },
      };

      await avittaDb.saveOccurrence(updated);
      setOccurrences((prev) => {
        const exists = prev.some((x) => x.id === updated.id);
        return exists
          ? prev.map((x) => (x.id === updated.id ? updated : x))
          : [...prev, updated];
      });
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
        const existing = occurrences.find((o) => o.id === occ.id);
        if (existing?.status === 'completed' || occ.status === 'completed') {
          return { ok: false, error: 'Esta tarefa já está concluída.' };
        }

        const base = existing ?? createEmptyOccurrenceRecord(occ);
        const now = Date.now();
        const elapsedMs = getElapsedMs(base.timerState, now);
        const noteText = payload?.note ?? base.evidenceDraft?.note ?? '';
        let photoId = base.evidenceDraft?.photoId;
        let photoMimeType = payload?.photoMimeType ?? 'image/jpeg';
        let photoSizeBytes: number | undefined;

        if (payload?.photoBlob) {
          const newPhotoId = genId(`photo_${occ.id}`);
          await avittaDb.savePhoto({
            id: newPhotoId,
            occurrenceId: occ.id,
            blob: payload.photoBlob,
            mimeType: photoMimeType,
            sizeBytes: payload.photoBlob.size,
            createdAt: now,
          });
          if (photoId && photoId !== newPhotoId) {
            await avittaDb.deletePhoto(photoId);
          }
          photoId = newPhotoId;
          photoSizeBytes = payload.photoBlob.size;
        } else if (photoId) {
          const storedPhoto = await avittaDb.getPhoto(photoId);
          if (storedPhoto) {
            photoMimeType = storedPhoto.mimeType;
            photoSizeBytes = storedPhoto.sizeBytes;
          } else {
            photoId = undefined;
          }
        }

        const validation = validateEvidenceForCompletion(occ.evidenceRules, {
          hasPhoto: Boolean(photoId),
          noteText,
          elapsedMs,
        });

        if (!validation.valid) {
          return {
            ok: false,
            missingReasons: validation.missingReasons,
          };
        }

        const endOfScheduledDay = getEndOfDayTimestamp(occ.scheduledDate);
        const isLate = now > endOfScheduledDay;

        const completedRecord: OccurrenceRecord = {
          ...base,
          status: 'completed',
          completedAt: now,
          isLate,
          timerState: {
            accumulatedMs: elapsedMs,
            runningSince: null,
          },
          emergencyExitUntil: undefined,
          evidenceDraft: {
            photoId,
            note: noteText.trim() || undefined,
          },
          evidence: {
            photoId,
            photoMimeType: photoId ? photoMimeType : undefined,
            photoSizeBytes,
            note: noteText.trim() || undefined,
            elapsedMs,
            savedAt: now,
          },
        };

        // Save evidence & completion record first
        await avittaDb.saveOccurrence(completedRecord);
        setOccurrences((prev) => {
          const exists = prev.some((x) => x.id === completedRecord.id);
          return exists
            ? prev.map((x) => (x.id === completedRecord.id ? completedRecord : x))
            : [...prev, completedRecord];
        });

        await appendEvent({
          id: `evt_evidence_${occ.id}`,
          occurrenceId: occ.id,
          seriesId: occ.seriesId,
          taskTitle: occ.title,
          type: 'evidence_saved',
          timestamp: now,
          message: `Evidência salva localmente${photoId ? ' com foto' : ''}${
            noteText.trim() ? ' e observação' : ''
          }.`,
          isExample: occ.isExample,
        });

        await appendEvent({
          id: `evt_completed_${occ.id}`,
          occurrenceId: occ.id,
          seriesId: occ.seriesId,
          taskTitle: occ.title,
          type: 'completed',
          timestamp: now + 1,
          message: isLate
            ? `Concluída com atraso (tardia — prevista para ${formatDateBR(occ.scheduledDate)}).`
            : 'Concluída no dia previsto.',
          details: {
            isLate,
            elapsedMs,
          },
          isExample: occ.isExample,
        });

        setNowMs(now);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Não foi possível salvar a conclusão localmente.',
        };
      } finally {
        completingIdsRef.current.delete(occ.id);
      }
    },
    [occurrences, appendEvent]
  );

  const activateEmergencyExit = useCallback(
    async (
      occ: ResolvedOccurrence,
      reason?: string
    ): Promise<{ ok: boolean; error?: string }> => {
      const existing = occurrences.find((o) => o.id === occ.id);
      const base = existing ?? createEmptyOccurrenceRecord(occ);

      if (base.emergencyExitUsed) {
        return {
          ok: false,
          error:
            'A saída de emergência já foi utilizada para esta ocorrência (limite de 1 vez).',
        };
      }

      const now = Date.now();
      const until =
        now + DISCIPLINE_CONFIG.EMERGENCY_EXIT_DURATION_MINUTES * 60_000;

      const updated: OccurrenceRecord = {
        ...base,
        emergencyExitUsed: true,
        emergencyExitUntil: until,
        emergencyExitReason: reason?.trim() || undefined,
        emergencyExitExpiredLogged: false,
      };

      await avittaDb.saveOccurrence(updated);
      setOccurrences((prev) => {
        const exists = prev.some((x) => x.id === updated.id);
        return exists
          ? prev.map((x) => (x.id === updated.id ? updated : x))
          : [...prev, updated];
      });
      setNowMs(now);

      await appendEvent({
        id: genId('evt'),
        occurrenceId: occ.id,
        seriesId: occ.seriesId,
        taskTitle: occ.title,
        type: 'emergency_exit_started',
        timestamp: now,
        message: `Saída de emergência de ${DISCIPLINE_CONFIG.EMERGENCY_EXIT_DURATION_MINUTES} min ativada.${
          reason?.trim() ? ` Motivo: ${reason.trim()}` : ''
        }`,
        details: {
          reason: reason?.trim() || undefined,
        },
        isExample: occ.isExample,
      });

      return { ok: true };
    },
    [occurrences, appendEvent]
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
    (id: string): ResolvedOccurrence | undefined => {
      const fromToday = todayOccurrences.find((o) => o.id === id);
      if (fromToday) return fromToday;
      const fromPending = allPendingUpToNow.find((o) => o.id === id);
      if (fromPending) return fromPending;

      const start = addDaysToKey(todayKey, -30);
      const end = addDaysToKey(todayKey, 30);
      const range = resolveOccurrencesInRange(
        series,
        occurrences,
        start,
        end,
        nowMs
      );
      return range.find((o) => o.id === id);
    },
    [todayOccurrences, allPendingUpToNow, todayKey, series, occurrences, nowMs]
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
    removeDraftPhoto,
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
