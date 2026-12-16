import { DISCIPLINE_CONFIG } from '../config/disciplineConfig';
import { getScheduledTimestamp } from '../domain/scheduleEngine';
import type { AppSettings, ResolvedOccurrence } from '../types/avitta';

export type PermissionVisualState = 'granted' | 'denied' | 'prompt' | 'unsupported';

export type ReminderKind = '10min_before' | 'due_now';

export interface ActiveReminderAlert {
  key: string; // `${occ.id}@${scheduleVersion}_${kind}`
  scheduleVersion: string;
  occurrenceId: string;
  title: string;
  scheduledTime: string;
  scheduledDate: string;
  kind: ReminderKind;
  triggeredAt: number;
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
  kind: ReminderKind
): string {
  return `${occ.id}@${getOccurrenceScheduleVersion(occ)}_${kind}`;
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

export function evaluateActiveReminders(
  pendingOccurrences: ResolvedOccurrence[],
  settings: AppSettings,
  dismissedKeys: Set<string>,
  nowMs = Date.now()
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
        });
      }
    }
  }

  return alerts;
}

export function tryShowLocalBrowserNotification(alert: ActiveReminderAlert): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  try {
    const body =
      alert.kind === 'due_now'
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

/**
 * Nota arquitetural para futura integração nativa / Web Push:
 * Esta versão PWA local não possui backend de Web Push nem alarmes exatos com o app fechado.
 * Para entrega em segundo plano garantida, conectar:
 * - Web: Push API + VAPID em servidor próprio (se desejado no futuro)
 * - Android (Capacitor/Kotlin): WorkManager + Exact Alarms / NotificationChannel
 * - iOS (Capacitor/Swift): UNUserNotificationCenter local triggers
 */
