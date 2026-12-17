import { CalendarClock, Camera, CheckCircle2, Clock, Eye, FileText, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { useAvitta } from '../context/AvittaContext';
import { formatStopwatch } from '../domain/evidenceRules';
import {
  addDaysToKey,
  formatDateBR,
  formatTimeTimestampBR,
  resolveHistoryOccurrences,
} from '../domain/scheduleEngine';
import { avittaDb } from '../storage/db';
import type { ResolvedOccurrence } from '../types/avitta';
import { RescheduleModal } from './RescheduleModal';

type PeriodFilter = 'hoje' | '7d' | '30d' | 'tudo';
type StatusFilter =
  | 'todas'
  | 'concluidas'
  | 'tardias'
  | 'pendentes'
  | 'reagendadas'
  | 'saidas';

const PAGE_SIZE = 25;

export const HistoricoView: React.FC = () => {
  const { series, occurrences, events, todayKey, nowMs, openExecution } = useAvitta();
  const [period, setPeriod] = useState<PeriodFilter>('30d');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('todas');
  const [viewMode, setViewMode] = useState<'ocorrencias' | 'eventos'>(
    'ocorrencias'
  );
  const [visibleOccurrencesCount, setVisibleOccurrencesCount] = useState(PAGE_SIZE);
  const [visibleEventsCount, setVisibleEventsCount] = useState(PAGE_SIZE);
  const [rescheduleState, setRescheduleState] = useState<{
    occurrence: ResolvedOccurrence;
    initialFocus: 'time' | 'date';
  } | null>(null);
  const [previewEvidence, setPreviewEvidence] = useState<{
    occ: ResolvedOccurrence;
    photoUrl: string | null;
  } | null>(null);

  useEffect(() => {
    setVisibleOccurrencesCount(PAGE_SIZE);
    setVisibleEventsCount(PAGE_SIZE);
  }, [period, statusFilter, viewMode]);

  const periodRange = useMemo(() => {
    if (period === 'hoje') return { from: todayKey, to: todayKey };
    if (period === '7d') return { from: addDaysToKey(todayKey, -6), to: todayKey };
    if (period === '30d') return { from: addDaysToKey(todayKey, -29), to: todayKey };
    return { from: addDaysToKey(todayKey, -180), to: addDaysToKey(todayKey, 30) };
  }, [period, todayKey]);

  const resolvedList = useMemo(() => {
    const list = resolveHistoryOccurrences(
      series,
      occurrences,
      periodRange.from,
      periodRange.to,
      period === 'tudo',
      nowMs
    );
    return list
      .filter((occ) => {
        if (statusFilter === 'concluidas') return occ.status === 'completed';
        if (statusFilter === 'tardias')
          return occ.status === 'completed' && occ.isLate;
        if (statusFilter === 'pendentes') return occ.status !== 'completed';
        if (statusFilter === 'reagendadas') return occ.rescheduleCount > 0;
        if (statusFilter === 'saidas') return occ.emergencyExitUsed;
        return true;
      })
      .sort((a, b) => {
        if (a.scheduledDate !== b.scheduledDate) {
          return b.scheduledDate.localeCompare(a.scheduledDate);
        }
        return b.scheduledTime.localeCompare(a.scheduledTime);
      });
  }, [series, occurrences, periodRange, period, statusFilter, nowMs]);

  const filteredEvents = useMemo(() => {
    const cutoffMs =
      period === 'hoje'
        ? new Date(
            new Date(nowMs).getFullYear(),
            new Date(nowMs).getMonth(),
            new Date(nowMs).getDate()
          ).getTime()
        : period === '7d'
        ? nowMs - 7 * 86_400_000
        : period === '30d'
        ? nowMs - 30 * 86_400_000
        : 0;

    return events.filter((evt) => {
      if (evt.timestamp < cutoffMs) return false;
      if (statusFilter === 'concluidas') return evt.type === 'completed';
      if (statusFilter === 'tardias')
        return evt.type === 'completed' && Boolean(evt.details?.isLate);
      if (statusFilter === 'reagendadas') return evt.type === 'rescheduled';
      if (statusFilter === 'saidas')
        return (
          evt.type === 'emergency_exit_started' ||
          evt.type === 'emergency_exit_expired'
        );
      return true;
    });
  }, [events, period, statusFilter, nowMs]);

  const openEvidenceModal = async (occ: ResolvedOccurrence) => {
    const photoId = occ.evidence?.photoId ?? occ.evidenceDraft?.photoId;
    let url: string | null = null;
    if (photoId) {
      const rec = await avittaDb.getPhoto(photoId);
      if (rec && rec.blob.size > 0) url = URL.createObjectURL(rec.blob);
    }
    setPreviewEvidence({ occ, photoUrl: url });
  };

  useEffect(() => {
    const currentUrl = previewEvidence?.photoUrl;
    return () => {
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [previewEvidence?.photoUrl]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display font-extrabold text-2xl text-[#FFFFFF] tracking-tight">
          Histórico
        </h1>
        <p className="text-xs text-[#B8BEC8] mt-0.5">
          Fotos de comprovação, pendências, reagendamentos e registro de saídas
        </p>
      </div>

      {/* Alternar Ocorrências x Eventos */}
      <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#353941] rounded-2xl">
        <button
          type="button"
          onClick={() => setViewMode('ocorrencias')}
          className={`min-h-[44px] rounded-xl text-xs font-extrabold transition-colors ${
            viewMode === 'ocorrencias'
              ? 'bg-[#D7FF3F] text-[#111111]'
              : 'text-[#B8BEC8] hover:text-[#FFFFFF]'
          }`}
        >
          Ocorrências e fotos
        </button>
        <button
          type="button"
          onClick={() => setViewMode('eventos')}
          className={`min-h-[44px] rounded-xl text-xs font-extrabold transition-colors ${
            viewMode === 'eventos'
              ? 'bg-[#D7FF3F] text-[#111111]'
              : 'text-[#B8BEC8] hover:text-[#FFFFFF]'
          }`}
        >
          Linha do tempo ({filteredEvents.length})
        </button>
      </div>

      {/* Filtros de Período e Status */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'hoje', label: 'Hoje' },
              { id: '7d', label: '7 dias' },
              { id: '30d', label: '30 dias' },
              { id: 'tudo', label: 'Tudo' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriod(p.id)}
              className={`min-h-[42px] px-3.5 rounded-xl text-xs font-bold transition-colors ${
                period === p.id
                  ? 'bg-[#D7FF3F] text-[#111111]'
                  : 'bg-[#353941] text-[#FFFFFF]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'todas', label: 'Todas' },
              { id: 'concluidas', label: 'Concluídas' },
              { id: 'tardias', label: 'Tardias' },
              { id: 'pendentes', label: 'Pendentes / Não cumpridas' },
              { id: 'reagendadas', label: 'Reagendadas' },
              { id: 'saidas', label: 'Saídas de emergência' },
            ] as const
          ).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStatusFilter(s.id)}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                statusFilter === s.id
                  ? 'bg-[#25282E] border border-[#D7FF3F] text-[#D7FF3F] font-bold'
                  : 'bg-[#353941] text-[#B8BEC8]'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {viewMode === 'ocorrencias' ? (
        resolvedList.length === 0 ? (
          <div className="bg-[#353941] rounded-3xl p-6 text-center text-xs text-[#B8BEC8]">
            Nenhuma ocorrência encontrada para os filtros selecionados.
          </div>
        ) : (
          <div className="space-y-3">
            {resolvedList.slice(0, visibleOccurrencesCount).map((occ, idx, arr) => {
              const hasPhoto = Boolean(
                occ.evidence?.photoId ?? occ.evidenceDraft?.photoId
              );
              const hasNote = Boolean(
                occ.evidence?.note ?? occ.evidenceDraft?.note
              );
              const isPastUncompleted =
                occ.status !== 'completed' && occ.scheduledDate < todayKey;
              const nextAnchor = arr[idx + 1]?.id;

              return (
                <article
                  key={occ.id}
                  data-occ-id={occ.id}
                  className="bg-[#353941] rounded-3xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums">
                        <span className="font-extrabold text-[#D7FF3F]">
                          {formatDateBR(occ.scheduledDate)} · {occ.scheduledTime}
                        </span>
                        <span className="text-[#8E95A2]" aria-hidden="true">
                          ·
                        </span>
                        {occ.status === 'completed' ? (
                          <span
                            className={`font-bold ${
                              occ.isLate ? 'text-amber-300' : 'text-[#D7FF3F]'
                            }`}
                          >
                            {occ.isLate ? 'Concluída tardia' : 'Concluída'}
                          </span>
                        ) : isPastUncompleted ? (
                          <span className="text-red-300 font-bold">
                            Não cumprida no dia (pendente)
                          </span>
                        ) : (
                          <span className="text-[#B8BEC8]">Pendente</span>
                        )}
                      </div>

                      <h3 className="font-display font-extrabold text-base text-[#FFFFFF]">
                        {occ.title}
                      </h3>

                      {occ.isRescheduled && (
                        <p className="text-xs text-amber-200 tabular-nums">
                          Reagendada {occ.rescheduleCount}x (de{' '}
                          {formatDateBR(occ.originalDate)} às {occ.originalTime})
                          {occ.rescheduleReason
                            ? ` · Motivo: ${occ.rescheduleReason}`
                            : ''}
                        </p>
                      )}

                      {occ.completedAt && (
                        <p className="text-xs text-[#B8BEC8] tabular-nums">
                          Registrada em {formatTimeTimestampBR(occ.completedAt)} ·
                          Tempo: {formatStopwatch(occ.evidence?.elapsedMs ?? 0)}
                        </p>
                      )}

                      {occ.emergencyExitUsed && (
                        <p className="text-xs text-amber-300">
                          Saída de emergência utilizada
                          {occ.emergencyExitReason
                            ? `: ${occ.emergencyExitReason}`
                            : ''}
                        </p>
                      )}
                    </div>

                    {occ.status === 'completed' ? (
                      <CheckCircle2
                        className="w-5 h-5 text-[#D7FF3F] shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <Clock
                        className="w-5 h-5 text-[#B8BEC8] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {(hasPhoto || hasNote || occ.evidence) && (
                      <button
                        type="button"
                        onClick={() => void openEvidenceModal(occ)}
                        className="min-h-[46px] px-3.5 rounded-2xl bg-[#25282E] text-[#FFFFFF] font-bold text-xs flex items-center gap-1.5"
                      >
                        <Eye className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                        Ver evidência {hasPhoto ? '(foto)' : ''}
                      </button>
                    )}

                    {occ.status !== 'completed' && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            openExecution(occ, {
                              filter: statusFilter,
                              anchorOccurrenceId: nextAnchor,
                            })
                          }
                          className="min-h-[46px] px-4 rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-xs"
                        >
                          {isPastUncompleted ? 'Concluir (tardia)' : 'Iniciar'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setRescheduleState({
                              occurrence: occ,
                              initialFocus: 'time',
                            })
                          }
                          className="min-h-[46px] px-3.5 rounded-2xl bg-[#25282E] text-[#FFFFFF] font-semibold text-xs flex items-center gap-1.5"
                        >
                          <CalendarClock
                            className="w-4 h-4 text-[#D7FF3F]"
                            aria-hidden="true"
                          />
                          Trocar horário
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}

            {resolvedList.length > visibleOccurrencesCount && (
              <button
                type="button"
                onClick={() => setVisibleOccurrencesCount((c) => c + PAGE_SIZE)}
                className="w-full min-h-[48px] rounded-2xl bg-[#353941] text-[#FFFFFF] font-bold text-xs"
              >
                Carregar mais ocorrências ({resolvedList.length - visibleOccurrencesCount}{' '}
                restantes)
              </button>
            )}
          </div>
        )
      ) : filteredEvents.length === 0 ? (
        <div className="bg-[#353941] rounded-3xl p-6 text-center text-xs text-[#B8BEC8]">
          Nenhum evento registrado para este filtro.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredEvents.slice(0, visibleEventsCount).map((evt) => (
            <div key={evt.id} className="bg-[#353941] rounded-2xl p-3.5 space-y-1">
              <div className="flex items-center justify-between gap-2 text-[11px] text-[#B8BEC8] tabular-nums">
                <span className="font-bold text-[#D7FF3F]">
                  {formatTimeTimestampBR(evt.timestamp)}
                </span>
                <span className="truncate font-semibold text-[#FFFFFF]">
                  {evt.taskTitle}
                </span>
              </div>
              <p className="text-xs text-[#FFFFFF] leading-relaxed">{evt.message}</p>
            </div>
          ))}

          {filteredEvents.length > visibleEventsCount && (
            <button
              type="button"
              onClick={() => setVisibleEventsCount((c) => c + PAGE_SIZE)}
              className="w-full min-h-[48px] rounded-2xl bg-[#353941] text-[#FFFFFF] font-bold text-xs"
            >
              Carregar mais eventos ({filteredEvents.length - visibleEventsCount} restantes)
            </button>
          )}
        </div>
      )}

      {/* Modal de Evidência salva */}
      {previewEvidence && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="evidence-detail-title"
        >
          <div className="w-full sm:max-w-lg bg-[#111111] border border-[#353941] rounded-t-3xl sm:rounded-3xl max-h-[90dvh] flex flex-col overflow-hidden text-[#FFFFFF]">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#353941]">
              <h2
                id="evidence-detail-title"
                className="font-display font-extrabold text-base text-[#FFFFFF] truncate"
              >
                Evidência — {previewEvidence.occ.title}
              </h2>
              <button
                type="button"
                onClick={() => setPreviewEvidence(null)}
                aria-label="Fechar"
                className="min-h-[48px] min-w-[48px] rounded-2xl bg-[#353941] text-[#FFFFFF] flex items-center justify-center"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="overflow-y-auto p-5 space-y-4 pb-safe">
              {previewEvidence.photoUrl ? (
                <div className="rounded-2xl overflow-hidden bg-black border border-[#353941]">
                  <img
                    src={previewEvidence.photoUrl}
                    alt={`Evidência de ${previewEvidence.occ.title}`}
                    className="w-full max-h-80 object-contain mx-auto"
                  />
                </div>
              ) : (
                <div className="bg-[#353941] rounded-2xl p-3 flex items-center gap-2 text-xs text-[#B8BEC8]">
                  <Camera className="w-4 h-4" aria-hidden="true" />
                  <span>Nenhuma foto anexada nesta ocorrência.</span>
                </div>
              )}

              <div className="bg-[#353941] rounded-2xl p-4 space-y-2 text-xs">
                <div className="flex items-center gap-2 font-bold text-[#FFFFFF]">
                  <FileText className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                  Observações registradas
                </div>
                <p className="text-[#FFFFFF] whitespace-pre-wrap">
                  {previewEvidence.occ.evidence?.note ??
                    previewEvidence.occ.evidenceDraft?.note ??
                    'Sem observações digitadas.'}
                </p>
              </div>

              <div className="text-xs text-[#B8BEC8] space-y-1 tabular-nums">
                <p>
                  Programada para:{' '}
                  {formatDateBR(previewEvidence.occ.scheduledDate)} às{' '}
                  {previewEvidence.occ.scheduledTime}
                </p>
                {previewEvidence.occ.completedAt && (
                  <p>
                    Concluída em:{' '}
                    {formatTimeTimestampBR(previewEvidence.occ.completedAt)}
                    {previewEvidence.occ.isLate ? ' (Tardia)' : ' (No dia)'}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {rescheduleState && (
        <RescheduleModal
          occurrence={rescheduleState.occurrence}
          initialFocus={rescheduleState.initialFocus}
          onClose={() => setRescheduleState(null)}
        />
      )}
    </div>
  );
};
