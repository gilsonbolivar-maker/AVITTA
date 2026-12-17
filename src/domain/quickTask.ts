import type { SeriesInput } from './avittaOperations';
import type { RecurrenceType } from '../types/avitta';

/** Opções de repetição da Nova tarefa do Modo simples. */
export type RepeatChoice = 'hoje' | 'todo_dia' | 'dias_uteis';

/**
 * Monta a tarefa do Modo simples com padrões prontos: 20 min, prioridade média,
 * lembretes conforme Configurações e foto como prova.
 */
export function buildQuickSeriesInput(params: {
  title: string;
  time: string;
  repeat: RepeatChoice;
  todayKey: string;
  reminderAtTime: boolean;
  reminder10MinBefore: boolean;
}): SeriesInput {
  const recurrenceType: RecurrenceType =
    params.repeat === 'hoje' ? 'once' : params.repeat === 'todo_dia' ? 'daily' : 'weekly';
  return {
    title: params.title.trim(),
    startDate: params.todayKey,
    time: params.time,
    durationMinutes: 20,
    priority: 'media',
    reminderAtTime: params.reminderAtTime,
    reminder10MinBefore: params.reminder10MinBefore,
    evidenceRules: {
      requirePhoto: true,
      requireText: false,
      requireMinTime: false,
      minMinutes: 10,
    },
    recurrenceType,
    weekdays: params.repeat === 'dias_uteis' ? [1, 2, 3, 4, 5] : [],
  };
}
