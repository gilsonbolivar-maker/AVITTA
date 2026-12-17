import { toLocalDateKey } from '../domain/scheduleEngine';
import type { HistoryEvent, RoutineSeries } from '../types/avitta';

export function buildOptionalExampleRoutine(): {
  series: RoutineSeries[];
  events: HistoryEvent[];
} {
  const now = Date.now();
  const todayKey = toLocalDateKey(new Date(now));

  const series: RoutineSeries[] = [
    {
      id: 'ex_series_leitura',
      title: 'Exemplo: Leitura focada (15 min)',
      description:
        'Compromisso de demonstração (exige foto para concluir e não ativa bloqueio real).',
      startDate: todayKey,
      time: '09:00',
      durationMinutes: 15,
      priority: 'media',
      reminderAtTime: true,
      reminder10MinBefore: true,
      evidenceRules: {
        requirePhoto: true,
        requireText: true,
        requireMinTime: false,
        minMinutes: 5,
      },
      recurrenceType: 'daily',
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      createdAt: now,
      updatedAt: now,
      isExample: true,
    },
    {
      id: 'ex_series_caminhada',
      title: 'Exemplo: Caminhada ao ar livre',
      description:
        'Compromisso de demonstração às sextas e sábados com foto (não ativa bloqueio real).',
      startDate: todayKey,
      time: '17:00',
      durationMinutes: 20,
      priority: 'alta',
      reminderAtTime: true,
      reminder10MinBefore: true,
      evidenceRules: {
        requirePhoto: true,
        requireText: false,
        requireMinTime: false,
        minMinutes: 20,
      },
      recurrenceType: 'weekly',
      weekdays: [5, 6],
      createdAt: now,
      updatedAt: now,
      isExample: true,
    },
  ];

  const events: HistoryEvent[] = series.map((s) => ({
    id: `evt_created_${s.id}`,
    occurrenceId: `occ_${s.id}_${todayKey}`,
    seriesId: s.id,
    taskTitle: s.title,
    type: 'created',
    timestamp: now,
    message: 'Exemplo opcional adicionado para exploração.',
    isExample: true,
  }));

  return { series, events };
}
