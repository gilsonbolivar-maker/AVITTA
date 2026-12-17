import { DISCIPLINE_CONFIG } from '../config/disciplineConfig';
import { avittaDb } from '../storage/db';
import type {
  EvidenceRules,
  HistoryEvent,
  OccurrenceRecord,
  PhotoRecord,
  PriorityLevel,
  RecurrenceType,
  ResolvedOccurrence,
  RoutineSeries,
} from '../types/avitta';
import { getElapsedMs, validateEvidenceForCompletion } from './evidenceRules';
import {
  addDaysToKey,
  createEmptyOccurrenceRecord,
  formatDateBR,
  getEndOfDayTimestamp,
  makeOccurrenceId,
  parseLocalDateKey,
  seriesMatchesDate,
} from './scheduleEngine';

export interface SeriesInput {
  title: string;
  description?: string;
  startDate: string;
  endDate?: string;
  time: string;
  durationMinutes: number;
  priority: PriorityLevel;
  reminderAtTime: boolean;
  reminder10MinBefore: boolean;
  evidenceRules: EvidenceRules;
  recurrenceType: RecurrenceType;
  weekdays: number[];
  icsUid?: string;
}

export interface CompletionResult {
  ok: boolean;
  error?: string;
  missingReasons?: string[];
  updatedOccurrence?: OccurrenceRecord;
  addedEvents?: HistoryEvent[];
}

export function genId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

export function isPhotoReferencedElsewhere(
  photoId: string | undefined,
  occurrences: OccurrenceRecord[],
  excludingOccurrenceId?: string,
  alsoCheckCurrentEvidenceOfExcluded = true
): boolean {
  if (!photoId) return false;
  for (const o of occurrences) {
    if (o.id === excludingOccurrenceId) {
      if (alsoCheckCurrentEvidenceOfExcluded && o.evidence?.photoId === photoId) {
        return true;
      }
      continue;
    }
    if (o.evidence?.photoId === photoId || o.evidenceDraft?.photoId === photoId) {
      return true;
    }
  }
  return false;
}

export function hasExecutionState(rec: OccurrenceRecord): boolean {
  return (
    rec.status === 'in_progress' ||
    rec.status === 'completed' ||
    rec.timerState.accumulatedMs > 0 ||
    rec.timerState.runningSince !== null ||
    Boolean(rec.evidenceDraft?.photoId) ||
    Boolean(rec.evidenceDraft?.note) ||
    Boolean(rec.evidence) ||
    rec.emergencyExitUsed
  );
}

function enforcePhotoRule(rules: EvidenceRules): EvidenceRules {
  return {
    ...rules,
    requirePhoto: true,
  };
}

function isValidPhotoBlob(blob: unknown): blob is Blob {
  return Boolean(blob && typeof (blob as Blob).size === 'number' && (blob as Blob).size > 0);
}

export async function opCreateSeries(
  input: SeriesInput,
  now = Date.now()
): Promise<{ series: RoutineSeries; event: HistoryEvent }> {
  const newSeries: RoutineSeries = {
    id: genId('ser'),
    title: input.title.trim(),
    description: input.description?.trim() || undefined,
    startDate: input.startDate,
    endDate: input.endDate,
    time: input.time,
    durationMinutes: input.durationMinutes,
    priority: input.priority,
    reminderAtTime: input.reminderAtTime,
    reminder10MinBefore: input.reminder10MinBefore,
    evidenceRules: enforcePhotoRule(input.evidenceRules),
    recurrenceType: input.recurrenceType,
    weekdays:
      input.recurrenceType === 'weekly'
        ? [...input.weekdays].sort((a, b) => a - b)
        : [0, 1, 2, 3, 4, 5, 6],
    createdAt: now,
    updatedAt: now,
    icsUid: input.icsUid,
  };

  const evt: HistoryEvent = {
    id: genId('evt'),
    occurrenceId: makeOccurrenceId(newSeries.id, newSeries.startDate),
    seriesId: newSeries.id,
    taskTitle: newSeries.title,
    type: 'created',
    timestamp: now,
    message: `Compromisso criado para ${formatDateBR(newSeries.startDate)} às ${newSeries.time}.`,
  };

  await avittaDb.commitSeriesMutationAtomic({
    saveSeries: [newSeries],
    events: [evt],
  });

  return { series: newSeries, event: evt };
}

