import {
  AlertCircle,
  ArrowLeft,
  CalendarClock,
  Camera,
  CheckCircle2,
  Pause,
  Play,
  RefreshCw,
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
import { avittaDb } from '../storage/db';
import { RescheduleModal } from './RescheduleModal';

interface ExecucaoViewProps {
  occurrenceId: string;
}

export const ExecucaoView: React.FC<ExecucaoViewProps> = ({ occurrenceId }) => {
  const {
    getOccurrenceById,
    nowMs,
    setOverlay,
    startOrResumeTimer,
    pauseTimer,
    saveDraftEvidence,
    confirmCompletion,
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
      if (!active || !rec) {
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
      <div className="fixed inset-0 z-40 bg-[#111111] text-white flex flex-col items-center justify-center p-6 text-center space-y-4">
        <p className="text-sm text-[#C4CAD4]">Ocorrência não encontrada.</p>
        <button
          type="button"
          onClick={() => setOverlay(null)}
          className="min-h-[44px] px-5 rounded-xl bg-[#D7FF3F] text-[#111111] font-bold text-sm"
        >
          Voltar
        </button>
      </div>
    );
  }

  const elapsedMs = getElapsedMs(occ.timerState, nowMs);
  const isRunning = occ.timerState.runningSince !== null;

  const openLiveCamera = async () => {
    setCameraError(null);
    setGeneralError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'Câmera direta indisponível neste navegador. Use o botão "Câmera do aparelho / foto" abaixo.'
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
      // Only replaces old photo atomically AFTER compression and IndexedDB commit succeed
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
      // Preserve in-memory note even if local storage temporarily fails
    }
  };

  const handleStartRetake = () => {
    // Non-destructive: preserve existing photoId & PhotoRecord until replacement succeeds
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
      // Save note draft first if changed, preserving draft on failure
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
      setOverlay(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleBack = () => {
    void saveDraftEvidence(occ, { note }).catch(() => {});
    stopCameraStream();
    setOverlay(null);
  };

  return (
    <div className="fixed inset-0 z-40 bg-[#111111] text-white flex flex-col overflow-hidden pt-safe pb-safe">
      <div className="border-b border-[#2A2D34] bg-[#181A1E] px-4 h-[54px] flex items-center justify-between gap-3 shrink-0">
        <button
          type="button"
          onClick={handleBack}
          className="min-h-[44px] px-2 -ml-2 rounded-xl flex items-center gap-2 text-sm font-semibold text-white hover:bg-[#22252B]"
        >
          <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          Voltar
        </button>
        <h1 className="font-display font-extrabold text-base text-white truncate">
          Execução — EVIDENCE
        </h1>
        <div className="w-10" aria-hidden="true" />
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-5">
        <div className="max-w-xl mx-auto space-y-5 pb-10">
          {/* Task header */}
          <div className="bg-[#353941] rounded-2xl p-4 space-y-1.5">
            <p className="text-xs font-medium text-[#D7FF3F] tabular-nums">
              {formatDateBR(occ.scheduledDate)} · {occ.scheduledTime} · Previsto{' '}
              {occ.durationMinutes} min
            </p>
            <h2 className="font-display font-extrabold text-xl text-white">
              {occ.title}
            </h2>
            {occ.description && (
              <p className="text-xs text-[#C4CAD4]">{occ.description}</p>
            )}
            <p className="text-xs text-[#E2E6ED] pt-1">
              Obrigatório: {describeEvidenceRequirements(occ.evidenceRules)}
            </p>
          </div>

          {/* Stopwatch */}
          <section className="bg-[#353941] rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#C4CAD4]">
                Cronômetro (tempo salvo mesmo ao fechar)
              </span>
              <span className="text-xs text-[#D7FF3F]">
                {isRunning ? 'Em contagem' : elapsedMs > 0 ? 'Pausado' : 'Pronto'}
              </span>
            </div>

            <div className="text-center py-1">
              <span className="font-display font-extrabold text-4xl sm:text-5xl text-white tabular-nums tracking-tight">
                {formatStopwatch(elapsedMs)}
              </span>
              {occ.evidenceRules.requireMinTime && (
                <p className="text-xs text-[#C4CAD4] mt-1.5 tabular-nums">
                  Meta mínima: {occ.evidenceRules.minMinutes} min
                </p>
              )}
            </div>

            {occ.status !== 'completed' && (
              <div className="flex items-center gap-3">
                {isRunning ? (
                  <button
                    type="button"
                    onClick={() => void pauseTimer(occ)}
                    className="flex-1 min-h-[48px] rounded-xl bg-[#22252B] hover:bg-[#2a2e36] text-white font-bold text-sm flex items-center justify-center gap-2"
                  >
                    <Pause className="w-4 h-4" aria-hidden="true" />
                    Pausar
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void startOrResumeTimer(occ)}
                    className="flex-1 min-h-[48px] rounded-xl bg-[#D7FF3F] hover:bg-[#c8f030] text-[#111111] font-bold text-sm flex items-center justify-center gap-2"
                  >
                    <Play className="w-4 h-4" aria-hidden="true" />
                    {elapsedMs > 0 ? 'Retomar' : 'Iniciar'}
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Camera / Photo Evidence */}
          <section className="bg-[#353941] rounded-2xl p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display font-extrabold text-sm text-white">
                Foto de evidência{' '}
                {occ.evidenceRules.requirePhoto ? '(obrigatória)' : '(opcional)'}
              </h3>
              {photoUrl && (
                <span className="text-xs font-semibold text-[#D7FF3F]">
                  {isRetakingPhoto
                    ? 'Foto atual preservada até nova captura'
                    : 'Foto salva localmente'}
                </span>
              )}
            </div>

            {photoUrl && !cameraOpen && !isRetakingPhoto && (
              <div className="space-y-3">
                <div className="rounded-xl overflow-hidden bg-[#111111] border border-[#22252B]">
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
                    className="w-full min-h-[44px] rounded-xl bg-[#22252B] hover:bg-[#2a2e36] text-white font-semibold text-xs flex items-center justify-center gap-2"
                  >
                    <RefreshCw className="w-4 h-4" aria-hidden="true" />
                    Refazer foto
                  </button>
                )}
              </div>
            )}

            {cameraOpen && (
              <div className="space-y-3">
                <div className="rounded-xl overflow-hidden bg-black aspect-video relative">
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
                    className="min-h-[46px] px-4 rounded-xl bg-[#22252B] text-white font-semibold text-xs"
                  >
                    {isRetakingPhoto ? 'Manter foto atual' : 'Cancelar'}
                  </button>
                  <button
                    type="button"
                    disabled={savingPhoto}
                    onClick={() => void handleCaptureFromVideo()}
                    className="flex-1 min-h-[46px] rounded-xl bg-[#D7FF3F] text-[#111111] font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    <Camera className="w-4 h-4" aria-hidden="true" />
                    {savingPhoto ? 'Comprimindo...' : 'Capturar foto'}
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
                      className="min-h-[46px] px-4 rounded-xl bg-[#22252B] hover:bg-[#2a2e36] text-white font-semibold text-xs flex items-center justify-center gap-2"
                    >
                      <Camera className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                      Abrir câmera
                    </button>
                    <button
                      type="button"
                      disabled={savingPhoto}
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[46px] px-4 rounded-xl bg-[#22252B] hover:bg-[#2a2e36] text-white font-semibold text-xs flex items-center justify-center gap-2"
                    >
                      <Upload className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                      {savingPhoto ? 'Salvando...' : 'Câmera do sistema / foto'}
                    </button>
                  </div>

                  {isRetakingPhoto && photoUrl && (
                    <button
                      type="button"
                      onClick={handleCancelRetake}
                      className="w-full min-h-[44px] rounded-xl bg-[#22252B] hover:bg-[#2a2e36] text-[#C4CAD4] font-semibold text-xs"
                    >
                      Cancelar troca e manter foto atual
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
                className="rounded-xl bg-red-950/60 border border-red-400/50 p-3 space-y-2.5 text-xs text-red-200"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-300" aria-hidden="true" />
                  <span>{cameraError}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void openLiveCamera()}
                    className="min-h-[40px] px-3 rounded-lg bg-[#22252B] text-white font-semibold"
                  >
                    Tentar novamente
                  </button>
                  {isRetakingPhoto && photoUrl && (
                    <button
                      type="button"
                      onClick={handleCancelRetake}
                      className="min-h-[40px] px-3 rounded-lg bg-[#22252B] text-white font-semibold"
                    >
                      Manter foto anterior
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowReschedule(true)}
                    className="min-h-[40px] px-3 rounded-lg bg-[#22252B] text-[#D7FF3F] font-semibold flex items-center gap-1.5"
                  >
                    <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                    Reagendar
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Observation Notes */}
          <section className="bg-[#353941] rounded-2xl p-4 space-y-2">
            <label
              htmlFor="evidence-note"
              className="block font-display font-extrabold text-sm text-white"
            >
              Observações{' '}
              {occ.evidenceRules.requireText ? '(obrigatória)' : '(opcional)'}
            </label>
            <textarea
              id="evidence-note"
              rows={3}
              value={note}
              disabled={occ.status === 'completed'}
              onChange={(e) => handleNoteChange(e.target.value)}
              onBlur={() => void handleNoteBlur()}
              placeholder="Descreva o que foi feito ou algum detalhe importante..."
              className="w-full rounded-xl bg-[#22252B] border border-[#454A54] focus:border-[#D7FF3F] focus:outline-none p-3 text-sm text-white placeholder:text-[#7B8494]"
            />
          </section>

          {/* Validation or Error Feedback */}
          {(validationErrors.length > 0 || generalError) && (
            <div
              role="alert"
              className="rounded-2xl bg-red-950/60 border border-red-400/50 p-4 space-y-2 text-xs text-red-200"
            >
              <p className="font-bold text-white flex items-center gap-1.5">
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
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#22252B] text-[#D7FF3F] font-semibold"
                  >
                    Tentar confirmar novamente
                  </button>
                </>
              )}
            </div>
          )}

          {/* Declaration disclaimer */}
          <p className="text-xs text-[#A8B0BC] leading-relaxed px-1">
            A evidência documenta a sua declaração de cumprimento no dispositivo,
            sem verificação automática externa.
          </p>

          {/* Confirm completion */}
          {occ.status !== 'completed' ? (
            <div className="space-y-2.5">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirm()}
                className="w-full min-h-[52px] rounded-2xl bg-[#D7FF3F] hover:bg-[#c8f030] text-[#111111] font-extrabold text-sm flex items-center justify-center gap-2 disabled:opacity-60 active:scale-[0.99] transition-transform"
              >
                <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                {submitting ? 'Salvando evidência...' : 'Confirmar conclusão'}
              </button>
              <button
                type="button"
                onClick={() => setShowReschedule(true)}
                className="w-full min-h-[44px] rounded-xl bg-[#22252B] text-[#C4CAD4] hover:text-white font-semibold text-xs flex items-center justify-center gap-1.5"
              >
                <CalendarClock className="w-4 h-4" aria-hidden="true" />
                Reagendar este compromisso
              </button>
            </div>
          ) : (
            <div className="bg-[#22252B] border border-[#D7FF3F]/40 rounded-2xl p-4 text-center space-y-1">
              <p className="text-sm font-bold text-[#D7FF3F]">
                Compromisso já concluído
              </p>
              <p className="text-xs text-[#C4CAD4]">
                Os detalhes podem ser consultados na aba Histórico.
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
    </div>
  );
};
