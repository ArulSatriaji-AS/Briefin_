import type {
  AppSettings,
  FocusDailyNote,
  FocusTask,
  FocusTimerState,
  GlossaryTerm,
  NoteItem,
  RecordingMode,
  RecordingRecord,
} from '../types/briefin';

const DB_NAME = 'briefin_offline_db';
const DB_VERSION = 3;

export interface LiveChunkSession {
  recordingId: string;
  title: string;
  mode: RecordingMode;
  mimeType: string;
  startedAt: string;
  elapsedSec: number;
  updatedAt: string;
}

interface ChunkEntry {
  key: string;
  recordingId: string;
  seq: number;
  blob: Blob;
}

const DEFAULT_SETTINGS: AppSettings = {
  saveAudioToCloud: true,
  keepLocalAudioCache: true,
  farFieldMicDefault: false,
  requireConsentChecklist: true,
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('recordings')) {
        db.createObjectStore('recordings', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('audio_blobs')) {
        db.createObjectStore('audio_blobs', { keyPath: 'recordingId' });
      }
      if (!db.objectStoreNames.contains('live_sessions')) {
        db.createObjectStore('live_sessions', { keyPath: 'recordingId' });
      }
      if (!db.objectStoreNames.contains('live_chunks')) {
        const store = db.createObjectStore('live_chunks', { keyPath: 'key' });
        store.createIndex('by_recording', 'recordingId', { unique: false });
      }
      if (!db.objectStoreNames.contains('glossary')) {
        db.createObjectStore('glossary', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
      // Stores baru untuk modul Fokus Harian (Fase 1) — tidak menghapus data rekaman lama
      if (!db.objectStoreNames.contains('focus_tasks')) {
        db.createObjectStore('focus_tasks', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('focus_notes')) {
        db.createObjectStore('focus_notes', { keyPath: 'date_key' });
      }
      if (!db.objectStoreNames.contains('focus_timer')) {
        db.createObjectStore('focus_timer', { keyPath: 'key' });
      }
      // Store baru untuk modul Catatan mandiri — tidak mengubah store lama
      if (!db.objectStoreNames.contains('notes')) {
        db.createObjectStore('notes', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(storeName: string, key: IDBValidKey): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut<T>(storeName: string, value: T): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(storeName: string, key: IDBValidKey): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// --- Recordings ---
export async function listLocalRecordings(): Promise<RecordingRecord[]> {
  const items = await idbGetAll<RecordingRecord>('recordings');
  return items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

export async function getLocalRecording(id: string): Promise<RecordingRecord | undefined> {
  return idbGet<RecordingRecord>('recordings', id);
}

export async function saveLocalRecording(record: RecordingRecord): Promise<void> {
  await idbPut('recordings', record);
}

export async function deleteLocalRecording(id: string): Promise<void> {
  await idbDelete('recordings', id);
  await idbDelete('audio_blobs', id);
}

// --- Audio Blobs ---
export async function saveLocalAudioBlob(recordingId: string, blob: Blob): Promise<void> {
  await idbPut('audio_blobs', { recordingId, blob, updatedAt: new Date().toISOString() });
}

export async function getLocalAudioBlob(recordingId: string): Promise<Blob | undefined> {
  const entry = await idbGet<{ recordingId: string; blob: Blob }>('audio_blobs', recordingId);
  return entry?.blob;
}

export async function deleteLocalAudioBlob(recordingId: string): Promise<void> {
  await idbDelete('audio_blobs', recordingId);
}

// --- Crash-Safe 5-second Live Chunks ---
export async function saveLiveSessionMeta(meta: LiveChunkSession): Promise<void> {
  await idbPut('live_sessions', meta);
}

export async function appendLiveAudioChunk(recordingId: string, seq: number, blob: Blob): Promise<void> {
  const entry: ChunkEntry = {
    key: `${recordingId}_${String(seq).padStart(6, '0')}`,
    recordingId,
    seq,
    blob,
  };
  await idbPut('live_chunks', entry);
}

export async function getPendingLiveSessions(): Promise<Array<{ meta: LiveChunkSession; chunks: Blob[] }>> {
  const sessions = await idbGetAll<LiveChunkSession>('live_sessions');
  const results: Array<{ meta: LiveChunkSession; chunks: Blob[] }> = [];
  for (const meta of sessions) {
    const db = await openDb();
    const chunks = await new Promise<ChunkEntry[]>((resolve, reject) => {
      const tx = db.transaction('live_chunks', 'readonly');
      const idx = tx.objectStore('live_chunks').index('by_recording');
      const req = idx.getAll(meta.recordingId);
      req.onsuccess = () => resolve((req.result as ChunkEntry[]).sort((a, b) => a.seq - b.seq));
      req.onerror = () => reject(req.error);
    });
    if (chunks.length > 0) {
      results.push({ meta, chunks: chunks.map((c) => c.blob) });
    }
  }
  return results;
}

export async function clearLiveSession(recordingId: string): Promise<void> {
  await idbDelete('live_sessions', recordingId);
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('live_chunks', 'readwrite');
    const store = tx.objectStore('live_chunks');
    const idx = store.index('by_recording');
    const req = idx.getAllKeys(recordingId);
    req.onsuccess = () => {
      for (const k of req.result) {
        store.delete(k);
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// --- Glossary ---
export async function listLocalGlossary(): Promise<GlossaryTerm[]> {
  const list = await idbGetAll<GlossaryTerm>('glossary');
  return list.sort((a, b) => a.term.localeCompare(b.term, 'id'));
}

export async function saveLocalGlossaryTerm(term: GlossaryTerm): Promise<void> {
  await idbPut('glossary', term);
}

export async function deleteLocalGlossaryTerm(id: string): Promise<void> {
  await idbDelete('glossary', id);
}

// --- Settings ---
export async function getLocalSettings(): Promise<AppSettings> {
  const row = await idbGet<{ key: string; value: AppSettings }>('settings', 'app_settings');
  return { ...DEFAULT_SETTINGS, ...(row?.value || {}) };
}

export async function saveLocalSettings(settings: AppSettings): Promise<void> {
  await idbPut('settings', { key: 'app_settings', value: settings });
}

// --- Backup & Restore JSON ---
export async function exportLocalBackupJson(): Promise<string> {
  const [recordings, glossary, settings] = await Promise.all([
    listLocalRecordings(),
    listLocalGlossary(),
    getLocalSettings(),
  ]);
  return JSON.stringify(
    {
      app: 'Briefin',
      exportedAt: new Date().toISOString(),
      recordings,
      glossary,
      settings,
    },
    null,
    2
  );
}

export async function importLocalBackupJson(rawJson: string): Promise<number> {
  const parsed = JSON.parse(rawJson) as {
    recordings?: RecordingRecord[];
    glossary?: GlossaryTerm[];
    settings?: AppSettings;
  };
  let importedCount = 0;
  if (Array.isArray(parsed.recordings)) {
    for (const rec of parsed.recordings) {
      if (rec?.id && rec?.title) {
        await saveLocalRecording(rec);
        importedCount++;
      }
    }
  }
  if (Array.isArray(parsed.glossary)) {
    for (const term of parsed.glossary) {
      if (term?.id && term?.term) {
        await saveLocalGlossaryTerm(term);
      }
    }
  }
  if (parsed.settings) {
    await saveLocalSettings({ ...DEFAULT_SETTINGS, ...parsed.settings });
  }
  return importedCount;
}

// --- Fokus Harian (Fase 1) Offline-First Storage ---
export async function listLocalFocusTasks(): Promise<FocusTask[]> {
  const items = await idbGetAll<FocusTask>('focus_tasks');
  return items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

export async function saveLocalFocusTask(task: FocusTask): Promise<void> {
  await idbPut('focus_tasks', task);
}

export async function deleteLocalFocusTask(id: string): Promise<void> {
  await idbDelete('focus_tasks', id);
}

export async function getLocalFocusNote(dateKey: string): Promise<FocusDailyNote | undefined> {
  return idbGet<FocusDailyNote>('focus_notes', dateKey);
}

export async function saveLocalFocusNote(note: FocusDailyNote): Promise<void> {
  await idbPut('focus_notes', note);
}

export async function getLocalFocusTimer(): Promise<FocusTimerState | undefined> {
  const row = await idbGet<{ key: string; value: FocusTimerState }>('focus_timer', 'active_timer');
  return row?.value;
}

export async function saveLocalFocusTimer(timer: FocusTimerState): Promise<void> {
  await idbPut('focus_timer', { key: 'active_timer', value: timer });
}

// --- Catatan Mandiri Offline-First Storage ---
export async function listLocalNotes(): Promise<NoteItem[]> {
  const items = await idbGetAll<NoteItem>('notes');
  return items.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
}

export async function getLocalNote(id: string): Promise<NoteItem | undefined> {
  return idbGet<NoteItem>('notes', id);
}

export async function saveLocalNote(note: NoteItem): Promise<void> {
  await idbPut('notes', note);
}

export async function deleteLocalNote(id: string): Promise<void> {
  await idbDelete('notes', id);
}


