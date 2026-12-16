import {
  AlertCircle,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Play,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { useAvitta } from '../context/AvittaContext';
import {
  describeEvidenceRequirements,
  formatStopwatch,
  getElapsedMs,
  validateOccurrenceChecklistCompletion,
} from '../domain/evidenceRules';
import { formatDateBR, formatDateLongBR } from '../domain/scheduleEngine';
import type { ResolvedOccurrence } from '../types/avitta';
import { RescheduleModal } from './RescheduleModal';
import { TaskFormModal } from './TaskFormModal';

export const HojeView: React.FC = () => {
  const {
    nowMs,
    todayKey,
    todayOccurrences,
    allPendingUpToNow,
    settings,
    restrictionEval,
    setOverlay,
    confirmCompletion,
    removeExamples,
    loadOptionalExamples,
  } = useAvitta();

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [reschedulingOcc, setReschedulingOcc] =
    useState<ResolvedOccurrence | null>(null);
  const [blockedHintMap, setBlockedHintMap] = useState<
    Record<string, { isPersistenceError: boolean; messages: string[] }>
  >({});
  const [completingId, setCompletingId] = useState<string | null>(null);

  const dateLabel = useMemo(() => formatDateLongBR(new Date(nowMs)), [nowMs]);

  const completedTodayCount = useMemo(
    () => todayOccurrences.filter((o) => o.status === 'completed').length,
    [todayOccurrences]
  );
  const totalTodayCount = todayOccurrences.length;
  const progressPercent =
    totalTodayCount > 0
      ? Math.round((completedTodayCount / totalTodayCount) * 100)
      : 0;

  // Pendências: overdue / due up to now (including uncompleted from past days)
  const pendingDueList = useMemo(
    () => allPendingUpToNow.filter((o) => o.isDueNow),
    [allPendingUpToNow]
  );

  // Next activity: first pending occurrence today (preferring upcoming or first due)
  const nextActivity = useMemo(() => {
    const upcomingToday = todayOccurrences.find(
      (o) => o.status !== 'completed' && !o.isDueNow
    );
    if (upcomingToday) return upcomingToday;
    return pendingDueList[0] ?? null;
  }, [todayOccurrences, pendingDueList]);

  const handleChecklistToggle = async (occ: ResolvedOccurrence) => {
    if (occ.status === 'completed' || completingId === occ.id) return;

    const validation = validateOccurrenceChecklistCompletion(occ, Date.now());
    if (!validation.valid) {
      setBlockedHintMap((prev) => ({
        ...prev,
        [occ.id]: {
          isPersistenceError: false,
          messages: validation.missingReasons,
        },
      }));
      return;
    }

    setCompletingId(occ.id);
    try {
      const res = await confirmCompletion(occ);
      if (!res.ok) {
        const hasValidation = Boolean(
          res.missingReasons && res.missingReasons.length > 0
        );
        const messages = hasValidation
          ? res.missingReasons!
          : [
              res.error ??
                'Falha ao gravar a conclusão no armazenamento local. Tente novamente.',
            ];
        setBlockedHintMap((prev) => ({
          ...prev,
          [occ.id]: {
            isPersistenceError: !hasValidation,
            messages,
          },
        }));
      } else {
        setBlockedHintMap((prev) => {
          const copy = { ...prev };
          delete copy[occ.id];
          return copy;
        });
      }
    } finally {
      setCompletingId(null);
    }
  };

  const renderOccurrenceCard = (occ: ResolvedOccurrence, showDate = false) => {
    const isCompleted = occ.status === 'completed';
    const isRunning = occ.timerState.runningSince !== null;
    const elapsedMs = getElapsedMs(occ.timerState, nowMs);
    const missingHints = blockedHintMap[occ.id];

    return (
      <div
        key={`${showDate ? 'pend_' : 'chk_'}${occ.id}`}
        className={`bg-[#353941] rounded-2xl p-4 space-y-3 transition-opacity ${
          isCompleted ? 'opacity-75' : ''
        }`}
      >
        <div className="flex items-start gap-3">
          <button
            type="button"
            disabled={isCompleted || completingId === occ.id}
            onClick={() => void handleChecklistToggle(occ)}
            aria-label={
              isCompleted
                ? `${occ.title} concluída`
                : `Concluir ${occ.title}`
            }
            className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center shrink-0 transition-colors ${
              isCompleted
                ? 'bg-[#D7FF3F] text-[#111111]'
                : 'bg-[#22252B] hover:bg-[#2c3038] text-[#A8B0BC] border border-[#4B515C]'
            }`}
          >
            <Check className="w-5 h-5" aria-hidden="true" />
          </button>

          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#C4CAD4] tabular-nums">
              <span className="font-semibold text-[#D7FF3F]">
                {showDate && occ.scheduledDate !== todayKey
                  ? `${formatDateBR(occ.scheduledDate)} · ${occ.scheduledTime}`
                  : occ.scheduledTime}
              </span>
              <span aria-hidden="true">·</span>
              <span>{occ.durationMinutes} min</span>
              <span aria-hidden="true">·</span>
              <span>{describeEvidenceRequirements(occ.evidenceRules)}</span>
              {occ.isRescheduled && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-300">
                    Reagendada (de {formatDateBR(occ.originalDate)} às{' '}
                    {occ.originalTime})
                  </span>
                </>
              )}
              {occ.isExample && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#A8B0BC]">Exemplo</span>
                </>
              )}
            </div>

            <h3
              className={`font-display font-extrabold text-base leading-snug ${
                isCompleted ? 'line-through text-[#A8B0BC]' : 'text-white'
              }`}
            >
              {occ.title}
            </h3>

            {occ.description && (
              <p className="text-xs text-[#C4CAD4] line-clamp-2">
                {occ.description}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#A8B0BC] pt-0.5 tabular-nums">
              {isCompleted ? (
                <span className="text-[#D7FF3F] font-semibold">
                  {occ.isLate ? 'Concluída tardia' : 'Concluída'}
                </span>
              ) : isRunning ? (
                <span className="text-[#D7FF3F] font-semibold">
                  Em execução · {formatStopwatch(elapsedMs)}
                </span>
              ) : elapsedMs > 0 ? (
                <span className="text-white">
                  Pausada em {formatStopwatch(elapsedMs)}
                </span>
              ) : occ.isDueNow ? (
                <span className="text-amber-300 font-medium">
                  Horário atingido — aguardando início
                </span>
              ) : (
                <span>Programada</span>
              )}

              {occ.hasActiveEmergencyExit && occ.emergencyExitUntil && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-300">
                    Saída ativa ({formatStopwatch(occ.emergencyExitUntil - nowMs)})
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {missingHints && missingHints.messages.length > 0 && !isCompleted && (
          <div
            role="alert"
            className={`rounded-xl bg-[#22252B] border p-3 space-y-2 text-xs ${
              missingHints.isPersistenceError
                ? 'border-red-400/50 text-red-200'
                : 'border-amber-400/50 text-amber-200'
            }`}
          >
            <div className="flex items-start gap-2">
              <AlertCircle
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  missingHints.isPersistenceError ? 'text-red-300' : 'text-amber-300'
                }`}
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="font-semibold text-white">
                  {missingHints.isPersistenceError
                    ? 'Não foi possível gravar a conclusão:'
                    : 'O checklist não pode concluir sem evidência completa:'}
                </p>
                {missingHints.messages.map((h) => (
                  <p key={h}>• {h}</p>
                ))}
              </div>
            </div>
            {missingHints.isPersistenceError ? (
              <button
                type="button"
                disabled={completingId === occ.id}
                onClick={() => void handleChecklistToggle(occ)}
                className="min-h-[44px] w-full rounded-xl bg-[#D7FF3F] text-[#111111] font-bold text-xs flex items-center justify-center gap-1.5"
              >
                Tentar concluir novamente
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setOverlay({ type: 'execucao', occurrenceId: occ.id })}
                className="min-h-[44px] w-full rounded-xl bg-[#D7FF3F] text-[#111111] font-bold text-xs flex items-center justify-center gap-1.5"
              >
                <Play className="w-4 h-4" aria-hidden="true" />
                Abrir Execução e registrar evidência
              </button>
            )}
          </div>
        )}

        {!isCompleted && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() =>
                setOverlay({ type: 'execucao', occurrenceId: occ.id })
              }
              className="min-h-[44px] flex-1 px-3.5 rounded-xl bg-[#D7FF3F] hover:bg-[#c8f030] text-[#111111] font-bold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Play className="w-4 h-4" aria-hidden="true" />
              {isRunning || elapsedMs > 0 ? 'Continuar execução' : 'Executar'}
            </button>
            <button
              type="button"
              onClick={() => setReschedulingOcc(occ)}
              className="min-h-[44px] px-3.5 rounded-xl bg-[#22252B] hover:bg-[#2a2e36] text-white font-semibold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <CalendarClock className="w-4 h-4" aria-hidden="true" />
              Reagendar
            </button>
            {occ.isDueNow && (
              <button
                type="button"
                onClick={() =>
                  setOverlay({ type: 'disciplina', focusOccurrenceId: occ.id })
                }
                className="min-h-[44px] px-3 rounded-xl bg-[#22252B] hover:bg-[#2a2e36] text-[#D7FF3F] font-semibold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                Disciplina
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Top date + primary CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[#A8B0BC] capitalize">
            {dateLabel}
          </p>
          <h1 className="font-display font-extrabold text-2xl text-white tracking-tight mt-0.5">
            Hoje
          </h1>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateModal(true)}
          className="min-h-[46px] px-4 rounded-2xl bg-[#D7FF3F] hover:bg-[#c8f030] text-[#111111] font-bold text-sm flex items-center justify-center gap-2 whitespace-nowrap shrink-0 active:scale-[0.98] transition-transform"
        >
          <Plus className="w-5 h-5" aria-hidden="true" />
          Novo compromisso
        </button>
      </div>

      {/* Examples management notice when active */}
      {settings.examplesActive && (
        <div className="bg-[#22252B] border border-[#353941] rounded-2xl p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Sparkles
              className="w-4 h-4 text-[#D7FF3F] shrink-0"
              aria-hidden="true"
            />
            <p className="text-xs text-[#C4CAD4]">
              Exemplos opcionais estão visíveis para teste.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void removeExamples()}
            className="min-h-[44px] px-3 rounded-xl bg-[#353941] hover:bg-[#414650] text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            Remover exemplos
          </button>
        </div>
      )}

      {/* Progress & Next Activity Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section
          aria-label="Progresso do dia"
          className="bg-[#353941] rounded-2xl p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#C4CAD4]">
              Progresso do dia
            </span>
            <span className="font-display font-extrabold text-xl text-[#D7FF3F] tabular-nums">
              {progressPercent}%
            </span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-[#22252B] overflow-hidden">
            <div
              className="h-full bg-[#D7FF3F] rounded-full transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <p className="text-xs text-[#C4CAD4] tabular-nums">
            {completedTodayCount} de {totalTodayCount}{' '}
            {totalTodayCount === 1
              ? 'compromisso concluído'
              : 'compromissos concluídos'}
          </p>
        </section>

        <section
          aria-label="Próxima atividade"
          className="bg-[#353941] rounded-2xl p-4 flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#C4CAD4]">
              Próxima atividade
            </span>
            {restrictionEval.barrierActive && (
              <button
                type="button"
                onClick={() => setOverlay({ type: 'disciplina' })}
                className="text-xs font-semibold text-[#D7FF3F] underline underline-offset-2"
              >
                Abrir Modo Disciplina
              </button>
            )}
          </div>

          {nextActivity ? (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-display font-extrabold text-base text-white truncate">
                  {nextActivity.title}
                </p>
                <p className="text-xs text-[#D7FF3F] tabular-nums mt-0.5">
                  {nextActivity.scheduledDate !== todayKey
                    ? `${formatDateBR(nextActivity.scheduledDate)} · `
                    : ''}
                  {nextActivity.scheduledTime} · {nextActivity.durationMinutes} min
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setOverlay({ type: 'execucao', occurrenceId: nextActivity.id })
                }
                className="min-h-[44px] px-3.5 rounded-xl bg-[#D7FF3F] text-[#111111] font-bold text-xs flex items-center gap-1.5 shrink-0"
              >
                <Play className="w-4 h-4" aria-hidden="true" />
                Iniciar
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs text-[#A8B0BC]">
              <CheckCircle2 className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
              <span>Nenhuma atividade pendente para agora.</span>
            </div>
          )}
        </section>
      </div>

      {/* Pending / Overdue Section */}
      {pendingDueList.length > 0 && (
        <section aria-label="Pendências no horário ou atrasadas" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display font-extrabold text-base text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
              Pendências ({pendingDueList.length})
            </h2>
            <button
              type="button"
              onClick={() => setOverlay({ type: 'disciplina' })}
              className="min-h-[44px] px-3 rounded-xl bg-[#22252B] hover:bg-[#353941] text-[#D7FF3F] text-xs font-semibold whitespace-nowrap"
            >
              Testar Disciplina
            </button>
          </div>
          <div className="space-y-3">
            {pendingDueList.map((occ) => renderOccurrenceCard(occ, true))}
          </div>
        </section>
      )}

      {/* Checklist in chronological time order */}
      <section aria-label="Checklist de hoje" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display font-extrabold text-base text-white">
            Checklist do dia
          </h2>
          <span className="text-xs text-[#A8B0BC] tabular-nums">
            {todayOccurrences.length}{' '}
            {todayOccurrences.length === 1 ? 'item' : 'itens'}
          </span>
        </div>

        {todayOccurrences.length === 0 ? (
          <div className="bg-[#353941] rounded-2xl p-6 text-center space-y-3">
            <p className="font-display font-extrabold text-base text-white">
              Sua agenda de hoje está livre
            </p>
            <p className="text-xs text-[#C4CAD4] max-w-sm mx-auto leading-relaxed">
              Crie um compromisso real para testar o ciclo completo de lembrete,
              disciplina e evidência, ou carregue exemplos opcionais.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="min-h-[44px] w-full sm:w-auto px-4 rounded-xl bg-[#D7FF3F] text-[#111111] font-bold text-xs flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Criar primeiro compromisso
              </button>
              {!settings.examplesActive && (
                <button
                  type="button"
                  onClick={() => void loadOptionalExamples()}
                  className="min-h-[44px] w-full sm:w-auto px-4 rounded-xl bg-[#22252B] text-white font-semibold text-xs"
                >
                  Carregar exemplos opcionais
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {todayOccurrences.map((occ) => renderOccurrenceCard(occ, false))}
          </div>
        )}
      </section>

      {showCreateModal && (
        <TaskFormModal onClose={() => setShowCreateModal(false)} />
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
