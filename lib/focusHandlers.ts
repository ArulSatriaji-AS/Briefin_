import { ensureSchema } from './db.js';
import type { FocusDailyNote, FocusPriority, FocusTask } from '../src/types/briefin.js';

const ALLOWED_PRIORITIES = new Set<FocusPriority>(['tinggi', 'sedang', 'rendah']);
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function todayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export class FocusValidationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'FocusValidationError';
    this.status = status;
  }
}

function normalizeDateKey(raw?: unknown): string {
  if (typeof raw === 'string' && DATE_KEY_PATTERN.test(raw.trim())) {
    return raw.trim();
  }
  return todayDateKey();
}

function normalizePriority(raw?: unknown): FocusPriority {
  if (typeof raw === 'string' && ALLOWED_PRIORITIES.has(raw as FocusPriority)) {
    return raw as FocusPriority;
  }
  return 'sedang';
}

function normalizeEstimate(raw?: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 25;
  return Math.max(1, Math.min(480, Math.round(num)));
}

export async function handleListFocusTasks() {
  const db = await ensureSchema();
  if (!db) {
    return { ok: true, localOnly: true, tasks: [] as FocusTask[] };
  }

  const res = await db.execute(
    `SELECT id, title, priority, estimate_min, is_done, date_key, created_at, updated_at
     FROM focus_tasks
     ORDER BY created_at DESC
     LIMIT 300`
  );

  const tasks: FocusTask[] = res.rows.map((row) => ({
    id: String(row.id),
    title: String(row.title),
    priority: normalizePriority(row.priority),
    estimate_min: normalizeEstimate(row.estimate_min),
    is_done: Number(row.is_done ? 1 : 0),
    date_key: normalizeDateKey(row.date_key),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }));

  return { ok: true, localOnly: false, tasks };
}

export async function handleUpsertFocusTask(payload: Partial<FocusTask>) {
  const db = await ensureSchema();
  const id = typeof payload?.id === 'string' ? payload.id.trim() : '';
  const title = typeof payload?.title === 'string' ? payload.title.trim().slice(0, 240) : '';

  if (!id || !title) {
    throw new FocusValidationError('ID dan judul tugas wajib diisi.', 400);
  }

  const now = new Date().toISOString();
  const task: FocusTask = {
    id,
    title,
    priority: normalizePriority(payload.priority),
    estimate_min: normalizeEstimate(payload.estimate_min),
    is_done: payload.is_done ? 1 : 0,
    date_key: normalizeDateKey(payload.date_key),
    created_at: typeof payload.created_at === 'string' && payload.created_at ? payload.created_at : now,
    updated_at: typeof payload.updated_at === 'string' && payload.updated_at ? payload.updated_at : now,
  };

  if (!db) {
    return { ok: true, localOnly: true, task };
  }

  await db.execute({
    sql: `INSERT INTO focus_tasks (id, title, priority, estimate_min, is_done, date_key, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            priority = excluded.priority,
            estimate_min = excluded.estimate_min,
            is_done = excluded.is_done,
            date_key = excluded.date_key,
            updated_at = excluded.updated_at`,
    args: [
      task.id,
      task.title,
      task.priority,
      task.estimate_min,
      task.is_done,
      task.date_key,
      task.created_at,
      task.updated_at,
    ],
  });

  return { ok: true, localOnly: false, task };
}

export async function handleDeleteFocusTask(idRaw: unknown) {
  const id = typeof idRaw === 'string' ? idRaw.trim() : '';
  if (!id) {
    throw new FocusValidationError('ID tugas wajib diisi.', 400);
  }

  const db = await ensureSchema();
  if (!db) {
    return { ok: true, localOnly: true, id };
  }

  await db.execute({
    sql: `DELETE FROM focus_tasks WHERE id = ?`,
    args: [id],
  });

  return { ok: true, localOnly: false, id };
}

export async function handleGetFocusNote(dateKeyRaw?: unknown) {
  const dateKey = normalizeDateKey(dateKeyRaw);
  const db = await ensureSchema();
  if (!db) {
    return { ok: true, localOnly: true, note: null as FocusDailyNote | null };
  }

  const res = await db.execute({
    sql: `SELECT date_key, content, updated_at FROM focus_notes WHERE date_key = ? LIMIT 1`,
    args: [dateKey],
  });

  if (res.rows.length === 0) {
    return { ok: true, localOnly: false, note: null as FocusDailyNote | null };
  }

  const row = res.rows[0];
  return {
    ok: true,
    localOnly: false,
    note: {
      date_key: String(row.date_key),
      content: String(row.content || ''),
      updated_at: String(row.updated_at),
    },
  };
}

export async function handleUpsertFocusNote(payload: Partial<FocusDailyNote>) {
  const dateKey = normalizeDateKey(payload?.date_key);
  const content = typeof payload?.content === 'string' ? payload.content.slice(0, 50_000) : '';
  const updatedAt =
    typeof payload?.updated_at === 'string' && payload.updated_at ? payload.updated_at : new Date().toISOString();

  const note: FocusDailyNote = { date_key: dateKey, content, updated_at: updatedAt };

  const db = await ensureSchema();
  if (!db) {
    return { ok: true, localOnly: true, note };
  }

  await db.execute({
    sql: `INSERT INTO focus_notes (date_key, content, updated_at)
          VALUES (?, ?, ?)
          ON CONFLICT(date_key) DO UPDATE SET
            content = excluded.content,
            updated_at = excluded.updated_at`,
    args: [note.date_key, note.content, note.updated_at],
  });

  return { ok: true, localOnly: false, note };
}

export function formatFocusError(err: unknown): { status: number; body: Record<string, unknown> } {
  if (err instanceof FocusValidationError) {
    return {
      status: err.status,
      body: { ok: false, error: err.message },
    };
  }
  const message = err instanceof Error ? err.message : String(err || 'Terjadi kesalahan pada server.');
  return {
    status: 500,
    body: { ok: false, error: message },
  };
}
