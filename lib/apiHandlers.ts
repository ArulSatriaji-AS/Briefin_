import crypto from 'node:crypto';
import { del, put } from '@vercel/blob';
import { ensureSchema, isTursoConfigured, testTursoConnection } from './db.js';
import {
  analyzeTranscriptWithGemini,
  fetchAudioFromVercelBlob,
  GeminiApiError,
  getSafeGeminiModelLabel,
  isAllowedRemoteAudioUrl,
  isGeminiConfigured,
  transcribeAudioWithGemini,
  type AnalyzeMode,
} from './gemini.js';
import type {
  ActionItem,
  AiOutputItem,
  BookmarkItem,
  GlossaryTerm,
  RecordingRecord,
  TranscriptSegment,
} from '../src/types/briefin.js';

export function isBlobConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN && process.env.BLOB_READ_WRITE_TOKEN.trim().length > 0);
}

export async function handleHealth() {
  const tursoConnected = await testTursoConnection();
  const blobConfigured = isBlobConfigured();
  const geminiConfigured = isGeminiConfigured();
  const geminiModel = getSafeGeminiModelLabel();
  const storageMode = tursoConnected ? 'cloud' : 'local';

  let message = 'Mode Lokal Aktif (IndexedDB)';
  if (tursoConnected && blobConfigured) {
    message = 'Cloud Terhubung (Turso + Vercel Blob)';
  } else if (tursoConnected) {
    message = 'Database Cloud Terhubung (Turso), Audio Lokal';
  }

  return {
    ok: true,
    storageMode,
    tursoConnected,
    blobConfigured,
    geminiConfigured,
    geminiModel,
    message,
  };
}

export async function handleListRecordings(query?: string) {
  const db = await ensureSchema();
  if (!db) {
    return { ok: true, localOnly: true, recordings: [] as RecordingRecord[] };
  }

  const q = (query || '').trim().toLowerCase();
  const recRes = await db.execute(
    `SELECT r.*,
      (SELECT a.result_markdown FROM ai_outputs a WHERE a.recording_id = r.id AND a.kind = 'summary' ORDER BY a.created_at DESC LIMIT 1) AS summary_preview
     FROM recordings r
     ORDER BY r.created_at DESC`
  );

  let recordings: RecordingRecord[] = recRes.rows.map((row) => ({
    id: String(row.id),
    title: String(row.title),
    mode: String(row.mode) as RecordingRecord['mode'],
    duration_sec: Number(row.duration_sec || 0),
    audio_url: row.audio_url ? String(row.audio_url) : null,
    audio_size: Number(row.audio_size || 0),
    mime_type: String(row.mime_type || 'audio/webm'),
    status: String(row.status) as RecordingRecord['status'],
    tags: safeParseJsonArray(row.tags ? String(row.tags) : '[]'),
    is_audio_deleted: Number(row.is_audio_deleted || 0),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    summary_preview: row.summary_preview ? String(row.summary_preview).slice(0, 240) : '',
  }));

  if (q) {
    const segMatch = await db.execute({
      sql: `SELECT DISTINCT recording_id FROM transcript_segments WHERE LOWER(content) LIKE ? OR LOWER(speaker_label) LIKE ?`,
      args: [`%${q}%`, `%${q}%`],
    });
    const matchedIds = new Set(segMatch.rows.map((r) => String(r.recording_id)));
    recordings = recordings.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.tags.some((t) => t.toLowerCase().includes(q)) ||
        matchedIds.has(r.id)
    );
  }

  return { ok: true, localOnly: false, recordings };
}

