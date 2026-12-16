import type {
  OccurrenceRecord,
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
    isRescheduled:
      Boolean(record && (record.scheduledDate !== originalDate || record.scheduledTime !== record.originalTime || record.rescheduleCount > 0)),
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
 * without ever duplicating moved occurrences.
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

  // 2. Also include any persisted occurrence records whose scheduledDate was moved INTO [fromKey, toKey]
  for (const rec of occurrenceRecords) {
    if (rec.deleted) continue;
    if (rec.scheduledDate < fromKey || rec.scheduledDate > toKey) continue;
    if (resultMap.has(rec.id)) continue;

    const series = seriesMap.get(rec.seriesId);
    if (!series) continue;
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

/**
 * Returns all pending/in-progress occurrences up to today (including uncompleted from past days).
 */
export function resolveAllPendingUpToNow(
  seriesList: RoutineSeries[],
  occurrenceRecords: OccurrenceRecord[],
  nowMs = Date.now()
): ResolvedOccurrence[] {
  const todayKey = toLocalDateKey(new Date(nowMs));
  // Look back up to 45 days for uncompleted occurrences
  const lookbackKey = addDaysToKey(todayKey, -45);
  const all = resolveOccurrencesInRange(seriesList, occurrenceRecords, lookbackKey, todayKey, nowMs);
  return all.filter((o) => o.status !== 'completed');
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

  // Only count occurrences whose scheduled moment has occurred or is scheduled in this window up to today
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
