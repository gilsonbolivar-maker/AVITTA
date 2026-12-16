import type {
  OccurrenceRecord,
  RecurrenceType,
  ResolvedOccurrence,
  RoutineSeries,
} from '../types/avitta';

export const WEEKDAY_NAMES_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'] as const;
export const WEEKDAY_NAMES_FULL = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
] as const;

export const MONTH_NAMES_FULL = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseLocalDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

export function addDaysToKey(key: string, days: number): string {
  const dt = parseLocalDateKey(key);
  dt.setDate(dt.getDate() + days);
  return toLocalDateKey(dt);
}

export function getScheduledTimestamp(dateKey: string, timeStr: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0).getTime();
}

export function getEndOfDayTimestamp(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 23, 59, 59, 999).getTime();
}

export function formatDateBR(dateKey: string): string {
  const [y, m, d] = dateKey.split('-');
  return `${d}/${m}/${y}`;
}

export function formatDateShortBR(dateKey: string): string {
  const [, m, d] = dateKey.split('-');
  return `${d}/${m}`;
}

export function formatDateLongBR(date: Date): string {
  const weekday = WEEKDAY_NAMES_FULL[date.getDay()];
  const day = date.getDate();
  const month = MONTH_NAMES_FULL[date.getMonth()];
  const year = date.getFullYear();
  return `${weekday}, ${day} de ${month} de ${year}`;
}

