import { Bell, Play, ShieldAlert, X } from 'lucide-react';
import React from 'react';
import { useAvitta } from '../context/AvittaContext';

export const ReminderBanner: React.FC = () => {
  const { activeReminders, dismissReminder, setOverlay, getOccurrenceById, startOrResumeTimer } =
    useAvitta();

  if (activeReminders.length === 0) return null;

  const first = activeReminders[0];
  const occ = getOccurrenceById(first.occurrenceId);

  const handleStart = async () => {
    dismissReminder(first.key);
    if (occ) {
      await startOrResumeTimer(occ);
      setOverlay({ type: 'execucao', occurrenceId: occ.id });
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="max-w-5xl mx-auto px-4 pt-3"
    >
      <div className="bg-[#353941] border border-[#D7FF3F]/60 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#D7FF3F] text-[#111111] flex items-center justify-center shrink-0">
            <Bell className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#D7FF3F]">
              {first.kind === 'due_now'
                ? `No horário (${first.scheduledTime})`
                : `Em até 10 min (${first.scheduledTime})`}
              {activeReminders.length > 1
                ? ` · +${activeReminders.length - 1} aviso(s)`
                : ''}
            </p>
            <p className="text-sm font-bold text-white truncate">
              {first.title}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleStart()}
            className="min-h-[44px] px-4 rounded-xl bg-[#D7FF3F] text-[#111111] font-bold text-xs flex items-center gap-1.5 whitespace-nowrap"
          >
            <Play className="w-4 h-4" aria-hidden="true" />
            Iniciar
          </button>
          <button
            type="button"
            onClick={() => {
              dismissReminder(first.key);
              setOverlay({
                type: 'disciplina',
                focusOccurrenceId: first.occurrenceId,
              });
            }}
            className="min-h-[44px] px-3 rounded-xl bg-[#22252B] hover:bg-[#2b2f37] text-white font-medium text-xs flex items-center gap-1.5 whitespace-nowrap"
          >
            <ShieldAlert className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
            Disciplina
          </button>
          <button
            type="button"
            onClick={() => dismissReminder(first.key)}
            aria-label="Dispensar lembrete"
            className="min-h-[44px] min-w-[44px] rounded-xl bg-[#22252B] hover:bg-[#2b2f37] text-[#C4CAD4] flex items-center justify-center"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
