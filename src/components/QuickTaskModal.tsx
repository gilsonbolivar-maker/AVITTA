import { Camera, X } from 'lucide-react';
import React, { useState } from 'react';
import { useAvitta } from '../context/AvittaContext';
import { buildQuickSeriesInput, RepeatChoice } from '../domain/quickTask';
import { formatDateBR } from '../domain/scheduleEngine';

function nextRoundTime(nowMs: number): string {
  const d = new Date(nowMs);
  d.setMinutes(d.getMinutes() + 30 - (d.getMinutes() % 30), 0, 0);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

interface QuickTaskModalProps {
  defaultDateKey?: string;
  onClose: () => void;
  onOpenFullForm: () => void;
}

export const QuickTaskModal: React.FC<QuickTaskModalProps> = ({
  defaultDateKey,
  onClose,
  onOpenFullForm,
}) => {
  const { createSeries, todayKey, nowMs, settings } = useAvitta();
  const baseDateKey = defaultDateKey || todayKey;

  const repeatOptions: Array<{ id: RepeatChoice; label: string }> = [
    {
      id: 'hoje',
      label: baseDateKey === todayKey ? 'Só hoje' : `Só ${formatDateBR(baseDateKey).slice(0, 5)}`,
    },
    { id: 'todo_dia', label: 'Todo dia' },
    { id: 'dias_uteis', label: 'Seg a sex' },
  ];

  const [title, setTitle] = useState('');
  const [time, setTime] = useState(() => nextRoundTime(nowMs));
  const [repeat, setRepeat] = useState<RepeatChoice>('hoje');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError('Escreva o que você vai fazer.');
      return;
    }
    setSaving(true);
    try {
      await createSeries(
        buildQuickSeriesInput({
          title,
          time: time || '09:00',
          repeat,
          todayKey: baseDateKey,
          reminderAtTime: settings.reminderAtTimeGlobal,
          reminder10MinBefore: settings.reminder10MinBeforeGlobal,
        })
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar a tarefa.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-task-title"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full sm:max-w-md bg-[#111111] border border-[#353941] rounded-t-3xl sm:rounded-3xl p-5 pb-safe space-y-5 text-[#FFFFFF]"
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2
              id="quick-task-title"
              className="font-display font-extrabold text-xl text-[#FFFFFF]"
            >
              Nova tarefa
            </h2>
            <p className="text-xs text-[#B8BEC8]">
              Início em {formatDateBR(baseDateKey)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[48px] min-w-[48px] rounded-2xl bg-[#353941] text-[#FFFFFF] flex items-center justify-center"
            aria-label="Fechar"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <label className="block space-y-2">
          <span className="text-sm font-bold text-[#FFFFFF]">
            1. O que você decidiu fazer?
          </span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ex.: Caminhar 20 minutos, Ler módulo 2"
            autoFocus
            maxLength={80}
            className="w-full min-h-[52px] rounded-2xl bg-[#25282E] border border-[#4B515C] px-4 text-base text-[#FFFFFF] placeholder:text-[#8E95A2] focus:outline-none focus:border-[#D7FF3F]"
          />
        </label>

        <label className="block space-y-2">
          <span className="text-sm font-bold text-[#FFFFFF]">2. Que horas?</span>
          <input
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className="w-full min-h-[52px] rounded-2xl bg-[#25282E] border border-[#4B515C] px-4 text-base text-[#FFFFFF] tabular-nums focus:outline-none focus:border-[#D7FF3F]"
          />
        </label>

        <fieldset className="space-y-2">
          <legend className="text-sm font-bold text-[#FFFFFF] mb-2">
            3. Repetir?
          </legend>
          <div className="grid grid-cols-3 gap-2">
            {repeatOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRepeat(opt.id)}
                aria-pressed={repeat === opt.id}
                className={`min-h-[48px] px-2 rounded-2xl text-xs font-extrabold transition-colors ${
                  repeat === opt.id
                    ? 'bg-[#D7FF3F] text-[#111111]'
                    : 'bg-[#353941] text-[#FFFFFF]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="rounded-2xl bg-[#353941] p-3 flex items-center gap-2.5 text-xs text-[#B8BEC8]">
          <Camera className="w-4 h-4 text-[#D7FF3F] shrink-0" aria-hidden="true" />
          <span>
            Conclusão exige foto pela câmera e gera lembretes automáticos.
          </span>
        </div>

        {error && (
          <p role="alert" className="text-sm font-semibold text-red-300">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={saving}
          className="w-full min-h-[54px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-base active:scale-[0.99] transition-transform disabled:opacity-60"
        >
          {saving ? 'Salvando...' : 'Salvar tarefa'}
        </button>

        <button
          type="button"
          onClick={onOpenFullForm}
          className="w-full min-h-[48px] rounded-2xl bg-[#25282E] text-xs font-bold text-[#FFFFFF]"
        >
          Mais opções (duração, dias da semana, tempo mínimo)
        </button>
      </form>
    </div>
  );
};
