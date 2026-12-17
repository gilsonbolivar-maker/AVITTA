import { Bell, Play, ShieldAlert, X } from 'lucide-react';
import React from 'react';
import { useAvitta } from '../context/AvittaContext';

export const ReminderBanner: React.FC = () => {
  const {
    activeReminders,
    dismissReminder,
    setActiveTab,
    getOccurrenceById,
    startOrResumeTimer,
    openExecution,
  } = useAvitta();

  if (activeReminders.length === 0) return null;

  const first = activeReminders[0];
  const occ = !first.isStandalone ? getOccurrenceById(first.occurrenceId) : undefined;

  const handleStart = async () => {
    dismissReminder(first.key);
    if (occ) {
      await startOrResumeTimer(occ);
      openExecution(occ);
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="max-w-5xl w-full mx-auto px-4 pt-3"
    >
      <div className="bg-[#353941] border border-[#D7FF3F]/50 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#D7FF3F] text-[#111111] flex items-center justify-center shrink-0">
            <Bell className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#D7FF3F]">
              {first.isStandalone
                ? `Lembrete avulso (${first.scheduledTime})`
                : first.kind === 'due_now'
                ? `No horário (${first.scheduledTime})`
                : `Em até 10 min (${first.scheduledTime})`}
              {activeReminders.length > 1
                ? ` · +${activeReminders.length - 1} aviso(s)`
                : ''}
            </p>
            <p className="text-sm font-bold text-[#FFFFFF] truncate">
              {first.title}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {occ && (
            <>
              <button
                type="button"
                onClick={() => void handleStart()}
                className="min-h-[48px] px-4 rounded-xl bg-[#D7FF3F] text-[#111111] font-extrabold text-xs flex items-center gap-1.5 whitespace-nowrap"
              >
                <Play className="w-4 h-4" aria-hidden="true" />
                Iniciar
              </button>
              <button
                type="button"
                onClick={() => {
                  dismissReminder(first.key);
                  setActiveTab('disciplina');
                }}
                className="min-h-[48px] px-3 rounded-xl bg-[#25282E] hover:bg-[#1E2126] text-[#FFFFFF] font-semibold text-xs flex items-center gap-1.5 whitespace-nowrap"
              >
                <ShieldAlert className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                Disciplina
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => dismissReminder(first.key)}
            aria-label="Dispensar lembrete"
            className="min-h-[48px] min-w-[48px] rounded-xl bg-[#25282E] text-[#FFFFFF] flex items-center justify-center"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