export async function opSaveDraftEvidence(
  occ: ResolvedOccurrence,
  allOccurrences: OccurrenceRecord[],
  draft: { photoBlob?: Blob; photoMimeType?: string; note?: string },
  now = Date.now()
): Promise<{ updatedOccurrence: OccurrenceRecord; photoId?: string }> {
  const existing = allOccurrences.find((o) => o.id === occ.id);
  const base = existing ?? createEmptyOccurrenceRecord(occ);
  const previousPhotoId = base.evidenceDraft?.photoId;
  let nextPhotoId = previousPhotoId;
  let newPhoto: PhotoRecord | undefined;
  const deletePhotoIds: string[] = [];

  if (draft.photoBlob !== undefined) {
    if (!isValidPhotoBlob(draft.photoBlob)) {
      throw new Error('A foto capturada está vazia ou inválida. Tente fotografar novamente.');
    }
    nextPhotoId = genId(`photo_${occ.id}`);
    newPhoto = {
      id: nextPhotoId,
      occurrenceId: occ.id,
      blob: draft.photoBlob,
      mimeType: draft.photoMimeType ?? 'image/jpeg',
      sizeBytes: draft.photoBlob.size,
      createdAt: now,
    };
    if (
      previousPhotoId &&
      previousPhotoId !== nextPhotoId &&
      !isPhotoReferencedElsewhere(previousPhotoId, allOccurrences, occ.id, true)
    ) {
      deletePhotoIds.push(previousPhotoId);
    }
  }

  const updated: OccurrenceRecord = {
    ...base,
    evidenceDraft: {
      photoId: nextPhotoId,
      note: draft.note !== undefined ? draft.note : base.evidenceDraft?.note,
    },
  };

  await avittaDb.commitOccurrenceAndEventsAtomic({
    occurrence: updated,
    events: [],
    newPhoto,
    deletePhotoIds,
  });

  return { updatedOccurrence: updated, photoId: nextPhotoId };
}

export async function opConfirmCompletion(
  occ: ResolvedOccurrence,
  allOccurrences: OccurrenceRecord[],
  payload?: { note?: string; photoBlob?: Blob; photoMimeType?: string },
  now = Date.now()
): Promise<CompletionResult> {
  const existing = allOccurrences.find((o) => o.id === occ.id);
  if (existing?.status === 'completed' || occ.status === 'completed') {
    return { ok: false, error: 'Esta tarefa já está concluída.' };
  }

  const base = existing ?? createEmptyOccurrenceRecord(occ);
  const elapsedMs = getElapsedMs(base.timerState, now);
  const noteText = payload?.note ?? base.evidenceDraft?.note ?? '';
  const previousDraftPhotoId = base.evidenceDraft?.photoId;

  let photoId = previousDraftPhotoId;
  let photoMimeType = payload?.photoMimeType ?? 'image/jpeg';
  let photoSizeBytes: number | undefined;
  let newPhoto: PhotoRecord | undefined;
  const deletePhotoIds: string[] = [];

  if (payload?.photoBlob !== undefined) {
    if (!isValidPhotoBlob(payload.photoBlob)) {
      photoId = undefined;
    } else {
      const newPhotoId = genId(`photo_${occ.id}`);
      newPhoto = {
        id: newPhotoId,
        occurrenceId: occ.id,
        blob: payload.photoBlob,
        mimeType: photoMimeType,
        sizeBytes: payload.photoBlob.size,
        createdAt: now,
      };
      if (
        previousDraftPhotoId &&
        previousDraftPhotoId !== newPhotoId &&
        !isPhotoReferencedElsewhere(previousDraftPhotoId, allOccurrences, occ.id, true)
      ) {
        deletePhotoIds.push(previousDraftPhotoId);
      }
      photoId = newPhotoId;
      photoSizeBytes = payload.photoBlob.size;
    }
  } else if (photoId) {
    const storedPhoto = await avittaDb.getPhoto(photoId);
    if (storedPhoto && isValidPhotoBlob(storedPhoto.blob) && storedPhoto.sizeBytes > 0) {
      photoMimeType = storedPhoto.mimeType;
      photoSizeBytes = storedPhoto.sizeBytes;
    } else {
      photoId = undefined;
    }
  }

  const validation = validateEvidenceForCompletion(
    enforcePhotoRule(occ.evidenceRules),
    {
      hasPhoto: Boolean(photoId),
      noteText,
      elapsedMs,
    }
  );

  if (!validation.valid) {
    return {
      ok: false,
      missingReasons: validation.missingReasons,
    };
  }

  const endOfScheduledDay = getEndOfDayTimestamp(occ.scheduledDate);
  const isLate = now > endOfScheduledDay;

  const completedRecord: OccurrenceRecord = {
    ...base,
    status: 'completed',
    completedAt: now,
    isLate,
    timerState: {
      accumulatedMs: elapsedMs,
      runningSince: null,
    },
    emergencyExitUntil: undefined,
    evidenceDraft: {
      photoId,
      note: noteText.trim() || undefined,
    },
    evidence: {
      photoId,
      photoMimeType: photoId ? photoMimeType : undefined,
      photoSizeBytes,
      note: noteText.trim() || undefined,
      elapsedMs,
      savedAt: now,
    },
  };

  const evtEvidence: HistoryEvent = {
    id: `evt_evidence_${occ.id}`,
    occurrenceId: occ.id,
    seriesId: occ.seriesId,
    taskTitle: occ.title,
    type: 'evidence_saved',
    timestamp: now,
    message: `Evidência salva localmente com foto${
      noteText.trim() ? ' e observação' : ''
    }.`,
    isExample: occ.isExample,
  };

  const evtCompleted: HistoryEvent = {
    id: `evt_completed_${occ.id}`,
    occurrenceId: occ.id,
    seriesId: occ.seriesId,
    taskTitle: occ.title,
    type: 'completed',
    timestamp: now + 1,
    message: isLate
      ? `Concluída com atraso (tardia — prevista para ${formatDateBR(occ.scheduledDate)}).`
      : 'Concluída no dia previsto.',
    details: {
      isLate,
      elapsedMs,
    },
    isExample: occ.isExample,
  };

  await avittaDb.commitOccurrenceAndEventsAtomic({
    occurrence: completedRecord,
    events: [evtEvidence, evtCompleted],
    newPhoto,
    deletePhotoIds,
  });

  return {
    ok: true,
    updatedOccurrence: completedRecord,
    addedEvents: [evtEvidence, evtCompleted],
  };
}

