import type { EvidenceRules, ResolvedOccurrence, TimerState } from '../types/avitta';

export function getElapsedMs(timer: TimerState, nowMs = Date.now()): number {
  const runningDelta =
    timer.runningSince !== null ? Math.max(0, nowMs - timer.runningSince) : 0;
  return timer.accumulatedMs + runningDelta;
}

export function formatStopwatch(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export interface EvidenceValidationResult {
  valid: boolean;
  missingReasons: string[];
}

/**
 * Foto é SEMPRE obrigatória para todas as novas conclusões (incluindo rápidas,
 * avançadas, importadas, exemplos e pendências antigas).
 */
export function validateEvidenceForCompletion(
  rules: EvidenceRules,
  params: {
    hasPhoto: boolean;
    noteText: string;
    elapsedMs: number;
  }
): EvidenceValidationResult {
  const missingReasons: string[] = [];

  if (!params.hasPhoto) {
    missingReasons.push('Falta registrar a foto obrigatória pela câmera.');
  }

  if (rules.requireText && params.noteText.trim().length < 2) {
    missingReasons.push('Falta escrever uma observação obrigatória (mínimo 2 caracteres).');
  }

  if (rules.requireMinTime) {
    const requiredMs = Math.max(1, rules.minMinutes) * 60_000;
    if (params.elapsedMs < requiredMs) {
      const remainingMs = requiredMs - params.elapsedMs;
      missingReasons.push(
        `Tempo mínimo de ${rules.minMinutes} min ainda não atingido (faltam ${formatStopwatch(remainingMs)}).`
      );
    }
  }

  return {
    valid: missingReasons.length === 0,
    missingReasons,
  };
}

export function validateOccurrenceChecklistCompletion(
  occ: ResolvedOccurrence,
  nowMs = Date.now()
): EvidenceValidationResult {
  const hasPhoto = Boolean(occ.evidenceDraft?.photoId || occ.evidence?.photoId);
  const noteText = occ.evidenceDraft?.note ?? occ.evidence?.note ?? '';
  const elapsedMs = getElapsedMs(occ.timerState, nowMs);

  return validateEvidenceForCompletion(occ.evidenceRules, {
    hasPhoto,
    noteText,
    elapsedMs,
  });
}

export function describeEvidenceRequirements(rules: EvidenceRules): string {
  const parts: string[] = ['Foto'];
  if (rules.requireText) parts.push('Observação');
  if (rules.requireMinTime) parts.push(`Tempo mín. ${rules.minMinutes} min`);
  return parts.join(' + ');
}

export async function compressImageToBlob(
  source: Blob | HTMLVideoElement,
  maxDimension = 1280,
  quality = 0.78
): Promise<{ blob: Blob; mimeType: string }> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Não foi possível inicializar o processador de imagem.');
  }

  let width = 0;
  let height = 0;
  let drawSource: CanvasImageSource;
  let cleanupUrl: string | null = null;

  if (source instanceof HTMLVideoElement) {
    width = source.videoWidth || 1280;
    height = source.videoHeight || 720;
    drawSource = source;
  } else {
    cleanupUrl = URL.createObjectURL(source);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Falha ao carregar imagem selecionada.'));
      el.src = cleanupUrl!;
    });
    width = img.naturalWidth || 1280;
    height = img.naturalHeight || 720;
    drawSource = img;
  }

  try {
    const scale = Math.min(1, maxDimension / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    ctx.drawImage(drawSource, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result && result.size > 0) resolve(result);
          else reject(new Error('Falha ao comprimir foto.'));
        },
        'image/jpeg',
        quality
      );
    });

    return { blob, mimeType: 'image/jpeg' };
  } finally {
    if (cleanupUrl) {
      URL.revokeObjectURL(cleanupUrl);
    }
  }
}
