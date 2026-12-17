import { DEFAULT_DISTRACTIONS } from '../config/disciplineConfig';
import type {
  AppSettings,
  HistoryEvent,
  OccurrenceRecord,
  PhotoRecord,
  RoutineSeries,
  StandaloneReminder,
} from '../types/avitta';

const DB_NAME = 'avitta_local_db';
const DB_VERSION = 2;

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'user_settings',
  reminder10MinBeforeGlobal: true,
  reminderAtTimeGlobal: true,
  disciplineSimulationEnabled: true,
  distractions: [...DEFAULT_DISTRACTIONS],
  onboardingChoice: null,
  examplesActive: false,
  simpleMode: false,
  permissionsWizardDone: false,
  xiaomiGuideDismissed: false,
};

let dbPromise: Promise<IDBDatabase> | null = null;
let customIdbFactory: IDBFactory | null = null;

export function setIndexedDbFactoryForTest(factory: IDBFactory | null): void {
  customIdbFactory = factory;
  dbPromise = null;
}

function getIdbFactory(): IDBFactory {
  const factory = customIdbFactory ?? globalThis.indexedDB;
  if (!factory) {
    throw new Error('IndexedDB não está disponível neste ambiente.');
  }
  return factory;
}

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = getIdbFactory().open(DB_NAME, DB_VERSION);
    } catch (err) {
      dbPromise = null;
      reject(err instanceof Error ? err : new Error(String(err)));
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('series')) {
        db.createObjectStore('series', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('occurrences')) {
        const occStore = db.createObjectStore('occurrences', { keyPath: 'id' });
        occStore.createIndex('by_series', 'seriesId', { unique: false });
        occStore.createIndex('by_scheduled_date', 'scheduledDate', { unique: false });
      }
      if (!db.objectStoreNames.contains('photos')) {
        const photoStore = db.createObjectStore('photos', { keyPath: 'id' });
        photoStore.createIndex('by_occurrence', 'occurrenceId', { unique: false });
      }
      if (!db.objectStoreNames.contains('events')) {
        const evtStore = db.createObjectStore('events', { keyPath: 'id' });
        evtStore.createIndex('by_timestamp', 'timestamp', { unique: false });
        evtStore.createIndex('by_occurrence', 'occurrenceId', { unique: false });
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('standalone_reminders')) {
        db.createObjectStore('standalone_reminders', { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Erro ao abrir o banco local IndexedDB.'));
    };
  });

  return dbPromise;
}

export class StorageQuotaError extends Error {
  constructor(message = 'Espaço de armazenamento local esgotado.') {
    super(message);
    this.name = 'StorageQuotaError';
  }
}

function toPersistenceError(err: unknown, fallback: string): Error {
  if (err instanceof StorageQuotaError) return err;
  if (
    err &&
    typeof err === 'object' &&
    'name' in err &&
    ((err as { name?: string }).name === 'QuotaExceededError' ||
      (err as { code?: number }).code === 22 ||
      (err as { code?: number }).code === 1014)
  ) {
    return new StorageQuotaError(
      'Sem espaço suficiente no dispositivo para salvar esta operação. Libere espaço em Ajustes ou no aparelho.'
    );
  }
  if (err instanceof Error) return err;
  return new Error(err ? String(err) : fallback);
}

async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(storeName)) return [];
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    let result: T[] = [];
    req.onsuccess = () => {
      result = (req.result as T[]) ?? [];
    };
    req.onerror = () => reject(toPersistenceError(req.error, 'Erro ao ler dados locais.'));
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(toPersistenceError(tx.error, 'Erro na transação de leitura.'));
    tx.onabort = () => reject(toPersistenceError(tx.error, 'Leitura local abortada.'));
  });
}

async function getFromStore<T>(storeName: string, key: string): Promise<T | undefined> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.get(key);
    let result: T | undefined;
    req.onsuccess = () => {
      result = req.result as T | undefined;
    };
    req.onerror = () => reject(toPersistenceError(req.error, 'Erro ao ler registro local.'));
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(toPersistenceError(tx.error, 'Erro na transação de leitura.'));
    tx.onabort = () => reject(toPersistenceError(tx.error, 'Leitura local abortada.'));
  });
}