export async function opUpdateSeriesWithScope(
  seriesList: RoutineSeries[],
  occurrences: OccurrenceRecord[],
  seriesId: string,
  input: SeriesInput,
  scope: 'single' | 'future',
  pivotOccurrence?: ResolvedOccurrence,
  now = Date.now()
): Promise<{
  nextSeries: RoutineSeries[];
  nextOccurrences: OccurrenceRecord[];
  addedEvents: HistoryEvent[];
}> {
  const targetSeries = seriesList.find((s) => s.id === seriesId);
  if (!targetSeries) {
    return { nextSeries: seriesList, nextOccurrences: occurrences, addedEvents: [] };
  }

  const enforcedRules = enforcePhotoRule(input.evidenceRules);

  if (scope === 'single' && pivotOccurrence) {
    const existing = occurrences.find((o) => o.id === pivotOccurrence.id);
    const base = existing ?? createEmptyOccurrenceRecord(pivotOccurrence);
    const dateChanged = base.scheduledDate !== input.startDate;
    const timeChanged = base.scheduledTime !== input.time;

    const updatedOcc: OccurrenceRecord = {
      ...base,
      titleOverride: input.title.trim(),
      descriptionOverride: input.description?.trim() || undefined,
      durationOverride: input.durationMinutes,
      priorityOverride: input.priority,
      reminderAtTimeOverride: input.reminderAtTime,
      reminder10MinBeforeOverride: input.reminder10MinBefore,
      evidenceRulesOverride: enforcedRules,
      scheduledDate: input.startDate,
      scheduledTime: input.time,
      rescheduleCount:
        dateChanged || timeChanged ? base.rescheduleCount + 1 : base.rescheduleCount,
    };

    const eventsToAdd: HistoryEvent[] = [];
    if (dateChanged || timeChanged) {
      eventsToAdd.push({
        id: genId('evt'),
        occurrenceId: updatedOcc.id,
        seriesId,
        taskTitle: updatedOcc.titleOverride ?? targetSeries.title,
        type: 'rescheduled',
        timestamp: now,
        message: `Só esta ocorrência alterada de ${formatDateBR(base.scheduledDate)} às ${base.scheduledTime} para ${formatDateBR(input.startDate)} às ${input.time}.`,
        details: {
          originalDate: base.scheduledDate,
          originalTime: base.scheduledTime,
          newDate: input.startDate,
          newTime: input.time,
        },
      });
    }

    await avittaDb.commitOccurrenceAndEventsAtomic({
      occurrence: updatedOcc,
      events: eventsToAdd,
    });

    const exists = occurrences.some((x) => x.id === updatedOcc.id);
    const nextOccurrences = exists
      ? occurrences.map((x) => (x.id === updatedOcc.id ? updatedOcc : x))
      : [...occurrences, updatedOcc];

    return {
      nextSeries: seriesList,
      nextOccurrences,
      addedEvents: eventsToAdd,
    };
  }

  const pivotDate = pivotOccurrence?.originalDate ?? targetSeries.startDate;
  const shouldSplit =
    Boolean(pivotOccurrence) &&
    targetSeries.recurrenceType !== 'once' &&
    pivotDate > targetSeries.startDate;

  if (shouldSplit && pivotOccurrence) {
    const closedOld: RoutineSeries = {
      ...targetSeries,
      endDate: addDaysToKey(pivotDate, -1),
      updatedAt: now,
    };

    const newStartDate = input.startDate >= pivotDate ? input.startDate : pivotDate;
    const newSeries: RoutineSeries = {
      id: genId('ser'),
      title: input.title.trim(),
      description: input.description?.trim() || undefined,
      startDate: newStartDate,
      endDate: input.endDate,
      time: input.time,
      durationMinutes: input.durationMinutes,
      priority: input.priority,
      reminderAtTime: input.reminderAtTime,
      reminder10MinBefore: input.reminder10MinBefore,
      evidenceRules: enforcedRules,
      recurrenceType: input.recurrenceType,
      weekdays:
        input.recurrenceType === 'weekly'
          ? [...input.weekdays].sort((a, b) => a - b)
          : [0, 1, 2, 3, 4, 5, 6],
      createdAt: now,
      updatedAt: now,
      isExample: targetSeries.isExample,
      icsUid: targetSeries.icsUid,
    };

    const saveOccurrences: OccurrenceRecord[] = [];
    const deleteOccurrenceIds: string[] = [];
    const updatePhotos: PhotoRecord[] = [];

    const tailRecords = occurrences.filter(
      (o) =>
        o.seriesId === targetSeries.id &&
        o.originalDate >= pivotDate &&
        o.status !== 'completed'
    );

    for (const rec of tailRecords) {
      if (rec.id === pivotOccurrence.id) {
        if (hasExecutionState(rec) || rec.rescheduleCount > 0) {
          const newOccDate = newStartDate;
          const newOccId = makeOccurrenceId(newSeries.id, newOccDate);
          const migrated: OccurrenceRecord = {
            ...rec,
            id: newOccId,
            seriesId: newSeries.id,
            originalDate: newOccDate,
            originalTime: newSeries.time,
            scheduledDate:
              rec.scheduledDate !== rec.originalDate
                ? rec.scheduledDate
                : newOccDate,
            scheduledTime:
              rec.scheduledTime !== rec.originalTime
                ? rec.scheduledTime
                : newSeries.time,
            titleOverride: undefined,
            descriptionOverride: undefined,
            durationOverride: undefined,
            priorityOverride: undefined,
            evidenceRulesOverride: undefined,
            reminderAtTimeOverride: undefined,
            reminder10MinBeforeOverride: undefined,
          };
          saveOccurrences.push(migrated);
          deleteOccurrenceIds.push(rec.id);

          if (rec.evidenceDraft?.photoId) {
            const photo = await avittaDb.getPhoto(rec.evidenceDraft.photoId);
            if (photo) {
              updatePhotos.push({ ...photo, occurrenceId: newOccId });
            }
          }
        } else {
          deleteOccurrenceIds.push(rec.id);
        }
      } else if (
        (hasExecutionState(rec) || rec.rescheduleCount > 0 || rec.deleted) &&
        seriesMatchesDate(newSeries, rec.originalDate)
      ) {
        const migratedId = makeOccurrenceId(newSeries.id, rec.originalDate);
        saveOccurrences.push({
          ...rec,
          id: migratedId,
          seriesId: newSeries.id,
          originalTime: newSeries.time,
          scheduledTime:
            rec.scheduledTime !== rec.originalTime ? rec.scheduledTime : newSeries.time,
        });
        deleteOccurrenceIds.push(rec.id);
        if (rec.evidenceDraft?.photoId) {
          const photo = await avittaDb.getPhoto(rec.evidenceDraft.photoId);
          if (photo) {
            updatePhotos.push({ ...photo, occurrenceId: migratedId });
          }
        }
      } else {
        deleteOccurrenceIds.push(rec.id);
      }
    }

    const evt: HistoryEvent = {
      id: genId('evt'),
      occurrenceId: makeOccurrenceId(newSeries.id, newSeries.startDate),
      seriesId: newSeries.id,
      taskTitle: newSeries.title,
      type: 'rescheduled',
      timestamp: now,
      message: `Série atualizada ("Esta e as próximas") a partir de ${formatDateBR(newSeries.startDate)} às ${newSeries.time} (passado e execução preservados).`,
      details: {
        originalDate: pivotOccurrence.scheduledDate,
        originalTime: pivotOccurrence.scheduledTime,
        newDate: newSeries.startDate,
        newTime: newSeries.time,
      },
      isExample: targetSeries.isExample,
    };

    await avittaDb.commitSeriesMutationAtomic({
      saveSeries: [closedOld, newSeries],
      saveOccurrences,
      deleteOccurrenceIds,
      updatePhotos,
      events: [evt],
    });

    const deleteSet = new Set(deleteOccurrenceIds);
    const nextSeries = [
      ...seriesList.map((s) => (s.id === closedOld.id ? closedOld : s)),
      newSeries,
    ];
    const nextOccurrences = [
      ...occurrences.filter((o) => !deleteSet.has(o.id)),
      ...saveOccurrences,
    ];

    return {
      nextSeries,
      nextOccurrences,
      addedEvents: [evt],
    };
  }

  const updatedSeries: RoutineSeries = {
    ...targetSeries,
    title: input.title.trim(),
    description: input.description?.trim() || undefined,
    startDate: input.startDate,
    endDate: input.endDate,
    time: input.time,
    durationMinutes: input.durationMinutes,
    priority: input.priority,
    reminderAtTime: input.reminderAtTime,
    reminder10MinBefore: input.reminder10MinBefore,
    evidenceRules: enforcedRules,
    recurrenceType: input.recurrenceType,
    weekdays:
      input.recurrenceType === 'weekly'
        ? [...input.weekdays].sort((a, b) => a - b)
        : [0, 1, 2, 3, 4, 5, 6],
    updatedAt: now,
  };

  const saveOccurrences: OccurrenceRecord[] = [];
  const deleteOccurrenceIds: string[] = [];
  const updatePhotos: PhotoRecord[] = [];

  if (
    pivotOccurrence &&
    pivotOccurrence.originalDate === targetSeries.startDate &&
    input.startDate !== targetSeries.startDate
  ) {
    const existingPivot = occurrences.find((o) => o.id === pivotOccurrence.id);
    if (existingPivot && existingPivot.status !== 'completed') {
      if (hasExecutionState(existingPivot)) {
        const newOccId = makeOccurrenceId(updatedSeries.id, input.startDate);
        saveOccurrences.push({
          ...existingPivot,
          id: newOccId,
          originalDate: input.startDate,
          originalTime: updatedSeries.time,
          scheduledDate: input.startDate,
          scheduledTime: updatedSeries.time,
        });
        deleteOccurrenceIds.push(existingPivot.id);
        if (existingPivot.evidenceDraft?.photoId) {
          const photo = await avittaDb.getPhoto(existingPivot.evidenceDraft.photoId);
          if (photo) updatePhotos.push({ ...photo, occurrenceId: newOccId });
        }
      } else {
        deleteOccurrenceIds.push(existingPivot.id);
      }
    }
  }

  await avittaDb.commitSeriesMutationAtomic({
    saveSeries: [updatedSeries],
    saveOccurrences,
    deleteOccurrenceIds,
    updatePhotos,
  });

  const deleteSet = new Set(deleteOccurrenceIds);
  return {
    nextSeries: seriesList.map((s) => (s.id === updatedSeries.id ? updatedSeries : s)),
    nextOccurrences: [
      ...occurrences.filter((o) => !deleteSet.has(o.id)),
      ...saveOccurrences,
    ],
    addedEvents: [],
  };
}

