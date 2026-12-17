import {
  AlertCircle,
  ArrowLeft,
  CalendarClock,
  Camera,
  CheckCircle2,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useAvitta } from '../context/AvittaContext';
import {
  compressImageToBlob,
  describeEvidenceRequirements,
  formatStopwatch,
  getElapsedMs,
} from '../domain/evidenceRules';
import { formatDateBR } from '../domain/scheduleEngine';
import { isNativeAndroid } from '../services/nativeBlocker';
import { requestCameraPermissionOnUserAction } from '../services/notificationsService';
import { avittaDb } from '../storage/db';
import { DisciplinaView } from './DisciplinaView';
import { RescheduleModal } from './RescheduleModal';

interface ExecucaoViewProps {
  occurrenceId: string;
}

export const ExecucaoView: React.FC<ExecucaoViewProps> = ({ occurrenceId }) => {
  const {
    getOccurrenceById,
    nowMs,
    closeExecution,
    startOrResumeTimer,
    pauseTimer,
    saveDraftEvidence,
    confirmCompletion,
    nativeStatus,
    refreshNativeStatus,
  } = useAvitta();

  const occ = getOccurrenceById(occurrenceId);
  const [note, setNote] = useState(occ?.evidenceDraft?.note ?? occ?.evidence?.note ?? '');
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [isRetakingPhoto, setIsRetakingPhoto] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showReschedule, setShowReschedule] = useState(false);
  const [showDisciplineSubView, setShowDisciplineSubView] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activePhotoId = occ?.evidence?.photoId ?? occ?.evidenceDraft?.photoId;

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    async function loadPhoto() {
      if (!activePhotoId) {
        setPhotoUrl(null);
        return;
      }
      const rec = await avittaDb.getPhoto(activePhotoId);
      if (!active || !rec || rec.blob.size === 0) {
        setPhotoUrl(null);
        return;
      }
      createdUrl = URL.createObjectURL(rec.blob);
      setPhotoUrl(createdUrl);
    }

    void loadPhoto();
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [activePhotoId]);

  const stopCameraStream = () => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
      }
    };
  }, []);

  if (!occ) {
    return (
      <div className="fixed inset-0 z-40 bg-[#111111] text-[#FFFFFF] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <p className="text-sm text-[#B8BEC8]">Ocorrência não encontrada.</p>
        <button
          type="button"
          onClick={closeExecution}
          className="min-h-[48px] px-5 rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-sm"
        >
          Voltar
        </button>
      </div>
    );
  }

  const elapsedMs = getElapsedMs(occ.timerState, nowMs);
  const isRunning = occ.timerState.runningSince !== null;

  const missingChecklist: string[] = [];
  if (!activePhotoId || !photoUrl) {
    missingChecklist.push('Foto pela câmera (obrigatória)');
  }
  if (occ.evidenceRules.requireText && !note.trim()) {
    missingChecklist.push('Observação em texto');
  }
  if (occ.evidenceRules.requireMinTime) {
    const minMs = Math.max(1, occ.evidenceRules.minMinutes) * 60_000;
    if (elapsedMs < minMs) {
      missingChecklist.push(`Tempo mínimo de ${occ.evidenceRules.minMinutes} min`);
    }
  }

  const openLiveCamera = async () => {
    setCameraError(null);
    setGeneralError(null);

    if (isNativeAndroid() && nativeStatus?.cameraPermission !== 'granted') {
      const perm = await requestCameraPermissionOnUserAction();
      void refreshNativeStatus();
      if (perm === 'denied') {
        setCameraError(
          'Permissão de câmera recusada no Android. Sua foto anterior (se houver), rascunho e cronômetro foram preservados. Você pode autorizar em Ajustes ou usar a câmera do aparelho.'
        );
        return;
      }
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'Câmera ao vivo indisponível aqui. Use o botão "Câmera do aparelho / foto" abaixo.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      window.requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraError(
          'Permissão de câmera negada. Sua foto anterior (se houver), rascunho e cronômetro foram preservados.'
        );
      } else {
        setCameraError(
          'Não foi possível iniciar a câmera ao vivo. Seus dados foram preservados — tente novamente ou use a câmera do sistema.'
        );
      }
    }
  };

  const handleCaptureFromVideo = async () => {
    if (!videoRef.current || savingPhoto) return;
    setSavingPhoto(true);
    setCameraError(null);
    setValidationErrors([]);
    try {
      const { blob, mimeType } = await compressImageToBlob(videoRef.current);
      // Só substitui a foto antiga após comprimir e gravar no IndexedDB com sucesso
      await saveDraftEvidence(occ, { photoBlob: blob, photoMimeType: mimeType, note });
      setIsRetakingPhoto(false);
      stopCameraStream();
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? `${err.message} A foto anterior e o rascunho foram preservados.`
          : 'Falha ao gravar a nova foto localmente. A foto anterior foi preservada.'
      );
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSavingPhoto(true);
    setCameraError(null);
    setValidationErrors([]);
    try {
      const { blob, mimeType } = await compressImageToBlob(file);
      await saveDraftEvidence(occ, { photoBlob: blob, photoMimeType: mimeType, note });
      setIsRetakingPhoto(false);
      stopCameraStream();
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? `${err.message} A foto anterior e o rascunho foram preservados.`
          : 'Erro ao processar ou salvar a foto no dispositivo. A foto anterior foi preservada.'
      );
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleNoteChange = (val: string) => {
    setNote(val);
    setValidationErrors([]);
    setGeneralError(null);
  };

  const handleNoteBlur = async () => {
    try {
      await saveDraftEvidence(occ, { note });
    } catch {
      // Mantém rascunho em memória
    }
  };

  const handleStartRetake = () => {
    // Não destrutivo: preserva photoId e PhotoRecord até nova captura ser salva
    setCameraError(null);
    setGeneralError(null);
    setIsRetakingPhoto(true);
  };

  const handleCancelRetake = () => {
    stopCameraStream();
    setCameraError(null);
    setIsRetakingPhoto(false);
  };

  const handleConfirm = async () => {
    if (submitting) return;
    setSubmitting(true);
    setValidationErrors([]);
    setGeneralError(null);
    try {
      try {
        await saveDraftEvidence(occ, { note });
      } catch (err) {
        setGeneralError(
          err instanceof Error
            ? err.message
            : 'Falha ao gravar o rascunho localmente. Tente novamente.'
        );
        return;
      }

      // confirmCompletion fecha a Execução e restaura a aba, data e posição de rolagem de origem
      const res = await confirmCompletion(occ, { note });
      if (!res.ok) {
        if (res.missingReasons && res.missingReasons.length > 0) {
          setValidationErrors(res.missingReasons);
        } else {
          setGeneralError(
            res.error ??
              'Não foi possível confirmar a gravação no banco local. Seu rascunho foi preservado.'
          );
        }
        return;
      }
      stopCameraStream();
    } finally {
      setSubmitting(false);
    }
  };

  const handleBack = () => {
    void saveDraftEvidence(occ, { note }).catch(() => {});
    stopCameraStream();
    closeExecution();
  };

  return (
    <div className="fixed inset-0 z-40 bg-[#111111] text-[#FFFFFF] flex flex-col overflow-hidden pt-safe pb-safe">
      <div className="border-b border-[#353941] bg-[#181A1F] px-4 min-h-[56px] flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={handleBack}
          className="min-h-[48px] px-2 -ml-2 rounded-xl flex items-center gap-2 text-sm font-bold text-[#FFFFFF] hover:bg-[#353941]"
        >
          <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          Voltar
        </button>
        <h1 className="font-display font-extrabold text-base text-[#FFFFFF] truncate">
          Execução e evidência
        </h1>
        <button
          type="button"
          onClick={() => setShowDisciplineSubView(true)}
          className="min-h-[44px] px-2.5 rounded-xl bg-[#353941] text-[#D7FF3F] text-xs font-bold flex items-center gap-1.5"
        >
          <ShieldAlert className="w-4 h-4" aria-hidden="true" />
          Disciplina
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-5">
        <div className="max-w-xl mx-auto space-y-5 pb-12">
          {/* Cabeçalho da tarefa */}
          <div className="bg-[#353941] rounded-3xl p-4 space-y-1.5">
            <p className="text-xs font-bold text-[#D7FF3F] tabular-nums">
              {formatDateBR(occ.scheduledDate)} · {occ.scheduledTime} · Previsto{' '}
              {occ.durationMinutes} min
            </p>
            <h2 className="font-display font-extrabold text-xl text-[#FFFFFF]">
              {occ.title}
            </h2>
            {occ.description && (
              <p className="text-xs text-[#B8BEC8]">{occ.description}</p>
            )}
            <p className="text-xs text-[#FFFFFF] pt-1">
              Obrigatório: {describeEvidenceRequirements(occ.evidenceRules)}
            </p>
          </div>

          {/* Exigências faltantes visíveis antes de tentar concluir */}
          {occ.status !== 'completed' && missingChecklist.length > 0 && (
            <div className="rounded-2xl bg-[#25282E] border border-[#353941] p-3.5 space-y-1">
              <p className="text-xs font-bold text-[#D7FF3F]">
                O que falta para concluir:
              </p>
              {missingChecklist.map((item) => (
                <p key={item} className="text-xs text-[#FFFFFF]">
                  • {item}
                </p>
              ))}
            </div>
          )}

          {/* Cronômetro */}
          <section className="bg-[#353941] rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#B8BEC8]">
                Cronômetro (tempo salvo mesmo ao fechar)
              </span>
              <span className="text-xs font-bold text-[#D7FF3F]">
                {isRunning ? 'Em contagem' : elapsedMs > 0 ? 'Pausado' : 'Pronto'}
              </span>
            </div>

            <div className="text-center py-1">
              <span className="font-display font-extrabold text-4xl sm:text-5xl text-[#FFFFFF] tabular-nums tracking-tight">
                {formatStopwatch(elapsedMs)}
              </span>
              {occ.evidenceRules.requireMinTime && (
                <p className="text-xs text-[#B8BEC8] mt-1.5 tabular-nums">
                  Tempo mínimo exigido: {occ.evidenceRules.minMinutes} min
                </p>
              )}
            </div>

            {occ.status !== 'completed' && (
              <div className="flex items-center gap-3">
                {isRunning ? (
                  <button
                    type="button"
                    onClick={() => void pauseTimer(occ)}
                    className="flex-1 min-h-[50px] rounded-2xl bg-[#25282E] text-[#FFFFFF] font-bold text-sm flex items-center justify-center gap-2"
                  >
                    <Pause className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                    Pausar
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void startOrResumeTimer(occ)}
                    className="flex-1 min-h-[50px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-sm flex items-center justify-center gap-2"
                  >
                    <Play className="w-4 h-4" aria-hidden="true" />
                    {elapsedMs > 0 ? 'Retomar cronômetro' : 'Iniciar cronômetro'}
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Evidência por Foto (sempre obrigatória) */}
          <section className="bg-[#353941] rounded-3xl p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display font-extrabold text-sm text-[#FFFFFF]">
                Foto de evidência (obrigatória)
              </h3>
              {photoUrl && (
                <span className="text-xs font-bold text-[#D7FF3F]">
                  {isRetakingPhoto
                    ? 'Foto atual preservada até nova captura'
                    : 'Foto salva localmente'}
                </span>
              )}
            </div>

            {photoUrl && !cameraOpen && !isRetakingPhoto && (
              <div className="space-y-3">
                <div className="rounded-2xl overflow-hidden bg-[#111111] border border-[#4B515C]">
                  <img
                    src={photoUrl}
                    alt="Evidência registrada"
                    className="w-full max-h-72 object-contain mx-auto"
                  />
                </div>
                {occ.status !== 'completed' && (
                  <button
                    type="button"
                    onClick={handleStartRetake}
                    className="w-full min-h-[48px] rounded-2xl bg-[#25282E] text-[#FFFFFF] font-bold text-xs flex items-center justify-center gap-2"
                  >
                    <RefreshCw className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                    Refazer foto
                  </button>
                )}
              </div>
            )}

            {cameraOpen && (
              <div className="space-y-3">
                <div className="rounded-2xl overflow-hidden bg-black aspect-video relative">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={isRetakingPhoto ? handleCancelRetake : stopCameraStream}
                    className="min-h-[48px] px-4 rounded-2xl bg-[#25282E] text-[#FFFFFF] font-semibold text-xs"
                  >
                    {isRetakingPhoto ? 'Manter foto atual' : 'Cancelar'}
                  </button>
                  <button
                    type="button"
                    disabled={savingPhoto}
                    onClick={() => void handleCaptureFromVideo()}
                    className="flex-1 min-h-[48px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    <Camera className="w-4 h-4" aria-hidden="true" />
                    {savingPhoto ? 'Salvando foto...' : 'Capturar foto'}
                  </button>
                </div>
              </div>
            )}

            {(!photoUrl || isRetakingPhoto) &&
              !cameraOpen &&
              occ.status !== 'completed' && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => void openLiveCamera()}
                      className="min-h-[50px] px-4 rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-xs flex items-center justify-center gap-2"
                    >
                      <Camera className="w-4 h-4" aria-hidden="true" />
                      Abrir câmera
                    </button>
                    <button
                      type="button"
                      disabled={savingPhoto}
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[50px] px-4 rounded-2xl bg-[#25282E] text-[#FFFFFF] font-bold text-xs flex items-center justify-center gap-2"
                    >
                      <Upload className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                      {savingPhoto ? 'Salvando...' : 'Câmera do sistema / foto'}
                    </button>
                  </div>

                  {isRetakingPhoto && photoUrl && (
                    <button
                      type="button"
                      onClick={handleCancelRetake}
                      className="w-full min-h-[48px] rounded-2xl bg-[#25282E] text-[#D7FF3F] font-bold text-xs"
                    >
                      Manter foto atual
                    </button>
                  )}
                </div>
              )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => void handleFileSelected(e)}
              className="hidden"
            />

            {cameraError && (
              <div
                role="alert"
                className="rounded-2xl bg-red-950/60 border border-red-400/50 p-3.5 space-y-2.5 text-xs text-red-200"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-300" aria-hidden="true" />
                  <span>{cameraError}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void openLiveCamera()}
                    className="min-h-[44px] px-3 rounded-xl bg-[#25282E] text-[#FFFFFF] font-bold"
                  >
                    Tentar novamente
                  </button>
                  {isRetakingPhoto && photoUrl && (
                    <button
                      type="button"
                      onClick={handleCancelRetake}
                      className="min-h-[44px] px-3 rounded-xl bg-[#25282E] text-[#D7FF3F] font-bold"
                    >
                      Manter foto atual
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Observação */}
          <section className="bg-[#353941] rounded-3xl p-4 space-y-2">
            <label
              htmlFor="evidence-note"
              className="block font-display font-extrabold text-sm text-[#FFFFFF]"
            >
              Observação{' '}
              {occ.evidenceRules.requireText ? '(obrigatória)' : '(opcional)'}
            </label>
            <textarea
              id="evidence-note"
              rows={3}
              value={note}
              disabled={occ.status === 'completed'}
              onChange={(e) => handleNoteChange(e.target.value)}
              onBlur={() => void handleNoteBlur()}
              placeholder="Anote algum detalhe importante se desejar..."
              className="w-full rounded-2xl bg-[#25282E] border border-[#4B515C] focus:border-[#D7FF3F] focus:outline-none p-3.5 text-sm text-[#FFFFFF] placeholder:text-[#8E95A2]"
            />
          </section>

          {(validationErrors.length > 0 || generalError) && (
            <div
              role="alert"
              className="rounded-2xl bg-red-950/60 border border-red-400/50 p-4 space-y-2 text-xs text-red-200"
            >
              <p className="font-bold text-[#FFFFFF] flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 text-red-300" aria-hidden="true" />
                Ainda não é possível concluir:
              </p>
              {validationErrors.map((msg) => (
                <p key={msg}>• {msg}</p>
              ))}
              {generalError && (
                <>
                  <p>• {generalError}</p>
                  <button
                    type="button"
                    onClick={() => void handleConfirm()}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[#D7FF3F] text-[#111111] font-extrabold"
                  >
                    Tentar confirmar novamente
                  </button>
                </>
              )}
            </div>
          )}

          <p className="text-xs text-[#8E95A2] leading-relaxed px-1">
            A foto e a observação ficam salvas localmente apenas neste aparelho como comprovação pessoal.
          </p>

          {occ.status !== 'completed' ? (
            <div className="space-y-2.5">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirm()}
                className="w-full min-h-[54px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-sm flex items-center justify-center gap-2 disabled:opacity-60 active:scale-[0.99] transition-transform"
              >
                <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                {submitting ? 'Salvando evidência...' : 'Confirmar conclusão'}
              </button>
              <button
                type="button"
                onClick={() => setShowReschedule(true)}
                className="w-full min-h-[48px] rounded-2xl bg-[#353941] text-[#FFFFFF] font-semibold text-xs flex items-center justify-center gap-1.5"
              >
                <CalendarClock className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                Trocar horário ou dia
              </button>
            </div>
          ) : (
            <div className="bg-[#353941] border border-[#D7FF3F]/50 rounded-3xl p-4 text-center space-y-1">
              <p className="text-sm font-extrabold text-[#D7FF3F]">
                Compromisso já concluído
              </p>
              <p className="text-xs text-[#B8BEC8]">
                A foto e o histórico podem ser consultados na aba Histórico.
              </p>
            </div>
          )}
        </div>
      </div>

      {showReschedule && (
        <RescheduleModal
          occurrence={occ}
          onClose={() => setShowReschedule(false)}
        />
      )}

      {showDisciplineSubView && (
        <DisciplinaView
          asModal
          focusOccurrenceId={occ.id}
          onCloseModal={() => setShowDisciplineSubView(false)}
        />
      )}
    </div>
  );
};
