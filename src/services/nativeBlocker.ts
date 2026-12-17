import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  addDaysToKey,
  getScheduledTimestamp,
  resolveAllPendingUpToNow,
  resolveOccurrencesInRange,
  toLocalDateKey,
} from '../domain/scheduleEngine';
import type { AppSettings, OccurrenceRecord, RoutineSeries } from '../types/avitta';
import type { PermissionVisualState } from './notificationsService';

/**
 * Integração REAL no APK Android (serviço de Acessibilidade, alarmes AlarmManager e permissões).
 * No navegador/PWA nada disso roda: o app continua em modo local de simulação visual.
 */

export interface BlockerWindow {
  /** Identificador da ocorrência vinculada à janela. */
  occurrenceId: string;
  /** Início da tarefa (ms). A partir daqui, as distrações ficam bloqueadas. */
  start: number;
  /** Fim da saída de emergência (ms). 0 = sem saída ativa. */
  exitUntil: number;
  title: string;
}

export interface NativeReminderPayload {
  key: string;
  triggerAtMs: number;
  occurrenceId: string;
  title: string;
  scheduledTime: string;
  kind: '10min_before' | 'due_now' | 'standalone';
  isStandalone: boolean;
}

export interface NativeBlockerStatus {
  serviceEnabled: boolean;
  notificationPermission: PermissionVisualState;
  cameraPermission: PermissionVisualState;
  ignoringBatteryOptimizations: boolean;
  androidSdkInt: number;
  manufacturer: string;
  model: string;
}

export interface NativeLaunchRequest {
  requested: boolean;
  occurrenceId: string | null;
}

interface AvittaBlockerPlugin {
  sync(options: {
    enabled: boolean;
    distractions: string[];
    windows: BlockerWindow[];
  }): Promise<void>;
  syncReminders(options: { reminders: NativeReminderPayload[] }): Promise<void>;
  clearAllNativeState(): Promise<void>;
  getStatus(): Promise<NativeBlockerStatus>;
  requestCameraPermission(): Promise<{ state: 'granted' | 'denied' }>;
  requestNotificationPermission(): Promise<{ state: 'granted' | 'denied' }>;
  openAccessibilitySettings(): Promise<void>;
  openAppSettings(): Promise<void>;
  openNotificationSettings(): Promise<void>;
  openBatterySettings(): Promise<void>;
  openAutostartSettings(): Promise<{ opened: 'autostart' | 'app_settings' }>;
  consumeOpenDisciplineRequest(): Promise<{
    requested: boolean;
    occurrenceId?: string | null;
  }>;
}

const AvittaBlocker = registerPlugin<AvittaBlockerPlugin>('AvittaBlocker');

/** Quantos dias à frente o Android já recebe (para bloquear mesmo com o AVITTA fechado). */
export const BLOCKER_LOOKAHEAD_DAYS = 7;
const MAX_WINDOWS = 500;

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

/**
 * Monta as janelas de bloqueio: todas as tarefas reais não concluídas, vencidas ou
 * dos próximos dias. Tarefas de exemplo (isExample) nunca entram no bloqueio real.
 */
export function buildBlockerWindows(
  series: RoutineSeries[],
  occurrences: OccurrenceRecord[],
  nowMs: number
): BlockerWindow[] {
  const todayKey = toLocalDateKey(new Date(nowMs));
  const pastDue = resolveAllPendingUpToNow(series, occurrences, nowMs);
  const upcoming = resolveOccurrencesInRange(
    series,
    occurrences,
    todayKey,
    addDaysToKey(todayKey, BLOCKER_LOOKAHEAD_DAYS),
    nowMs
  );

  const byId = new Map<string, BlockerWindow>();
  for (const occ of [...pastDue, ...upcoming]) {
    if (occ.status === 'completed' || occ.isExample || byId.has(occ.id)) continue;
    byId.set(occ.id, {
      occurrenceId: occ.id,
      start: getScheduledTimestamp(occ.scheduledDate, occ.scheduledTime),
      exitUntil: occ.emergencyExitUntil ?? 0,
      title: occ.title,
    });
  }
  return [...byId.values()].sort((a, b) => a.start - b.start).slice(0, MAX_WINDOWS);
}

export async function syncNativeBlocker(
  series: RoutineSeries[],
  occurrences: OccurrenceRecord[],
  settings: AppSettings,
  nowMs = Date.now()
): Promise<void> {
  if (!isNativeAndroid()) return;
  await AvittaBlocker.sync({
    enabled: settings.disciplineSimulationEnabled,
    distractions: settings.distractions,
    windows: buildBlockerWindows(series, occurrences, nowMs),
  });
}

export async function syncNativeReminders(
  reminders: NativeReminderPayload[]
): Promise<void> {
  if (!isNativeAndroid()) return;
  await AvittaBlocker.syncReminders({ reminders });
}

export async function clearAllNativeState(): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await AvittaBlocker.clearAllNativeState();
  } catch {
    // Fallback: best-effort cleanup
  }
}

export async function getNativeBlockerStatus(): Promise<NativeBlockerStatus | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await AvittaBlocker.getStatus();
  } catch {
    return null;
  }
}

export async function requestNativeCameraPermission(): Promise<PermissionVisualState> {
  if (!isNativeAndroid()) return 'unsupported';
  try {
    const res = await AvittaBlocker.requestCameraPermission();
    return res.state === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

export async function requestNativeNotificationPermission(): Promise<PermissionVisualState> {
  if (!isNativeAndroid()) return 'unsupported';
  try {
    const res = await AvittaBlocker.requestNotificationPermission();
    return res.state === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

export async function openNativeAccessibilitySettings(): Promise<void> {
  if (!isNativeAndroid()) return;
  await AvittaBlocker.openAccessibilitySettings();
}

export async function openNativeAppSettings(): Promise<void> {
  if (!isNativeAndroid()) return;
  await AvittaBlocker.openAppSettings();
}

export async function openNativeNotificationSettings(): Promise<void> {
  if (!isNativeAndroid()) return;
  await AvittaBlocker.openNotificationSettings();
}

export async function openNativeBatterySettings(): Promise<void> {
  if (!isNativeAndroid()) return;
  await AvittaBlocker.openBatterySettings();
}

export async function openNativeAutostartSettings(): Promise<'autostart' | 'app_settings' | null> {
  if (!isNativeAndroid()) return null;
  try {
    const res = await AvittaBlocker.openAutostartSettings();
    return res.opened;
  } catch {
    return null;
  }
}

/** Verifica se o usuário abriu o app pela tela de bloqueio ("Abrir AVITTA") ou por uma notificação. */
export async function consumeNativeLaunchRequest(): Promise<NativeLaunchRequest> {
  if (!isNativeAndroid()) return { requested: false, occurrenceId: null };
  try {
    const res = await AvittaBlocker.consumeOpenDisciplineRequest();
    return {
      requested: Boolean(res.requested),
      occurrenceId: res.occurrenceId ?? null,
    };
  } catch {
    return { requested: false, occurrenceId: null };
  }
}
