import { DISCIPLINE_CONFIG } from '../config/disciplineConfig';
import {
  addDaysToKey,
  getScheduledTimestamp,
  resolveAllPendingUpToNow,
  resolveOccurrencesInRange,
  toLocalDateKey,
} from '../domain/scheduleEngine';
import type {
  AppSettings,
  OccurrenceRecord,
  ResolvedOccurrence,
  RoutineSeries,
  StandaloneReminder,
} from '../types/avitta';
import {
  getNativeBlockerStatus,
  isNativeAndroid,
  requestNativeCameraPermission,
  requestNativeNotificationPermission,
  type NativeReminderPayload,
} from './nativeBlocker';

export type PermissionVisualState = 'granted' | 'denied' | 'prompt' | 'unsupported';

export type ReminderKind = '10min_before' | 'due_now' | 'standalone';

export interface ActiveReminderAlert {
  key: string;
  scheduleVersion: string;
  occurrenceId: string;
  title: string;
  scheduledTime: string;
  scheduledDate: string;
  kind: ReminderKind;
  triggeredAt: number;
  isStandalone: boolean;
}

export function getOccurrenceScheduleVersion(occ: {
  scheduledDate: string;
  scheduledTime: string;
  rescheduleCount: number;
}): string {
  return `${occ.scheduledDate}_${occ.scheduledTime}_v${occ.rescheduleCount}`;
}

export function makeReminderKey(
  occ: {
    id: string;
    scheduledDate: string;
    scheduledTime: string;
    rescheduleCount: number;
  },
  kind: '10min_before' | 'due_now'
): string {
  return `${occ.id}@${getOccurrenceScheduleVersion(occ)}_${kind}`;
}

export function makeStandaloneReminderKey(rem: StandaloneReminder): string {
  return `standalone_${rem.id}_${rem.dateKey}_${rem.time}`;
}

export async function getNotificationPermissionStateAsync(): Promise<PermissionVisualState> {
  if (isNativeAndroid()) {
    const status = await getNativeBlockerStatus();
    if (status) return status.notificationPermission;
  }
  return getNotificationPermissionState();
}

export function getNotificationPermissionState(): PermissionVisualState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  const perm = Notification.permission;
  if (perm === 'granted') return 'granted';
  if (perm === 'denied') return 'denied';
  return 'prompt';
}

export async function requestNotificationPermissionOnUserAction(): Promise<PermissionVisualState> {
  if (isNativeAndroid()) {
    return requestNativeNotificationPermission();
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted') return 'granted';
    if (result === 'denied') return 'denied';
    return 'prompt';
  } catch {
    return 'unsupported';
  }
}

export async function getCameraPermissionState(): Promise<PermissionVisualState> {
  if (isNativeAndroid()) {
    const status = await getNativeBlockerStatus();
    if (status) return status.cameraPermission;
  }
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    !navigator.mediaDevices.getUserMedia
  ) {
    return 'unsupported';
  }
  if ('permissions' in navigator && navigator.permissions?.query) {
    try {
      const status = await navigator.permissions.query({
        name: 'camera' as PermissionName,
      });
      if (status.state === 'granted') return 'granted';
      if (status.state === 'denied') return 'denied';
      return 'prompt';
    } catch {
      return 'prompt';
    }
  }
  return 'prompt';
}

export async function requestCameraPermissionOnUserAction(): Promise<PermissionVisualState> {
  if (isNativeAndroid()) {
    return requestNativeCameraPermission();
  }
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    !navigator.mediaDevices.getUserMedia
  ) {
    return 'unsupported';
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
    stream.getTracks().forEach((t) => t.stop());
    return 'granted';
  } catch {
    return 'denied';
  }
}

/**
 * Monta lista deduplicada dos próximos alarmes (14 dias à frente) para o AlarmManager do Android:
 * inclui compromissos reais (10 min antes e no horário) e lembretes avulsos ativos.
 */