export function formatTimeTimestampBR(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${toLocalDateKey(d).split('-').reverse().join('/')} às ${hh}:${mm}`;
}

export function addMinutesToSchedule(
  dateKey: string,
  timeStr: string,
  minutesToAdd: number
): { dateKey: string; timeStr: string } {
  const ts = getScheduledTimestamp(dateKey, timeStr) + minutesToAdd * 60_000;
  const d = new Date(ts);
  return {
    dateKey: toLocalDateKey(d),
    timeStr: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
  };
}

export function makeOccurrenceId(seriesId: string, originalDate: string): string {
  return `occ_${seriesId}_${originalDate}`;
}

export function parseOccurrenceId(
  occId: string
): { seriesId: string; originalDate: string } | null {
  const match = /^occ_(.+)_(\d{4}-\d{2}-\d{2})$/.exec(occId);
  if (!match) return null;
  return { seriesId: match[1], originalDate: match[2] };
}

export function seriesMatchesDate(series: RoutineSeries, dateKey: string): boolean {
  if (dateKey < series.startDate) return false;
  if (series.endDate && dateKey > series.endDate) return false;

  if (series.recurrenceType === 'once') {
    return dateKey === series.startDate;
  }
  if (series.recurrenceType === 'daily') {
    return true;
  }
  const day = parseLocalDateKey(dateKey).getDay();
  return series.weekdays.includes(day);
}

export function getNextMatchingDates(
  startDateKey: string,
  recurrenceType: RecurrenceType,
  weekdays: number[],
  count = 4
): string[] {
  if (recurrenceType === 'once') {
    return [startDateKey];
  }
  if (recurrenceType === 'weekly' && weekdays.length === 0) {
    return [];
  }

  const dates: string[] = [];
  let cursor = startDateKey;
  let safety = 0;
  while (dates.length < count && safety < 60) {
    safety++;
    if (recurrenceType === 'daily') {
      dates.push(cursor);
    } else {
      const wd = parseLocalDateKey(cursor).getDay();
      if (weekdays.includes(wd)) {
        dates.push(cursor);
      }
    }
    cursor = addDaysToKey(cursor, 1);
  }
  return dates;
}

export function isRecordVisibleAfterSeriesEnd(
  series: RoutineSeries,
  rec: OccurrenceRecord
): boolean {
  if (rec.status === 'completed') return true;
  if (rec.originalDate < series.startDate) return false;
  if (series.endDate && rec.originalDate > series.endDate) return false;
  return true;
}

export function buildResolvedOccurrence(
  series: RoutineSeries,
  originalDate: string,
  record: OccurrenceRecord | undefined,
  nowMs: number
): ResolvedOccurrence {
  const scheduledDate = record?.scheduledDate ?? originalDate;
  const scheduledTime = record?.scheduledTime ?? series.time;
  const durationMinutes = record?.durationOverride ?? series.durationMinutes;
  const status = record?.status ?? 'pending';
  const scheduledTs = getScheduledTimestamp(scheduledDate, scheduledTime);
  const endOfScheduledDay = getEndOfDayTimestamp(scheduledDate);
  const todayKey = toLocalDateKey(new Date(nowMs));

  const isDueNow = status !== 'completed' && nowMs >= scheduledTs;
  const isOverdue =
    status !== 'completed' &&
    (scheduledDate < todayKey || nowMs > scheduledTs + durationMinutes * 60_000);

  const isLate =
    record?.isLate ??
    (status === 'completed' && record?.completedAt
      ? record.completedAt > endOfScheduledDay
      : scheduledDate < todayKey);

  const hasActiveEmergencyExit = Boolean(
    record?.emergencyExitUsed &&
      record?.emergencyExitUntil &&
      nowMs < record.emergencyExitUntil &&
      status !== 'completed'
  );

  return {
    id: record?.id ?? makeOccurrenceId(series.id, originalDate),
    seriesId: series.id,
    title: record?.titleOverride ?? series.title,
    description: record?.descriptionOverride ?? series.description,
    originalDate,
    originalTime: record?.originalTime ?? series.time,
    scheduledDate,
    scheduledTime,
    durationMinutes,
    priority: record?.priorityOverride ?? series.priority,
    reminderAtTime: record?.reminderAtTimeOverride ?? series.reminderAtTime,
    reminder10MinBefore: record?.reminder10MinBeforeOverride ?? series.reminder10MinBefore,
    evidenceRules: record?.evidenceRulesOverride ?? series.evidenceRules,
    recurrenceType: series.recurrenceType,
    weekdays: series.weekdays,
    status,
    completedAt: record?.completedAt,
    isLate,
    isOverdue,
    isDueNow,
    isRescheduled: Boolean(
      record &&
        (record.scheduledDate !== originalDate ||
          record.scheduledTime !== record.originalTime ||
          record.rescheduleCount > 0)
    ),
    rescheduleCount: record?.rescheduleCount ?? 0,
    rescheduleReason: record?.rescheduleReason,
    timerState: record?.timerState ?? { accumulatedMs: 0, runningSince: null },
    evidenceDraft: record?.evidenceDraft,
    evidence: record?.evidence,
    emergencyExitUsed: record?.emergencyExitUsed ?? false,
    emergencyExitUntil: record?.emergencyExitUntil,
    emergencyExitReason: record?.emergencyExitReason,
    emergencyExitExpiredLogged: record?.emergencyExitExpiredLogged,
    hasActiveEmergencyExit,
    isExample: record?.isExample ?? series.isExample,
    recordExists: Boolean(record),
  };
}

/**
 * Resolve all active (non-deleted) occurrences whose scheduledDate falls within [fromKey, toKey]
 * without ever duplicating moved occurrences or resurrecting closed series tails.
 */
export function resolveOccurrencesInRange(
  seriesList: RoutineSeries[],
  occurrenceRecords: OccurrenceRecord[],
  fromKey: string,
  toKey: string,
  nowMs = Date.now()
): ResolvedOccurrence[] {
  const seriesMap = new Map(seriesList.map((s) => [s.id, s]));
  const recordMap = new Map(occurrenceRecords.map((r) => [r.id, r]));
  const resultMap = new Map<string, ResolvedOccurrence>();

  // 1. Expand series dates inside [fromKey, toKey]
  for (const series of seriesList) {
    if (series.recurrenceType === 'once') {
      if (series.startDate >= fromKey && series.startDate <= toKey && (!series.endDate || series.startDate <= series.endDate)) {
        const occId = makeOccurrenceId(series.id, series.startDate);
        const rec = recordMap.get(occId);
        if (!rec?.deleted) {
          const resolved = buildResolvedOccurrence(series, series.startDate, rec, nowMs);
          if (resolved.scheduledDate >= fromKey && resolved.scheduledDate <= toKey) {
            resultMap.set(occId, resolved);
          }
        }
      }
      continue;
    }

    const effectiveStart = series.startDate > fromKey ? series.startDate : fromKey;
    const effectiveEnd =
      series.endDate && series.endDate < toKey ? series.endDate : toKey;

    if (effectiveStart > effectiveEnd) continue;

    let cursor = effectiveStart;
    let safety = 0;
    while (cursor <= effectiveEnd && safety < 400) {
      safety++;
      if (seriesMatchesDate(series, cursor)) {
        const occId = makeOccurrenceId(series.id, cursor);
        const rec = recordMap.get(occId);
        if (!rec?.deleted) {
          const resolved = buildResolvedOccurrence(series, cursor, rec, nowMs);
          if (resolved.scheduledDate >= fromKey && resolved.scheduledDate <= toKey) {
            resultMap.set(occId, resolved);
          }
        }
      }
      cursor = addDaysToKey(cursor, 1);
    }
  }

  // 2. Also include valid persisted occurrence records whose scheduledDate falls in [fromKey, toKey]
  for (const rec of occurrenceRecords) {
    if (rec.deleted) continue;
    if (rec.scheduledDate < fromKey || rec.scheduledDate > toKey) continue;
    if (resultMap.has(rec.id)) continue;

    const series = seriesMap.get(rec.seriesId);
    if (!series) continue;
    if (!isRecordVisibleAfterSeriesEnd(series, rec)) continue;

    const resolved = buildResolvedOccurrence(series, rec.originalDate, rec, nowMs);
    resultMap.set(rec.id, resolved);
  }

  return Array.from(resultMap.values()).sort((a, b) => {
    if (a.scheduledDate !== b.scheduledDate) {
      return a.scheduledDate.localeCompare(b.scheduledDate);
    }
    return a.scheduledTime.localeCompare(b.scheduledTime);
  });
}

const RECURRING_PENDING_LOOKBACK_DAYS = 90;

/**
 * Returns all pending/in-progress occurrences up to today without expanding infinite recurring series:
 * - All single ('once') tasks regardless of age (46 days, >1 year, etc.)
 * - All persisted non-completed records scheduled up to today regardless of age
 * - Unpersisted recurring slots within a bounded lookback window (90 days) up to today
 */
export function resolveAllPendingUpToNow(
  seriesList: RoutineSeries[],
  occurrenceRecords: OccurrenceRecord[],
  nowMs = Date.now()
): ResolvedOccurrence[] {
  const todayKey = toLocalDateKey(new Date(nowMs));
  const recurringLookback = addDaysToKey(todayKey, -RECURRING_PENDING_LOOKBACK_DAYS);

  const seriesMap = new Map(seriesList.map((s) => [s.id, s]));
  const recordMap = new Map(occurrenceRecords.map((r) => [r.id, r]));
  const resultMap = new Map<string, ResolvedOccurrence>();

  // 1. All 'once' series directly (O(1) per series, works for any age)
  for (const series of seriesList) {
    if (series.recurrenceType === 'once') {
      if (series.endDate && series.startDate > series.endDate) continue;
      const occId = makeOccurrenceId(series.id, series.startDate);
      const rec = recordMap.get(occId);
      if (rec?.deleted) continue;
      const resolved = buildResolvedOccurrence(series, series.startDate, rec, nowMs);
      if (resolved.status !== 'completed' && resolved.scheduledDate <= todayKey) {
        resultMap.set(resolved.id, resolved);
      }
      continue;
    }

    // 2. Bounded lookback for recurring series slots
    const effectiveStart =
      series.startDate > recurringLookback ? series.startDate : recurringLookback;
    const effectiveEnd =
      series.endDate && series.endDate < todayKey ? series.endDate : todayKey;
    if (effectiveStart > effectiveEnd) continue;

    let cursor = effectiveStart;
    let safety = 0;
    while (cursor <= effectiveEnd && safety <= RECURRING_PENDING_LOOKBACK_DAYS + 2) {
      safety++;
      if (seriesMatchesDate(series, cursor)) {
        const occId = makeOccurrenceId(series.id, cursor);
        const rec = recordMap.get(occId);
        if (!rec?.deleted) {
          const resolved = buildResolvedOccurrence(series, cursor, rec, nowMs);
          if (resolved.status !== 'completed' && resolved.scheduledDate <= todayKey) {
            resultMap.set(resolved.id, resolved);
          }
        }
      }
      cursor = addDaysToKey(cursor, 1);
    }
  }

  // 3. Any persisted pending/in-progress occurrence record of any age scheduled up to today
  for (const rec of occurrenceRecords) {
    if (rec.deleted || rec.status === 'completed') continue;
    if (rec.scheduledDate > todayKey) continue;
    if (resultMap.has(rec.id)) continue;

    const series = seriesMap.get(rec.seriesId);
    if (!series) continue;
    if (!isRecordVisibleAfterSeriesEnd(series, rec)) continue;

    const resolved = buildResolvedOccurrence(series, rec.originalDate, rec, nowMs);
    resultMap.set(resolved.id, resolved);
  }

  return Array.from(resultMap.values()).sort((a, b) => {
    if (a.scheduledDate !== b.scheduledDate) {
      return a.scheduledDate.localeCompare(b.scheduledDate);
    }
    return a.scheduledTime.localeCompare(b.scheduledTime);
  });
}

/**
 * Direct O(N) lookup by stable occurrence ID independent of pagination or lookback range.
 */
export function resolveOccurrenceById(
  seriesList: RoutineSeries[],
  occurrenceRecords: OccurrenceRecord[],
  id: string,
  nowMs = Date.now()
): ResolvedOccurrence | undefined {
  const seriesMap = new Map(seriesList.map((s) => [s.id, s]));
  const rec = occurrenceRecords.find((r) => r.id === id);
  if (rec) {
    if (rec.deleted) return undefined;
    const series = seriesMap.get(rec.seriesId);
    if (!series) return undefined;
    if (!isRecordVisibleAfterSeriesEnd(series, rec)) return undefined;
    return buildResolvedOccurrence(series, rec.originalDate, rec, nowMs);
  }

  const parsed = parseOccurrenceId(id);
  if (!parsed) return undefined;
  const series = seriesMap.get(parsed.seriesId);
  if (!series) return undefined;
  if (!seriesMatchesDate(series, parsed.originalDate)) return undefined;

  return buildResolvedOccurrence(series, parsed.originalDate, undefined, nowMs);
}

/**
 * Resolves occurrences for History view:
 * - For bounded periods ('hoje', '7d', '30d'): uses exact range [fromKey, toKey]
 * - For 'tudo': includes all 'once' series of any age, all persisted records of any age,
 *   and recurring series within a bounded 180-day window without expanding infinite series.
 */
export function resolveHistoryOccurrences(
  seriesList: RoutineSeries[],
  occurrenceRecords: OccurrenceRecord[],
  fromKey: string,
  toKey: string,
  includeAllSingleAndPersisted: boolean,
  nowMs = Date.now()
): ResolvedOccurrence[] {
  if (!includeAllSingleAndPersisted) {
    return resolveOccurrencesInRange(seriesList, occurrenceRecords, fromKey, toKey, nowMs);
  }

  const base = resolveOccurrencesInRange(seriesList, occurrenceRecords, fromKey, toKey, nowMs);
  const resultMap = new Map(base.map((o) => [o.id, o]));
  const seriesMap = new Map(seriesList.map((s) => [s.id, s]));
  const recordMap = new Map(occurrenceRecords.map((r) => [r.id, r]));

  for (const series of seriesList) {
    if (series.recurrenceType !== 'once') continue;
    if (series.endDate && series.startDate > series.endDate) continue;
    const occId = makeOccurrenceId(series.id, series.startDate);
    if (resultMap.has(occId)) continue;
    const rec = recordMap.get(occId);
    if (rec?.deleted) continue;
    const resolved = buildResolvedOccurrence(series, series.startDate, rec, nowMs);
    if (resolved.scheduledDate <= toKey) {
      resultMap.set(occId, resolved);
    }
  }

  for (const rec of occurrenceRecords) {
    if (rec.deleted || resultMap.has(rec.id)) continue;
    if (rec.scheduledDate > toKey) continue;
    const series = seriesMap.get(rec.seriesId);
    if (!series) continue;
    if (!isRecordVisibleAfterSeriesEnd(series, rec)) continue;
    resultMap.set(rec.id, buildResolvedOccurrence(series, rec.originalDate, rec, nowMs));
  }

  return Array.from(resultMap.values()).sort((a, b) => {
    if (a.scheduledDate !== b.scheduledDate) {
      return b.scheduledDate.localeCompare(a.scheduledDate);
    }
    return b.scheduledTime.localeCompare(a.scheduledTime);
  });
}

export interface PeriodStats {
  days: number;
  totalOccurrences: number;
  completedTotal: number;
  completedOnTime: number;
  completedLate: number;
  pendingNotCompleted: number;
  rescheduledOccurrences: number;
  totalReschedules: number;
  completionRatePercent: number;
  dailyBreakdown: Array<{
    dateKey: string;
    label: string;
    completedOnTime: number;
    completedLate: number;
    pending: number;
    rescheduled: number;
  }>;
}

export function computePerformanceStats(
  seriesList: RoutineSeries[],
  occurrenceRecords: OccurrenceRecord[],
  days: 7 | 30,
  nowMs = Date.now()
): PeriodStats {
  const todayKey = toLocalDateKey(new Date(nowMs));
  const startKey = addDaysToKey(todayKey, -(days - 1));
  const occurrences = resolveOccurrencesInRange(
    seriesList,
    occurrenceRecords,
    startKey,
    todayKey,
    nowMs
  );

  const totalOccurrences = occurrences.length;
  let completedOnTime = 0;
  let completedLate = 0;
  let pendingNotCompleted = 0;
  let rescheduledOccurrences = 0;
  let totalReschedules = 0;

  const byDate = new Map<
    string,
    { completedOnTime: number; completedLate: number; pending: number; rescheduled: number }
  >();
  for (let i = 0; i < days; i++) {
    const dk = addDaysToKey(startKey, i);
    byDate.set(dk, { completedOnTime: 0, completedLate: 0, pending: 0, rescheduled: 0 });
  }

  for (const occ of occurrences) {
    const bucket = byDate.get(occ.scheduledDate);
    if (occ.rescheduleCount > 0) {
      rescheduledOccurrences++;
      totalReschedules += occ.rescheduleCount;
      if (bucket) bucket.rescheduled++;
    }

    if (occ.status === 'completed') {
      if (occ.isLate) {
        completedLate++;
        if (bucket) bucket.completedLate++;
      } else {
        completedOnTime++;
        if (bucket) bucket.completedOnTime++;
      }
    } else {
      pendingNotCompleted++;
      if (bucket) bucket.pending++;
    }
  }

  const completedTotal = completedOnTime + completedLate;
  const completionRatePercent =
    totalOccurrences > 0 ? Math.round((completedTotal / totalOccurrences) * 100) : 0;

  const dailyBreakdown = Array.from(byDate.entries()).map(([dateKey, counts]) => {
    const dt = parseLocalDateKey(dateKey);
    const label =
      days === 7
        ? `${WEEKDAY_NAMES_SHORT[dt.getDay()]} ${String(dt.getDate()).padStart(2, '0')}`
        : `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
    return {
      dateKey,
      label,
      ...counts,
    };
  });

  return {
    days,
    totalOccurrences,
    completedTotal,
    completedOnTime,
    completedLate,
    pendingNotCompleted,
    rescheduledOccurrences,
    totalReschedules,
    completionRatePercent,
    dailyBreakdown,
  };
}

export function createEmptyOccurrenceRecord(
  resolved: ResolvedOccurrence
): OccurrenceRecord {
  return {
    id: resolved.id,
    seriesId: resolved.seriesId,
    originalDate: resolved.originalDate,
    originalTime: resolved.originalTime,
    scheduledDate: resolved.scheduledDate,
    scheduledTime: resolved.scheduledTime,
    status: resolved.status,
    completedAt: resolved.completedAt,
    isLate: resolved.isLate,
    rescheduleCount: resolved.rescheduleCount,
    rescheduleReason: resolved.rescheduleReason,
    timerState: { ...resolved.timerState },
    evidenceDraft: resolved.evidenceDraft ? { ...resolved.evidenceDraft } : undefined,
    evidence: resolved.evidence ? { ...resolved.evidence } : undefined,
    emergencyExitUsed: resolved.emergencyExitUsed,
    emergencyExitUntil: resolved.emergencyExitUntil,
    emergencyExitReason: resolved.emergencyExitReason,
    emergencyExitExpiredLogged: resolved.emergencyExitExpiredLogged,
    isExample: resolved.isExample,
  };
}