export async function opRescheduleOccurrence(
  seriesList: RoutineSeries[],
  occurrences: OccurrenceRecord[],
  occ: ResolvedOccurrence,
  newDate: string,
  newTime: string,
  reason: string,
  scope: 'single' | 'future',
  updatedWeekdays?: number[],
  now = Date.now()
): Promise<{
  nextSeries: RoutineSeries[];
  nextOccurrences: OccurrenceRecord[];
  addedEvents: HistoryEvent[];
}> {
  const targetSeries = seriesList.find((s) => s.id === occ.seriesId);
  if (!targetSeries) {
    return { nextSeries: seriesList, nextOccurrences: occurrences, addedEvents: [] };
  }

  if (scope === 'single' || occ.recurrenceType === 'once') {
    const existing = occurrences.find((o) => o.id === occ.id);
    const base = existing ?? createEmptyOccurrenceRecord(occ);
    const updated: OccurrenceRecord = {
      ...base,
      scheduledDate: newDate,
      scheduledTime: newTime,
      rescheduleCount: base.rescheduleCount + 1,
      rescheduleReason: reason.trim() || base.rescheduleReason,
    };

    const evt: HistoryEvent = {
      id: genId('evt'),
      occurrenceId: updated.id,
      seriesId: occ.seriesId,
      taskTitle: occ.title,
      type: 'rescheduled',
      timestamp: now,
      message: `Reagendada (só esta ocorrência) de ${formatDateBR(occ.scheduledDate)} às ${occ.scheduledTime} para ${formatDateBR(newDate)} às ${newTime}.${
        reason.trim() ? ` Motivo: ${reason.trim()}` : ''
      }`,
      details: {
        originalDate: occ.scheduledDate,
        originalTime: occ.scheduledTime,
        newDate,
        newTime,
        reason: reason.trim() || undefined,
      },
      isExample: occ.isExample,
    };

    await avittaDb.commitOccurrenceAndEventsAtomic({
      occurrence: updated,
      events: [evt],
    });

    const exists = occurrences.some((x) => x.id === updated.id);
    const nextOccurrences = exists
      ? occurrences.map((x) => (x.id === updated.id ? updated : x))
      : [...occurrences, updated];

    return {
      nextSeries: seriesList,
      nextOccurrences,
      addedEvents: [evt],
    };
  }

  const effectiveWeekdays =
    targetSeries.recurrenceType === 'weekly'
      ? [...(updatedWeekdays ?? targetSeries.weekdays)].sort((a, b) => a - b)
      : targetSeries.weekdays;

  if (targetSeries.recurrenceType === 'weekly') {
    const targetDay = parseLocalDateKey(newDate).getDay();
    if (!effectiveWeekdays.includes(targetDay)) {
      throw new Error(
        `A data escolhida (${formatDateBR(newDate)}) não está incluída nos dias semanais selecionados para a série.`
      );
    }
  }

  const shouldSplit = occ.originalDate > targetSeries.startDate;
  const saveSeries: RoutineSeries[] = [];
  const saveOccurrences: OccurrenceRecord[] = [];
  const deleteOccurrenceIds: string[] = [];
  const updatePhotos: PhotoRecord[] = [];
  const deletePhotoIds: string[] = [];

  let targetSeriesForEvent: RoutineSeries;

  if (shouldSplit) {
    const closedOld: RoutineSeries = {
      ...targetSeries,
      endDate: addDaysToKey(occ.originalDate, -1),
      updatedAt: now,
    };

    const newSeries: RoutineSeries = {
      ...targetSeries,
      id: genId('ser'),
      startDate: newDate,
      endDate: targetSeries.endDate,
      time: newTime,
      weekdays: effectiveWeekdays,
      createdAt: now,
      updatedAt: now,
    };

    saveSeries.push(closedOld, newSeries);
    targetSeriesForEvent = newSeries;

    const tailRecords = occurrences.filter(
      (o) =>
        o.seriesId === targetSeries.id &&
        o.originalDate >= occ.originalDate &&
        o.status !== 'completed'
    );

    for (const rec of tailRecords) {
      if (rec.id === occ.id && hasExecutionState(rec)) {
        const newOccId = makeOccurrenceId(newSeries.id, newDate);
        saveOccurrences.push({
          ...rec,
          id: newOccId,
          seriesId: newSeries.id,
          originalDate: newDate,
          originalTime: newTime,
          scheduledDate: newDate,
          scheduledTime: newTime,
          rescheduleCount: rec.rescheduleCount + 1,
          rescheduleReason: reason.trim() || rec.rescheduleReason,
        });
        deleteOccurrenceIds.push(rec.id);
        if (rec.evidenceDraft?.photoId) {
          const photo = await avittaDb.getPhoto(rec.evidenceDraft.photoId);
          if (photo) updatePhotos.push({ ...photo, occurrenceId: newOccId });
        }
      } else {
        deleteOccurrenceIds.push(rec.id);
        if (
          rec.evidenceDraft?.photoId &&
          !isPhotoReferencedElsewhere(rec.evidenceDraft.photoId, occurrences, rec.id, true)
        ) {
          deletePhotoIds.push(rec.evidenceDraft.photoId);
        }
      }
    }
  } else {
    const updatedSeries: RoutineSeries = {
      ...targetSeries,
      startDate: newDate,
      time: newTime,
      weekdays: effectiveWeekdays,
      updatedAt: now,
    };
    saveSeries.push(updatedSeries);
    targetSeriesForEvent = updatedSeries;

    const existing = occurrences.find((o) => o.id === occ.id);
    if (existing && existing.status !== 'completed') {
      if (hasExecutionState(existing)) {
        const newOccId = makeOccurrenceId(updatedSeries.id, newDate);
        saveOccurrences.push({
          ...existing,
          id: newOccId,
          originalDate: newDate,
          originalTime: newTime,
          scheduledDate: newDate,
          scheduledTime: newTime,
          rescheduleCount: existing.rescheduleCount + 1,
          rescheduleReason: reason.trim() || existing.rescheduleReason,
        });
        if (newOccId !== existing.id) {
          deleteOccurrenceIds.push(existing.id);
          if (existing.evidenceDraft?.photoId) {
            const photo = await avittaDb.getPhoto(existing.evidenceDraft.photoId);
            if (photo) updatePhotos.push({ ...photo, occurrenceId: newOccId });
          }
        }
      } else if (existing.id !== makeOccurrenceId(updatedSeries.id, newDate)) {
        deleteOccurrenceIds.push(existing.id);
      }
    }

    for (const o of occurrences) {
      if (
        o.seriesId === targetSeries.id &&
        o.id !== occ.id &&
        o.status !== 'completed' &&
        o.originalDate < newDate
      ) {
        deleteOccurrenceIds.push(o.id);
        if (
          o.evidenceDraft?.photoId &&
          !isPhotoReferencedElsewhere(o.evidenceDraft.photoId, occurrences, o.id, true)
        ) {
          deletePhotoIds.push(o.evidenceDraft.photoId);
        }
      }
    }
  }

  const newOccIdForEvent = makeOccurrenceId(targetSeriesForEvent.id, newDate);
  const evt: HistoryEvent = {
    id: genId('evt'),
    occurrenceId: newOccIdForEvent,
    seriesId: targetSeriesForEvent.id,
    taskTitle: occ.title,
    type: 'rescheduled',
    timestamp: now,
    message: `${shouldSplit ? 'Esta e as próximas reagendadas' : 'Série reagendada'} de ${formatDateBR(occ.scheduledDate)} às ${occ.scheduledTime} para ${formatDateBR(newDate)} às ${newTime}.${
      reason.trim() ? ` Motivo: ${reason.trim()}` : ''
    }`,
    details: {
      originalDate: occ.scheduledDate,
      originalTime: occ.scheduledTime,
      newDate,
      newTime,
      reason: reason.trim() || undefined,
    },
    isExample: occ.isExample,
  };

  await avittaDb.commitSeriesMutationAtomic({
    saveSeries,
    saveOccurrences,
    deleteOccurrenceIds,
    updatePhotos,
    deletePhotoIds,
    events: [evt],
  });

  const savedSeriesMap = new Map(saveSeries.map((s) => [s.id, s]));
  const nextSeries = seriesList.map((s) => savedSeriesMap.get(s.id) ?? s);
  for (const s of saveSeries) {
    if (!seriesList.some((x) => x.id === s.id)) {
      nextSeries.push(s);
    }
  }

  const delSet = new Set(deleteOccurrenceIds);
  const savedOccMap = new Map(saveOccurrences.map((o) => [o.id, o]));
  const nextOccurrences = occurrences
    .filter((o) => !delSet.has(o.id))
    .map((o) => savedOccMap.get(o.id) ?? o);
  for (const o of saveOccurrences) {
    if (!nextOccurrences.some((x) => x.id === o.id)) {
      nextOccurrences.push(o);
    }
  }

  return {
    nextSeries,
    nextOccurrences,
    addedEvents: [evt],
  };
}

