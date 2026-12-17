import {
  AlertCircle,
  Bell,
  Calendar,
  CalendarClock,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  FileUp,
  Play,
  Plus,
  Shield,
  Sparkles,
  Trash2,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { useAvitta } from '../context/AvittaContext';
import {
  describeEvidenceRequirements,
  formatStopwatch,
  getElapsedMs,
} from '../domain/evidenceRules';
import { getFirstName } from '../domain/profileValidation';
import {
  addDaysToKey,
  formatDateBR,
  formatDateLongBR,
  getWeekDatesMonToSun,
  parseLocalDateKey,
  resolveOccurrencesInRange,
} from '../domain/scheduleEngine';
import { isNativeAndroid } from '../services/nativeBlocker';
import {
  getCameraPermissionState,
  getNotificationPermissionStateAsync,
  PermissionVisualState,
  requestCameraPermissionOnUserAction,
  requestNotificationPermissionOnUserAction,
} from '../services/notificationsService';
import type { ResolvedOccurrence } from '../types/avitta';
import { RescheduleModal } from './RescheduleModal';
import { TaskFormModal } from './TaskFormModal';

const WEEKDAY_MIN_LABELS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function getGreetingByHour(hour: number): string {
  if (hour < 12) return 'Bom dia';
  if (hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

interface HojeViewProps {
  onOpenQuickCreate?: () => void;
}

export const HojeView: React.FC<HojeViewProps> = ({ onOpenQuickCreate }) => {
  const {
    nowMs,
    todayKey,
    selectedDate,
    setSelectedDate,
    series,
    occurrences,
    allPendingUpToNow,
    settings,
    nativeStatus,
    refreshNativeStatus,
    openExecution,
    setActiveTab,
    setOverlay,
    removeExamples,
    loadOptionalExamples,
  } = useAvitta();

  const [rescheduleState, setRescheduleState] = useState<{
    occurrence: ResolvedOccurrence;
    initialFocus: 'time' | 'date';
  } | null>(null);
  const [editingTask, setEditingTask] = useState<{
    occ: ResolvedOccurrence;
  } | null>(null);
  const [showFullCreate, setShowFullCreate] = useState(false);

  const [camPerm, setCamPerm] = useState<PermissionVisualState>('prompt');
  const [notifPerm, setNotifPerm] = useState<PermissionVisualState>('prompt');

  const isNative = isNativeAndroid();

  useEffect(() => {
    void getCameraPermissionState().then(setCamPerm);
    void getNotificationPermissionStateAsync().then(setNotifPerm);
  }, [nativeStatus]);

  const firstName = getFirstName(settings.userProfile);
  const greeting = useMemo(() => {
    const base = getGreetingByHour(new Date(nowMs).getHours());
    return firstName ? `${base}, ${firstName}` : base;
  }, [nowMs, firstName]);

  const weekDates = useMemo(() => getWeekDatesMonToSun(selectedDate), [selectedDate]);

  // Calcula ocorrências da semana exibida para mostrar pontos indicadores e lista do dia selecionado
  const weekOccurrences = useMemo(() => {
    if (weekDates.length === 0) return [];
    return resolveOccurrencesInRange(
      series,
      occurrences,
      weekDates[0],
      weekDates[weekDates.length - 1],
      nowMs
    );
  }, [series, occurrences, weekDates, nowMs]);

  const dayCountsMap = useMemo(() => {
    const map = new Map<string, { total: number; pending: number }>();
    for (const occ of weekOccurrences) {
      const cur = map.get(occ.scheduledDate) ?? { total: 0, pending: 0 };
      cur.total += 1;
      if (occ.status !== 'completed') cur.pending += 1;
      map.set(occ.scheduledDate, cur);
    }
    return map;
  }, [weekOccurrences]);

  const dayOccurrences = useMemo(
    () =>
      weekOccurrences
        .filter((o) => o.scheduledDate === selectedDate)
        .sort((a, b) => a.scheduledTime.localeCompare(b.scheduledTime)),
    [weekOccurrences, selectedDate]
  );

  // Pendências de dias anteriores ao dia de hoje, excluindo qualquer item já exibido na lista do dia selecionado
  const pastDayPendings = useMemo(
    () =>
      allPendingUpToNow.filter(
        (o) =>
          o.status !== 'completed' &&
          o.scheduledDate < todayKey &&
          o.scheduledDate !== selectedDate
      ),
    [allPendingUpToNow, todayKey, selectedDate]
  );

  const completedDayCount = useMemo(
    () => dayOccurrences.filter((o) => o.status === 'completed').length,
    [dayOccurrences]
  );
  const totalDayCount = dayOccurrences.length;
  const progressPercent =
    totalDayCount > 0 ? Math.round((completedDayCount / totalDayCount) * 100) : 0;
  const allDoneToday = totalDayCount > 0 && completedDayCount === totalDayCount;

  const selectedDateLabel = useMemo(
    () => formatDateLongBR(parseLocalDateKey(selectedDate)),
    [selectedDate]
  );

  const needsCamPerm = camPerm !== 'granted' && camPerm !== 'unsupported';
  const needsNotifPerm = notifPerm !== 'granted' && notifPerm !== 'unsupported';
  const needsAccPerm = isNative && !nativeStatus?.serviceEnabled;
  const showResumePermissionsCard = needsCamPerm || needsNotifPerm || needsAccPerm;

  const seriesMap = useMemo(() => new Map(series.map((s) => [s.id, s])), [series]);

  const handleCreateClick = () => {
    if (onOpenQuickCreate) {
      onOpenQuickCreate();
    } else {
      setShowFullCreate(true);
    }
  };

  const renderOccurrenceCard = (
    occ: ResolvedOccurrence,
    index: number,
    list: ResolvedOccurrence[],
    showDateBadge = false
  ) => {
    const isCompleted = occ.status === 'completed';
    const isRunning = occ.timerState.runningSince !== null;
    const elapsedMs = getElapsedMs(occ.timerState, nowMs);
    const isOverdue = !isCompleted && occ.isDueNow;

    // Âncora caso o usuário conclua e a linha mude/saia por filtro futuro
    const nextPending =
      list.slice(index + 1).find((item) => item.status !== 'completed') ??
      list.find((item, idx) => idx !== index && item.status !== 'completed');

    return (
      <article
        key={`${showDateBadge ? 'past_' : 'day_'}${occ.id}`}
        data-occ-id={occ.id}
        className={`rounded-2xl bg-[#353941] border p-4 space-y-3 transition-opacity ${
          isCompleted
            ? 'border-[#353941] opacity-85'
            : isOverdue
            ? 'border-red-400/60'
            : 'border-[#454A54]'
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              isCompleted
                ? 'bg-[#D7FF3F] text-[#111111]'
                : isOverdue
                ? 'bg-red-950/70 text-red-300 border border-red-400/40'
                : 'bg-[#25282E] text-[#D7FF3F]'
            }`}
            aria-hidden="true"
          >
            {isCompleted ? (
              <CheckCircle2 className="w-5 h-5" />
            ) : isOverdue ? (
              <AlertCircle className="w-5 h-5" />
            ) : (
              <Clock className="w-5 h-5" />
            )}
          </div>

          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums">
              <span className="font-extrabold text-[#D7FF3F]">
                {showDateBadge
                  ? `${formatDateBR(occ.scheduledDate)} · ${occ.scheduledTime}`
                  : occ.scheduledTime}
              </span>
              <span className="text-[#8E95A2]" aria-hidden="true">
                ·
              </span>
              <span className="text-[#FFFFFF]">{occ.durationMinutes} min</span>
              <span className="text-[#8E95A2]" aria-hidden="true">
                ·
              </span>
              <span className="text-[#B8BEC8]">
                {describeEvidenceRequirements(occ.evidenceRules)}
              </span>
              {occ.isRescheduled && (
                <span className="text-amber-300 font-semibold">
                  · Reagendada (de {formatDateBR(occ.originalDate)} às{' '}
                  {occ.originalTime})
                </span>
              )}
              {occ.isExample && (
                <span className="px-2 py-0.5 rounded-lg bg-[#25282E] text-[#B8BEC8] text-[10px] font-semibold">
                  Exemplo
                </span>
              )}
            </div>

            <div className="flex items-start justify-between gap-2">
              <h3
                className={`font-display font-extrabold text-base leading-snug ${
                  isCompleted ? 'line-through text-[#B8BEC8]' : 'text-[#FFFFFF]'
                }`}
              >
                {occ.title}
              </h3>

              <button
                type="button"
                onClick={() => setEditingTask({ occ })}
                aria-label={`Editar ou excluir ${occ.title}`}
                className="min-w-[40px] min-h-[40px] -mt-1 -mr-1 rounded-xl text-[#B8BEC8] hover:text-[#FFFFFF] hover:bg-[#25282E] flex items-center justify-center shrink-0"
              >
                <Edit3 className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {occ.description && (
              <p className="text-xs text-[#B8BEC8] line-clamp-2">{occ.description}</p>
            )}

            {/* Estado legível no próprio cartão */}
            <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs tabular-nums">
              {isCompleted ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#D7FF3F] text-[#111111] font-extrabold text-[11px]">
                  {occ.isLate ? 'Concluída tardia' : 'Concluída'}
                </span>
              ) : isRunning ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#D7FF3F]/20 text-[#D7FF3F] font-bold text-[11px]">
                  Em execução · {formatStopwatch(elapsedMs)}
                </span>
              ) : elapsedMs > 0 ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#25282E] text-[#FFFFFF] font-semibold text-[11px]">
                  Pausada em {formatStopwatch(elapsedMs)}
                </span>
              ) : isOverdue ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-red-950/70 border border-red-400/50 text-red-200 font-extrabold text-[11px]">
                  Atrasada · aguardando início
                </span>
              ) : (
                <span className="text-[#B8BEC8] text-[11px]">Programada</span>
              )}

              {occ.hasActiveEmergencyExit && occ.emergencyExitUntil && (
                <span className="text-amber-300 font-semibold text-[11px]">
                  Saída 10m ({formatStopwatch(occ.emergencyExitUntil - nowMs)})
                </span>
              )}
            </div>
          </div>
        </div>

        {!isCompleted && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() =>
                openExecution(occ, {
                  anchorOccurrenceId: nextPending?.id,
                })
              }
              className="min-h-[48px] flex-1 min-w-[120px] px-4 rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-[0.98] transition-transform"
            >
              <Play className="w-4 h-4" aria-hidden="true" />
              {isRunning || elapsedMs > 0 ? 'Continuar' : 'Iniciar'}
            </button>

            <button
              type="button"
              onClick={() =>
                setRescheduleState({ occurrence: occ, initialFocus: 'time' })
              }
              className="min-h-[48px] px-3.5 rounded-2xl bg-[#25282E] hover:bg-[#1E2126] text-[#FFFFFF] font-semibold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Clock className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
              Trocar horário
            </button>

            <button
              type="button"
              onClick={() =>
                setRescheduleState({ occurrence: occ, initialFocus: 'date' })
              }
              className="min-h-[48px] px-3.5 rounded-2xl bg-[#25282E] hover:bg-[#1E2126] text-[#FFFFFF] font-semibold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <CalendarClock className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
              Trocar dia
            </button>
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="space-y-5">
      {/* Saudação personalizada */}
      <section className="space-y-1.5">
        <h1 className="font-display font-extrabold text-2xl text-[#FFFFFF] tracking-tight">
          {greeting}
        </h1>
        <p className="text-sm text-[#B8BEC8]">
          Você assumiu um compromisso. O AVITTA vai ajudar você a cumprir.
        </p>
      </section>

      {/* Atalho retomável de permissões / Configurar bloqueio */}
      {showResumePermissionsCard && (
        <section
          aria-label="Configurações pendentes do aparelho"
          className="rounded-3xl bg-[#353941] border border-[#454A54] p-4 space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="font-display font-extrabold text-sm text-[#FFFFFF]">
                Permissões e bloqueio do aparelho
              </h2>
              <p className="text-xs text-[#B8BEC8] mt-0.5">
                Você pode consultar sua agenda normalmente ou ativar quando preferir:
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {needsCamPerm && (
              <button
                type="button"
                onClick={async () => {
                  setCamPerm(await requestCameraPermissionOnUserAction());
                  if (isNative) void refreshNativeStatus();
                }}
                className="min-h-[48px] px-3.5 rounded-2xl bg-[#25282E] text-[#FFFFFF] text-xs font-bold flex items-center gap-2"
              >
                <Camera className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                Autorizar câmera
              </button>
            )}

            {needsNotifPerm && (
              <button
                type="button"
                onClick={async () => {
                  setNotifPerm(await requestNotificationPermissionOnUserAction());
                  if (isNative) void refreshNativeStatus();
                }}
                className="min-h-[48px] px-3.5 rounded-2xl bg-[#25282E] text-[#FFFFFF] text-xs font-bold flex items-center gap-2"
              >
                <Bell className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                Autorizar notificações
              </button>
            )}

            {needsAccPerm && (
              <button
                type="button"
                onClick={() => setActiveTab('disciplina')}
                className="min-h-[48px] px-4 rounded-2xl bg-[#D7FF3F] text-[#111111] text-xs font-extrabold flex items-center gap-2"
              >
                <Shield className="w-4 h-4" aria-hidden="true" />
                Configurar bloqueio
              </button>
            )}
          </div>
        </section>
      )}

      {/* Faixa semanal selecionável + Resumo e barra percentual do dia */}
      <section
        aria-label="Calendário semanal e progresso"
        className="rounded-3xl bg-[#353941] p-4 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSelectedDate(addDaysToKey(selectedDate, -7))}
            aria-label="Semana anterior"
            className="min-w-[48px] min-h-[48px] rounded-2xl bg-[#25282E] text-[#FFFFFF] flex items-center justify-center"
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          <div className="text-center min-w-0 flex-1">
            <p className="text-xs font-bold text-[#FFFFFF] capitalize truncate">
              {selectedDateLabel}
            </p>
            {selectedDate !== todayKey && (
              <button
                type="button"
                onClick={() => setSelectedDate(todayKey)}
                className="mt-1 min-h-[32px] px-3 rounded-xl bg-[#D7FF3F] text-[#111111] text-[11px] font-extrabold"
              >
                Voltar para hoje
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSelectedDate(addDaysToKey(selectedDate, 7))}
            aria-label="Próxima semana"
            className="min-w-[48px] min-h-[48px] rounded-2xl bg-[#25282E] text-[#FFFFFF] flex items-center justify-center"
          >
            <ChevronRight className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* 7 dias (Seg a Dom) */}
        <div className="grid grid-cols-7 gap-1.5">
          {weekDates.map((dk) => {
            const dObj = parseLocalDateKey(dk);
            const weekdayName = WEEKDAY_MIN_LABELS[dObj.getDay()];
            const dayNum = dk.slice(-2);
            const isSelected = dk === selectedDate;
            const isToday = dk === todayKey;
            const counts = dayCountsMap.get(dk);

            return (
              <button
                key={dk}
                type="button"
                onClick={() => setSelectedDate(dk)}
                aria-pressed={isSelected}
                aria-label={`${weekdayName} ${formatDateBR(dk)}`}
                className={`min-h-[58px] rounded-2xl flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  isSelected
                    ? 'bg-[#D7FF3F] text-[#111111]'
                    : isToday
                    ? 'bg-[#25282E] text-[#FFFFFF] border border-[#D7FF3F]/60'
                    : 'bg-[#25282E] text-[#FFFFFF]'
                }`}
              >
                <span
                  className={`text-[10px] font-semibold ${
                    isSelected ? 'text-[#111111]' : 'text-[#B8BEC8]'
                  }`}
                >
                  {weekdayName}
                </span>
                <span className="font-display font-extrabold text-sm tabular-nums">
                  {Number(dayNum)}
                </span>
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    !counts
                      ? 'bg-transparent'
                      : isSelected
                      ? 'bg-[#111111]'
                      : counts.pending > 0
                      ? 'bg-[#D7FF3F]'
                      : 'bg-[#8E95A2]'
                  }`}
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>

        {/* Resumo e barra de conclusões reais */}
        <div className="rounded-2xl bg-[#25282E] p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#B8BEC8] tabular-nums">
              {completedDayCount} de {totalDayCount}{' '}
              {totalDayCount === 1
                ? 'compromisso concluído'
                : 'compromissos concluídos'}
            </span>
            <span className="font-display font-extrabold text-lg text-[#D7FF3F] tabular-nums">
              {progressPercent}%
            </span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-[#111111] overflow-hidden">
            <div
              className="h-full bg-[#D7FF3F] rounded-full transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          {pastDayPendings.length > 0 && (
            <p className="text-[11px] text-amber-300">
              {pastDayPendings.length}{' '}
              {pastDayPendings.length === 1
                ? 'pendência de dia anterior listada abaixo'
                : 'pendências de dias anteriores listadas abaixo'}{' '}
              (sem inflar o progresso do dia).
            </p>
          )}
        </div>
      </section>

      {/* Aviso de exemplos opcionais (sem bloqueio real) */}
      {settings.examplesActive && (
        <div className="rounded-2xl bg-[#353941] border border-[#454A54] p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Sparkles className="w-4 h-4 text-[#D7FF3F] shrink-0" aria-hidden="true" />
            <p className="text-xs text-[#B8BEC8]">
              Tarefas de exemplo ativas para teste (não ativam bloqueio real de apps).
            </p>
          </div>
          <button
            type="button"
            onClick={() => void removeExamples()}
            className="min-h-[44px] px-3.5 rounded-xl bg-[#25282E] text-[#FFFFFF] text-xs font-bold flex items-center gap-1.5 shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5 text-red-300" aria-hidden="true" />
            Remover exemplos
          </button>
        </div>
      )}

      {/* Lista única cronológica do dia selecionado */}
      <section aria-label="Compromissos do dia" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display font-extrabold text-base text-[#FFFFFF] flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
            {selectedDate === todayKey
              ? 'Compromissos de hoje'
              : `Compromissos de ${formatDateBR(selectedDate)}`}
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setOverlay({ type: 'ics_import' })}
              className="min-h-[44px] px-3 rounded-xl bg-[#353941] text-[#FFFFFF] text-xs font-semibold flex items-center gap-1.5"
            >
              <FileUp className="w-3.5 h-3.5 text-[#D7FF3F]" aria-hidden="true" />
              Importar .ics
            </button>
          </div>
        </div>

        {allDoneToday && (
          <div className="rounded-2xl bg-[#D7FF3F]/15 border border-[#D7FF3F]/50 p-4 flex items-center gap-3">
            <CheckCircle2 className="w-6 h-6 text-[#D7FF3F] shrink-0" aria-hidden="true" />
            <div>
              <p className="font-display font-extrabold text-sm text-[#D7FF3F]">
                Tudo feito!
              </p>
              <p className="text-xs text-[#FFFFFF]">
                Todos os compromissos deste dia foram concluídos com evidência.
              </p>
            </div>
          </div>
        )}

        {dayOccurrences.length === 0 ? (
          <div className="rounded-3xl bg-[#353941] p-6 text-center space-y-4">
            <div className="space-y-1">
              <p className="font-display font-extrabold text-base text-[#FFFFFF]">
                Nenhum compromisso para este dia
              </p>
              <p className="text-xs text-[#B8BEC8] max-w-sm mx-auto leading-relaxed">
                Crie uma tarefa real ou importe um arquivo .ics da sua agenda local.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={handleCreateClick}
                className="min-h-[48px] w-full sm:w-auto px-5 rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-sm flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Criar tarefa
              </button>
              {!settings.examplesActive && (
                <button
                  type="button"
                  onClick={() => void loadOptionalExamples()}
                  className="min-h-[48px] w-full sm:w-auto px-4 rounded-2xl bg-[#25282E] text-[#FFFFFF] font-semibold text-xs"
                >
                  Carregar exemplos opcionais
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {dayOccurrences.map((occ, idx) =>
              renderOccurrenceCard(occ, idx, dayOccurrences, false)
            )}
          </div>
        )}
      </section>

      {/* Pendências de dias anteriores (sem duplicar itens da lista acima) */}
      {pastDayPendings.length > 0 && (
        <section aria-label="Pendências de dias anteriores" className="space-y-3 pt-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display font-extrabold text-base text-red-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4" aria-hidden="true" />
              Pendências de dias anteriores ({pastDayPendings.length})
            </h2>
          </div>
          <div className="space-y-3">
            {pastDayPendings.map((occ, idx) =>
              renderOccurrenceCard(occ, idx, pastDayPendings, true)
            )}
          </div>
        </section>
      )}

      {showFullCreate && (
        <TaskFormModal
          defaultDateKey={selectedDate}
          onClose={() => setShowFullCreate(false)}
        />
      )}

      {rescheduleState && (
        <RescheduleModal
          occurrence={rescheduleState.occurrence}
          initialFocus={rescheduleState.initialFocus}
          onClose={() => setRescheduleState(null)}
        />
      )}

      {editingTask && (
        <TaskFormModal
          editingSeries={seriesMap.get(editingTask.occ.seriesId)}
          pivotOccurrence={editingTask.occ}
          onClose={() => setEditingTask(null)}
        />
      )}
    </div>
  );
};
