import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  Play,
  ShieldAlert,
  Smartphone,
} from 'lucide-react';
import React, { useState } from 'react';
import { DISCIPLINE_CONFIG } from '../config/disciplineConfig';
import { useAvitta } from '../context/AvittaContext';
import { describeEvidenceRequirements, formatStopwatch } from '../domain/evidenceRules';
import { formatDateBR } from '../domain/scheduleEngine';
import { restrictionController } from '../services/restrictionService';
import type { ResolvedOccurrence } from '../types/avitta';
import { RescheduleModal } from './RescheduleModal';

interface DisciplinaViewProps {
  focusOccurrenceId?: string;
  initialSimulatedApp?: string;
}

export const DisciplinaView: React.FC<DisciplinaViewProps> = ({
  initialSimulatedApp,
}) => {
  const {
    allPendingUpToNow,
    settings,
    nowMs,
    restrictionEval,
    setOverlay,
    startOrResumeTimer,
    activateEmergencyExit,
  } = useAvitta();

  const [simulatedResult, setSimulatedResult] = useState<{
    appName: string;
    blocked: boolean;
    message: string;
  } | null>(() => {
    if (!initialSimulatedApp) return null;
    const res = restrictionController.simulateDistractionOpen(
      initialSimulatedApp,
      allPendingUpToNow,
      settings,
      nowMs
    );
    return {
      appName: initialSimulatedApp,
      blocked: res.blocked,
      message: res.blocked
        ? `Abertura simulada de ${initialSimulatedApp} interceptada: há compromisso pendente.`
        : `Abertura simulada de ${initialSimulatedApp} liberada no momento.`,
    };
  });

  const [reschedulingOcc, setReschedulingOcc] =
    useState<ResolvedOccurrence | null>(null);
  const [exitTargetOcc, setExitTargetOcc] =
    useState<ResolvedOccurrence | null>(null);
  const [exitReason, setExitReason] = useState('');
  const [exitError, setExitError] = useState<string | null>(null);
  const [exitBusy, setExitBusy] = useState(false);

  const handleSimulateApp = (appName: string) => {
    const res = restrictionController.simulateDistractionOpen(
      appName,
      allPendingUpToNow,
      settings,
      Date.now()
    );
    setSimulatedResult({
      appName,
      blocked: res.blocked,
      message: res.blocked
        ? `Abertura simulada de ${appName} bloqueada pelo Modo Disciplina — ALMOST.`
        : res.evaluation.exemptedByEmergencyExit.length > 0
        ? `Abertura simulada de ${appName} liberada durante saída de emergência ativa.`
        : `Abertura simulada de ${appName} liberada: nenhuma pendência vencida ativa.`,
    });
  };

  const handleStartTask = async (occ: ResolvedOccurrence) => {
    await startOrResumeTimer(occ);
    setOverlay({ type: 'execucao', occurrenceId: occ.id });
  };

  const handleConfirmExit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!exitTargetOcc || exitBusy) return;
    setExitBusy(true);
    setExitError(null);
    try {
      const res = await activateEmergencyExit(exitTargetOcc, exitReason);
      if (!res.ok) {
        setExitError(res.error ?? 'Não foi possível ativar a saída de emergência.');
        return;
      }
      setExitTargetOcc(null);
      setExitReason('');
    } finally {
      setExitBusy(false);
    }
  };

  const blocking = restrictionEval.blockingOccurrences;
  const exempted = restrictionEval.exemptedByEmergencyExit;

  return (
    <div className="fixed inset-0 z-40 bg-[#111111] text-white flex flex-col overflow-hidden pt-safe pb-safe">
      <div className="border-b border-[#2A2D34] bg-[#181A1E] px-4 h-[54px] flex items-center justify-between gap-3 shrink-0">
        <button
          type="button"
          onClick={() => setOverlay(null)}
          className="min-h-[44px] px-2 -ml-2 rounded-xl flex items-center gap-2 text-sm font-semibold text-white hover:bg-[#22252B]"
        >
          <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          Voltar
        </button>
        <h1 className="font-display font-extrabold text-base text-white truncate">
          Modo Disciplina — ALMOST
        </h1>
        <div className="w-10" aria-hidden="true" />
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-5">
        <div className="max-w-2xl mx-auto space-y-5 pb-8">
          {/* Mandatory PWA Simulation Disclaimer */}
          <div className="bg-[#353941] rounded-2xl p-4 space-y-2">
            <div className="flex items-start gap-3">
              <ShieldAlert
                className="w-5 h-5 text-[#D7FF3F] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="text-sm font-bold text-white">
                  Simulação — este PWA não bloqueia outros aplicativos
                </p>
                <p className="text-xs text-[#C4CAD4] leading-relaxed">
                  No navegador, esta tela simula a barreira de proteção do
                  ALMOST para testar o fluxo na rotina real. Ligações,
                  emergências, acessibilidade e o próprio AVITTA permanecem
                  sempre disponíveis.
                </p>
              </div>
            </div>
          </div>

          {/* Simulated App Interception Banner */}
          {simulatedResult && (
            <div
              role="alert"
              className={`rounded-2xl p-4 border ${
                simulatedResult.blocked
                  ? 'bg-red-950/50 border-red-400/60'
                  : 'bg-[#22252B] border-[#D7FF3F]/50'
              }`}
            >
              <div className="flex items-start gap-3">
                {simulatedResult.blocked ? (
                  <AlertTriangle
                    className="w-5 h-5 text-red-300 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                ) : (
                  <CheckCircle2
                    className="w-5 h-5 text-[#D7FF3F] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                )}
                <div className="space-y-1">
                  <p className="text-sm font-bold text-white">
                    {simulatedResult.message}
                  </p>
                  <p className="text-xs text-[#C4CAD4]">
                    {simulatedResult.blocked
                      ? 'Para liberar na simulação, conclua todas as pendências abaixo, reagende ou use uma saída de emergência.'
                      : 'Quando houver um compromisso no horário ou vencido, a barreira simulada voltará a interceptar.'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Active Emergency Exits */}
          {exempted.length > 0 && (
            <section className="space-y-2.5" aria-label="Saída de emergência ativa">
              <h2 className="font-display font-extrabold text-sm text-[#D7FF3F]">
                Saída de emergência em andamento
              </h2>
              {exempted.map((occ) => {
                const remainingMs = Math.max(
                  0,
                  (occ.emergencyExitUntil ?? nowMs) - nowMs
                );
                return (
                  <div
                    key={occ.id}
                    className="bg-[#353941] border border-[#D7FF3F]/50 rounded-2xl p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white truncate">
                          {occ.title}
                        </p>
                        <p className="text-xs text-[#C4CAD4]">
                          A simulação retoma automaticamente ao zerar o tempo.
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="block text-[11px] text-[#C4CAD4]">
                          Restante
                        </span>
                        <span className="font-display font-extrabold text-xl text-[#D7FF3F] tabular-nums">
                          {formatStopwatch(remainingMs)}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleStartTask(occ)}
                        className="min-h-[44px] px-4 rounded-xl bg-[#D7FF3F] text-[#111111] font-bold text-xs flex items-center gap-1.5"
                      >
                        <Play className="w-4 h-4" aria-hidden="true" />
                        Iniciar atividade agora
                      </button>
                      <button
                        type="button"
                        onClick={() => setReschedulingOcc(occ)}
                        className="min-h-[44px] px-3.5 rounded-xl bg-[#22252B] text-white font-semibold text-xs flex items-center gap-1.5"
                      >
                        <CalendarClock className="w-4 h-4" aria-hidden="true" />
                        Reagendar
                      </button>
                    </div>
                  </div>
                );
              })}
            </section>
          )}

          {/* Blocking / Due Pending Tasks */}
          <section className="space-y-3" aria-label="Pendências que ativam a barreira">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display font-extrabold text-base text-white">
                Pendências ativas ({blocking.length})
              </h2>
              <span className="text-xs text-[#A8B0BC] tabular-nums">
                {blocking.length > 0 ? 'Barreira ativa' : 'Sem bloqueio ativo'}
              </span>
            </div>

            {blocking.length === 0 ? (
              <div className="bg-[#353941] rounded-2xl p-5 text-center space-y-2">
                <CheckCircle2
                  className="w-8 h-8 text-[#D7FF3F] mx-auto"
                  aria-hidden="true"
                />
                <p className="text-sm font-semibold text-white">
                  Nenhuma pendência vencida segurando distrações agora.
                </p>
                <p className="text-xs text-[#C4CAD4]">
                  Quando chegar a hora de um compromisso agendado, ele aparecerá
                  aqui até ser concluído ou reagendado.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {blocking.map((occ) => (
                  <div
                    key={occ.id}
                    className="bg-[#353941] rounded-2xl p-4 space-y-3.5"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#D7FF3F] tabular-nums">
                          {formatDateBR(occ.scheduledDate)} · {occ.scheduledTime} ·{' '}
                          {occ.durationMinutes} min
                        </span>
                        <span className="text-xs text-[#C4CAD4]">
                          {occ.status === 'in_progress'
                            ? 'Em execução'
                            : 'Aguardando início'}
                        </span>
                      </div>
                      <h3 className="font-display font-extrabold text-base text-white">
                        {occ.title}
                      </h3>
                      <p className="text-xs text-[#C4CAD4]">
                        Evidência exigida: {describeEvidenceRequirements(occ.evidenceRules)}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => void handleStartTask(occ)}
                        className="min-h-[46px] px-4 rounded-xl bg-[#D7FF3F] hover:bg-[#c8f030] text-[#111111] font-bold text-xs flex items-center justify-center gap-1.5"
                      >
                        <Play className="w-4 h-4" aria-hidden="true" />
                        Iniciar
                      </button>
                      <button
                        type="button"
                        onClick={() => setReschedulingOcc(occ)}
                        className="min-h-[46px] px-4 rounded-xl bg-[#22252B] hover:bg-[#2a2e36] text-white font-semibold text-xs flex items-center justify-center gap-1.5"
                      >
                        <CalendarClock className="w-4 h-4" aria-hidden="true" />
                        Reagendar
                      </button>
                      <button
                        type="button"
                        disabled={occ.emergencyExitUsed}
                        onClick={() => {
                          setExitError(null);
                          setExitTargetOcc(occ);
                        }}
                        className="min-h-[46px] px-3 rounded-xl bg-[#22252B] hover:bg-[#2a2e36] text-white font-semibold text-xs flex items-center justify-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <Clock className="w-4 h-4 text-amber-300" aria-hidden="true" />
                        {occ.emergencyExitUsed
                          ? 'Saída já usada (1x)'
                          : `Saída (${DISCIPLINE_CONFIG.EMERGENCY_EXIT_DURATION_MINUTES} min)`}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Test Distraction Barrier */}
          <section className="bg-[#353941] rounded-2xl p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display font-extrabold text-sm text-white flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                  Testar barreira simulada
                </h2>
                <p className="text-xs text-[#C4CAD4] mt-1">
                  Toque em qualquer item abaixo para simular a tentativa de abrir
                  uma distração configurada.
                </p>
              </div>
            </div>

            {settings.distractions.length === 0 ? (
              <p className="text-xs text-[#A8B0BC]">
                Nenhuma distração configurada. Adicione itens em Configurações.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {settings.distractions.map((app) => (
                  <button
                    key={app}
                    type="button"
                    onClick={() => handleSimulateApp(app)}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#22252B] hover:bg-[#2b3038] text-white text-xs font-semibold transition-colors"
                  >
                    Simular abertura do {app}
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Emergency Exit Confirmation Modal */}
      {exitTargetOcc && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="exit-modal-title"
        >
          <form
            onSubmit={handleConfirmExit}
            className="w-full sm:max-w-md bg-[#1A1C21] border border-[#353941] rounded-t-3xl sm:rounded-3xl p-5 space-y-4 pb-safe"
          >
            <div className="space-y-1">
              <h3
                id="exit-modal-title"
                className="font-display font-extrabold text-lg text-white"
              >
                Confirmar saída de emergência
              </h3>
              <p className="text-xs text-[#C4CAD4] leading-relaxed">
                Libera a simulação por{' '}
                <strong className="text-white">
                  {DISCIPLINE_CONFIG.EMERGENCY_EXIT_DURATION_MINUTES} minutos
                </strong>{' '}
                (uso único nesta ocorrência: {exitTargetOcc.title}). O uso será
                registrado no histórico e não conclui nem apaga a tarefa.
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="exit-reason-input"
                className="block text-xs font-semibold text-[#C4CAD4]"
              >
                Motivo (opcional)
              </label>
              <input
                id="exit-reason-input"
                type="text"
                value={exitReason}
                onChange={(e) => setExitReason(e.target.value)}
                placeholder="Ex.: Responder mensagem urgente"
                className="w-full min-h-[46px] rounded-xl bg-[#22252B] border border-[#353941] focus:border-[#D7FF3F] focus:outline-none px-3.5 text-sm text-white placeholder:text-[#7B8494]"
              />
            </div>

            {exitError && (
              <p className="text-xs text-red-300">{exitError}</p>
            )}

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setExitTargetOcc(null);
                  setExitReason('');
                }}
                className="flex-1 min-h-[46px] rounded-xl bg-[#22252B] text-white font-semibold text-sm"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={exitBusy}
                className="flex-1 min-h-[46px] rounded-xl bg-[#D7FF3F] text-[#111111] font-bold text-sm disabled:opacity-60"
              >
                {exitBusy
                  ? 'Ativando...'
                  : `Liberar ${DISCIPLINE_CONFIG.EMERGENCY_EXIT_DURATION_MINUTES} min`}
              </button>
            </div>
          </form>
        </div>
      )}

      {reschedulingOcc && (
        <RescheduleModal
          occurrence={reschedulingOcc}
          onClose={() => setReschedulingOcc(null)}
        />
      )}
    </div>
  );
};