export async function handleUpsertRecording(payload: RecordingRecord) {
  const startMs = Date.now();
  const db = await ensureSchema();
  if (!db) {
    return { ok: true, localOnly: true, id: payload.id };
  }

  if (!payload || !payload.id || !payload.title) {
    throw new GeminiApiError('Payload rekaman tidak lengkap.', 400, 'BAD_REQUEST');
  }

  const now = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO recordings (id, title, mode, duration_sec, audio_url, audio_size, mime_type, status, tags, is_audio_deleted, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            mode = excluded.mode,
            duration_sec = excluded.duration_sec,
            audio_url = excluded.audio_url,
            audio_size = excluded.audio_size,
            mime_type = excluded.mime_type,
            status = excluded.status,
            tags = excluded.tags,
            is_audio_deleted = excluded.is_audio_deleted,
            updated_at = excluded.updated_at`,
    args: [
      payload.id,
      payload.title,
      payload.mode,
      Number(payload.duration_sec || 0),
      payload.audio_url || null,
      Number(payload.audio_size || 0),
      payload.mime_type || 'audio/webm',
      payload.status || 'ready',
      JSON.stringify(Array.isArray(payload.tags) ? payload.tags : []),
      Number(payload.is_audio_deleted || 0),
      payload.created_at || now,
      payload.updated_at || now,
    ],
  });

  if (Array.isArray(payload.segments)) {
    await db.execute({ sql: `DELETE FROM transcript_segments WHERE recording_id = ?`, args: [payload.id] });
    for (const seg of payload.segments) {
      await db.execute({
        sql: `INSERT INTO transcript_segments (id, recording_id, seq, start_sec, end_sec, speaker_label, content)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
        args: [seg.id, payload.id, seg.seq, seg.start_sec, seg.end_sec, seg.speaker_label, seg.content],
      });
    }
  }

  if (Array.isArray(payload.bookmarks)) {
    await db.execute({ sql: `DELETE FROM bookmarks WHERE recording_id = ?`, args: [payload.id] });
    for (const bm of payload.bookmarks) {
      await db.execute({
        sql: `INSERT INTO bookmarks (id, recording_id, timestamp_sec, label, category) VALUES (?, ?, ?, ?, ?)`,
        args: [bm.id, payload.id, bm.timestamp_sec, bm.label || '', bm.category || 'catatan'],
      });
    }
  }

  if (Array.isArray(payload.ai_outputs)) {
    await db.execute({ sql: `DELETE FROM ai_outputs WHERE recording_id = ?`, args: [payload.id] });
    for (const out of payload.ai_outputs) {
      await db.execute({
        sql: `INSERT INTO ai_outputs (id, recording_id, kind, prompt_used, result_markdown, created_at)
              VALUES (?, ?, ?, ?, ?, ?)`,
        args: [out.id, payload.id, out.kind, out.prompt_used || '', out.result_markdown, out.created_at || now],
      });
    }
  }

  if (Array.isArray(payload.action_items)) {
    await db.execute({ sql: `DELETE FROM action_items WHERE recording_id = ?`, args: [payload.id] });
    for (const item of payload.action_items) {
      await db.execute({
        sql: `INSERT INTO action_items (id, recording_id, task, owner, due_date, is_done)
              VALUES (?, ?, ?, ?, ?, ?)`,
        args: [item.id, payload.id, item.task, item.owner || '', item.due_date || '', Number(item.is_done || 0)],
      });
    }
  }

  console.log(
    `[turso] Selesai menyimpan rekaman ${payload.id} (${Date.now() - startMs} ms) | segmen=${Array.isArray(payload.segments) ? payload.segments.length : 0}`
  );
  return { ok: true, localOnly: false, id: payload.id };
}

export async function handleGetRecordingById(id: string) {
  const db = await ensureSchema();
  if (!db) {
    return { ok: true, localOnly: true, recording: null };
  }

  const recRes = await db.execute({ sql: `SELECT * FROM recordings WHERE id = ? LIMIT 1`, args: [id] });
  if (recRes.rows.length === 0) {
    return { ok: false, localOnly: false, recording: null };
  }
  const row = recRes.rows[0];

  const [segRes, bmRes, aiRes, actRes] = await Promise.all([
    db.execute({ sql: `SELECT * FROM transcript_segments WHERE recording_id = ? ORDER BY seq ASC`, args: [id] }),
    db.execute({ sql: `SELECT * FROM bookmarks WHERE recording_id = ? ORDER BY timestamp_sec ASC`, args: [id] }),
    db.execute({ sql: `SELECT * FROM ai_outputs WHERE recording_id = ? ORDER BY created_at DESC`, args: [id] }),
    db.execute({ sql: `SELECT * FROM action_items WHERE recording_id = ?`, args: [id] }),
  ]);

  const recording: RecordingRecord = {
    id: String(row.id),
    title: String(row.title),
    mode: String(row.mode) as RecordingRecord['mode'],
    duration_sec: Number(row.duration_sec || 0),
    audio_url: row.audio_url ? String(row.audio_url) : null,
    audio_size: Number(row.audio_size || 0),
    mime_type: String(row.mime_type || 'audio/webm'),
    status: String(row.status) as RecordingRecord['status'],
    tags: safeParseJsonArray(row.tags ? String(row.tags) : '[]'),
    is_audio_deleted: Number(row.is_audio_deleted || 0),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    segments: segRes.rows.map(
      (s): TranscriptSegment => ({
        id: String(s.id),
        recording_id: String(s.recording_id),
        seq: Number(s.seq),
        start_sec: Number(s.start_sec),
        end_sec: Number(s.end_sec),
        speaker_label: String(s.speaker_label),
        content: String(s.content),
      })
    ),
    bookmarks: bmRes.rows.map(
      (b): BookmarkItem => ({
        id: String(b.id),
        recording_id: String(b.recording_id),
        timestamp_sec: Number(b.timestamp_sec),
        label: String(b.label || ''),
        category: String(b.category) as BookmarkItem['category'],
      })
    ),
    ai_outputs: aiRes.rows.map(
      (a): AiOutputItem => ({
        id: String(a.id),
        recording_id: String(a.recording_id),
        kind: String(a.kind) as AiOutputItem['kind'],
        prompt_used: a.prompt_used ? String(a.prompt_used) : undefined,
        result_markdown: String(a.result_markdown),
        created_at: String(a.created_at),
      })
    ),
    action_items: actRes.rows.map(
      (act): ActionItem => ({
        id: String(act.id),
        recording_id: String(act.recording_id),
        task: String(act.task),
        owner: String(act.owner || ''),
        due_date: String(act.due_date || ''),
        is_done: Number(act.is_done || 0),
      })
    ),
  };

  return { ok: true, localOnly: false, recording };
}

