import { AlertCircle, Calendar, Clock, Trash2, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAvitta } from '../context/AvittaContext';
import {
  addMinutesToSchedule,
  formatDateBR,
  formatDateShortBR,
  getNextMatchingDates,
  parseLocalDateKey,
  WEEKDAY_NAMES_FULL,
  WEEKDAY_NAMES_SHORT,
} from '../domain/scheduleEngine';
import type { ResolvedOccurrence } from '../types/avitta';

interface RescheduleModalProps {
  occurrence: ResolvedOccurrence;
  initialFocus?: 'time' | 'date';
  onClose: () => void;
}

export const RescheduleModal: React.FC<RescheduleModalProps> = ({
  occurrence,
  initialFocus,
  onClose,
}) => {
  const { rescheduleOccurrence, deleteWithScope } = useAvitta();
  const [newDate, setNewDate] = useState(occurrence.scheduledDate);
  const [newTime, setNewTime] = useState(occurrence.scheduledTime);
  const [reason, setReason] = useState('');
  const [scope, setScope] = useState<'single' | 'future'>('single');
  const [editableWeekdays, setEditableWeekdays] = useState<number[]>(() => [
    ...occurrence.weekdays,
  ]);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const dateInputRef = useRef<HTMLInputElement | null>(null);
  const timeInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const target = initialFocus === 'date' ? dateInputRef.current : timeInputRef.current;
    if (target) {
      window.setTimeout(() => {
        target.focus();
      }, 60);
    }
  }, [initialFocus]);

  const isRecurring = occurrence.recurrenceType !== 'once';
  const isWeeklyFuture =
    isRecurring && scope === 'future' && occurrence.recurrenceType === 'weekly';
  const targetWeekdayIndex = newDate ? parseLocalDateKey(newDate).getDay() : 0;
  const targetWeekday = newDate ? WEEKDAY_NAMES_FULL[targetWeekdayIndex] : '';

  const previewDates = useMemo(() => {
    if (!newDate) return [];
    const activeWeekdays = isWeeklyFuture
      ? editableWeekdays
      : occurrence.weekdays;
    return getNextMatchingDates(
      newDate,
      occurrence.recurrenceType,
      activeWeekdays,
      4
    );
  }, [
    newDate,
    isWeeklyFuture,
    editableWeekdays,
    occurrence.recurrenceType,
    occurrence.weekdays,
  ]);

  const isTargetDateInPreview =
    !isWeeklyFuture ||
    (editableWeekdays.length > 0 && previewDates.includes(newDate));

  const toggleWeekday = (dayIndex: number) => {
    setError(null);
    setEditableWeekdays((prev) =>
      prev.includes(dayIndex)
        ? prev.filter((d) => d !== dayIndex)
        : [...prev, dayIndex].sort((a, b) => a - b)
    );
  };

  const handleIncludeTargetWeekday = () => {
    setError(null);
    setEditableWeekdays((prev) =>
      prev.includes(targetWeekdayIndex)
        ? prev
        : [...prev, targetWeekdayIndex].sort((a, b) => a - b)
    );
  };

  const handleDelay30Min = () => {
    setError(null);
    const shifted = addMinutesToSchedule(newDate, newTime, 30);
    setNewDate(shifted.dateKey);
    setNewTime(shifted.timeStr);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !isTargetDateInPreview || !newDate || !newTime) return;
    setSaving(true);
    setError(null);
    try {
      await rescheduleOccurrence(
        occurrence,
        newDate,
        newTime,
        reason,
        isRecurring ? scope : 'single',
        isWeeklyFuture ? editableWeekdays : undefined
      );
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar a mudança localmente.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (delScope: 'single' | 'future' | 'all') => {
    setSaving(true);
    try {
      await deleteWithScope(occurrence.seriesId, delScope, occurrence);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao excluir.');
      setConfirmDeleteOpen(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reschedule-title"
    >
      <div className="w-full sm:max-w-md bg-[#111111] border border-[#353941] rounded-t-3xl sm:rounded-3xl max-h-[90dvh] flex flex-col overflow-hidden text-[#FFFFFF]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#353941]">
          <div className="min-w-0">
            <h2
              id="reschedule-title"
              className="font-display font-extrabold text-lg text-[#FFFFFF]"
            >
              {initialFocus === 'time'
                ? 'Trocar horário'
                : initialFocus === 'date'
                ? 'Trocar dia'
                : 'Trocar horário ou dia'}
            </h2>
            <p className="text-xs text-[#B8BEC8] truncate max-w-[260px]">
              {occurrence.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="min-h-[48px] min-w-[48px] rounded-2xl bg-[#353941] text-[#FFFFFF] flex items-center justify-center"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-5 py-4 space-y-4">
          <div className="bg-[#353941] rounded-2xl p-3.5 text-xs space-y-1">
            <p className="text-[#B8BEC8]">Agendamento atual:</p>
            <p className="font-bold text-[#FFFFFF] tabular-nums">
              {formatDateBR(occurrence.scheduledDate)} às {occurrence.scheduledTime}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="resch-date"
                className={`block text-xs font-bold ${
                  initialFocus === 'date' ? 'text-[#D7FF3F]' : 'text-[#FFFFFF]'
                }`}
              >
                Novo dia ({targetWeekday})
              </label>
              <input
                ref={dateInputRef}
                id="resch-date"
                type="date"
                value={newDate}
                onChange={(e) => {
                  setError(null);
                  setNewDate(e.target.value);
                }}
                className={`w-full min-h-[48px] rounded-xl bg-[#25282E] border px-3 text-sm text-[#FFFFFF] tabular-nums focus:outline-none ${
                  initialFocus === 'date'
                    ? 'border-[#D7FF3F] ring-2 ring-[#D7FF3F]/30'
                    : 'border-[#4B515C] focus:border-[#D7FF3F]'
                }`}
                required
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="resch-time"
                className={`block text-xs font-bold ${
                  initialFocus === 'time' ? 'text-[#D7FF3F]' : 'text-[#FFFFFF]'
                }`}
              >
                Nova hora (24h)
              </label>
              <input
                ref={timeInputRef}
                id="resch-time"
                type="time"
                value={newTime}
                onChange={(e) => {
                  setError(null);
                  setNewTime(e.target.value);
                }}
                className={`w-full min-h-[48px] rounded-xl bg-[#25282E] border px-3 text-sm text-[#FFFFFF] tabular-nums focus:outline-none ${
                  initialFocus === 'time'
                    ? 'border-[#D7FF3F] ring-2 ring-[#D7FF3F]/30'
                    : 'border-[#4B515C] focus:border-[#D7FF3F]'
                }`}
                required
              />
            </div>
          </div>

          <button
            type="button"
            onClick={handleDelay30Min}
            className="w-full min-h-[48px] rounded-2xl bg-[#353941] text-[#D7FF3F] font-bold text-sm flex items-center justify-center gap-2"
          >
            <Clock className="w-4 h-4" aria-hidden="true" />
            Atalho: Adiar +30 minutos
          </button>

          <div className="rounded-2xl bg-[#25282E] border border-[#353941] p-3 text-xs text-[#D7FF3F] font-bold flex items-center gap-2 tabular-nums">
            <Calendar className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              Resultado antes de salvar: {formatDateBR(newDate)} ({targetWeekday}) às{' '}
              {newTime}
            </span>
          </div>

          {isRecurring && (
            <div className="bg-[#353941] rounded-2xl p-3.5 space-y-3">
              <span className="block text-xs font-bold text-[#D7FF3F]">
                Aplicar mudança em:
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setScope('single');
                  }}
                  className={`min-h-[48px] px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
                    scope === 'single'
                      ? 'bg-[#D7FF3F] text-[#111111]'
                      : 'bg-[#25282E] text-[#FFFFFF]'
                  }`}
                >
                  Só esta ocorrência
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setScope('future');
                  }}
                  className={`min-h-[48px] px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
                    scope === 'future'
                      ? 'bg-[#D7FF3F] text-[#111111]'
                      : 'bg-[#25282E] text-[#FFFFFF]'
                  }`}
                >
                  Esta e as próximas
                </button>
              </div>
              <p className="text-[11px] text-[#B8BEC8]">
                {scope === 'single'
                  ? 'Preserva os demais dias da série sem duplicar tarefas.'
                  : 'Atualiza daqui para frente e preserva evidências e conclusões passadas.'}
              </p>

              {isWeeklyFuture && (
                <div className="pt-2 border-t border-[#4B515C]/50 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#FFFFFF]">
                      Dias semanais da série
                    </span>
                    {!editableWeekdays.includes(targetWeekdayIndex) && (
                      <button
                        type="button"
                        onClick={handleIncludeTargetWeekday}
                        className="min-h-[40px] px-2.5 rounded-lg bg-[#D7FF3F] text-[#111111] font-extrabold text-[11px]"
                      >
                        Incluir {WEEKDAY_NAMES_SHORT[targetWeekdayIndex]}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-7 gap-1">
                    {WEEKDAY_NAMES_SHORT.map((label, idx) => {
                      const active = editableWeekdays.includes(idx);
                      return (
                        <button
                          key={label}
                          type="button"
                          onClick={() => toggleWeekday(idx)}
                          aria-pressed={active}
                          className={`min-h-[48px] rounded-lg text-[11px] font-bold transition-colors ${
                            active
                              ? 'bg-[#D7FF3F] text-[#111111]'
                              : 'bg-[#25282E] text-[#B8BEC8]'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="bg-[#25282E] rounded-xl p-2.5 space-y-1">
                    <p className="text-[11px] font-semibold text-[#B8BEC8]">
                      Prévia das próximas datas:
                    </p>
                    {previewDates.length === 0 ? (
                      <p className="text-[11px] text-amber-300">
                        Selecione ao menos um dia da semana.
                      </p>
                    ) : (
                      <p className="text-xs text-[#FFFFFF] tabular-nums">
                        {previewDates
                          .map((dk) => {
                            const wd =
                              WEEKDAY_NAMES_SHORT[parseLocalDateKey(dk).getDay()];
                            return `${formatDateShortBR(dk)} (${wd})`;
                          })
                          .join(' · ')}
                      </p>
                    )}
                  </div>

                  {!isTargetDateInPreview && (
                    <div
                      role="alert"
                      className="rounded-xl bg-amber-950/60 border border-amber-400/50 p-2.5 flex items-start gap-2 text-xs text-amber-200"
                    >
                      <AlertCircle
                        className="w-4 h-4 shrink-0 mt-0.5 text-amber-300"
                        aria-hidden="true"
                      />
                      <span>
                        {targetWeekday} ({formatDateBR(newDate)}) está fora dos dias semanais escolhidos. Inclua {WEEKDAY_NAMES_SHORT[targetWeekdayIndex]} ou escolha outra data.
                      </span>
                    </div>
                  )}
                </div>
              )}

              {scope === 'future' && occurrence.recurrenceType === 'daily' && (
                <div className="bg-[#25282E] rounded-xl p-2.5 space-y-1">
                  <p className="text-[11px] font-semibold text-[#B8BEC8]">
                    Prévia das próximas datas:
                  </p>
                  <p className="text-xs text-[#FFFFFF] tabular-nums">
                    {previewDates.map((dk) => formatDateShortBR(dk)).join(' · ')}
                  </p>
                </div>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="resch-reason" className="block text-xs font-bold text-[#FFFFFF]">
              Motivo (opcional)
            </label>
            <input
              id="resch-reason"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ex.: Reunião atrasou, compromisso externo"
              className="w-full min-h-[48px] rounded-xl bg-[#25282E] border border-[#4B515C] focus:border-[#D7FF3F] focus:outline-none px-3.5 text-sm text-[#FFFFFF] placeholder:text-[#8E95A2]"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-red-950/60 border border-red-400/50 p-3 flex items-start gap-2 text-xs text-red-200"
            >
              <AlertCircle
                className="w-4 h-4 shrink-0 mt-0.5 text-red-300"
                aria-hidden="true"
              />
              <span>{error}</span>
            </div>
          )}

          <div className="pt-1 flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[50px] rounded-2xl bg-[#353941] text-[#FFFFFF] font-semibold text-sm"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || !isTargetDateInPreview}
              className="flex-1 min-h-[50px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-sm disabled:opacity-50"
            >
              {saving ? 'Salvando...' : 'Salvar mudança'}
            </button>
          </div>

          <div className="pt-1 pb-safe border-t border-[#353941]">
            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(true)}
              className="w-full min-h-[48px] rounded-2xl bg-[#25282E] text-red-300 font-bold text-xs flex items-center justify-center gap-2"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              Excluir compromisso
            </button>
          </div>
        </form>
      </div>

      {confirmDeleteOpen && (
        <div
          className="fixed inset-0 z-60 bg-black/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar exclusão"
        >
          <div className="w-full max-w-sm bg-[#353941] rounded-3xl p-5 space-y-4 text-[#FFFFFF]">
            <h3 className="font-display font-extrabold text-base">
              Confirmar exclusão de “{occurrence.title}”?
            </h3>
            <p className="text-xs text-[#B8BEC8]">
              Avisos futuros serão cancelados e o histórico já concluído continua salvo.
            </p>
            <div className="space-y-2">
              {isRecurring ? (
                <>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleDelete('single')}
                    className="w-full min-h-[48px] rounded-2xl bg-[#25282E] text-[#FFFFFF] font-bold text-xs"
                  >
                    Excluir só este dia ({formatDateBR(occurrence.scheduledDate)})
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleDelete('future')}
                    className="w-full min-h-[48px] rounded-2xl bg-[#25282E] text-red-300 font-bold text-xs"
                  >
                    Excluir este e os próximos
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleDelete('all')}
                    className="w-full min-h-[48px] rounded-2xl bg-red-600 text-[#FFFFFF] font-extrabold text-xs"
                  >
                    Excluir série inteira
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleDelete('all')}
                  className="w-full min-h-[48px] rounded-2xl bg-red-600 text-[#FFFFFF] font-extrabold text-xs"
                >
                  Confirmar exclusão
                </button>
              )}
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(false)}
                className="w-full min-h-[48px] rounded-2xl bg-[#111111] text-[#FFFFFF] font-semibold text-xs"
              >
                Voltar sem excluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