export async function opDeleteWithScope(
  seriesList: RoutineSeries[],
  occurrences: OccurrenceRecord[],
  seriesId: string,
  scope: 'single' | 'future' | 'all',
  pivotOccurrence?: ResolvedOccurrence,
  now = Date.now()
): Promise<{
  nextSeries: RoutineSeries[];
  nextOccurrences: OccurrenceRecord[];
}> {
  const targetSeries = seriesList.find((s) => s.id === seriesId);
  if (!targetSeries) {
    return { nextSeries: seriesList, nextOccurrences: occurrences };
  }

  if (scope === 'single' && pivotOccurrence) {
    const existing = occurrences.find((o) => o.id === pivotOccurrence.id);
    const rec: OccurrenceRecord = {
      ...(existing ?? createEmptyOccurrenceRecord(pivotOccurrence)),
      deleted: true,
    };

    const deletePhotoIds: string[] = [];
    if (
      rec.evidenceDraft?.photoId &&
      !isPhotoReferencedElsewhere(rec.evidenceDraft.photoId, occurrences, rec.id, true)
    ) {
      deletePhotoIds.push(rec.evidenceDraft.photoId);
      rec.evidenceDraft = { ...rec.evidenceDraft, photoId: undefined };
    }

    await avittaDb.commitSeriesMutationAtomic({
      saveOccurrences: [rec],
      deletePhotoIds,
    });

    const exists = occurrences.some((x) => x.id === rec.id);
    return {
      nextSeries: seriesList,
      nextOccurrences: exists
        ? occurrences.map((x) => (x.id === rec.id ? rec : x))
        : [...occurrences, rec],
    };
  }

  if (scope === 'future' && pivotOccurrence) {
    const cutDate = pivotOccurrence.originalDate;
    const closed: RoutineSeries = {
      ...targetSeries,
      endDate: addDaysToKey(cutDate, -1),
      updatedAt: now,
    };

    const deleteOccurrenceIds: string[] = [];
    const deletePhotoIds: string[] = [];
    for (const o of occurrences) {
      if (
        o.seriesId === targetSeries.id &&
        o.originalDate >= cutDate &&
        o.status !== 'completed'
      ) {
        deleteOccurrenceIds.push(o.id);
        if (
          o.evidenceDraft?.photoId &&
          !isPhotoReferencedElsewhere(o.evidenceDraft.photoId, occurrences, o.id, true)
        ) {
          deletePhotoIds.push(o.evidenceDraft.photoId);
        }
      }
    }

    await avittaDb.commitSeriesMutationAtomic({
      saveSeries: [closed],
      deleteOccurrenceIds,
      deletePhotoIds,
    });

    const delSet = new Set(deleteOccurrenceIds);
    return {
      nextSeries: seriesList.map((s) => (s.id === closed.id ? closed : s)),
      nextOccurrences: occurrences.filter((o) => !delSet.has(o.id)),
    };
  }

  const relatedOccs = occurrences.filter((o) => o.seriesId === seriesId);
  const deleteOccurrenceIds = relatedOccs.map((o) => o.id);
  const deletePhotoIds: string[] = [];
  for (const o of relatedOccs) {
    if (o.evidence?.photoId) deletePhotoIds.push(o.evidence.photoId);
    if (o.evidenceDraft?.photoId) deletePhotoIds.push(o.evidenceDraft.photoId);
  }

  await avittaDb.commitSeriesMutationAtomic({
    deleteSeriesIds: [seriesId],
    deleteOccurrenceIds,
    deletePhotoIds: Array.from(new Set(deletePhotoIds)),
  });

  return {
    nextSeries: seriesList.filter((s) => s.id !== seriesId),
    nextOccurrences: occurrences.filter((o) => o.seriesId !== seriesId),
  };
}