export async function handlePatchRecording(id: string, patch: Partial<RecordingRecord>) {
  const db = await ensureSchema();
  if (!db) {
    return { ok: true, localOnly: true, id };
  }

  const existing = await handleGetRecordingById(id);
  if (!existing.recording) {
    throw new GeminiApiError('Rekaman tidak ditemukan.', 404, 'NOT_FOUND');
  }

  const merged: RecordingRecord = {
    ...existing.recording,
    ...patch,
    id,
    updated_at: new Date().toISOString(),
  };

  if (patch.is_audio_deleted === 1 && existing.recording.audio_url && isBlobConfigured()) {
    try {
      await del(existing.recording.audio_url, { token: process.env.BLOB_READ_WRITE_TOKEN });
      merged.audio_url = null;
      merged.audio_size = 0;
    } catch (err) {
      console.warn('[Vercel Blob] Gagal menghapus file audio:', err);
    }
  }

  return handleUpsertRecording(merged);
}

export async function handleDeleteRecording(id: string) {
  const db = await ensureSchema();
  if (!db) {
    return { ok: true, localOnly: true, id };
  }

  const existing = await handleGetRecordingById(id);
  if (existing.recording?.audio_url && isBlobConfigured()) {
    try {
      await del(existing.recording.audio_url, { token: process.env.BLOB_READ_WRITE_TOKEN });
    } catch (err) {
      console.warn('[Vercel Blob] Gagal menghapus audio saat hapus rekaman:', err);
    }
  }

  await db.execute({ sql: `DELETE FROM transcript_segments WHERE recording_id = ?`, args: [id] });
  await db.execute({ sql: `DELETE FROM bookmarks WHERE recording_id = ?`, args: [id] });
  await db.execute({ sql: `DELETE FROM ai_outputs WHERE recording_id = ?`, args: [id] });
  await db.execute({ sql: `DELETE FROM action_items WHERE recording_id = ?`, args: [id] });
  await db.execute({ sql: `DELETE FROM recordings WHERE id = ?`, args: [id] });

  return { ok: true, localOnly: false, id };
}

export async function handleUploadAudio(params: {
  recordingId: string;
  filename: string;
  mimeType: string;
  buffer: Buffer;
}) {
  const cleanMime = (params.mimeType || 'audio/webm').split(';')[0].trim();
  const allowedMimes = new Set([
    'audio/webm',
    'video/webm',
    'audio/ogg',
    'audio/mp4',
    'audio/m4a',
    'audio/x-m4a',
    'audio/mpeg',
    'audio/mp3',
    'audio/wav',
    'audio/x-wav',
  ]);
  if (!allowedMimes.has(cleanMime)) {
    throw new GeminiApiError(`Tipe berkas audio (${cleanMime}) tidak didukung.`, 400, 'UNSUPPORTED_MIME');
  }

  if (!isBlobConfigured()) {
    return {
      ok: true,
      localOnly: true,
      audioUrl: null,
      size: params.buffer.length,
      message: 'Token Vercel Blob belum dikonfigurasi; audio disimpan lokal di IndexedDB.',
    };
  }

  const safeName = (params.filename || `briefin-${params.recordingId}.webm`).replace(/[^a-zA-Z0-9._-]/g, '_');
  const pathname = `recordings/${params.recordingId}/${safeName}`;
  const token = process.env.BLOB_READ_WRITE_TOKEN;

  let blob;
  try {
    blob = await put(pathname, params.buffer, {
      access: 'private',
      contentType: cleanMime,
      token,
      addRandomSuffix: true,
    });
  } catch (privateErr) {
    const msg = privateErr instanceof Error ? privateErr.message : String(privateErr);
    if (/public store|cannot use private/i.test(msg)) {
      blob = await put(pathname, params.buffer, {
        access: 'public',
        contentType: cleanMime,
        token,
        addRandomSuffix: true,
      });
    } else {
      throw privateErr;
    }
  }

  return {
    ok: true,
    localOnly: false,
    audioUrl: blob.url,
    size: params.buffer.length,
  };
}

