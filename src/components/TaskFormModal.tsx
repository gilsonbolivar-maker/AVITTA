import { AlertCircle, Camera, Clock, FileText, X } from 'lucide-react';
import React, { useState } from 'react';
import { SeriesInput, useAvitta } from '../context/AvittaContext';
import {
  formatDateBR,
  toLocalDateKey,
  WEEKDAY_NAMES_SHORT,
} from '../domain/scheduleEngine';
import type {
  PriorityLevel,
  RecurrenceType,
  ResolvedOccurrence,
  RoutineSeries,
} from '../types/avitta';

interface TaskFormModalProps {
  onClose: () => void;
  editingSeries?: RoutineSeries;
  pivotOccurrence?: ResolvedOccurrence;
}

export const TaskFormModal: React.FC<TaskFormModalProps> = ({
  onClose,
  editingSeries,
  pivotOccurrence,
}) => {
  const { createSeries, updateSeriesWithScope, todayKey, settings } = useAvitta();

  const initialDate =
    pivotOccurrence?.scheduledDate ?? editingSeries?.startDate ?? todayKey;
  const initialTime =
    pivotOccurrence?.scheduledTime ?? editingSeries?.time ?? '09:00';

  const [title, setTitle] = useState(
    pivotOccurrence?.title ?? editingSeries?.title ?? ''
  );
  const [description, setDescription] = useState(
    pivotOccurrence?.description ?? editingSeries?.description ?? ''
  );
  const [startDate, setStartDate] = useState(initialDate);
  const [time, setTime] = useState(initialTime);
  const [durationMinutes, setDurationMinutes] = useState(
    pivotOccurrence?.durationMinutes ?? editingSeries?.durationMinutes ?? 20
  );
  const [priority, setPriority] = useState<PriorityLevel>(
    pivotOccurrence?.priority ?? editingSeries?.priority ?? 'media'
  );
  const [reminderAtTime, setReminderAtTime] = useState(
    pivotOccurrence?.reminderAtTime ??
      editingSeries?.reminderAtTime ??
      settings.reminderAtTimeGlobal
  );
  const [reminder10MinBefore, setReminder10MinBefore] = useState(
    pivotOccurrence?.reminder10MinBefore ??
      editingSeries?.reminder10MinBefore ??
      settings.reminder10MinBeforeGlobal
  );
  const [recurrenceType, setRecurrenceType] = useState<RecurrenceType>(
    editingSeries?.recurrenceType ?? 'once'
  );
  const [weekdays, setWeekdays] = useState<number[]>(
    editingSeries?.weekdays && editingSeries.weekdays.length > 0
      ? editingSeries.weekdays
      : [new Date().getDay()]
  );

  const initialRules =
    pivotOccurrence?.evidenceRules ??
    editingSeries?.evidenceRules ?? {
      requirePhoto: true,
      requireText: false,
      requireMinTime: false,
      minMinutes: 15,
    };

  const [requirePhoto, setRequirePhoto] = useState(initialRules.requirePhoto);
  const [requireText, setRequireText] = useState(initialRules.requireText);
  const [requireMinTime, setRequireMinTime] = useState(
    initialRules.requireMinTime
  );
  const [minMinutes, setMinMinutes] = useState(initialRules.minMinutes || 10);

  const isRecurringEdit =
    Boolean(pivotOccurrence) &&
    Boolean(editingSeries) &&
    editingSeries!.recurrenceType !== 'once';

  const [editScope, setEditScope] = useState<'single' | 'future'>('single');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const toggleWeekday = (dayIdx: number) => {
    setWeekdays((prev) =>
      prev.includes(dayIdx)
        ? prev.filter((d) => d !== dayIdx)
        : [...prev, dayIdx].sort((a, b) => a - b)
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!title.trim()) {
      setError('Informe um título para o compromisso.');
      return;
    }

    if (!requirePhoto && !requireText && !requireMinTime) {
      setError(
        'Selecione pelo menos uma forma de evidência obrigatória (foto, observação ou tempo mínimo).'
      );
      return;
    }

    if (recurrenceType === 'weekly' && weekdays.length === 0) {
      setError('Selecione pelo menos um dia da semana para a recorrência.');
      return;
    }

    if (durationMinutes < 1 || durationMinutes > 720) {
      setError('A duração prevista deve estar entre 1 e 720 minutos.');
      return;
    }

    if (requireMinTime && (minMinutes < 1 || minMinutes > 720)) {
      setError('O tempo mínimo deve estar entre 1 e 720 minutos.');
      return;
    }

    const input: SeriesInput = {
      title: title.trim(),
      description: description.trim() || undefined,
      startDate: startDate || toLocalDateKey(new Date()),
      time: time || '09:00',
      durationMinutes: Number(durationMinutes),
      priority,
      reminderAtTime,
      reminder10MinBefore,
      evidenceRules: {
        requirePhoto,
        requireText,
        requireMinTime,
        minMinutes: Number(minMinutes) || 1,
      },
      recurrenceType,
      weekdays,
    };

    setSaving(true);
    try {
      if (editingSeries) {
        await updateSeriesWithScope(
          editingSeries.id,
          input,
          isRecurringEdit ? editScope : 'future',
          pivotOccurrence
        );
      } else {
        await createSeries(input);
      }
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao salvar compromisso.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="task-modal-title"
    >
      <div className="w-full sm:max-w-lg bg-[#1A1C21] border border-[#353941] rounded-t-3xl sm:rounded-3xl max-h-[92dvh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#2A2D34] shrink-0">
          <h2
            id="task-modal-title"
            className="font-display font-extrabold text-lg text-white"
          >
            {editingSeries ? 'Editar compromisso' : 'Novo compromisso'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="min-h-[44px] min-w-[44px] rounded-xl bg-[#22252B] hover:bg-[#353941] text-[#C4CAD4] flex items-center justify-center"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-5 py-4 space-y-5">
          {isRecurringEdit && (
            <div className="bg-[#353941] rounded-2xl p-3.5 space-y-2">
              <p className="text-xs font-semibold text-[#D7FF3F]">
                Compromisso recorrente — o que deseja alterar?
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setEditScope('single')}
                  className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
                    editScope === 'single'
                      ? 'bg-[#D7FF3F] text-[#111111]'
                      : 'bg-[#22252B] text-white'
                  }`}
                >
                  Só esta ocorrência
                </button>
                <button
                  type="button"
                  onClick={() => setEditScope('future')}
                  className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
                    editScope === 'future'
                      ? 'bg-[#D7FF3F] text-[#111111]'
                      : 'bg-[#22252B] text-white'
                  }`}
                >
                  Esta e as próximas
                </button>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="task-title" className="block text-xs font-semibold text-[#C4CAD4]">
              O que você decidiu fazer?
            </label>
            <input
              id="task-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Caminhada, Estudar módulo 2, Beber água"
              className="w-full min-h-[46px] rounded-xl bg-[#22252B] border border-[#353941] focus:border-[#D7FF3F] focus:outline-none px-3.5 text-sm text-white placeholder:text-[#7B8494]"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="task-desc" className="block text-xs font-semibold text-[#C4CAD4]">
              Descrição (opcional)
            </label>
            <textarea
              id="task-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Detalhes ou critério pessoal para cumprir bem"
              className="w-full rounded-xl bg-[#22252B] border border-[#353941] focus:border-[#D7FF3F] focus:outline-none p-3 text-sm text-white placeholder:text-[#7B8494]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="task-date" className="block text-xs font-semibold text-[#C4CAD4]">
                Data ({formatDateBR(startDate)})
              </label>
              <input
                id="task-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full min-h-[46px] rounded-xl bg-[#22252B] border border-[#353941] focus:border-[#D7FF3F] focus:outline-none px-3 text-sm text-white tabular-nums"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="task-time" className="block text-xs font-semibold text-[#C4CAD4]">
                Horário (24h)
              </label>
              <input
                id="task-time"
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="w-full min-h-[46px] rounded-xl bg-[#22252B] border border-[#353941] focus:border-[#D7FF3F] focus:outline-none px-3 text-sm text-white tabular-nums"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="task-duration" className="block text-xs font-semibold text-[#C4CAD4]">
                Duração prevista (min)
              </label>
              <input
                id="task-duration"
                type="number"
                min={1}
                max={720}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full min-h-[46px] rounded-xl bg-[#22252B] border border-[#353941] focus:border-[#D7FF3F] focus:outline-none px-3 text-sm text-white tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-[#C4CAD4]">
                Prioridade
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(['alta', 'media', 'baixa'] as PriorityLevel[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPriority(p)}
                    className={`min-h-[46px] rounded-xl text-xs font-semibold capitalize transition-colors ${
                      priority === p
                        ? 'bg-[#D7FF3F] text-[#111111]'
                        : 'bg-[#22252B] text-[#C4CAD4] hover:text-white'
                    }`}
                  >
                    {p === 'media' ? 'Média' : p.charAt(0).toUpperCase() + p.slice(1)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {(!isRecurringEdit || editScope === 'future') && (
            <div className="bg-[#353941] rounded-2xl p-4 space-y-3">
              <span className="block text-xs font-semibold text-white">
                Repetição
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'once', label: 'Única' },
                    { id: 'daily', label: 'Diária' },
                    { id: 'weekly', label: 'Dias da semana' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRecurrenceType(opt.id)}
                    className={`min-h-[44px] px-2 rounded-xl text-xs font-semibold transition-colors ${
                      recurrenceType === opt.id
                        ? 'bg-[#D7FF3F] text-[#111111]'
                        : 'bg-[#22252B] text-[#C4CAD4] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {recurrenceType === 'weekly' && (
                <div className="pt-1 space-y-2">
                  <span className="block text-xs text-[#C4CAD4]">
                    Escolha os dias da semana:
                  </span>
                  <div className="grid grid-cols-7 gap-1.5">
                    {WEEKDAY_NAMES_SHORT.map((name, idx) => {
                      const active = weekdays.includes(idx);
                      return (
                        <button
                          key={name}
                          type="button"
                          onClick={() => toggleWeekday(idx)}
                          aria-pressed={active}
                          className={`min-h-[44px] rounded-xl text-xs font-bold transition-colors ${
                            active
                              ? 'bg-[#D7FF3F] text-[#111111]'
                              : 'bg-[#22252B] text-[#A8B0BC] hover:text-white'
                          }`}
                        >
                          {name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="bg-[#353941] rounded-2xl p-4 space-y-3">
            <div>
              <span className="block text-xs font-semibold text-white">
                Evidência obrigatória (selecione ao menos 1)
              </span>
              <span className="block text-[11px] text-[#C4CAD4] mt-0.5">
                Nenhuma tarefa poderá ser concluída sem cumprir todas as opções marcadas.
              </span>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setRequirePhoto((v) => !v)}
                aria-pressed={requirePhoto}
                className={`w-full min-h-[46px] px-3.5 rounded-xl flex items-center justify-between text-sm font-medium transition-colors ${
                  requirePhoto
                    ? 'bg-[#D7FF3F] text-[#111111] font-bold'
                    : 'bg-[#22252B] text-[#C4CAD4]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Camera className="w-4 h-4" aria-hidden="true" />
                  Foto pela câmera
                </span>
                <span className="text-xs">{requirePhoto ? 'Obrigatória' : 'Opcional'}</span>
              </button>

              <button
                type="button"
                onClick={() => setRequireText((v) => !v)}
                aria-pressed={requireText}
                className={`w-full min-h-[46px] px-3.5 rounded-xl flex items-center justify-between text-sm font-medium transition-colors ${
                  requireText
                    ? 'bg-[#D7FF3F] text-[#111111] font-bold'
                    : 'bg-[#22252B] text-[#C4CAD4]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <FileText className="w-4 h-4" aria-hidden="true" />
                  Observação em texto
                </span>
                <span className="text-xs">{requireText ? 'Obrigatória' : 'Opcional'}</span>
              </button>

              <div className="bg-[#22252B] rounded-xl p-2 space-y-2">
                <button
                  type="button"
                  onClick={() => setRequireMinTime((v) => !v)}
                  aria-pressed={requireMinTime}
                  className={`w-full min-h-[44px] px-3 rounded-lg flex items-center justify-between text-sm font-medium transition-colors ${
                    requireMinTime
                      ? 'bg-[#D7FF3F] text-[#111111] font-bold'
                      : 'text-[#C4CAD4]'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Clock className="w-4 h-4" aria-hidden="true" />
                    Tempo mínimo cronometrado
                  </span>
                  <span className="text-xs">
                    {requireMinTime ? 'Obrigatório' : 'Opcional'}
                  </span>
                </button>

                {requireMinTime && (
                  <div className="flex items-center justify-between px-2 pb-1 gap-3">
                    <label htmlFor="min-time-input" className="text-xs text-[#C4CAD4]">
                      Mínimo de minutos:
                    </label>
                    <input
                      id="min-time-input"
                      type="number"
                      min={1}
                      max={720}
                      value={minMinutes}
                      onChange={(e) => setMinMinutes(Number(e.target.value))}
                      className="w-24 min-h-[44px] rounded-lg bg-[#1A1C21] border border-[#353941] px-3 text-sm text-white tabular-nums text-right"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="bg-[#353941] rounded-2xl p-4 space-y-2.5">
            <span className="block text-xs font-semibold text-white">
              Lembretes no aplicativo
            </span>
            <label className="min-h-[44px] flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-sm text-[#E2E6ED]">No horário programado</span>
              <input
                type="checkbox"
                checked={reminderAtTime}
                onChange={(e) => setReminderAtTime(e.target.checked)}
                className="w-5 h-5 accent-[#D7FF3F]"
              />
            </label>
            <label className="min-h-[44px] flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-sm text-[#E2E6ED]">10 minutos antes</span>
              <input
                type="checkbox"
                checked={reminder10MinBefore}
                onChange={(e) => setReminder10MinBefore(e.target.checked)}
                className="w-5 h-5 accent-[#D7FF3F]"
              />
            </label>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-2xl bg-red-950/60 border border-red-400/50 p-3.5 flex items-start gap-2.5 text-xs text-red-200"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-300" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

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
              {saving ? 'Salvando...' : editingSeries ? 'Salvar alterações' : 'Criar compromisso'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