async function runWriteTransaction(
  storeNames: string[],
  executor: (stores: Record<string, IDBObjectStore>, tx: IDBTransaction) => void
): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (err: unknown, fallback: string) => {
      if (settled) return;
      settled = true;
      reject(toPersistenceError(err, fallback));
    };

    const tx = db.transaction(storeNames, 'readwrite');
    const stores: Record<string, IDBObjectStore> = {};
    for (const name of storeNames) {
      stores[name] = tx.objectStore(name);
    }

    tx.oncomplete = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    tx.onerror = () => fail(tx.error, 'Falha ao confirmar transação local.');
    tx.onabort = () => fail(tx.error, 'Transação local cancelada antes da gravação.');

    try {
      executor(stores, tx);
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // ignore abort failure if already aborted
      }
      fail(err, 'Erro ao preparar gravação local.');
    }
  });
}

function attachRequestFailure(req: IDBRequest, tx: IDBTransaction): void {
  req.onerror = () => {
    try {
      tx.abort();
    } catch {
      // ignore if already aborting
    }
  };
}

async function putInStore<T>(storeName: string, value: T): Promise<void> {
  return runWriteTransaction([storeName], (stores, tx) => {
    const req = stores[storeName].put(value);
    attachRequestFailure(req, tx);
  });
}

async function deleteFromStore(storeName: string, key: string): Promise<void> {
  return runWriteTransaction([storeName], (stores, tx) => {
    const req = stores[storeName].delete(key);
    attachRequestFailure(req, tx);
  });
}

export interface OccurrenceEventsAtomicInput {
  occurrence: OccurrenceRecord;
  events: HistoryEvent[];
  newPhoto?: PhotoRecord;
  deletePhotoIds?: string[];
}

export interface SeriesMutationAtomicInput {
  saveSeries?: RoutineSeries[];
  deleteSeriesIds?: string[];
  saveOccurrences?: OccurrenceRecord[];
  deleteOccurrenceIds?: string[];
  updatePhotos?: PhotoRecord[];
  deletePhotoIds?: string[];
  events?: HistoryEvent[];
}