export async function handleFetchPrivateAudio(params: {
  recordingId?: string;
  url?: string;
}): Promise<{ buffer: Buffer; contentType: string }> {
  let targetUrl = params.url?.trim() || '';
  if (!targetUrl && params.recordingId) {
    const rec = await handleGetRecordingById(params.recordingId);
    targetUrl = rec.recording?.audio_url || '';
  }
  if (!targetUrl || !isAllowedRemoteAudioUrl(targetUrl)) {
    throw new GeminiApiError('URL audio rekaman tidak tersedia atau tidak valid.', 404, 'AUDIO_NOT_FOUND');
  }
  const fetched = await fetchAudioFromVercelBlob(targetUrl);
  return {
    buffer: fetched.buffer,
    contentType: fetched.mimeType || 'audio/webm',
  };
}

async function saveTranscriptSegmentsToTurso(
  recordingId: string,
  segments: Array<{ start_sec: number; end_sec: number; speaker_label: string; content: string }>,
  options: { replaceExisting: boolean; seqOffset: number; markReady: boolean }
): Promise<{ saved: boolean; count: number }> {
  if (!isTursoConfigured()) {
    return { saved: false, count: 0 };
  }
  const tursoStart = Date.now();
  console.log(
    `[transcribe][turso] Mulai menyimpan ${segments.length} segmen ke Turso | recordingId=${recordingId} | mode=${options.replaceExisting ? 'replace' : 'append'}`
  );
  try {
    const db = await ensureSchema();
    if (!db) {
      return { saved: false, count: 0 };
    }
    const statements: Array<{ sql: string; args: Array<string | number> }> = [];
    if (options.replaceExisting) {
      statements.push({
        sql: `DELETE FROM transcript_segments WHERE recording_id = ?`,
        args: [recordingId],
      });
    }
    segments.forEach((seg, idx) => {
      statements.push({
        sql: `INSERT INTO transcript_segments (id, recording_id, seq, start_sec, end_sec, speaker_label, content)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
        args: [
          crypto.randomUUID(),
          recordingId,
          options.seqOffset + idx,
          Number(seg.start_sec || 0),
          Number(seg.end_sec || 0),
          seg.speaker_label || 'Pembicara 1',
          seg.content || '',
        ],
      });
    });
    if (options.markReady) {
      statements.push({
        sql: `UPDATE recordings SET status = 'ready', updated_at = ? WHERE id = ?`,
        args: [new Date().toISOString(), recordingId],
      });
    }
    if (statements.length > 0) {
      await db.batch(statements, 'write');
    }
    console.log(
      `[transcribe][turso] Selesai menyimpan ${segments.length} segmen ke Turso (${Date.now() - tursoStart} ms) | recordingId=${recordingId}`
    );
    return { saved: true, count: segments.length };
  } catch (err) {
    console.error(
      `[transcribe][turso] Gagal menyimpan transkrip ke Turso (${Date.now() - tursoStart} ms) | recordingId=${recordingId}:`,
      err
    );
    return { saved: false, count: 0 };
  }
}

export async function handleTranscribe(body: {
  recordingId?: string;
  base64Audio?: string;
  audioUrl?: string;
  mimeType?: string;
  offsetSec?: number;
  durationHintSec?: number;
  glossary?: GlossaryTerm[];
  speakerHints?: string[];
  isChunked?: boolean;
  chunkIndex?: number;
  totalChunks?: number;
  seqOffset?: number;
  persistSegments?: boolean;
}) {
  let resolvedAudioUrl = body.audioUrl?.trim() || undefined;
  let resolvedMimeType = body.mimeType || 'audio/webm';
  let resolvedDuration = body.durationHintSec;

  if (!resolvedAudioUrl && !body.base64Audio && body.recordingId) {
    const lookupStart = Date.now();
    const found = await handleGetRecordingById(body.recordingId);
    console.log(
      `[transcribe][turso] Lookup metadata rekaman (${Date.now() - lookupStart} ms) | recordingId=${body.recordingId} | hasAudioUrl=${Boolean(found.recording?.audio_url)}`
    );
    if (found.recording?.audio_url) {
      resolvedAudioUrl = found.recording.audio_url;
      if (!body.mimeType && found.recording.mime_type) {
        resolvedMimeType = found.recording.mime_type;
      }
      if (!resolvedDuration && found.recording.duration_sec) {
        resolvedDuration = found.recording.duration_sec;
      }
    }
  }

  const segments = await transcribeAudioWithGemini({
    base64Audio: body.base64Audio,
    audioUrl: resolvedAudioUrl,
    mimeType: resolvedMimeType,
    offsetSec: body.offsetSec,
    durationHintSec: resolvedDuration,
    glossary: body.glossary,
    speakerHints: body.speakerHints,
  });

  if (body.recordingId && body.persistSegments !== false) {
    const isChunked = Boolean(body.isChunked);
    const chunkIdx = typeof body.chunkIndex === 'number' ? body.chunkIndex : 0;
    const totalChunks = typeof body.totalChunks === 'number' ? body.totalChunks : 1;
    await saveTranscriptSegmentsToTurso(body.recordingId, segments, {
      replaceExisting: !isChunked || chunkIdx === 0,
      seqOffset: Number(body.seqOffset || 0),
      markReady: !isChunked || chunkIdx + 1 >= totalChunks,
    });
  }

  return { ok: true, segments };
}

export async function handleAnalyze(body: {
  mode: AnalyzeMode;
  title: string;
  segments: TranscriptSegment[];
  glossary?: GlossaryTerm[];
  question?: string;
  selectedText?: string;
  template?: string;
  customPrompt?: string;
  chatHistory?: Array<{ role: 'user' | 'assistant'; text: string }>;
}) {
  const result = await analyzeTranscriptWithGemini(body);
  return { ok: true, ...result };
}

export async function handleListGlossary() {
  const db = await ensureSchema();
  if (!db) {
    return { ok: true, localOnly: true, terms: [] as GlossaryTerm[] };
  }
  const res = await db.execute(`SELECT id, term, note FROM glossary_terms ORDER BY term ASC`);
  return {
    ok: true,
    localOnly: false,
    terms: res.rows.map(
      (r): GlossaryTerm => ({
        id: String(r.id),
        term: String(r.term),
        note: String(r.note || ''),
      })
    ),
  };
}

export async function handleAddGlossaryTerm(termObj: GlossaryTerm) {
  const db = await ensureSchema();
  if (!db) {
    return { ok: true, localOnly: true, term: termObj };
  }
  if (!termObj.id || !termObj.term?.trim()) {
    throw new GeminiApiError('Istilah glosarium tidak boleh kosong.', 400, 'BAD_REQUEST');
  }
  await db.execute({
    sql: `INSERT INTO glossary_terms (id, term, note) VALUES (?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET term = excluded.term, note = excluded.note`,
    args: [termObj.id, termObj.term.trim(), (termObj.note || '').trim()],
  });
  return { ok: true, localOnly: false, term: termObj };
}

export async function handleDeleteGlossaryTerm(id: string) {
  const db = await ensureSchema();
  if (!db) {
    return { ok: true, localOnly: true, id };
  }
  await db.execute({ sql: `DELETE FROM glossary_terms WHERE id = ?`, args: [id] });
  return { ok: true, localOnly: false, id };
}

function safeParseJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function formatApiError(err: unknown): { status: number; body: Record<string, unknown> } {
  if (err instanceof GeminiApiError) {
    return {
      status: err.status,
      body: {
        ok: false,
        code: err.code,
        error: err.message,
        detail: err.detail || err.message,
        retryAfterSec: err.retryAfterSec,
      },
    };
  }
  const message = err instanceof Error ? err.message : String(err || 'Terjadi kesalahan pada server.');
  return {
    status: 500,
    body: {
      ok: false,
      code: 'INTERNAL_ERROR',
      error: message,
      detail: err instanceof Error ? err.stack?.slice(0, 350) || message : message,
    },
  };
}
