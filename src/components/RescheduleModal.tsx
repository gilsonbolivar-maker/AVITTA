import { Calendar, Clock, X } from 'lucide-react';
import React, { useState } from 'react';
import { useAvitta } from '../context/AvittaContext';
import {
  addMinutesToSchedule,
  formatDateBR,
  parseLocalDateKey,
  WEEKDAY_NAMES_FULL,
} from '../domain/scheduleEngine';
import type { ResolvedOccurrence } from '../types/avitta';

interface RescheduleModalProps {
  occurrence: ResolvedOccurrence;
  onClose: () => void;
}

export const RescheduleModal: React.FC<RescheduleModalProps> = ({
  occurrence,
  onClose,
}) => {
  const { rescheduleOccurrence } = useAvitta();
  const [newDate, setNewDate] = useState(occurrence.scheduledDate);
  const [newTime, setNewTime] = useState(occurrence.scheduledTime);
  const [reason, setReason] = useState('');
  const [scope, setScope] = useState<'single' | 'future'>('single');
  const [saving, setSaving] = useState(false);

  const isRecurring = occurrence.recurrenceType !== 'once';
  const targetWeekday = WEEKDAY_NAMES_FULL[parseLocalDateKey(newDate).getDay()];

  const handleDelay30Min = () => {
    const shifted = addMinutesToSchedule(newDate, newTime, 30);
    setNewDate(shifted.dateKey);
    setNewTime(shifted.timeStr);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await rescheduleOccurrence(
        occurrence,
        newDate,
        newTime,
        reason,
        isRecurring ? scope : 'single'
      );
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reschedule-title"
    >
      <div className="w-full sm:max-w-md bg-[#1A1C21] border border-[#353941] rounded-t-3xl sm:rounded-3xl max-h-[90dvh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#2A2D34]">
          <div>
            <h2
              id="reschedule-title"
              className="font-display font-extrabold text-lg text-white"
            >
              Reagendar compromisso
            </h2>
            <p className="text-xs text-[#A8B0BC] truncate max-w-[260px]">
              {occurrence.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="min-h-[44px] min-w-[44px] rounded-xl bg-[#22252B] hover:bg-[#353941] text-[#C4CAD4] flex items-center justify-center"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-5 py-4 space-y-4">
          <div className="bg-[#353941] rounded-2xl p-3.5 text-xs text-[#E2E6ED] space-y-1">
            <p className="text-[#A8B0BC]">Horário atual:</p>
            <p className="font-semibold text-white tabular-nums">
              {formatDateBR(occurrence.scheduledDate)} às {occurrence.scheduledTime}
            </p>
          </div>

          <button
            type="button"
            onClick={handleDelay30Min}
            className="w-full min-h-[46px] rounded-2xl bg-[#22252B] hover:bg-[#353941] border border-[#D7FF3F]/40 text-[#D7FF3F] font-bold text-sm flex items-center justify-center gap-2"
          >
            <Clock className="w-4 h-4" aria-hidden="true" />
            Adiar +30 minutos
          </button>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="resch-date" className="block text-xs font-semibold text-[#C4CAD4]">
                Novo dia ({targetWeekday})
              </label>
              <div className="relative">
                <input
                  id="resch-date"
                  type="date"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  className="w-full min-h-[46px] rounded-xl bg-[#22252B] border border-[#353941] focus:border-[#D7FF3F] focus:outline-none px-3 text-sm text-white tabular-nums"
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="resch-time" className="block text-xs font-semibold text-[#C4CAD4]">
                Nova hora (24h)
              </label>
              <input
                id="resch-time"
                type="time"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                className="w-full min-h-[46px] rounded-xl bg-[#22252B] border border-[#353941] focus:border-[#D7FF3F] focus:outline-none px-3 text-sm text-white tabular-nums"
                required
              />
            </div>
          </div>

          <p className="text-xs text-[#C4CAD4] flex items-center gap-1.5 tabular-nums">
            <Calendar className="w-3.5 h-3.5 text-[#D7FF3F]" aria-hidden="true" />
            Novo agendamento: {formatDateBR(newDate)} ({targetWeekday}) às {newTime}
          </p>

          {isRecurring && (
            <div className="bg-[#353941] rounded-2xl p-3.5 space-y-2">
              <span className="block text-xs font-semibold text-[#D7FF3F]">
                Aplicar reagendamento em:
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setScope('single')}
                  className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
                    scope === 'single'
                      ? 'bg-[#D7FF3F] text-[#111111]'
                      : 'bg-[#22252B] text-white'
                  }`}
                >
                  Só esta ocorrência
                </button>
                <button
                  type="button"
                  onClick={() => setScope('future')}
                  className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
                    scope === 'future'
                      ? 'bg-[#D7FF3F] text-[#111111]'
                      : 'bg-[#22252B] text-white'
                  }`}
                >
                  Esta e as próximas
                </button>
              </div>
              <p className="text-[11px] text-[#C4CAD4]">
                {scope === 'single'
                  ? 'Preserva os demais dias da série sem duplicar ocorrências.'
                  : 'Atualiza daqui para frente e preserva o histórico passado.'}
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="resch-reason" className="block text-xs font-semibold text-[#C4CAD4]">
              Motivo (opcional)
            </label>
            <input
              id="resch-reason"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ex.: Reunião atrasou, chuva forte"
              className="w-full min-h-[46px] rounded-xl bg-[#22252B] border border-[#353941] focus:border-[#D7FF3F] focus:outline-none px-3.5 text-sm text-white placeholder:text-[#7B8494]"
            />
          </div>

          <div className="pt-2 pb-safe flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[48px] rounded-2xl bg-[#22252B] hover:bg-[#353941] text-white font-semibold text-sm"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 min-h-[48px] rounded-2xl bg-[#D7FF3F] hover:bg-[#c8f030] text-[#111111] font-bold text-sm disabled:opacity-60"
            >
              {saving ? 'Salvando...' : 'Confirmar novo horário'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
