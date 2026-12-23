import { ensureSchema } from './db.js';
import type { NoteItem } from '../src/types/briefin.js';

export class NotesValidationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'NotesValidationError';
    this.status = status;
  }
}

export async function handleListNotes() {
  const db = await ensureSchema();
  if (!db) {
    return { ok: true, localOnly: true, notes: [] as NoteItem[] };
  }

  const res = await db.execute(
    `SELECT id, title, content, created_at, updated_at
     FROM notes
     ORDER BY updated_at DESC
     LIMIT 500`
  );

  const notes: NoteItem[] = res.rows.map((row) => ({
    id: String(row.id),
    title: String(row.title || ''),
    content: String(row.content || ''),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }));

  return { ok: true, localOnly: false, notes };
}

export async function handleUpsertNote(payload: Partial<NoteItem>) {
  const id = typeof payload?.id === 'string' ? payload.id.trim() : '';
  if (!id || id.length > 128) {
    throw new NotesValidationError('ID catatan tidak valid.', 400);
  }

  const now = new Date().toISOString();
  const note: NoteItem = {
    id,
    title: typeof payload.title === 'string' ? payload.title.slice(0, 240) : '',
    content: typeof payload.content === 'string' ? payload.content.slice(0, 100_000) : '',
    created_at:
      typeof payload.created_at === 'string' && payload.created_at ? payload.created_at : now,
    updated_at:
      typeof payload.updated_at === 'string' && payload.updated_at ? payload.updated_at : now,
  };

  const db = await ensureSchema();
  if (!db) {
    return { ok: true, localOnly: true, note };
  }

  await db.execute({
    sql: `INSERT INTO notes (id, title, content, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            content = excluded.content,
            updated_at = excluded.updated_at`,
    args: [note.id, note.title, note.content, note.created_at, note.updated_at],
  });

  return { ok: true, localOnly: false, note };
}

export async function handleDeleteNote(idRaw: unknown) {
  const id = typeof idRaw === 'string' ? idRaw.trim() : '';
  if (!id || id.length > 128) {
    throw new NotesValidationError('ID catatan wajib diisi.', 400);
  }

  const db = await ensureSchema();
  if (!db) {
    return { ok: true, localOnly: true, id };
  }

  await db.execute({
    sql: `DELETE FROM notes WHERE id = ?`,
    args: [id],
  });

  return { ok: true, localOnly: false, id };
}

export function formatNotesError(err: unknown): { status: number; body: Record<string, unknown> } {
  if (err instanceof NotesValidationError) {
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
