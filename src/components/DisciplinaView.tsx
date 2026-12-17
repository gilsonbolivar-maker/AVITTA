import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  HelpCircle,
  Play,
  Shield,
  Smartphone,
} from 'lucide-react';
import React, { useState } from 'react';
import { DISCIPLINE_CONFIG } from '../config/disciplineConfig';
import { useAvitta } from '../context/AvittaContext';
import { describeEvidenceRequirements, formatStopwatch } from '../domain/evidenceRules';
import { formatDateBR } from '../domain/scheduleEngine';
import { isNativeAndroid } from '../services/nativeBlocker';
import { restrictionController } from '../services/restrictionService';
import type { ResolvedOccurrence } from '../types/avitta';
import { NativeBlockerCard } from './NativeBlockerCard';
import { RescheduleModal } from './RescheduleModal';
import { XiaomiGuideModal } from './XiaomiGuideModal';

interface DisciplinaViewProps {
  asModal?: boolean;
  focusOccurrenceId?: string;
  initialSimulatedApp?: string;
  onCloseModal?: () => void;
}

export const DisciplinaView: React.FC<DisciplinaViewProps> = ({
  asModal = false,
  initialSimulatedApp,
  onCloseModal,
}) => {
  const {
    allPendingUpToNow,
    settings,
    nowMs,
    restrictionEval,
    openExecution,
    startOrResumeTimer,
    activateEmergencyExit,
    updateSettings,
    setActiveTab,
  } = useAvitta();

  const isNative = isNativeAndroid();

  const [simulatedResult, setSimulatedResult] = useState<{
    appName: string;
    blocked: boolean;
    message: string;
  } | null>(() => {
    if (!initialSimulatedApp || isNative) return null;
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

  const [rescheduleState, setRescheduleState] = useState<{
    occurrence: ResolvedOccurrence;
    initialFocus: 'time' | 'date';
  } | null>(null);
  const [exitTargetOcc, setExitTargetOcc] =
    useState<ResolvedOccurrence | null>(null);
  const [exitReason, setExitReason] = useState('');
  const [exitError, setExitError] = useState<string | null>(null);
  const [exitBusy, setExitBusy] = useState(false);
  const [showXiaomiGuide, setShowXiaomiGuide] = useState(false);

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
        ? `Simulação: ${appName} pausado pelo Modo Disciplina até concluir ou reagendar.`
        : res.evaluation.exemptedByEmergencyExit.length > 0
        ? `Simulação: ${appName} liberado durante saída de emergência ativa.`
        : `Simulação: ${appName} liberado (nenhuma pendência vencida ativa).`,
    });
  };

  const handleStartTask = async (occ: ResolvedOccurrence) => {
    await startOrResumeTimer(occ);
    if (onCloseModal) {
      // Ao iniciar a partir de um modal aberto da Execução, volta para a Execução preservando origem
      onCloseModal();
    } else {
      openExecution(occ);
    }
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

  const content = (
    <div className="space-y-5">
      {!asModal && (
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="font-display font-extrabold text-2xl text-[#FFFFFF] tracking-tight">
              Disciplina
            </h1>
            <p className="text-xs text-[#B8BEC8] mt-0.5">
              Pausa voluntária de distrações enquanto houver compromisso vencido.
            </p>
          </div>
          {isNative && (
            <button
              type="button"
              onClick={() => setShowXiaomiGuide(true)}
              className="min-h-[44px] px-3 rounded-2xl bg-[#353941] text-[#D7FF3F] text-xs font-bold flex items-center gap-1.5 shrink-0"
            >
              <HelpCircle className="w-4 h-4" aria-hidden="true" />
              Xiaomi 12 Lite
            </button>
          )}
        </div>
      )}

      {/* Card principal de status real / navegador */}
      <NativeBlockerCard onOpenXiaomiGuide={() => setShowXiaomiGuide(true)} />

      {/* Controle voluntário + apps escolhidos */}
      <section className="rounded-3xl bg-[#353941] p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-extrabold text-sm text-[#FFFFFF]">
              Barreira voluntária
            </h2>
            <p className="text-xs text-[#B8BEC8] mt-0.5">
              Você pode ligar ou desligar a qualquer momento.
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={settings.disciplineSimulationEnabled}
            aria-label="Alternar barreira voluntária"
            onClick={() =>
              void updateSettings({
                disciplineSimulationEnabled: !settings.disciplineSimulationEnabled,
              })
            }
            className={`relative inline-flex h-9 w-16 shrink-0 cursor-pointer rounded-full p-1 transition-colors ${
              settings.disciplineSimulationEnabled
                ? 'bg-[#D7FF3F]'
                : 'bg-[#25282E] border border-[#4B515C]'
            }`}
          >
            <span
              className={`inline-block h-7 w-7 rounded-full transition-transform ${
                settings.disciplineSimulationEnabled
                  ? 'translate-x-7 bg-[#111111]'
                  : 'translate-x-0 bg-[#8E95A2]'
              }`}
            />
          </button>
        </div>

        <div className="border-t border-[#454A54] pt-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#FFFFFF]">
              Apps escolhidos para pausar ({settings.distractions.length})
            </span>
            <button
              type="button"
              onClick={() => {
                if (onCloseModal) onCloseModal();
                setActiveTab('ajustes');
              }}
              className="text-xs font-bold text-[#D7FF3F] underline underline-offset-2 min-h-[36px] px-1"
            >
              Editar lista em Ajustes
            </button>
          </div>

          {settings.distractions.length === 0 ? (
            <p className="text-xs text-[#B8BEC8]">
              Nenhum aplicativo selecionado.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {settings.distractions.map((app) => (
                <span
                  key={app}
                  className="px-2.5 py-1 rounded-xl bg-[#25282E] text-xs font-semibold text-[#FFFFFF]"
                >
                  {app}
                </span>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Resultado da simulação (somente fora do APK Android) */}
      {!isNative && simulatedResult && (
        <div
          role="alert"
          className={`rounded-3xl p-4 border ${
            simulatedResult.blocked
              ? 'bg-red-950/50 border-red-400/50'
              : 'bg-[#353941] border-[#D7FF3F]/50'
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
              <p className="text-sm font-bold text-[#FFFFFF]">
                {simulatedResult.message}
              </p>
              <p className="text-xs text-[#B8BEC8]">
                {simulatedResult.blocked
                  ? 'Conclua a tarefa com foto, troque o horário para o futuro ou use uma saída de emergência.'
                  : 'Quando houver um compromisso vencido sem conclusão, a barreira voltará a atuar.'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Saídas de emergência em andamento */}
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
                className="bg-[#353941] border border-[#D7FF3F]/50 rounded-3xl p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#FFFFFF] truncate">
                      {occ.title}
                    </p>
                    <p className="text-xs text-[#B8BEC8]">
                      A barreira retoma automaticamente se ainda estiver pendente ao zerar.
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="block text-[11px] text-[#B8BEC8]">Restante</span>
                    <span className="font-display font-extrabold text-xl text-[#D7FF3F] tabular-nums">
                      {formatStopwatch(remainingMs)}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleStartTask(occ)}
                    className="min-h-[48px] px-4 rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-xs flex items-center gap-1.5"
                  >
                    <Play className="w-4 h-4" aria-hidden="true" />
                    Iniciar agora
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setRescheduleState({ occurrence: occ, initialFocus: 'time' })
                    }
                    className="min-h-[48px] px-3.5 rounded-2xl bg-[#25282E] text-[#FFFFFF] font-semibold text-xs flex items-center gap-1.5"
                  >
                    <CalendarClock className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                    Trocar horário
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Motivo da pausa / Pendências ativas */}
      <section className="space-y-3" aria-label="Pendências que ativam a barreira">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display font-extrabold text-base text-[#FFFFFF] flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
            Motivo da pausa ({blocking.length})
          </h2>
          <span className="text-xs font-semibold text-[#B8BEC8] tabular-nums">
            {blocking.length > 0 ? 'Bloqueio em vigor' : 'Sem bloqueio ativo'}
          </span>
        </div>

        {blocking.length === 0 ? (
          <div className="bg-[#353941] rounded-3xl p-5 text-center space-y-2">
            <CheckCircle2
              className="w-8 h-8 text-[#D7FF3F] mx-auto"
              aria-hidden="true"
            />
            <p className="text-sm font-bold text-[#FFFFFF]">
              Nenhuma pendência vencida segurando aplicativos agora.
            </p>
            <p className="text-xs text-[#B8BEC8]">
              Quando chegar o horário de um compromisso real, a pausa entrará em ação até a foto de conclusão ser confirmada.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {blocking.map((occ) => (
              <div
                key={occ.id}
                className="bg-[#353941] border border-red-400/50 rounded-3xl p-4 space-y-3.5"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#D7FF3F] tabular-nums">
                      {formatDateBR(occ.scheduledDate)} · {occ.scheduledTime} ·{' '}
                      {occ.durationMinutes} min
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-red-950/70 text-red-200 text-[11px] font-bold">
                      {occ.status === 'in_progress' ? 'Em execução' : 'Atrasada'}
                    </span>
                  </div>
                  <h3 className="font-display font-extrabold text-base text-[#FFFFFF]">
                    {occ.title}
                  </h3>
                  <p className="text-xs text-[#B8BEC8]">
                    Comprovação: {describeEvidenceRequirements(occ.evidenceRules)}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleStartTask(occ)}
                    className="min-h-[48px] flex-1 min-w-[120px] px-4 rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-xs flex items-center justify-center gap-1.5"
                  >
                    <Play className="w-4 h-4" aria-hidden="true" />
                    Iniciar
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setRescheduleState({ occurrence: occ, initialFocus: 'time' })
                    }
                    className="min-h-[48px] px-3.5 rounded-2xl bg-[#25282E] text-[#FFFFFF] font-semibold text-xs flex items-center justify-center gap-1.5"
                  >
                    <Clock className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                    Trocar horário
                  </button>
                  <button
                    type="button"
                    disabled={occ.emergencyExitUsed}
                    onClick={() => {
                      setExitError(null);
                      setExitTargetOcc(occ);
                    }}
                    className="min-h-[48px] px-3.5 rounded-2xl bg-[#25282E] text-amber-200 font-semibold text-xs flex items-center justify-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <Clock className="w-4 h-4" aria-hidden="true" />
                    {occ.emergencyExitUsed
                      ? 'Saída já usada (1x)'
                      : `Saída ${DISCIPLINE_CONFIG.EMERGENCY_EXIT_DURATION_MINUTES}m`}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Simulador de navegador (nunca exibido dentro do APK Android) */}
      {!isNative && (
        <section className="bg-[#353941] rounded-3xl p-4 space-y-3">
          <div>
            <h2 className="font-display font-extrabold text-sm text-[#FFFFFF] flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
              Testar simulação no navegador
            </h2>
            <p className="text-xs text-[#B8BEC8] mt-1">
              Como o navegador não bloqueia outros aplicativos de verdade, toque abaixo para simular a tela de pausa.
            </p>
          </div>

          {settings.distractions.length === 0 ? (
            <p className="text-xs text-[#8E95A2]">
              Nenhuma distração configurada. Adicione itens em Ajustes.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {settings.distractions.map((app) => (
                <button
                  key={app}
                  type="button"
                  onClick={() => handleSimulateApp(app)}
                  className="min-h-[44px] px-3.5 py-2 rounded-2xl bg-[#25282E] text-[#FFFFFF] text-xs font-semibold"
                >
                  Simular abertura do {app}
                </button>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );

  return (
    <>
      {asModal ? (
        <div className="fixed inset-0 z-50 bg-[#111111] text-[#FFFFFF] flex flex-col overflow-hidden pt-safe pb-safe">
          <div className="border-b border-[#353941] bg-[#181A1F] px-4 min-h-[56px] flex items-center justify-between gap-3 shrink-0">
            <button
              type="button"
              onClick={onCloseModal}
              className="min-h-[48px] px-2 -ml-2 rounded-xl flex items-center gap-2 text-sm font-bold text-[#FFFFFF]"
            >
              <ArrowLeft className="w-5 h-5" aria-hidden="true" />
              Voltar
            </button>
            <h1 className="font-display font-extrabold text-base text-[#FFFFFF] truncate">
              Disciplina
            </h1>
            <button
              type="button"
              onClick={() => setShowXiaomiGuide(true)}
              className="min-h-[44px] px-2.5 rounded-xl bg-[#353941] text-[#D7FF3F] text-xs font-bold"
            >
              Guia
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-4 py-5">
            <div className="max-w-2xl mx-auto pb-8">{content}</div>
          </div>
        </div>
      ) : (
        content
      )}

      {/* Modal de Saída de emergência (10 min, 1x por ocorrência) */}
      {exitTargetOcc && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="exit-modal-title"
        >
          <form
            onSubmit={handleConfirmExit}
            className="w-full sm:max-w-md bg-[#111111] border border-[#353941] rounded-t-3xl sm:rounded-3xl p-5 space-y-4 pb-safe text-[#FFFFFF]"
          >
            <div className="space-y-1">
              <h3
                id="exit-modal-title"
                className="font-display font-extrabold text-lg text-[#FFFFFF]"
              >
                Saída de emergência ({DISCIPLINE_CONFIG.EMERGENCY_EXIT_DURATION_MINUTES} min)
              </h3>
              <p className="text-xs text-[#B8BEC8] leading-relaxed">
                Uso único nesta ocorrência ({exitTargetOcc.title}). O uso fica registrado no Histórico e não conclui nem apaga a tarefa.
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="exit-reason-input"
                className="block text-xs font-bold text-[#FFFFFF]"
              >
                Motivo (opcional)
              </label>
              <input
                id="exit-reason-input"
                type="text"
                value={exitReason}
                onChange={(e) => setExitReason(e.target.value)}
                placeholder="Ex.: Responder mensagem urgente"
                className="w-full min-h-[48px] rounded-2xl bg-[#25282E] border border-[#4B515C] focus:border-[#D7FF3F] focus:outline-none px-3.5 text-sm text-[#FFFFFF] placeholder:text-[#8E95A2]"
              />
            </div>

            {exitError && (
              <p className="text-xs text-red-300 font-semibold">{exitError}</p>
            )}

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setExitTargetOcc(null);
                  setExitReason('');
                }}
                className="flex-1 min-h-[48px] rounded-2xl bg-[#353941] text-[#FFFFFF] font-semibold text-sm"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={exitBusy}
                className="flex-1 min-h-[48px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-sm disabled:opacity-60"
              >
                {exitBusy
                  ? 'Liberando...'
                  : `Liberar ${DISCIPLINE_CONFIG.EMERGENCY_EXIT_DURATION_MINUTES} min`}
              </button>
            </div>
          </form>
        </div>
      )}

      {rescheduleState && (
        <RescheduleModal
          occurrence={rescheduleState.occurrence}
          initialFocus={rescheduleState.initialFocus}
          onClose={() => setRescheduleState(null)}
        />
      )}

      {showXiaomiGuide && (
        <XiaomiGuideModal onClose={() => setShowXiaomiGuide(false)} />
      )}
    </>
  );
};
