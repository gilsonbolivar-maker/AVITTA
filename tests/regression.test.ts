import assert from 'node:assert/strict';
import { buildOptionalExampleRoutine } from '../src/data/exampleData';
import {
  opActivateEmergencyExit,
  opConfirmCompletion,
  opCreateSeries,
  opDeleteWithScope,
  opRescheduleOccurrence,
  opSaveDraftEvidence,
  opUpdateSeriesWithScope,
} from '../src/domain/avittaOperations';
import { validateOccurrenceChecklistCompletion } from '../src/domain/evidenceRules';
import { parseIcsCalendar } from '../src/domain/icsParser';
import {
  getMissingProfileFields,
  validateUserProfile,
} from '../src/domain/profileValidation';
import { buildQuickSeriesInput } from '../src/domain/quickTask';
import {
  addDaysToKey,
  computePerformanceStats,
  createEmptyOccurrenceRecord,
  getNextMatchingDates,
  makeOccurrenceId,
  resolveAllPendingUpToNow,
  resolveHistoryOccurrences,
  resolveOccurrenceById,
  resolveOccurrencesInRange,
  toLocalDateKey,
} from '../src/domain/scheduleEngine';
import { buildBlockerWindows } from '../src/services/nativeBlocker';
import {
  evaluateActiveReminders,
  makeReminderKey,
} from '../src/services/notificationsService';
import {
  avittaDb,
  DEFAULT_SETTINGS,
  setIndexedDbFactoryForTest,
  StorageQuotaError,
} from '../src/storage/db';
import type {
  AppSettings,
  OccurrenceRecord,
  ResolvedOccurrence,
  RoutineSeries,
  StandaloneReminder,
} from '../src/types/avitta';

// ============================================================================
// Faithful In-Memory IndexedDB Mock (ACID staged writes + abort/quota injection)
// ============================================================================

type FailureMode =
  | { type: 'abort_after_request_success'; error?: Error }
  | { type: 'quota_exceeded_on_write' }
  | null;

class MockIndexedDB {
  private stores = new Map<string, Map<string, unknown>>();
  public nextWriteFailure: FailureMode = null;

  reset() {
    this.stores.clear();
    this.nextWriteFailure = null;
  }

  private ensureStore(name: string): Map<string, unknown> {
    let map = this.stores.get(name);
    if (!map) {
      map = new Map();
      this.stores.set(name, map);
    }
    return map;
  }

  createFactory(): IDBFactory {
    const self = this;

    const dbProxy = {
      objectStoreNames: {
        contains: (name: string) => self.stores.has(name),
      },
      createObjectStore: (name: string) => {
        self.ensureStore(name);
        return {
          createIndex: () => ({}),
        };
      },
      transaction: (storeNames: string | string[], mode: IDBTransactionMode = 'readonly') => {
        const names = Array.isArray(storeNames) ? storeNames : [storeNames];
        // Stage copy of touched stores so aborted transactions NEVER mutate committed state
        const staged = new Map<string, Map<string, unknown>>();
        for (const n of names) {
          staged.set(n, new Map(self.ensureStore(n)));
        }

        const failure = mode === 'readwrite' ? self.nextWriteFailure : null;
        if (mode === 'readwrite' && self.nextWriteFailure) {
          self.nextWriteFailure = null;
        }

        let aborted = false;
        let pendingOps = 0;
        let finishScheduled = false;

        const tx: {
          error: unknown;
          oncomplete: (() => void) | null;
          onerror: (() => void) | null;
          onabort: (() => void) | null;
          abort: () => void;
          objectStore: (name: string) => unknown;
        } = {
          error: null,
          oncomplete: null,
          onerror: null,
          onabort: null,
          abort: () => {
            if (aborted) return;
            aborted = true;
            queueMicrotask(() => {
              tx.onabort?.();
            });
          },
          objectStore: (name: string) => {
            const working = staged.get(name) ?? self.ensureStore(name);
            const scheduleFinalize = () => {
              if (finishScheduled || aborted) return;
              if (pendingOps === 0) {
                finishScheduled = true;
                queueMicrotask(() => {
                  if (aborted) return;
                  if (failure?.type === 'abort_after_request_success') {
                    aborted = true;
                    tx.error =
                      failure.error ??
                      new Error('Transação abortada após sucesso da requisição.');
                    tx.onabort?.();
                    return;
                  }
                  if (mode === 'readwrite') {
                    for (const [k, map] of staged.entries()) {
                      self.stores.set(k, map);
                    }
                  }
                  tx.oncomplete?.();
                });
              }
            };

            const enqueueOp = (fn: () => unknown, isWrite: boolean) => {
              pendingOps++;
              const req: {
                result: unknown;
                error: unknown;
                onsuccess: (() => void) | null;
                onerror: (() => void) | null;
              } = {
                result: undefined,
                error: null,
                onsuccess: null,
                onerror: null,
              };

              queueMicrotask(() => {
                if (aborted) {
                  pendingOps--;
                  return;
                }
                if (isWrite && failure?.type === 'quota_exceeded_on_write') {
                  const quotaErr = new Error('QuotaExceededError simulated') as Error & {
                    name: string;
                    code: number;
                  };
                  quotaErr.name = 'QuotaExceededError';
                  quotaErr.code = 22;
                  req.error = quotaErr;
                  tx.error = quotaErr;
                  pendingOps--;
                  req.onerror?.();
                  scheduleFinalize();
                  return;
                }
                try {
                  req.result = fn();
                  pendingOps--;
                  req.onsuccess?.();
                } catch (err) {
                  req.error = err;
                  tx.error = err;
                  pendingOps--;
                  req.onerror?.();
                }
                scheduleFinalize();
              });

              return req;
            };

            return {
              getAll: () => enqueueOp(() => Array.from(working.values()), false),
              get: (key: string) => enqueueOp(() => working.get(key), false),
              put: (val: { id: string }) =>
                enqueueOp(() => {
                  working.set(val.id, structuredCloneCompat(val));
                  return val.id;
                }, true),
              delete: (key: string) =>
                enqueueOp(() => {
                  working.delete(key);
                  return undefined;
                }, true),
              clear: () =>
                enqueueOp(() => {
                  working.clear();
                  return undefined;
                }, true),
            };
          },
        };

        return tx;
      },
    };

    return {
      open: () => {
        const req: {
          result: unknown;
          error: unknown;
          onupgradeneeded: (() => void) | null;
          onsuccess: (() => void) | null;
          onerror: (() => void) | null;
        } = {
          result: dbProxy,
          error: null,
          onupgradeneeded: null,
          onsuccess: null,
          onerror: null,
        };
        queueMicrotask(() => {
          req.onupgradeneeded?.();
          req.onsuccess?.();
        });
        return req as unknown as IDBOpenDBRequest;
      },
    } as unknown as IDBFactory;
  }
}

function structuredCloneCompat<T>(value: T): T {
  if (value && typeof value === 'object' && 'blob' in (value as Record<string, unknown>)) {
    const rec = value as Record<string, unknown>;
    const copy = { ...rec };
    // Preserve Blob instance as-is since structuredClone on Node Blob works or keep reference
    return copy as T;
  }
  return structuredClone(value);
}

const mockIdb = new MockIndexedDB();

function resetDbEnv() {
  mockIdb.reset();
  setIndexedDbFactoryForTest(mockIdb.createFactory());
}

async function simulateReload() {
  setIndexedDbFactoryForTest(mockIdb.createFactory());
  return avittaDb.loadAllState();
}

function localTimestamp(dateKey: string, timeStr: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
}

