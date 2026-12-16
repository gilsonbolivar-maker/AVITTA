import { DEFAULT_DISTRACTIONS } from '../config/disciplineConfig';
import type {
  AppSettings,
  HistoryEvent,
  OccurrenceRecord,
  PhotoRecord,
  RoutineSeries,
} from '../types/avitta';

const DB_NAME = 'avitta_local_db';
const DB_VERSION = 1;

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'user_settings',
  reminder10MinBeforeGlobal: true,
  reminderAtTimeGlobal: true,
  disciplineSimulationEnabled: true,
  distractions: [...DEFAULT_DISTRACTIONS],
  onboardingChoice: null,
  examplesActive: false,
};

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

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

function handleIdbError(err: unknown): never {
  if (
    err instanceof DOMException &&
    (err.name === 'QuotaExceededError' || err.code === 22 || err.code === 1014)
  ) {
    throw new StorageQuotaError(
      'Sem espaço suficiente no navegador para salvar esta foto. Libere espaço em Configurações ou no dispositivo.'
    );
  }
  throw err instanceof Error ? err : new Error(String(err));
}

async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

async function getFromStore<T>(storeName: string, key: string): Promise<T | undefined> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function putInStore<T>(storeName: string, value: T): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.put(value);
    req.onsuccess = () => resolve();
    req.onerror = () => {
      try {
        handleIdbError(req.error);
      } catch (e) {
        reject(e);
      }
    };
    tx.onabort = () => {
      try {
        handleIdbError(tx.error);
      } catch (e) {
        reject(e);
      }
    };
  });
}

async function deleteFromStore(storeName: string, key: string): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export const avittaDb = {
  async loadAllState(): Promise<{
    series: RoutineSeries[];
    occurrences: OccurrenceRecord[];
    events: HistoryEvent[];
    settings: AppSettings;
  }> {
    const [series, occurrences, events, storedSettings] = await Promise.all([
      getAllFromStore<RoutineSeries>('series'),
      getAllFromStore<OccurrenceRecord>('occurrences'),
      getAllFromStore<HistoryEvent>('events'),
      getFromStore<AppSettings>('settings', 'user_settings'),
    ]);

    const settings: AppSettings = storedSettings
      ? { ...DEFAULT_SETTINGS, ...storedSettings }
      : { ...DEFAULT_SETTINGS };

    if (!storedSettings) {
      await putInStore('settings', settings);
    }

    events.sort((a, b) => b.timestamp - a.timestamp);

    return { series, occurrences, events, settings };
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

  async removeExampleData(): Promise<void> {
    const [series, occurrences, events] = await Promise.all([
      getAllFromStore<RoutineSeries>('series'),
      getAllFromStore<OccurrenceRecord>('occurrences'),
      getAllFromStore<HistoryEvent>('events'),
    ]);

    const exampleSeriesIds = new Set(series.filter((s) => s.isExample).map((s) => s.id));
    for (const s of series) {
      if (s.isExample) await deleteFromStore('series', s.id);
    }
    for (const o of occurrences) {
      if (o.isExample || exampleSeriesIds.has(o.seriesId)) {
        if (o.evidence?.photoId) await deleteFromStore('photos', o.evidence.photoId);
        if (o.evidenceDraft?.photoId) await deleteFromStore('photos', o.evidenceDraft.photoId);
        await deleteFromStore('occurrences', o.id);
      }
    }
    for (const e of events) {
      if (e.isExample || exampleSeriesIds.has(e.seriesId)) {
        await deleteFromStore('events', e.id);
      }
    }
  },

  async clearAllLocalData(): Promise<void> {
    const db = await openDatabase();
    const storeNames = ['series', 'occurrences', 'photos', 'events', 'settings'];
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeNames, 'readwrite');
      for (const name of storeNames) {
        tx.objectStore(name).clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    await putInStore('settings', { ...DEFAULT_SETTINGS });
  },
};