export function buildUpcomingReminderPayloads(
  series: RoutineSeries[],
  occurrences: OccurrenceRecord[],
  standaloneReminders: StandaloneReminder[],
  settings: AppSettings,
  nowMs = Date.now()
): NativeReminderPayload[] {
  const todayKey = toLocalDateKey(new Date(nowMs));
  const futureEndKey = addDaysToKey(todayKey, 14);
  const pastDue = resolveAllPendingUpToNow(series, occurrences, nowMs);
  const upcoming = resolveOccurrencesInRange(series, occurrences, todayKey, futureEndKey, nowMs);

  const uniqueOccs = new Map<string, ResolvedOccurrence>();
  for (const occ of [...pastDue, ...upcoming]) {
    if (occ.status === 'completed' || occ.isExample || uniqueOccs.has(occ.id)) continue;
    uniqueOccs.set(occ.id, occ);
  }

  const payloads = new Map<string, NativeReminderPayload>();

  for (const occ of uniqueOccs.values()) {
    const scheduledTs = getScheduledTimestamp(occ.scheduledDate, occ.scheduledTime);
    const leadTs = scheduledTs - DISCIPLINE_CONFIG.REMINDER_LEAD_MINUTES * 60_000;

    if (
      settings.reminder10MinBeforeGlobal &&
      occ.reminder10MinBefore &&
      leadTs > nowMs - 20_000
    ) {
      const key = makeReminderKey(occ, '10min_before');
      payloads.set(key, {
        key,
        triggerAtMs: leadTs,
        occurrenceId: occ.id,
        title: occ.title,
        scheduledTime: occ.scheduledTime,
        kind: '10min_before',
        isStandalone: false,
      });
    }

    if (
      settings.reminderAtTimeGlobal &&
      occ.reminderAtTime &&
      scheduledTs > nowMs - 20_000
    ) {
      const key = makeReminderKey(occ, 'due_now');
      payloads.set(key, {
        key,
        triggerAtMs: scheduledTs,
        occurrenceId: occ.id,
        title: occ.title,
        scheduledTime: occ.scheduledTime,
        kind: 'due_now',
        isStandalone: false,
      });
    }
  }

  for (const rem of standaloneReminders) {
    if (!rem.enabled) continue;
    const remTs = getScheduledTimestamp(rem.dateKey, rem.time);
    if (remTs <= nowMs - 20_000) continue;
    const key = makeStandaloneReminderKey(rem);
    payloads.set(key, {
      key,
      triggerAtMs: remTs,
      occurrenceId: '',
      title: rem.title,
      scheduledTime: rem.time,
      kind: 'standalone',
      isStandalone: true,
    });
  }

  return [...payloads.values()]
    .sort((a, b) => a.triggerAtMs - b.triggerAtMs)
    .slice(0, 200);
}

export function evaluateActiveReminders(
  pendingOccurrences: ResolvedOccurrence[],
  settings: AppSettings,
  dismissedKeys: Set<string>,
  nowMs = Date.now(),
  standaloneReminders: StandaloneReminder[] = []
): ActiveReminderAlert[] {
  const alerts: ActiveReminderAlert[] = [];

  for (const occ of pendingOccurrences) {
    if (occ.status === 'completed') continue;

    const scheduledTs = getScheduledTimestamp(occ.scheduledDate, occ.scheduledTime);
    const leadTs = scheduledTs - DISCIPLINE_CONFIG.REMINDER_LEAD_MINUTES * 60_000;
    const scheduleVersion = getOccurrenceScheduleVersion(occ);

    // 1. No horário (ou vencido)
    if (settings.reminderAtTimeGlobal && occ.reminderAtTime && nowMs >= scheduledTs) {
      const key = makeReminderKey(occ, 'due_now');
      if (!dismissedKeys.has(key)) {
        alerts.push({
          key,
          scheduleVersion,
          occurrenceId: occ.id,
          title: occ.title,
          scheduledTime: occ.scheduledTime,
          scheduledDate: occ.scheduledDate,
          kind: 'due_now',
          triggeredAt: nowMs,
          isStandalone: false,
        });
      }
      continue;
    }

    // 2. 10 minutos antes
    if (
      settings.reminder10MinBeforeGlobal &&
      occ.reminder10MinBefore &&
      nowMs >= leadTs &&
      nowMs < scheduledTs
    ) {
      const key = makeReminderKey(occ, '10min_before');
      if (!dismissedKeys.has(key)) {
        alerts.push({
          key,
          scheduleVersion,
          occurrenceId: occ.id,
          title: occ.title,
          scheduledTime: occ.scheduledTime,
          scheduledDate: occ.scheduledDate,
          kind: '10min_before',
          triggeredAt: nowMs,
          isStandalone: false,
        });
      }
    }
  }

  for (const rem of standaloneReminders) {
    if (!rem.enabled) continue;
    const remTs = getScheduledTimestamp(rem.dateKey, rem.time);
    // Mostra alerta avulso quando chegou o horário (e até 3h depois no mesmo dia)
    if (nowMs >= remTs && nowMs - remTs <= 3 * 3600_000) {
      const key = makeStandaloneReminderKey(rem);
      if (!dismissedKeys.has(key)) {
        alerts.push({
          key,
          scheduleVersion: `${rem.dateKey}_${rem.time}`,
          occurrenceId: rem.id,
          title: rem.title,
          scheduledTime: rem.time,
          scheduledDate: rem.dateKey,
          kind: 'standalone',
          triggeredAt: nowMs,
          isStandalone: true,
        });
      }
    }
  }

  return alerts;
}

export function tryShowLocalBrowserNotification(alert: ActiveReminderAlert): void {
  if (isNativeAndroid()) return;
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  try {
    const body =
      alert.kind === 'standalone'
        ? `Lembrete avulso: ${alert.title} (${alert.scheduledTime}).`
        : alert.kind === 'due_now'
        ? `Horário de iniciar: ${alert.title} (${alert.scheduledTime}).`
        : `Faltam até 10 minutos para: ${alert.title} (${alert.scheduledTime}).`;

    new Notification('AVITTA — Lembrete', {
      body,
      tag: alert.key,
      icon: '/pwa-192x192.png',
    });
  } catch {
    // Ignore if browser restricts direct Notification constructor in standalone contexts
  }
}
