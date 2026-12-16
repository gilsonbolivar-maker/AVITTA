export type PriorityLevel = 'alta' | 'media' | 'baixa';

export type RecurrenceType = 'once' | 'daily' | 'weekly';

export type OccurrenceStatus = 'pending' | 'in_progress' | 'completed';

export interface EvidenceRules {
  requirePhoto: boolean;
  requireText: boolean;
  requireMinTime: boolean;
  minMinutes: number;
}

export interface RoutineSeries {
  id: string;
  title: string;
  description?: string;
  startDate: string; // YYYY-MM-DD (local)
  endDate?: string; // YYYY-MM-DD (inclusive, optional for split series)
  time: string; // HH:mm (24h local)
  durationMinutes: number;
  priority: PriorityLevel;
  reminderAtTime: boolean;
  reminder10MinBefore: boolean;
  evidenceRules: EvidenceRules;
  recurrenceType: RecurrenceType;
  weekdays: number[]; // 0 = Domingo ... 6 = Sábado
  createdAt: number;
  updatedAt: number;
  isExample?: boolean;
}

export interface TimerState {
  accumulatedMs: number;
  runningSince: number | null;
}

export interface EvidenceRecord {
  photoId?: string;
  photoMimeType?: string;
  photoSizeBytes?: number;
  note?: string;
  elapsedMs: number;
  savedAt: number;
}

export interface OccurrenceRecord {
  id: string; // stable: occ_${seriesId}_${originalDate}
  seriesId: string;
  originalDate: string; // YYYY-MM-DD
  originalTime: string; // HH:mm
  scheduledDate: string; // YYYY-MM-DD
  scheduledTime: string; // HH:mm
  status: OccurrenceStatus;
  completedAt?: number;
  isLate?: boolean;
  rescheduleCount: number;
  rescheduleReason?: string;
  timerState: TimerState;
  evidenceDraft?: {
    photoId?: string;
    note?: string;
  };
  evidence?: EvidenceRecord;
  emergencyExitUsed: boolean;
  emergencyExitUntil?: number;
  emergencyExitReason?: string;
  emergencyExitExpiredLogged?: boolean;
  // Single-occurrence overrides ("Só esta ocorrência")
  titleOverride?: string;
  descriptionOverride?: string;
  durationOverride?: number;
  priorityOverride?: PriorityLevel;
  evidenceRulesOverride?: EvidenceRules;
  reminderAtTimeOverride?: boolean;
  reminder10MinBeforeOverride?: boolean;
  deleted?: boolean;
  isExample?: boolean;
}

export interface ResolvedOccurrence {
  id: string;
  seriesId: string;
  title: string;
  description?: string;
  originalDate: string;
  originalTime: string;
  scheduledDate: string;
  scheduledTime: string;
  durationMinutes: number;
  priority: PriorityLevel;
  reminderAtTime: boolean;
  reminder10MinBefore: boolean;
  evidenceRules: EvidenceRules;
  recurrenceType: RecurrenceType;
  weekdays: number[];
  status: OccurrenceStatus;
  completedAt?: number;
  isLate: boolean;
  isOverdue: boolean;
  isDueNow: boolean;
  isRescheduled: boolean;
  rescheduleCount: number;
  rescheduleReason?: string;
  timerState: TimerState;
  evidenceDraft?: {
    photoId?: string;
    note?: string;
  };
  evidence?: EvidenceRecord;
  emergencyExitUsed: boolean;
  emergencyExitUntil?: number;
  emergencyExitReason?: string;
  emergencyExitExpiredLogged?: boolean;
  hasActiveEmergencyExit: boolean;
  isExample?: boolean;
  recordExists: boolean;
}

export type HistoryEventType =
  | 'created'
  | 'reminder_10min'
  | 'reminder_due'
  | 'started'
  | 'paused'
  | 'rescheduled'
  | 'emergency_exit_started'
  | 'emergency_exit_expired'
  | 'evidence_saved'
  | 'completed';

export interface HistoryEvent {
  id: string;
  occurrenceId: string;
  seriesId: string;
  taskTitle: string;
  type: HistoryEventType;
  timestamp: number;
  message: string;
  details?: {
    originalDate?: string;
    originalTime?: string;
    newDate?: string;
    newTime?: string;
    reason?: string;
    isLate?: boolean;
    elapsedMs?: number;
  };
  isExample?: boolean;
}

export interface PhotoRecord {
  id: string;
  occurrenceId: string;
  blob: Blob;
  mimeType: string;
  sizeBytes: number;
  createdAt: number;
}

export interface AppSettings {
  id: 'user_settings';
  reminder10MinBeforeGlobal: boolean;
  reminderAtTimeGlobal: boolean;
  disciplineSimulationEnabled: boolean;
  distractions: string[];
  onboardingChoice: 'empty' | 'examples' | null;
  examplesActive: boolean;
}

export type AppTab = 'hoje' | 'rotina' | 'desempenho' | 'historico';
export type ActiveOverlay =
  | null
  | { type: 'configuracoes' }
  | { type: 'disciplina'; focusOccurrenceId?: string; simulatedApp?: string }
  | { type: 'execucao'; occurrenceId: string };
