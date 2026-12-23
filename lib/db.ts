import { createClient, type Client } from '@libsql/client';

let cachedClient: Client | null = null;
let schemaInitialized = false;

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS recordings (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    mode TEXT NOT NULL CHECK(mode IN ('online', 'in_person', 'upload')),
    duration_sec REAL DEFAULT 0,
    audio_url TEXT,
    audio_size INTEGER DEFAULT 0,
    mime_type TEXT,
    status TEXT NOT NULL DEFAULT 'ready' CHECK(status IN ('recording', 'transcribing', 'ready', 'error')),
    tags TEXT DEFAULT '[]',
    is_audio_deleted INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS transcript_segments (
    id TEXT PRIMARY KEY,
    recording_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    start_sec REAL NOT NULL,
    end_sec REAL NOT NULL,
    speaker_label TEXT NOT NULL,
    content TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_segments_recording ON transcript_segments(recording_id, seq)`,
  `CREATE TABLE IF NOT EXISTS bookmarks (
    id TEXT PRIMARY KEY,
    recording_id TEXT NOT NULL,
    timestamp_sec REAL NOT NULL,
    label TEXT,
    category TEXT NOT NULL CHECK(category IN ('keputusan', 'angka', 'tugas', 'catatan'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_bookmarks_recording ON bookmarks(recording_id, timestamp_sec)`,
  `CREATE TABLE IF NOT EXISTS ai_outputs (
    id TEXT PRIMARY KEY,
    recording_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('summary', 'simple_explain', 'qa', 'custom')),
    prompt_used TEXT,
    result_markdown TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ai_outputs_recording ON ai_outputs(recording_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS action_items (
    id TEXT PRIMARY KEY,
    recording_id TEXT NOT NULL,
    task TEXT NOT NULL,
    owner TEXT DEFAULT '',
    due_date TEXT DEFAULT '',
    is_done INTEGER DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS idx_action_items_recording ON action_items(recording_id)`,
  `CREATE TABLE IF NOT EXISTS glossary_terms (
    id TEXT PRIMARY KEY,
    term TEXT NOT NULL,
    note TEXT DEFAULT ''
  )`,
  `CREATE TABLE IF NOT EXISTS focus_tasks (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    priority TEXT NOT NULL DEFAULT 'sedang' CHECK(priority IN ('tinggi', 'sedang', 'rendah')),
    estimate_min INTEGER NOT NULL DEFAULT 25,
    is_done INTEGER NOT NULL DEFAULT 0,
    date_key TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_focus_tasks_date ON focus_tasks(date_key, created_at)`,
  `CREATE TABLE IF NOT EXISTS focus_notes (
    date_key TEXT PRIMARY KEY,
    content TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_notes_updated ON notes(updated_at)`,
];

export function isTursoConfigured(): boolean {
  return Boolean(process.env.TURSO_DATABASE_URL && process.env.TURSO_DATABASE_URL.trim().length > 0);
}

export function getDb(): Client | null {
  if (!isTursoConfigured()) {
    return null;
  }
  if (!cachedClient) {
    cachedClient = createClient({
      url: process.env.TURSO_DATABASE_URL!.trim(),
      authToken: process.env.TURSO_AUTH_TOKEN?.trim() || undefined,
    });
  }
  return cachedClient;
}

export async function ensureSchema(): Promise<Client | null> {
  const db = getDb();
  if (!db) return null;
  if (!schemaInitialized) {
    for (const stmt of SCHEMA_STATEMENTS) {
      await db.execute(stmt);
    }
    schemaInitialized = true;
  }
  return db;
}

export async function testTursoConnection(): Promise<boolean> {
  try {
    const db = await ensureSchema();
    if (!db) return false;
    await db.execute('SELECT 1');
    return true;
  } catch (err) {
    console.error('[Turso] Koneksi gagal:', err);
    return false;
  }
}