function defaultSettings(): AppSettings {
  return { ...DEFAULT_SETTINGS, onboardingChoice: 'empty' };
}

// ============================================================================
// Regression Suite
// ============================================================================

async function runTests() {
  const results: Array<{ name: string; passed: boolean; error?: unknown }> = [];

  async function test(name: string, fn: () => Promise<void> | void) {
    resetDbEnv();
    try {
      await fn();
      results.push({ name, passed: true });
      console.log(`PASS: ${name}`);
    } catch (error) {
      results.push({ name, passed: false, error });
      console.error(`FAIL: ${name}`);
      console.error(error);
    }
  }

  // --------------------------------------------------------------------------
  // 1. Confirmar apenas o que foi gravado (tx.oncomplete, abort, quota, double tap)
  // --------------------------------------------------------------------------
  await test('1A. Aborto após req.onsuccess não confirma conclusão e preserva pendência após recarga', async () => {
    const now = localTimestamp('2026-12-16', '09:00');
    const { series: s1 } = await opCreateSeries(
      {
        title: 'Estudar módulo',
        startDate: '2026-12-16',
        time: '09:00',
        durationMinutes: 30,
        priority: 'alta',
        reminderAtTime: true,
        reminder10MinBefore: true,
        evidenceRules: {
          requirePhoto: false,
          requireText: true,
          requireMinTime: false,
          minMinutes: 1,
        },
        recurrenceType: 'once',
        weekdays: [],
      },
      now
    );

    const occ = resolveOccurrencesInRange([s1], [], '2026-12-16', '2026-12-16', now)[0];
    assert.ok(occ);

    // Save draft note + mandatory photo
    const draftRes = await opSaveDraftEvidence(
      occ,
      [],
      {
        note: 'Rascunho importante',
        photoBlob: new Blob(['foto-1a'], { type: 'image/jpeg' }),
        photoMimeType: 'image/jpeg',
      },
      now + 1000
    );

    // Inject abort AFTER req.onsuccess on the completion transaction
    mockIdb.nextWriteFailure = {
      type: 'abort_after_request_success',
      error: new Error('Aborto simulado após req.onsuccess'),
    };

    await assert.rejects(
      () =>
        opConfirmCompletion(
          resolveOccurrenceById([s1], [draftRes.updatedOccurrence], occ.id, now + 2000)!,
          [draftRes.updatedOccurrence],
          { note: 'Rascunho importante' },
          now + 2000
        ),
      /Aborto simulado/
    );

    // Simulate page reload and inspect persisted DB
    const reloaded = await simulateReload();
    const reloadedOcc = resolveOccurrenceById(reloaded.series, reloaded.occurrences, occ.id, now + 3000);
    assert.ok(reloadedOcc);
    assert.equal(reloadedOcc.status, 'pending', 'Tarefa deve permanecer pendente após aborto');
    assert.equal(reloadedOcc.evidenceDraft?.note, 'Rascunho importante', 'Rascunho deve ser preservado');
    assert.equal(reloadedOcc.evidenceDraft?.photoId, draftRes.photoId, 'Foto do rascunho deve permanecer salva');
    assert.equal(
      reloaded.events.filter((e) => e.type === 'completed' || e.type === 'evidence_saved').length,
      0,
      'Nenhum evento de conclusão/evidência pode existir após aborto'
    );
  });

  await test('1B. QuotaExceededError propaga erro explícito, preserva rascunho e evita evento indevido', async () => {
    const now = localTimestamp('2026-12-16', '10:00');
    const { series: s1 } = await opCreateSeries(
      {
        title: 'Leitura técnica',
        startDate: '2026-12-16',
        time: '10:00',
        durationMinutes: 20,
        priority: 'media',
        reminderAtTime: true,
        reminder10MinBefore: true,
        evidenceRules: {
          requirePhoto: true,
          requireText: true,
          requireMinTime: false,
          minMinutes: 1,
        },
        recurrenceType: 'once',
        weekdays: [],
      },
      now
    );

    const occ = resolveOccurrencesInRange([s1], [], '2026-12-16', '2026-12-16', now)[0];
    const draftRes = await opSaveDraftEvidence(
      occ,
      [],
      {
        note: 'Capítulo 3 concluído',
        photoBlob: new Blob(['foto-1b'], { type: 'image/jpeg' }),
        photoMimeType: 'image/jpeg',
      },
      now + 500
    );

    mockIdb.nextWriteFailure = { type: 'quota_exceeded_on_write' };

    await assert.rejects(
      () =>
        opConfirmCompletion(
          resolveOccurrenceById([s1], [draftRes.updatedOccurrence], occ.id, now + 1000)!,
          [draftRes.updatedOccurrence],
          { note: 'Capítulo 3 concluído' },
          now + 1000
        ),
      (err: unknown) => err instanceof StorageQuotaError
    );

    const reloaded = await simulateReload();
    const reloadedOcc = resolveOccurrenceById(reloaded.series, reloaded.occurrences, occ.id, now + 2000);
    assert.equal(reloadedOcc?.status, 'pending');
    assert.equal(reloadedOcc?.evidenceDraft?.note, 'Capítulo 3 concluído');
    assert.equal(reloadedOcc?.evidenceDraft?.photoId, draftRes.photoId);
    assert.equal(reloaded.events.filter((e) => e.type === 'completed').length, 0);
  });

  await test('1C. Toque duplo / chamada repetida gera apenas uma conclusão e um par de eventos', async () => {
    const now = localTimestamp('2026-12-16', '11:00');
    const { series: s1 } = await opCreateSeries(
      {
        title: 'Treino rápido',
        startDate: '2026-12-16',
        time: '11:00',
        durationMinutes: 15,
        priority: 'alta',
        reminderAtTime: false,
        reminder10MinBefore: false,
        evidenceRules: {
          requirePhoto: true,
          requireText: true,
          requireMinTime: false,
          minMinutes: 1,
        },
        recurrenceType: 'once',
        weekdays: [],
      },
      now
    );

    const occ = resolveOccurrencesInRange([s1], [], '2026-12-16', '2026-12-16', now)[0];
    const first = await opConfirmCompletion(
      occ,
      [],
      {
        note: 'Feito 20min',
        photoBlob: new Blob(['foto-1c'], { type: 'image/jpeg' }),
        photoMimeType: 'image/jpeg',
      },
      now + 5000
    );
    assert.equal(first.ok, true);
    assert.ok(first.updatedOccurrence);

    // Second attempt against updated occurrences
    const resolvedAfterFirst = resolveOccurrenceById([s1], [first.updatedOccurrence], occ.id, now + 6000)!;
    const second = await opConfirmCompletion(
      resolvedAfterFirst,
      [first.updatedOccurrence],
      { note: 'Feito 20min' },
      now + 6000
    );
    assert.equal(second.ok, false);

    const reloaded = await simulateReload();
    assert.equal(reloaded.events.filter((e) => e.type === 'completed').length, 1);
    assert.equal(reloaded.events.filter((e) => e.type === 'evidence_saved').length, 1);
  });

  // --------------------------------------------------------------------------
  // 2. Preservar a foto ao refazer
  // --------------------------------------------------------------------------
  await test('2. Refazer foto preserva original se falhar, substitui e remove só foto antiga sem referências ao ter êxito', async () => {
    const now = localTimestamp('2026-12-16', '08:00');
    const { series: s1 } = await opCreateSeries(
      {
        title: 'Caminhada com foto',
        startDate: '2026-12-16',
        time: '08:00',
        durationMinutes: 30,
        priority: 'alta',
        reminderAtTime: true,
        reminder10MinBefore: true,
        evidenceRules: {
          requirePhoto: true,
          requireText: false,
          requireMinTime: false,
          minMinutes: 1,
        },
        recurrenceType: 'once',
        weekdays: [],
      },
      now
    );

    let occ = resolveOccurrencesInRange([s1], [], '2026-12-16', '2026-12-16', now)[0];

    // Mandatory photo validation must block completion on both execution and checklist paths before photo exists
    const blockedExec = await opConfirmCompletion(occ, [], {}, now + 100);
    assert.equal(blockedExec.ok, false);
    assert.ok(blockedExec.missingReasons?.some((m) => m.toLowerCase().includes('foto')));
    const blockedChecklist = validateOccurrenceChecklistCompletion(occ, now + 100);
    assert.equal(blockedChecklist.valid, false);
    assert.ok(blockedChecklist.missingReasons.some((m) => m.toLowerCase().includes('foto')));

    // Save initial photo
    const blob1 = new Blob(['foto-original'], { type: 'image/jpeg' });
    const draft1 = await opSaveDraftEvidence(occ, [], { photoBlob: blob1, photoMimeType: 'image/jpeg' }, now + 200);
    const oldPhotoId = draft1.photoId!;
    assert.ok(oldPhotoId);

    // Simulate failed replacement (abort / quota) -> original photo MUST remain intact in DB
    mockIdb.nextWriteFailure = { type: 'abort_after_request_success' };
    occ = resolveOccurrenceById([s1], [draft1.updatedOccurrence], occ.id, now + 300)!;
    const blobFail = new Blob(['foto-falhou'], { type: 'image/jpeg' });
    await assert.rejects(() =>
      opSaveDraftEvidence(occ, [draft1.updatedOccurrence], { photoBlob: blobFail, photoMimeType: 'image/jpeg' }, now + 400)
    );

    const afterFailReload = await simulateReload();
    const afterFailOcc = resolveOccurrenceById(afterFailReload.series, afterFailReload.occurrences, occ.id, now + 500)!;
    assert.equal(afterFailOcc.evidenceDraft?.photoId, oldPhotoId);
    assert.ok(await avittaDb.getPhoto(oldPhotoId), 'Foto original deve continuar salva após falha');

    // Successful replacement -> saves new photo, updates occurrence link, deletes unreferenced old photo
    const blob2 = new Blob(['foto-nova'], { type: 'image/jpeg' });
    const draft2 = await opSaveDraftEvidence(afterFailOcc, afterFailReload.occurrences, { photoBlob: blob2, photoMimeType: 'image/jpeg' }, now + 600);
    const newPhotoId = draft2.photoId!;
    assert.notEqual(newPhotoId, oldPhotoId);

    const afterSuccessReload = await simulateReload();
    const afterSuccessOcc = resolveOccurrenceById(afterSuccessReload.series, afterSuccessReload.occurrences, occ.id, now + 700)!;
    assert.equal(afterSuccessOcc.evidenceDraft?.photoId, newPhotoId);
    assert.ok(await avittaDb.getPhoto(newPhotoId), 'Nova foto deve estar salva');
    assert.equal(await avittaDb.getPhoto(oldPhotoId), undefined, 'Foto antiga sem referências deve ser removida');

    // If old photo is also referenced by another occurrence, replacing on one must NOT delete the shared photo
    const otherOccRef: OccurrenceRecord = {
      id: makeOccurrenceId(s1.id, '2026-12-17'),
      seriesId: s1.id,
      originalDate: '2026-12-17',
      originalTime: '08:00',
      scheduledDate: '2026-12-17',
      scheduledTime: '08:00',
      status: 'pending',
      rescheduleCount: 0,
      timerState: { accumulatedMs: 0, runningSince: null },
      evidenceDraft: { photoId: newPhotoId },
      emergencyExitUsed: false,
    };
    await avittaDb.saveOccurrence(otherOccRef);
    const blob3 = new Blob(['foto-terceira'], { type: 'image/jpeg' });
    const draft3 = await opSaveDraftEvidence(
      afterSuccessOcc,
      [...afterSuccessReload.occurrences, otherOccRef],
      { photoBlob: blob3, photoMimeType: 'image/jpeg' },
      now + 750
    );
    assert.ok(await avittaDb.getPhoto(newPhotoId), 'Foto ainda referenciada por outra ocorrência deve permanecer salva');

    // Complete with replacement photo
    const readyOcc = resolveOccurrenceById(afterSuccessReload.series, [draft3.updatedOccurrence], occ.id, now + 800)!;
    const completed = await opConfirmCompletion(readyOcc, [draft3.updatedOccurrence], {}, now + 800);
    assert.equal(completed.ok, true);
    assert.equal(completed.updatedOccurrence?.evidence?.photoId, draft3.photoId);
  });

  // --------------------------------------------------------------------------
  // 3. Preservar a execução ao editar uma série
  // --------------------------------------------------------------------------
  await test('3. Editar título com "Esta e as próximas" preserva cronômetro, foto, nota, histórico e saída de emergência', async () => {
    const yesterday = '2026-12-15';
    const today = '2026-12-16';
    const now = localTimestamp(today, '09:15');

    const { series: dailySeries } = await opCreateSeries(
      {
        title: 'Diário de foco',
        startDate: yesterday,
        time: '09:00',
        durationMinutes: 40,
        priority: 'alta',
        reminderAtTime: true,
        reminder10MinBefore: true,
        evidenceRules: {
          requirePhoto: true,
          requireText: true,
          requireMinTime: false,
          minMinutes: 1,
        },
        recurrenceType: 'daily',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
      },
      localTimestamp(yesterday, '08:00')
    );

    // Yesterday's past completion stays in past
    const yesterdayOcc = resolveOccurrencesInRange([dailySeries], [], yesterday, yesterday, localTimestamp(yesterday, '09:30'))[0];
    const yesterdayDone = await opConfirmCompletion(
      yesterdayOcc,
      [],
      {
        note: 'Dia 1 feito',
        photoBlob: new Blob(['day1'], { type: 'image/jpeg' }),
        photoMimeType: 'image/jpeg',
      },
      localTimestamp(yesterday, '09:30')
    );
    assert.equal(yesterdayDone.ok, true);
    let currentOccs: OccurrenceRecord[] = [yesterdayDone.updatedOccurrence!];

    // Today: start execution, accumulate timer + running clock, attach photo + note, use emergency exit
    const todayOccId = makeOccurrenceId(dailySeries.id, today);
    let todayResolved = resolveOccurrenceById([dailySeries], currentOccs, todayOccId, now)!;

    const exitRes = await opActivateEmergencyExit(todayResolved, currentOccs, 'Ligação urgente', now);
    assert.equal(exitRes.ok, true);
    currentOccs = [...currentOccs, exitRes.updatedOccurrence!];

    todayResolved = resolveOccurrenceById([dailySeries], currentOccs, todayOccId, now + 1000)!;
    const draftRes = await opSaveDraftEvidence(
      todayResolved,
      currentOccs,
      {
        photoBlob: new Blob(['today-photo'], { type: 'image/jpeg' }),
        photoMimeType: 'image/jpeg',
        note: 'Em andamento hoje',
      },
      now + 2000
    );
    const photoId = draftRes.photoId!;
    const startedOcc: OccurrenceRecord = {
      ...draftRes.updatedOccurrence,
      status: 'in_progress',
      timerState: {
        accumulatedMs: 125_000,
        runningSince: now + 3000,
      },
    };
    await avittaDb.saveOccurrence(startedOcc);
    currentOccs = currentOccs.map((o) => (o.id === startedOcc.id ? startedOcc : o));

    const pivotOcc = resolveOccurrenceById([dailySeries], currentOccs, todayOccId, now + 4000)!;

    // Edit ONLY title with "Esta e as próximas"
    await opUpdateSeriesWithScope(
      [dailySeries],
      currentOccs,
      dailySeries.id,
      {
        title: 'Diário de foco (revisado)',
        description: dailySeries.description,
        startDate: today,
        time: '09:00',
        durationMinutes: 40,
        priority: 'alta',
        reminderAtTime: true,
        reminder10MinBefore: true,
        evidenceRules: dailySeries.evidenceRules,
        recurrenceType: 'daily',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
      },
      'future',
      pivotOcc,
      now + 5000
    );

    // Reload from IndexedDB and verify everything!
    const reloaded = await simulateReload();
    const todayAfter = resolveOccurrencesInRange(reloaded.series, reloaded.occurrences, today, today, now + 6000);
    assert.equal(todayAfter.length, 1, 'Deve existir exatamente 1 ocorrência hoje após editar série');
    const occAfter = todayAfter[0];
    assert.equal(occAfter.title, 'Diário de foco (revisado)');
    assert.equal(occAfter.status, 'in_progress');
    assert.equal(occAfter.timerState.accumulatedMs, 125_000);
    assert.equal(occAfter.timerState.runningSince, now + 3000);
    assert.equal(occAfter.evidenceDraft?.note, 'Em andamento hoje');
    assert.equal(occAfter.evidenceDraft?.photoId, photoId);
    assert.equal(occAfter.emergencyExitUsed, true);
    assert.equal(occAfter.emergencyExitReason, 'Ligação urgente');

    // PhotoRecord must point to the migrated occurrence ID
    const photoRec = await avittaDb.getPhoto(photoId);
    assert.ok(photoRec);
    assert.equal(photoRec.occurrenceId, occAfter.id);

    // Past occurrence (yesterday) must remain intact with old title
    const yesterdayAfter = resolveOccurrencesInRange(reloaded.series, reloaded.occurrences, yesterday, yesterday, now + 6000);
    assert.equal(yesterdayAfter.length, 1);
    assert.equal(yesterdayAfter[0].title, 'Diário de foco');
    assert.equal(yesterdayAfter[0].status, 'completed');
  });

  // --------------------------------------------------------------------------
  // 4. Reagendar sem perder nem duplicar ocorrências
  // --------------------------------------------------------------------------
  await test('4A. Semanal sex+sáb 07h (18/12): mover sexta para domingo 20/12 "Só esta" -> 19, 20 e 25/12, nada em 18/12', async () => {
    const start = '2026-12-18'; // Sexta
    const now = localTimestamp(start, '06:00');
    const { series: walk } = await opCreateSeries(
      {
        title: 'Caminhada',
        startDate: start,
        time: '07:00',
        durationMinutes: 45,
        priority: 'alta',
        reminderAtTime: true,
        reminder10MinBefore: true,
        evidenceRules: {
          requirePhoto: true,
          requireText: false,
          requireMinTime: false,
          minMinutes: 1,
        },
        recurrenceType: 'weekly',
        weekdays: [5, 6], // Sex, Sáb
      },
      now
    );

    const friOcc = resolveOccurrencesInRange([walk], [], '2026-12-18', '2026-12-18', now)[0];
    await opRescheduleOccurrence([walk], [], friOcc, '2026-12-20', '07:00', 'Chuva', 'single', undefined, now + 1000);

    const reloaded = await simulateReload();
    const list = resolveOccurrencesInRange(reloaded.series, reloaded.occurrences, '2026-12-18', '2026-12-26', now + 2000);
    assert.deepEqual(
      list.map((o) => o.scheduledDate),
      ['2026-12-19', '2026-12-20', '2026-12-25', '2026-12-26']
    );
    assert.equal(list.filter((o) => o.scheduledDate === '2026-12-18').length, 0);
  });

  await test('4B. Semanal sex+sáb 07h (18/12): mover para domingo 20/12 "Esta e as próximas" bloqueia sem domingo e funciona com domingo na prévia', async () => {
    const start = '2026-12-18';
    const now = localTimestamp(start, '06:00');
    const { series: walk } = await opCreateSeries(
      {
        title: 'Caminhada',
        startDate: start,
        time: '07:00',
        durationMinutes: 45,
        priority: 'alta',
        reminderAtTime: true,
        reminder10MinBefore: true,
        evidenceRules: {
          requirePhoto: true,
          requireText: false,
          requireMinTime: false,
          minMinutes: 1,
        },
        recurrenceType: 'weekly',
        weekdays: [5, 6],
      },
      now
    );

    const friOcc = resolveOccurrencesInRange([walk], [], '2026-12-18', '2026-12-18', now)[0];

    // Preview without Sunday must NOT include 2026-12-20
    const badPreview = getNextMatchingDates('2026-12-20', 'weekly', [5, 6], 4);
    assert.equal(badPreview.includes('2026-12-20'), false);

    // Backend guard rejects moving weekly series to Sunday when Sunday isn't in weekdays
    await assert.rejects(() =>
      opRescheduleOccurrence([walk], [], friOcc, '2026-12-20', '07:00', '', 'future', [5, 6], now + 1000)
    );

    // User enables Sunday [0, 5, 6] -> preview now starts with 2026-12-20
    const goodPreview = getNextMatchingDates('2026-12-20', 'weekly', [0, 5, 6], 4);
    assert.equal(goodPreview[0], '2026-12-20');

    await opRescheduleOccurrence([walk], [], friOcc, '2026-12-20', '07:00', '', 'future', [0, 5, 6], now + 2000);
    const reloaded = await simulateReload();
    const list = resolveOccurrencesInRange(reloaded.series, reloaded.occurrences, '2026-12-18', '2026-12-26', now + 3000);
    assert.deepEqual(
      list.map((o) => o.scheduledDate),
      ['2026-12-20', '2026-12-25', '2026-12-26']
    );
  });

  await test('4C. Diária iniciada ontem: iniciar hoje 07h e reagendar "Esta e as próximas" para 08h mantém 1 ocorrência hoje às 08h com execução', async () => {
    const yesterday = '2026-12-15';
    const today = '2026-12-16';
    const now = localTimestamp(today, '07:10');

    const { series: daily } = await opCreateSeries(
      {
        title: 'Meditação',
        startDate: yesterday,
        time: '07:00',
        durationMinutes: 15,
        priority: 'media',
        reminderAtTime: true,
        reminder10MinBefore: true,
        evidenceRules: {
          requirePhoto: false,
          requireText: true,
          requireMinTime: false,
          minMinutes: 1,
        },
        recurrenceType: 'daily',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
      },
      localTimestamp(yesterday, '06:00')
    );

    const occId = makeOccurrenceId(daily.id, today);
    const started: OccurrenceRecord = {
      id: occId,
      seriesId: daily.id,
      originalDate: today,
      originalTime: '07:00',
      scheduledDate: today,
      scheduledTime: '07:00',
      status: 'in_progress',
      rescheduleCount: 0,
      timerState: { accumulatedMs: 60_000, runningSince: now },
      evidenceDraft: { note: 'Respiração iniciada' },
      emergencyExitUsed: false,
    };
    await avittaDb.saveOccurrence(started);

    const todayResolved = resolveOccurrenceById([daily], [started], occId, now + 1000)!;
    await opRescheduleOccurrence([daily], [started], todayResolved, today, '08:00', 'Atraso', 'future', undefined, now + 2000);

    const reloaded = await simulateReload();
    const todayList = resolveOccurrencesInRange(reloaded.series, reloaded.occurrences, today, today, now + 3000);
    assert.equal(todayList.length, 1, 'Não deve duplicar ocorrência hoje às 07h e 08h');
    assert.equal(todayList[0].scheduledTime, '08:00');
    assert.equal(todayList[0].status, 'in_progress');
    assert.equal(todayList[0].timerState.accumulatedMs, 60_000);
    assert.equal(todayList[0].evidenceDraft?.note, 'Respiração iniciada');
  });

  await test('4D. Excluir "Esta e as próximas" não ressuscita registros não concluídos da cauda encerrada e preserva exceções/conclusões anteriores', async () => {
    const start = '2026-12-18';
    const now = localTimestamp(start, '06:00');
    const { series: walk } = await opCreateSeries(
      {
        title: 'Caminhada',
        startDate: start,
        time: '07:00',
        durationMinutes: 30,
        priority: 'alta',
        reminderAtTime: true,
        reminder10MinBefore: true,
        evidenceRules: {
          requirePhoto: false,
          requireText: true,
          requireMinTime: false,
          minMinutes: 1,
        },
        recurrenceType: 'daily',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
      },
      now
    );

    // Prior exception: 18/12 moved to 22/12 ("Só esta")
    const occ18 = resolveOccurrencesInRange([walk], [], '2026-12-18', '2026-12-18', now)[0];
    const res18 = await opRescheduleOccurrence([walk], [], occ18, '2026-12-22', '09:00', 'Exceção anterior', 'single', undefined, now + 100);
    let occs = res18.nextOccurrences;

    // 19/12 completed
    const occ19 = resolveOccurrenceById([walk], occs, makeOccurrenceId(walk.id, '2026-12-19'), now + 200)!;
    const comp19 = await opConfirmCompletion(
      occ19,
      occs,
      {
        note: 'Concluída 19/12',
        photoBlob: new Blob(['foto-19'], { type: 'image/jpeg' }),
        photoMimeType: 'image/jpeg',
      },
      now + 300
    );
    occs = [...occs, comp19.updatedOccurrence!];

    // 20/12 and 21/12 had drafts/in_progress records in the tail
    const occ20Draft: OccurrenceRecord = {
      id: makeOccurrenceId(walk.id, '2026-12-20'),
      seriesId: walk.id,
      originalDate: '2026-12-20',
      originalTime: '07:00',
      scheduledDate: '2026-12-20',
      scheduledTime: '07:00',
      status: 'in_progress',
      rescheduleCount: 0,
      timerState: { accumulatedMs: 10_000, runningSince: null },
      emergencyExitUsed: false,
    };
    const occ21Draft: OccurrenceRecord = {
      id: makeOccurrenceId(walk.id, '2026-12-21'),
      seriesId: walk.id,
      originalDate: '2026-12-21',
      originalTime: '07:00',
      scheduledDate: '2026-12-21',
      scheduledTime: '07:00',
      status: 'pending',
      rescheduleCount: 1,
      timerState: { accumulatedMs: 0, runningSince: null },
      emergencyExitUsed: false,
    };
    await avittaDb.saveOccurrence(occ20Draft);
    await avittaDb.saveOccurrence(occ21Draft);
    occs = [...occs, occ20Draft, occ21Draft];

    // Delete "Esta e as próximas" starting at 20/12
    const pivot20 = resolveOccurrenceById([walk], occs, occ20Draft.id, now + 400)!;
    await opDeleteWithScope([walk], occs, walk.id, 'future', pivot20, now + 500);

    const reloaded = await simulateReload();
    const list = resolveOccurrencesInRange(reloaded.series, reloaded.occurrences, '2026-12-18', '2026-12-25', now + 600);
    assert.deepEqual(
      list.map((o) => `${o.originalDate}->${o.scheduledDate}:${o.status}`),
      [
        '2026-12-19->2026-12-19:completed',
        '2026-12-18->2026-12-22:pending',
      ],
      'Deve preservar conclusão (19/12) e exceção anterior (18->22/12) sem ressuscitar 20/12 ou 21/12'
    );
  });

  // --------------------------------------------------------------------------
  // 5. Reativar lembretes após adiamento
  // --------------------------------------------------------------------------
  await test('5. Adiar +30 min (12:06 -> 12:36) ou para outro dia reativa 10min_before e due_now na mesma sessão e remove alerta obsoleto', async () => {
    const day1 = '2026-12-16';
    const day2 = '2026-12-17';
    const t1206 = localTimestamp(day1, '12:06');
    const settings = defaultSettings();

    const { series: s1 } = await opCreateSeries(
      {
        title: 'Tomar remédio',
        startDate: day1,
        time: '12:06',
        durationMinutes: 10,
        priority: 'alta',
        reminderAtTime: true,
        reminder10MinBefore: true,
        evidenceRules: {
          requirePhoto: false,
          requireText: true,
          requireMinTime: false,
          minMinutes: 1,
        },
        recurrenceType: 'once',
        weekdays: [],
      },
      localTimestamp(day1, '11:00')
    );

    const occ1206 = resolveAllPendingUpToNow([s1], [], t1206);
    const alertsAt1206 = evaluateActiveReminders(occ1206, settings, new Set(), t1206);
    assert.equal(alertsAt1206.length, 1);
    assert.equal(alertsAt1206[0].kind, 'due_now');

    // User dismisses 12:06 reminder
    const dismissed = new Set<string>([alertsAt1206[0].key]);
    assert.equal(evaluateActiveReminders(occ1206, settings, dismissed, t1206).length, 0);

    // User postpones +30 min -> 12:36
    const resPostpone = await opRescheduleOccurrence([s1], [], occ1206[0], day1, '12:36', '+30 min', 'single', undefined, t1206 + 5000);
    const pendingAfterPostpone = resolveAllPendingUpToNow(resPostpone.nextSeries, resPostpone.nextOccurrences, t1206 + 5000);

    // At 12:07: old 12:06 due_now alert must be gone, 12:36 hasn't hit 10min window (12:26) yet
    assert.equal(
      evaluateActiveReminders(pendingAfterPostpone, settings, dismissed, localTimestamp(day1, '12:07')).length,
      0
    );

    // At 12:26 (10 min before 12:36): 10min_before alert triggers
    const pending1226 = resolveAllPendingUpToNow(resPostpone.nextSeries, resPostpone.nextOccurrences, localTimestamp(day1, '12:26'));
    const alerts1226 = evaluateActiveReminders(pending1226, settings, dismissed, localTimestamp(day1, '12:26'));
    assert.equal(alerts1226.length, 1);
    assert.equal(alerts1226[0].kind, '10min_before');
    assert.equal(alerts1226[0].scheduledTime, '12:36');

    // Dismiss 10min_before so it triggers only once
    dismissed.add(alerts1226[0].key);
    assert.equal(evaluateActiveReminders(pending1226, settings, dismissed, localTimestamp(day1, '12:27')).length, 0);

    // At 12:36: due_now alert triggers
    const pending1236 = resolveAllPendingUpToNow(resPostpone.nextSeries, resPostpone.nextOccurrences, localTimestamp(day1, '12:36'));
    const alerts1236 = evaluateActiveReminders(pending1236, settings, dismissed, localTimestamp(day1, '12:36'));
    assert.equal(alerts1236.length, 1);
    assert.equal(alerts1236[0].kind, 'due_now');
    assert.equal(alerts1236[0].scheduledTime, '12:36');

    // Also test postponing to another day (day2 at 12:36)
    dismissed.add(alerts1236[0].key);
    const resNextDay = await opRescheduleOccurrence(
      resPostpone.nextSeries,
      resPostpone.nextOccurrences,
      pending1236[0],
      day2,
      '12:36',
      'Amanhã',
      'single',
      undefined,
      localTimestamp(day1, '12:37')
    );

    // Note: resolveAllPendingUpToNow caps at todayKey, whereas activeReminders on day2 checks day2's pending occurrences
    const pendingDay2At1226 = resolveAllPendingUpToNow(resNextDay.nextSeries, resNextDay.nextOccurrences, localTimestamp(day2, '12:26'));
    const alertsDay2_10m = evaluateActiveReminders(pendingDay2At1226, settings, dismissed, localTimestamp(day2, '12:26'));
    assert.equal(alertsDay2_10m.length, 1);
    assert.equal(alertsDay2_10m[0].kind, '10min_before');
    assert.equal(alertsDay2_10m[0].scheduledDate, day2);

    const alertsDay2_due = evaluateActiveReminders(
      resolveAllPendingUpToNow(resNextDay.nextSeries, resNextDay.nextOccurrences, localTimestamp(day2, '12:36')),
      settings,
      dismissed,
      localTimestamp(day2, '12:36')
    );
    assert.equal(alertsDay2_due.length, 1);
    assert.equal(alertsDay2_due[0].kind, 'due_now');

    // Prior key remains distinct
    assert.notEqual(
      makeReminderKey(pending1236[0], 'due_now'),
      alertsDay2_due[0].key
    );
  });

  // --------------------------------------------------------------------------
  // 6. Manter pendências antigas acessíveis (46 dias e > 1 ano)
  // --------------------------------------------------------------------------
  await test('6. Tarefas únicas pendentes há 46 dias e 400 dias permanecem acessíveis após recarga, reagendáveis e concluíveis tardiamente', async () => {
    const today = '2026-12-16';
    const now = localTimestamp(today, '14:00');
    const date46d = addDaysToKey(today, -46);
    const date400d = addDaysToKey(today, -400);

    const { series: s46 } = await opCreateSeries(
      {
        title: 'Pendência 46 dias',
        startDate: date46d,
        time: '10:00',
        durationMinutes: 20,
        priority: 'alta',
        reminderAtTime: false,
        reminder10MinBefore: false,
        evidenceRules: {
          requirePhoto: false,
          requireText: true,
          requireMinTime: false,
          minMinutes: 1,
        },
        recurrenceType: 'once',
        weekdays: [],
      },
      localTimestamp(date46d, '08:00')
    );

    const { series: s400 } = await opCreateSeries(
      {
        title: 'Pendência 400 dias',
        startDate: date400d,
        time: '15:00',
        durationMinutes: 30,
        priority: 'media',
        reminderAtTime: false,
        reminder10MinBefore: false,
        evidenceRules: {
          requirePhoto: false,
          requireText: true,
          requireMinTime: false,
          minMinutes: 1,
        },
        recurrenceType: 'once',
        weekdays: [],
      },
      localTimestamp(date400d, '08:00')
    );

    // Also include an old infinite daily series (500 days old) to ensure bounded expansion
    const date500d = addDaysToKey(today, -500);
    const { series: sInfiniteDaily } = await opCreateSeries(
      {
        title: 'Hábito diário antigo',
        startDate: date500d,
        time: '07:00',
        durationMinutes: 10,
        priority: 'baixa',
        reminderAtTime: false,
        reminder10MinBefore: false,
        evidenceRules: {
          requirePhoto: false,
          requireText: true,
          requireMinTime: false,
          minMinutes: 1,
        },
        recurrenceType: 'daily',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
      },
      localTimestamp(date500d, '06:00')
    );

    const reloaded = await simulateReload();
    const pending = resolveAllPendingUpToNow(reloaded.series, reloaded.occurrences, now);
    const ids = new Set(pending.map((o) => o.id));
    const id46 = makeOccurrenceId(s46.id, date46d);
    const id400 = makeOccurrenceId(s400.id, date400d);

    assert.ok(ids.has(id46), 'Pendência de 46 dias deve aparecer em Pendências');
    assert.ok(ids.has(id400), 'Pendência de 400 dias deve aparecer em Pendências');

    // Bounded expansion: infinite daily series must NOT generate 501 items
    const infiniteCount = pending.filter((o) => o.seriesId === sInfiniteDaily.id).length;
    assert.ok(infiniteCount <= 95, `Série diária infinita deve ter janela limitada (atual: ${infiniteCount})`);

    // Historico "Tudo" must find both 46-day and 400-day tasks
    const histAll = resolveHistoryOccurrences(
      reloaded.series,
      reloaded.occurrences,
      addDaysToKey(today, -180),
      addDaysToKey(today, 30),
      true,
      now
    );
    assert.ok(histAll.some((o) => o.id === id46));
    assert.ok(histAll.some((o) => o.id === id400));

    // Direct lookup by ID regardless of pagination
    const direct400 = resolveOccurrenceById(reloaded.series, reloaded.occurrences, id400, now);
    assert.ok(direct400);
    assert.equal(direct400.title, 'Pendência 400 dias');

    // Reschedule 46-day task to today
    const resched46 = await opRescheduleOccurrence(reloaded.series, reloaded.occurrences, direct400, today, '16:00', 'Retomada', 'single', undefined, now + 100);
    const todayAfter = resolveOccurrencesInRange(resched46.nextSeries, resched46.nextOccurrences, today, today, now + 200);
    assert.ok(todayAfter.some((o) => o.id === id400 && o.scheduledDate === today && o.scheduledTime === '16:00'));

    // Late completion on 46-day task without duplication
    const direct46 = resolveOccurrenceById(resched46.nextSeries, resched46.nextOccurrences, id46, now + 300)!;
    const comp46 = await opConfirmCompletion(
      direct46,
      resched46.nextOccurrences,
      {
        note: 'Concluída com atraso',
        photoBlob: new Blob(['foto-46'], { type: 'image/jpeg' }),
        photoMimeType: 'image/jpeg',
      },
      now + 400
    );
    assert.equal(comp46.ok, true);
    assert.equal(comp46.updatedOccurrence?.isLate, true);

    const reloadedFinal = await simulateReload();
    const finalHist = resolveHistoryOccurrences(
      reloadedFinal.series,
      reloadedFinal.occurrences,
      addDaysToKey(today, -180),
      addDaysToKey(today, 30),
      true,
      now + 500
    );
    const matching46 = finalHist.filter((o) => o.id === id46);
    assert.equal(matching46.length, 1, 'Conclusão tardia não deve duplicar ocorrência');
    assert.equal(matching46[0].status, 'completed');
    assert.equal(matching46[0].isLate, true);
  });

  await test('7. Modo simples: "Só hoje", "Todo dia" e "Seg a sex" geram as ocorrências certas', async () => {
    const today = '2026-12-16'; // quarta-feira
    const now = localTimestamp(today, '08:00');
    const base = { title: '  Caminhar  ', time: '18:00', todayKey: today, reminderAtTime: true, reminder10MinBefore: true };
    const from = today;
    const to = addDaysToKey(today, 6); // qua..ter (inclui sáb e dom)

    const once = await opCreateSeries(buildQuickSeriesInput({ ...base, repeat: 'hoje' }), now);
    assert.equal(once.series.title, 'Caminhar');
    assert.equal(once.series.evidenceRules.requirePhoto, true, 'Prova padrão deve ser foto');
    assert.deepEqual(
      resolveOccurrencesInRange([once.series], [], from, to, now).map((o) => o.scheduledDate),
      [today]
    );

    const daily = await opCreateSeries(buildQuickSeriesInput({ ...base, repeat: 'todo_dia' }), now);
    assert.equal(resolveOccurrencesInRange([daily.series], [], from, to, now).length, 7);

    const weekdays = await opCreateSeries(buildQuickSeriesInput({ ...base, repeat: 'dias_uteis' }), now);
    const dates = resolveOccurrencesInRange([weekdays.series], [], from, to, now).map((o) => o.scheduledDate);
    assert.deepEqual(dates, ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22']);
    assert.ok(resolveOccurrencesInRange([weekdays.series], [], from, to, now).every((o) => o.scheduledTime === '18:00'));
  });

  // --------------------------------------------------------------------------
  // 8. Bloqueio real (Android): janelas enviadas ao serviço de Acessibilidade
  // --------------------------------------------------------------------------
  await test('8. Bloqueio real: bloqueia no horário, respeita saída de emergência e ignora concluídas', async () => {
    const today = '2026-12-16';
    const created = await opCreateSeries(
      buildQuickSeriesInput({ title: 'Estudar', time: '18:00', todayKey: today, repeat: 'todo_dia', reminderAtTime: true, reminder10MinBefore: true }),
      localTimestamp(today, '08:00')
    );
    const series = [created.series];
    const isBlocked = (windows: ReturnType<typeof buildBlockerWindows>, now: number) =>
      windows.some((w) => w.start <= now && now >= w.exitUntil);

    // 08:00: tarefa ainda não chegou. Nada bloqueado, mas o Android já recebe hoje + 7 dias.
    const morning = localTimestamp(today, '08:00');
    const w1 = buildBlockerWindows(series, [], morning);
    assert.equal(w1.length, 8);
    assert.equal(isBlocked(w1, morning), false);
    // Mesmo com o AVITTA fechado, às 18:00 o Android passa a bloquear com os dados enviados de manhã.
    assert.equal(isBlocked(w1, localTimestamp(today, '18:00')), true);
    assert.equal(w1[0].title, 'Estudar');

    // 18:05 com saída de emergência de 10 min: liberado até 18:15, bloqueado depois.
    const at1805 = localTimestamp(today, '18:05');
    const todayOcc = resolveOccurrencesInRange(series, [], today, today, at1805)[0];
    const withExit: OccurrenceRecord = {
      ...createEmptyOccurrenceRecord(todayOcc),
      emergencyExitUsed: true,
      emergencyExitUntil: at1805 + 10 * 60_000,
    };
    const w2 = buildBlockerWindows(series, [withExit], at1805);
    assert.equal(isBlocked(w2, at1805), false);
    assert.equal(isBlocked(w2, localTimestamp(today, '18:16')), true);

    // Concluída: some da lista e não bloqueia mais.
    const done: OccurrenceRecord = { ...withExit, status: 'completed', completedAt: at1805 };
    const w3 = buildBlockerWindows(series, [done], localTimestamp(today, '18:20'));
    assert.equal(w3.length, 7);
    assert.equal(isBlocked(w3, localTimestamp(today, '18:20')), false);
  });

  // --------------------------------------------------------------------------
  // 9. Foto obrigatória aplicada centralmente em todos os fluxos + rejeição de 0 byte
  // --------------------------------------------------------------------------
  await test('9. Foto obrigatória é imposta na criação, edição, exemplos e conclusão (inclusive contra blob vazio)', async () => {
    const today = '2026-12-16';
    const now = localTimestamp(today, '08:00');

    // Tentativa de criar série com requirePhoto: false deve resultar em requirePhoto: true
    const { series: s1 } = await opCreateSeries(
      {
        title: 'Tarefa sem foto solicitada',
        startDate: today,
        time: '09:00',
        durationMinutes: 20,
        priority: 'alta',
        reminderAtTime: true,
        reminder10MinBefore: true,
        evidenceRules: {
          requirePhoto: false,
          requireText: false,
          requireMinTime: false,
          minMinutes: 1,
        },
        recurrenceType: 'once',
        weekdays: [],
      },
      now
    );
    assert.equal(s1.evidenceRules.requirePhoto, true);

    // Exemplos e criação rápida também sempre exigem foto
    const quick = buildQuickSeriesInput({
      title: 'Rápida',
      time: '10:00',
      todayKey: today,
      repeat: 'hoje',
      reminderAtTime: true,
      reminder10MinBefore: true,
    });
    assert.equal(quick.evidenceRules.requirePhoto, true);

    const exampleRoutine = buildOptionalExampleRoutine();
    assert.ok(exampleRoutine.series.every((s) => s.evidenceRules.requirePhoto === true));

    // Mesmo se um registro legado antigo vier com requirePhoto: false, conclusão exige foto válida > 0 bytes
    const legacySeries: RoutineSeries = {
      ...s1,
      id: 'ser_legacy',
      evidenceRules: {
        requirePhoto: false,
        requireText: false,
        requireMinTime: false,
        minMinutes: 1,
      },
    };
    const legacyOcc = resolveOccurrencesInRange([legacySeries], [], today, today, now)[0];

    const missingPhoto = await opConfirmCompletion(legacyOcc, [], { note: 'Só texto' }, now + 500);
    assert.equal(missingPhoto.ok, false);
    assert.ok(missingPhoto.missingReasons?.some((r) => r.toLowerCase().includes('foto')));

    const checklistBlocked = validateOccurrenceChecklistCompletion(legacyOcc, now + 500);
    assert.equal(checklistBlocked.valid, false);

    // Blob vazio (0 bytes) deve ser recusado
    const emptyBlobRes = await opConfirmCompletion(
      legacyOcc,
      [],
      { photoBlob: new Blob([], { type: 'image/jpeg' }), photoMimeType: 'image/jpeg' },
      now + 600
    );
    assert.equal(emptyBlobRes.ok, false);
    assert.ok(emptyBlobRes.missingReasons?.some((r) => r.toLowerCase().includes('foto')));

    await assert.rejects(() =>
      opSaveDraftEvidence(
        legacyOcc,
        [],
        { photoBlob: new Blob([], { type: 'image/jpeg' }), photoMimeType: 'image/jpeg' },
        now + 700
      )
    );

    // Foto válida conclui normalmente
    const validRes = await opConfirmCompletion(
      legacyOcc,
      [],
      { photoBlob: new Blob(['bytes-reais'], { type: 'image/jpeg' }), photoMimeType: 'image/jpeg' },
      now + 800
    );
    assert.equal(validRes.ok, true);
  });

  // --------------------------------------------------------------------------
  // 10. Evolução (KPIs + Seg–Dom) e lembretes avulsos separados das métricas/bloqueio
  // --------------------------------------------------------------------------
  await test('10. Evolução calcula 56/58=97%, semana Seg–Dom, ignora futuras como atraso e isola lembretes avulsos', async () => {
    const start = '2026-10-18';
    const today = '2026-12-16'; // Quarta-feira (58 dias atrás = 2026-10-20 -> 58 dias de 19/10..15/12 etc.)
    const rangeStart = addDaysToKey(today, -57); // exatos 58 dias até hoje inclusive
    const now = localTimestamp(today, '10:00');

    const { series: daily } = await opCreateSeries(
      {
        title: 'Rotina diária',
        startDate: rangeStart,
        endDate: addDaysToKey(today, 3), // inclui 3 dias futuros após hoje
        time: '08:00',
        durationMinutes: 15,
        priority: 'media',
        reminderAtTime: true,
        reminder10MinBefore: true,
        evidenceRules: {
          requirePhoto: true,
          requireText: false,
          requireMinTime: false,
          minMinutes: 1,
        },
        recurrenceType: 'daily',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
      },
      localTimestamp(rangeStart, '07:00')
    );

    // Cria 56 conclusões nos primeiros 56 dias (55 no prazo + 1 com atraso) e deixa ontem e hoje pendentes
    const occs: OccurrenceRecord[] = [];
    for (let i = 0; i < 56; i++) {
      const dk = addDaysToKey(rangeStart, i);
      const completedAt =
        i === 0 ? localTimestamp(addDaysToKey(dk, 1), '09:00') : localTimestamp(dk, '08:10');
      occs.push({
        id: makeOccurrenceId(daily.id, dk),
        seriesId: daily.id,
        originalDate: dk,
        originalTime: '08:00',
        scheduledDate: dk,
        scheduledTime: '08:00',
        status: 'completed',
        completedAt,
        isLate: i === 0,
        rescheduleCount: 0,
        timerState: { accumulatedMs: 60_000, runningSince: null },
        emergencyExitUsed: false,
      });
    }

    // Adiciona um lembrete avulso para hoje — NÃO deve entrar em Evolução nem em Bloqueio
    const reminder: StandaloneReminder = {
      id: 'rem_test_1',
      title: 'Beber água',
      dateKey: today,
      time: '09:00',
      enabled: true,
      createdAt: now,
    };
    await avittaDb.saveStandaloneReminder(reminder);
    const reloaded = await simulateReload();
    assert.equal(reloaded.standaloneReminders.length, 1);

    const stats = computePerformanceStats([daily], occs, 60, now);
    assert.equal(stats.totalOccurrences, 58, 'Apenas as 58 ocorrências até hoje entram no denominador (futuras ficam fora)');
    assert.equal(stats.completedTotal, 56);
    assert.equal(stats.completedLate, 1);
    assert.equal(stats.completedOnTime, 55);
    assert.equal(stats.overdueNotCompleted, 2, 'Ocorrências futuras não devem contar como atrasadas');
    assert.equal(stats.pendingTodayOnTime, 0);
    assert.equal(stats.completionRatePercent, 97, '56/58 arredonda para 97%');
    assert.equal(stats.activeSeriesCount, 1);

    // Semana começa na Segunda-feira (2026-12-14) e termina no Domingo (2026-12-20)
    assert.equal(stats.weekMonToSun.length, 7);
    assert.equal(stats.weekMonToSun[0].weekdayShort, 'Seg');
    assert.equal(stats.weekMonToSun[0].dateKey, '2026-12-14');
    assert.equal(stats.weekMonToSun[6].weekdayShort, 'Dom');
    assert.equal(stats.weekMonToSun[6].dateKey, '2026-12-20');
    const todayBar = stats.weekMonToSun.find((d) => d.isToday);
    assert.equal(todayBar?.dateKey, today);

    // Bloqueio nativo ignora lembretes avulsos
    const windows = buildBlockerWindows([], [], now);
    assert.equal(windows.length, 0);
  });

  // --------------------------------------------------------------------------
  // 11. Exemplos opcionais nunca ativam o bloqueio nativo do Android
  // --------------------------------------------------------------------------
  await test('11. Tarefas de exemplo opcionais têm isExample=true e ficam excluídas do bloqueio nativo', async () => {
    const today = toLocalDateKey(new Date());
    const now = localTimestamp(today, '19:30');
    const example = buildOptionalExampleRoutine();
    assert.ok(example.series.every((s) => s.isExample === true));
    const windows = buildBlockerWindows(example.series, [], now);
    assert.equal(windows.length, 0, 'Exemplos nunca devem gerar janelas de bloqueio nativo');
  });

  // --------------------------------------------------------------------------
  // 12. Importador local .ics (TZID, UTC, semanal, EXDATE e incompatíveis)
  // --------------------------------------------------------------------------
  await test('12. Importador local .ics interpreta eventos recorrentes, EXDATE e relata regras incompatíveis', async () => {
    const icsContent = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:uid-caminhada-1@avitta',
      'SUMMARY:Caminhada fim de semana',
      'DESCRIPTION:Parque\\, levar água',
      'DTSTART;TZID=America/Sao_Paulo:20261218T070000',
      'DTEND;TZID=America/Sao_Paulo:20261218T074500',
      'RRULE:FREQ=WEEKLY;BYDAY=FR,SA',
      'EXDATE;TZID=America/Sao_Paulo:20261219T070000',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:uid-quinzenal-2@avitta',
      'SUMMARY:Reunião quinzenal',
      'DTSTART:20261218T100000',
      'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=FR',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const parsed = parseIcsCalendar(icsContent);
    assert.equal(parsed.events.length, 1);
    assert.equal(parsed.incompatible.length, 1);
    assert.equal(parsed.incompatible[0].summary, 'Reunião quinzenal');
    assert.ok(parsed.incompatible[0].reason.toLowerCase().includes('interval'));

    const ev = parsed.events[0];
    assert.equal(ev.uid, 'uid-caminhada-1@avitta');
    assert.equal(ev.summary, 'Caminhada fim de semana');
    assert.equal(ev.description, 'Parque, levar água');
    assert.equal(ev.recurrenceType, 'weekly');
    assert.deepEqual(ev.weekdays, [5, 6]);
    assert.equal(ev.durationMinutes, 45);
    assert.deepEqual(ev.exdates, ['2026-12-19']);

    // Quando gravada como RoutineSeries, exdates exclui 19/12 mantendo 18/12 e 25/12
    const importedSeries: RoutineSeries = {
      id: 'ser_ics_1',
      title: ev.summary,
      description: ev.description,
      startDate: ev.startDate,
      time: ev.time,
      durationMinutes: ev.durationMinutes,
      priority: 'media',
      reminderAtTime: true,
      reminder10MinBefore: true,
      evidenceRules: {
        requirePhoto: true,
        requireText: false,
        requireMinTime: false,
        minMinutes: 1,
      },
      recurrenceType: ev.recurrenceType,
      weekdays: ev.weekdays,
      exdates: ev.exdates,
      icsUid: ev.uid,
      createdAt: localTimestamp('2026-12-16', '08:00'),
      updatedAt: localTimestamp('2026-12-16', '08:00'),
    };
    const occs = resolveOccurrencesInRange(
      [importedSeries],
      [],
      '2026-12-18',
      '2026-12-26',
      localTimestamp('2026-12-16', '08:00')
    );
    assert.deepEqual(
      occs.map((o) => o.scheduledDate),
      ['2026-12-18', '2026-12-25', '2026-12-26']
    );
  });

  // --------------------------------------------------------------------------
  // 13. Perfil local obrigatório e detecção de campos ausentes sem apagar tarefas
  // --------------------------------------------------------------------------
  await test('13. Validação do perfil local detecta campos inválidos e incompletos preservando dados locais', async () => {
    const validErrors = validateUserProfile({
      name: 'Maria Clara',
      phone: '(11) 98765-4321',
      email: 'maria@exemplo.com.br',
    });
    assert.deepEqual(validErrors, {});

    const badEmailErrors = validateUserProfile({
      name: 'Maria Clara',
      phone: '(11) 98765-4321',
      email: 'email-invalido',
    });
    assert.ok(badEmailErrors.email);
    assert.equal(badEmailErrors.name, undefined);

    const incompleteMissing = getMissingProfileFields({
      name: 'Maria Clara',
      phone: '123',
      email: '',
      updatedAt: Date.now(),
    });
    assert.deepEqual(incompleteMissing, ['phone', 'email']);
  });

  const failed = results.filter((r) => !r.passed);
  console.log(`\nResumo: ${results.length - failed.length}/${results.length} testes passaram.`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

void runTests();