export const avittaDb = {
  async loadAllState(): Promise<{
    series: RoutineSeries[];
    occurrences: OccurrenceRecord[];
    events: HistoryEvent[];
    settings: AppSettings;
    standaloneReminders: StandaloneReminder[];
  }> {
    const [series, occurrences, events, storedSettings, standaloneReminders] = await Promise.all([
      getAllFromStore<RoutineSeries>('series'),
      getAllFromStore<OccurrenceRecord>('occurrences'),
      getAllFromStore<HistoryEvent>('events'),
      getFromStore<AppSettings>('settings', 'user_settings'),
      getAllFromStore<StandaloneReminder>('standalone_reminders'),
    ]);

    const settings: AppSettings = storedSettings
      ? { ...DEFAULT_SETTINGS, ...storedSettings }
      : { ...DEFAULT_SETTINGS };

    if (!storedSettings) {
      await putInStore('settings', settings);
    }

    events.sort((a, b) => b.timestamp - a.timestamp);
    standaloneReminders.sort((a, b) => {
      if (a.dateKey !== b.dateKey) return a.dateKey.localeCompare(b.dateKey);
      return a.time.localeCompare(b.time);
    });

    return { series, occurrences, events, settings, standaloneReminders };
  },

  async saveSeries(series: RoutineSeries): Promise<void> {
    await putInStore('series', series);
  },

  async deleteSeries(seriesId: string): Promise<void> {
    await deleteFromStore('series', seriesId);
  },

  async saveOccurrence(occurrence: OccurrenceRecord): Promise<void> {
    await putInStore('occurrences', occurrence);
  },

  async deleteOccurrence(occurrenceId: string): Promise<void> {
    await deleteFromStore('occurrences', occurrenceId);
  },

  async savePhoto(photo: PhotoRecord): Promise<void> {
    await putInStore('photos', photo);
  },

  async getPhoto(photoId: string): Promise<PhotoRecord | undefined> {
    return getFromStore<PhotoRecord>('photos', photoId);
  },

  async deletePhoto(photoId: string): Promise<void> {
    await deleteFromStore('photos', photoId);
  },

  async addEvent(event: HistoryEvent): Promise<void> {
    await putInStore('events', event);
  },

  async saveSettings(settings: AppSettings): Promise<void> {
    await putInStore('settings', settings);
  },

  async saveStandaloneReminder(reminder: StandaloneReminder): Promise<void> {
    await putInStore('standalone_reminders', reminder);
  },

  async deleteStandaloneReminder(id: string): Promise<void> {
    await deleteFromStore('standalone_reminders', id);
  },

  async commitOccurrenceAndEventsAtomic(
    input: OccurrenceEventsAtomicInput
  ): Promise<void> {
    const storesNeeded = ['occurrences', 'events'];
    if (input.newPhoto || (input.deletePhotoIds && input.deletePhotoIds.length > 0)) {
      storesNeeded.push('photos');
    }

    await runWriteTransaction(storesNeeded, (stores, tx) => {
      if (input.newPhoto) {
        attachRequestFailure(stores.photos.put(input.newPhoto), tx);
      }
      attachRequestFailure(stores.occurrences.put(input.occurrence), tx);
      for (const evt of input.events) {
        attachRequestFailure(stores.events.put(evt), tx);
      }
      if (input.deletePhotoIds) {
        for (const pid of input.deletePhotoIds) {
          if (pid && pid !== input.newPhoto?.id) {
            attachRequestFailure(stores.photos.delete(pid), tx);
          }
        }
      }
    });
  },

  async commitSeriesMutationAtomic(input: SeriesMutationAtomicInput): Promise<void> {
    const storeSet = new Set<string>();
    if (input.saveSeries?.length || input.deleteSeriesIds?.length) storeSet.add('series');
    if (input.saveOccurrences?.length || input.deleteOccurrenceIds?.length) {
      storeSet.add('occurrences');
    }
    if (input.updatePhotos?.length || input.deletePhotoIds?.length) storeSet.add('photos');
    if (input.events?.length) storeSet.add('events');

    const storeNames = Array.from(storeSet);
    if (storeNames.length === 0) return;

    await runWriteTransaction(storeNames, (stores, tx) => {
      for (const s of input.saveSeries ?? []) {
        attachRequestFailure(stores.series.put(s), tx);
      }
      for (const sid of input.deleteSeriesIds ?? []) {
        attachRequestFailure(stores.series.delete(sid), tx);
      }
      for (const occ of input.saveOccurrences ?? []) {
        attachRequestFailure(stores.occurrences.put(occ), tx);
      }
      for (const oid of input.deleteOccurrenceIds ?? []) {
        attachRequestFailure(stores.occurrences.delete(oid), tx);
      }
      for (const photo of input.updatePhotos ?? []) {
        attachRequestFailure(stores.photos.put(photo), tx);
      }
      for (const pid of input.deletePhotoIds ?? []) {
        attachRequestFailure(stores.photos.delete(pid), tx);
      }
      for (const evt of input.events ?? []) {
        attachRequestFailure(stores.events.put(evt), tx);
      }
    });
  },

  async removeExampleData(): Promise<void> {
    const [series, occurrences, events] = await Promise.all([
      getAllFromStore<RoutineSeries>('series'),
      getAllFromStore<OccurrenceRecord>('occurrences'),
      getAllFromStore<HistoryEvent>('events'),
    ]);

    const exampleSeriesIds = new Set(series.filter((s) => s.isExample).map((s) => s.id));
    const deleteSeriesIds = series.filter((s) => s.isExample).map((s) => s.id);
    const deleteOccurrenceIds: string[] = [];
    const deletePhotoIds: string[] = [];
    for (const o of occurrences) {
      if (o.isExample || exampleSeriesIds.has(o.seriesId)) {
        if (o.evidence?.photoId) deletePhotoIds.push(o.evidence.photoId);
        if (o.evidenceDraft?.photoId) deletePhotoIds.push(o.evidenceDraft.photoId);
        deleteOccurrenceIds.push(o.id);
      }
    }
    const deleteEventIds = events
      .filter((e) => e.isExample || exampleSeriesIds.has(e.seriesId))
      .map((e) => e.id);

    const storeNames = ['series', 'occurrences', 'photos', 'events'];
    await runWriteTransaction(storeNames, (stores, tx) => {
      for (const id of deleteSeriesIds) attachRequestFailure(stores.series.delete(id), tx);
      for (const id of deleteOccurrenceIds) {
        attachRequestFailure(stores.occurrences.delete(id), tx);
      }
      for (const id of deletePhotoIds) attachRequestFailure(stores.photos.delete(id), tx);
      for (const id of deleteEventIds) attachRequestFailure(stores.events.delete(id), tx);
    });
  },

  async clearAllLocalData(): Promise<void> {
    const storeNames = [
      'series',
      'occurrences',
      'photos',
      'events',
      'settings',
      'standalone_reminders',
    ];
    await runWriteTransaction(storeNames, (stores, tx) => {
      for (const name of storeNames) {
        attachRequestFailure(stores[name].clear(), tx);
      }
      attachRequestFailure(stores.settings.put({ ...DEFAULT_SETTINGS }), tx);
    });
  },
};