export async function opActivateEmergencyExit(
  occ: ResolvedOccurrence,
  occurrences: OccurrenceRecord[],
  reason?: string,
  now = Date.now()
): Promise<{
  ok: boolean;
  error?: string;
  updatedOccurrence?: OccurrenceRecord;
  event?: HistoryEvent;
}> {
  const existing = occurrences.find((o) => o.id === occ.id);
  const base = existing ?? createEmptyOccurrenceRecord(occ);

  if (base.emergencyExitUsed) {
    return {
      ok: false,
      error:
        'A saída de emergência já foi utilizada para esta ocorrência (limite de 1 vez).',
    };
  }

  const until =
    now + DISCIPLINE_CONFIG.EMERGENCY_EXIT_DURATION_MINUTES * 60_000;

  const updated: OccurrenceRecord = {
    ...base,
    emergencyExitUsed: true,
    emergencyExitUntil: until,
    emergencyExitReason: reason?.trim() || undefined,
    emergencyExitExpiredLogged: false,
  };

  const evt: HistoryEvent = {
    id: genId('evt'),
    occurrenceId: occ.id,
    seriesId: occ.seriesId,
    taskTitle: occ.title,
    type: 'emergency_exit_started',
    timestamp: now,
    message: `Saída de emergência de ${DISCIPLINE_CONFIG.EMERGENCY_EXIT_DURATION_MINUTES} min ativada.${
      reason?.trim() ? ` Motivo: ${reason.trim()}` : ''
    }`,
    details: {
      reason: reason?.trim() || undefined,
    },
    isExample: occ.isExample,
  };

  await avittaDb.commitOccurrenceAndEventsAtomic({
    occurrence: updated,
    events: [evt],
  });

  return { ok: true, updatedOccurrence: updated, event: evt };
}
