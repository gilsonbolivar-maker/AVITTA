import { Bell, Check, Plus, ShieldAlert, Trash2, WifiOff, X } from 'lucide-react';
import React, { useState } from 'react';
import { useAvitta } from '../context/AvittaContext';
import { formatDateBR } from '../domain/scheduleEngine';
import { useOnlineStatus } from '../services/pwaInstall';
import { AvittaLogo } from './AvittaLogo';

export const Header: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    restrictionEval,
    activeReminders,
    dismissReminder,
    standaloneReminders,
    createStandaloneReminder,
    toggleStandaloneReminder,
    deleteStandaloneReminder,
    getOccurrenceById,
    openExecution,
    todayKey,
  } = useAvitta();
  const isOnline = useOnlineStatus();

  const [bellOpen, setBellOpen] = useState(false);
  const [remTitle, setRemTitle] = useState('');
  const [remDate, setRemDate] = useState(todayKey);
  const [remTime, setRemTime] = useState('10:00');
  const [savingRem, setSavingRem] = useState(false);

  const badgeCount = activeReminders.length;

  const handleAddStandalone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remTitle.trim() || savingRem) return;
    setSavingRem(true);
    try {
      await createStandaloneReminder(remTitle.trim(), remDate || todayKey, remTime || '10:00');
      setRemTitle('');
    } finally {
      setSavingRem(false);
    }
  };

  return (
    <>
      <header className="sticky top-0 z-30 bg-[#111111]/95 backdrop-blur-md border-b border-[#353941] pt-safe">
        <div className="max-w-5xl mx-auto px-4 min-h-[58px] py-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <AvittaLogo size={32} className="shrink-0" />
            <div className="min-w-0">
              <span className="block font-display font-extrabold text-lg tracking-tight text-[#FFFFFF] leading-none">
                AVITTA
              </span>
              <span className="block text-[10px] text-[#B8BEC8] truncate mt-0.5">
                Uma criação de Ana Viana
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isOnline && (
              <span
                className="flex items-center gap-1 text-[11px] font-semibold text-[#D7FF3F] px-2 py-1 rounded-xl bg-[#353941] whitespace-nowrap"
                title="Funcionando localmente sem internet"
              >
                <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden xs:inline">Offline</span>
              </span>
            )}

            {restrictionEval.barrierActive && activeTab !== 'disciplina' && (
              <button
                type="button"
                onClick={() => setActiveTab('disciplina')}
                className="min-h-[48px] px-3 rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 active:scale-[0.98] transition-transform"
                aria-label="Abrir Disciplina"
              >
                <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                <span>Pausa ({restrictionEval.blockingOccurrences.length})</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setRemDate(todayKey);
                setBellOpen((v) => !v);
              }}
              className="relative min-h-[48px] min-w-[48px] rounded-2xl bg-[#353941] hover:bg-[#424751] text-[#FFFFFF] flex items-center justify-center transition-colors shrink-0"
              aria-label="Abrir alertas e lembretes"
              aria-expanded={bellOpen}
            >
              <Bell className="w-5 h-5" aria-hidden="true" />
              {badgeCount > 0 && (
                <span className="absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#D7FF3F] text-[#111111] font-extrabold text-[10px] flex items-center justify-center tabular-nums">
                  {badgeCount > 9 ? '9+' : badgeCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {bellOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-end sm:items-start sm:justify-end p-0 sm:p-4 sm:pt-16"
          role="dialog"
          aria-modal="true"
          aria-label="Central de alertas e lembretes avulsos"
        >
          <div className="w-full sm:max-w-md max-h-[88dvh] overflow-y-auto bg-[#111111] border border-[#353941] rounded-t-3xl sm:rounded-3xl p-5 pb-safe space-y-5 text-[#FFFFFF]">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display font-extrabold text-lg text-[#FFFFFF]">
                  Alertas e lembretes
                </h2>
                <p className="text-xs text-[#B8BEC8]">
                  Avisos de compromissos e lembretes avulsos simples.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBellOpen(false)}
                aria-label="Fechar alertas"
                className="min-w-[48px] min-h-[48px] rounded-2xl bg-[#353941] flex items-center justify-center text-[#FFFFFF]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Alertas ativos */}
            <section className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#B8BEC8]">
                Avisos ativos agora ({activeReminders.length})
              </h3>
              {activeReminders.length === 0 ? (
                <div className="rounded-2xl bg-[#353941] p-3.5 text-xs text-[#B8BEC8]">
                  Nenhum aviso pendente neste momento.
                </div>
              ) : (
                <div className="space-y-2">
                  {activeReminders.map((alert) => {
                    const occ = !alert.isStandalone
                      ? getOccurrenceById(alert.occurrenceId)
                      : undefined;
                    return (
                      <div
                        key={alert.key}
                        className="rounded-2xl bg-[#353941] p-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-[11px] font-bold text-[#D7FF3F]">
                            {alert.isStandalone
                              ? `Lembrete avulso · ${alert.scheduledTime}`
                              : alert.kind === 'due_now'
                              ? `No horário · ${alert.scheduledTime}`
                              : `Em até 10 min · ${alert.scheduledTime}`}
                          </p>
                          <p className="text-sm font-bold text-[#FFFFFF] truncate">
                            {alert.title}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {occ && (
                            <button
                              type="button"
                              onClick={() => {
                                dismissReminder(alert.key);
                                setBellOpen(false);
                                openExecution(occ);
                              }}
                              className="min-h-[44px] px-3 rounded-xl bg-[#D7FF3F] text-[#111111] font-extrabold text-xs"
                            >
                              Abrir
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => dismissReminder(alert.key)}
                            aria-label="Dispensar aviso"
                            className="min-h-[44px] min-w-[44px] rounded-xl bg-[#25282E] text-[#FFFFFF] flex items-center justify-center"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Novo lembrete avulso */}
            <section className="rounded-2xl bg-[#353941] p-4 space-y-3">
              <div>
                <h3 className="font-display font-bold text-sm text-[#FFFFFF]">
                  Novo lembrete avulso
                </h3>
                <p className="text-[11px] text-[#B8BEC8]">
                  Ex.: beber água ou tomar remédio. Não exige foto, não ativa bloqueio e não altera a Evolução.
                </p>
              </div>
              <form onSubmit={handleAddStandalone} className="space-y-2.5">
                <input
                  type="text"
                  value={remTitle}
                  onChange={(e) => setRemTitle(e.target.value)}
                  placeholder="Ex.: Beber água"
                  maxLength={60}
                  className="w-full min-h-[48px] rounded-xl bg-[#25282E] border border-[#4B515C] px-3.5 text-sm text-[#FFFFFF] placeholder:text-[#8E95A2] focus:outline-none focus:border-[#D7FF3F]"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    value={remDate}
                    onChange={(e) => setRemDate(e.target.value)}
                    aria-label="Data do lembrete"
                    className="w-full min-h-[48px] rounded-xl bg-[#25282E] border border-[#4B515C] px-3 text-sm text-[#FFFFFF] tabular-nums"
                  />
                  <input
                    type="time"
                    value={remTime}
                    onChange={(e) => setRemTime(e.target.value)}
                    aria-label="Horário do lembrete"
                    className="w-full min-h-[48px] rounded-xl bg-[#25282E] border border-[#4B515C] px-3 text-sm text-[#FFFFFF] tabular-nums"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!remTitle.trim() || savingRem}
                  className="w-full min-h-[48px] rounded-xl bg-[#D7FF3F] text-[#111111] font-extrabold text-sm flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Adicionar lembrete avulso
                </button>
              </form>
            </section>

            {/* Lista de lembretes avulsos */}
            {standaloneReminders.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#B8BEC8]">
                  Lembretes avulsos salvos ({standaloneReminders.length})
                </h3>
                <div className="space-y-2">
                  {standaloneReminders.map((rem) => (
                    <div
                      key={rem.id}
                      className="rounded-2xl bg-[#353941] px-3.5 py-2.5 flex items-center justify-between gap-2"
                    >
                      <button
                        type="button"
                        onClick={() => void toggleStandaloneReminder(rem.id)}
                        className="text-left min-w-0 flex-1 min-h-[44px] flex flex-col justify-center"
                      >
                        <span
                          className={`text-sm font-bold truncate ${
                            rem.enabled ? 'text-[#FFFFFF]' : 'text-[#8E95A2] line-through'
                          }`}
                        >
                          {rem.title}
                        </span>
                        <span className="text-xs text-[#B8BEC8] tabular-nums">
                          {formatDateBR(rem.dateKey)} às {rem.time} ·{' '}
                          {rem.enabled ? 'Ativo' : 'Pausado'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteStandaloneReminder(rem.id)}
                        aria-label={`Excluir lembrete ${rem.title}`}
                        className="min-w-[44px] min-h-[44px] rounded-xl bg-[#25282E] text-[#B8BEC8] hover:text-red-300 flex items-center justify-center shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      )}
    </>
  );
};
