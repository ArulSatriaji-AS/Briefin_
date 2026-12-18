import type { GlossaryTerm, HealthStatus, RecordingRecord, TranscriptSegment } from '../types/briefin';
import {
  deleteLocalAudioBlob,
  deleteLocalGlossaryTerm,
  deleteLocalRecording,
  getLocalAudioBlob,
  getLocalRecording,
  listLocalGlossary,
  listLocalRecordings,
  saveLocalAudioBlob,
  saveLocalGlossaryTerm,
  saveLocalRecording,
} from './indexedDb';

export class ApiClientError extends Error {
  status: number;
  code?: string;
  retryAfterSec?: number;

  constructor(message: string, status = 500, code?: string, retryAfterSec?: number) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
  }
}

export interface ApiBaseShape {
  ok?: boolean;
  error?: string;
  detail?: string;
  code?: string;
  retryAfterSec?: number;
}

export async function parseSafeJson<T>(res: Response): Promise<{ parsed: T | null; rawText: string; snippet: string }> {
  const rawText = await res.text();
  const snippet = rawText.replace(/\s+/g, ' ').trim().slice(0, 220);
  if (!rawText.trim()) {
    return { parsed: null, rawText, snippet: '' };
  }
  try {
    return { parsed: JSON.parse(rawText) as T, rawText, snippet };
  } catch {
    return { parsed: null, rawText, snippet };
  }
}

export async function parseApiResponse<T extends ApiBaseShape>(res: Response, fallbackError: string): Promise<T> {
  const { parsed, rawText, snippet } = await parseSafeJson<T>(res);

  if (
    res.status === 504 ||
    (!parsed && /504|timed out|task timed out|function_invocation_timeout/i.test(rawText))
  ) {
    throw new ApiClientError(
      'Waktu proses server habis (504). Coba proses ulang dengan mode potongan audio.',
      504,
      'TIMEOUT'
    );
  }

  if (!parsed || typeof parsed !== 'object') {
    const statusLabel = `HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`;
    throw new ApiClientError(
      snippet ? `${statusLabel}: ${snippet}` : `${statusLabel}: ${fallbackError}`,
      res.status,
      'NON_JSON_RESPONSE'
    );
  }

  if (!res.ok || parsed.ok === false) {
    const baseMsg = parsed.error || fallbackError;
    const detailClean = parsed.detail?.replace(/\s+/g, ' ').trim();
    const detailPart =
      detailClean && detailClean !== baseMsg && !baseMsg.includes(detailClean.slice(0, 40))
        ? ` — ${detailClean.slice(0, 180)}`
        : '';
    throw new ApiClientError(
      `[HTTP ${res.status}] ${baseMsg}${detailPart}`,
      res.status,
      parsed.code,
      parsed.retryAfterSec
    );
  }

  return parsed;
}

export async function fetchHealthStatus(): Promise<HealthStatus> {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { parsed } = await parseSafeJson<HealthStatus>(res);
    if (!parsed) throw new Error('Invalid JSON');
    return parsed;
  } catch {
    return {
      ok: true,
      storageMode: 'local',
      tursoConnected: false,
      blobConfigured: false,
      geminiConfigured: false,
      geminiModel: 'gemini-4-hydrogen',
      message: 'Mode Offline / Lokal Aktif (IndexedDB)',
    };
  }
}

export async function loadAllRecordings(): Promise<RecordingRecord[]> {
  const local = await listLocalRecordings();
  try {
    const res = await fetch('/api/recordings');
    if (!res.ok) return local;
    const { parsed: data } = await parseSafeJson<{ localOnly?: boolean; recordings?: RecordingRecord[] }>(res);
    if (!data || data.localOnly || !Array.isArray(data.recordings)) {
      return local;
    }

    const byId = new Map<string, RecordingRecord>();
    for (const r of local) byId.set(r.id, r);
    for (const remote of data.recordings) {
      const existing = byId.get(remote.id);
      byId.set(remote.id, {
        ...existing,
        ...remote,
        segments: existing?.segments,
        bookmarks: existing?.bookmarks,
        ai_outputs: existing?.ai_outputs,
        action_items: existing?.action_items,
      });
    }
    return Array.from(byId.values()).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  } catch {
    return local;
  }
}

export async function loadRecordingDetail(id: string): Promise<RecordingRecord | null> {
  const local = await getLocalRecording(id);
  try {
    const res = await fetch(`/api/recordings/${encodeURIComponent(id)}`);
    if (!res.ok) return local || null;
    const { parsed: data } = await parseSafeJson<{ localOnly?: boolean; recording?: RecordingRecord | null }>(res);
    if (!data || data.localOnly || !data.recording) {
      return local || null;
    }
    await saveLocalRecording(data.recording);
    return data.recording;
  } catch {
    return local || null;
  }
}

export async function persistRecording(record: RecordingRecord): Promise<void> {
  await saveLocalRecording(record);
  try {
    await fetch('/api/recordings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    });
  } catch {
    // Tetap aman tersimpan lokal di IndexedDB bila offline
  }
}

export async function patchRecordingRemote(id: string, patch: Partial<RecordingRecord>): Promise<RecordingRecord | null> {
  const existing = await getLocalRecording(id);
  const updated: RecordingRecord | null = existing
    ? { ...existing, ...patch, updated_at: new Date().toISOString() }
    : null;
  if (updated) {
    await saveLocalRecording(updated);
  }
  if (patch.is_audio_deleted === 1) {
    await deleteLocalAudioBlob(id);
  }

  try {
    await fetch(`/api/recordings/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  } catch {
    // Offline fallback aman
  }
  return updated;
}

export async function removeRecordingEverywhere(id: string): Promise<void> {
  await deleteLocalRecording(id);
  try {
    await fetch(`/api/recordings/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch {
    // Offline fallback aman
  }
}

export async function uploadAudioToCloudIfEnabled(
  recordingId: string,
  blob: Blob,
  filename: string,
  saveToCloud: boolean
): Promise<string | null> {
  await saveLocalAudioBlob(recordingId, blob);
  if (!saveToCloud) return null;

  // Batas aman body POST serverless Vercel (~3.0 MB raw -> ~4.0 MB base64)
  if (blob.size > 3.0 * 1024 * 1024) {
    return null;
  }

  try {
    const base64 = await blobToBase64(blob);
    const res = await fetch('/api/audio/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recordingId,
        filename,
        mimeType: blob.type || 'audio/webm',
        base64,
      }),
    });
    if (!res.ok) return null;
    const { parsed: data } = await parseSafeJson<{ localOnly?: boolean; audioUrl?: string | null }>(res);
    return data?.audioUrl || null;
  } catch {
    return null;
  }
}

export async function resolvePlayableAudioUrl(recording: RecordingRecord): Promise<string | null> {
  if (recording.is_audio_deleted === 1) return null;
  const localBlob = await getLocalAudioBlob(recording.id);
  if (localBlob) {
    return URL.createObjectURL(localBlob);
  }
  if (recording.audio_url) {
    if (recording.audio_url.includes('.private.blob.vercel-storage.com')) {
      return `/api/audio/upload?recordingId=${encodeURIComponent(recording.id)}&url=${encodeURIComponent(recording.audio_url)}`;
    }
    return recording.audio_url;
  }
  return null;
}

export async function loadGlossaryTerms(): Promise<GlossaryTerm[]> {
  const local = await listLocalGlossary();
  try {
    const res = await fetch('/api/glossary');
    if (!res.ok) return local;
    const { parsed: data } = await parseSafeJson<{ localOnly?: boolean; terms?: GlossaryTerm[] }>(res);
    if (!data || data.localOnly || !Array.isArray(data.terms)) {
      return local;
    }
    for (const term of data.terms) {
      await saveLocalGlossaryTerm(term);
    }
    return data.terms;
  } catch {
    return local;
  }
}

export async function addGlossaryTerm(term: GlossaryTerm): Promise<void> {
  await saveLocalGlossaryTerm(term);
  try {
    await fetch('/api/glossary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(term),
    });
  } catch {
    // Offline fallback
  }
}

export async function removeGlossaryTerm(id: string): Promise<void> {
  await deleteLocalGlossaryTerm(id);
  try {
    await fetch(`/api/glossary?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch {
    // Offline fallback
  }
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

interface TranscribeApiResponse extends ApiBaseShape {
  segments?: Array<{ start_sec: number; end_sec: number; speaker_label: string; content: string }>;
}

const LONG_AUDIO_THRESHOLD_SEC = 90;
const CHUNK_DURATION_SEC = 60;
const SAFE_SINGLE_INLINE_BYTES = 2.2 * 1024 * 1024;

async function fetchAudioBlobFromServerProxy(recordingId: string, audioUrl?: string | null): Promise<Blob> {
  const params = new URLSearchParams({ recordingId });
  if (audioUrl) {
    params.set('url', audioUrl);
  }
  const resp = await fetch(`/api/audio/upload?${params.toString()}`);
  if (!resp.ok) {
    const { parsed, snippet } = await parseSafeJson<ApiBaseShape>(resp);
    const errMsg = parsed?.error || snippet || `HTTP ${resp.status}`;
    throw new ApiClientError(
      `Gagal mengunduh audio cloud untuk mode potongan (HTTP ${resp.status}): ${errMsg}`,
      resp.status,
      parsed?.code || 'AUDIO_PROXY_ERROR'
    );
  }
  return await resp.blob();
}

/**
 * Mengirim permintaan transkripsi ke /api/ai/transcribe.
 * - Jika durasi > 90 detik, ukuran > 2.2MB, atau forceChunked aktif: pecah menjadi segmen 60 detik
 *   16kHz Mono WAV (~1.8MB) via AudioContext/decodeAudioData agar cepat dan bebas timeout 60 detik Vercel.
 * - Jika rekaman singkat (<= 90 detik): kirim langsung via audioUrl Private Blob atau inline data.
 */
export async function transcribeBlobWithChunking(params: {
  recordingId: string;
  blob?: Blob | null;
  audioUrl?: string | null;
  mimeType?: string;
  durationSec: number;
  glossary: GlossaryTerm[];
  speakerHints?: string[];
  canUploadToCloud?: boolean;
  forceChunked?: boolean;
  onAudioUrlResolved?: (url: string) => Promise<void> | void;
  onDownloadedBlob?: (blob: Blob) => Promise<void> | void;
  onProgress?: (label: string) => void;
}): Promise<TranscriptSegment[]> {
  let resolvedAudioUrl = params.audioUrl?.trim() || null;
  let workingBlob = params.blob || null;

  // Pastikan audio <= 3MB tetap terunggah ke cloud Blob bila diaktifkan untuk pemutaran lintas sesi
  if (!resolvedAudioUrl && workingBlob && params.canUploadToCloud && workingBlob.size <= 3.0 * 1024 * 1024) {
    params.onProgress?.('Mengamankan audio ke penyimpanan cloud...');
    const uploaded = await uploadAudioToCloudIfEnabled(
      params.recordingId,
      workingBlob,
      `${params.recordingId}.webm`,
      true
    );
    if (uploaded) {
      resolvedAudioUrl = uploaded;
      await params.onAudioUrlResolved?.(uploaded);
    }
  }

  const shouldUseChunkedFlow =
    Boolean(params.forceChunked) ||
    params.durationSec > LONG_AUDIO_THRESHOLD_SEC ||
    Boolean(workingBlob && workingBlob.size > SAFE_SINGLE_INLINE_BYTES);

  if (shouldUseChunkedFlow) {
    if (!workingBlob) {
      params.onProgress?.('Mengunduh audio dari cloud untuk mode potongan...');
      workingBlob = await fetchAudioBlobFromServerProxy(params.recordingId, resolvedAudioUrl);
      await params.onDownloadedBlob?.(workingBlob);
    }

    params.onProgress?.('Menyiapkan potongan audio 60 detik agar cepat & bebas timeout...');
    const chunks = await sliceAudioBlobToWavChunks(workingBlob, CHUNK_DURATION_SEC);
    const allSegments: TranscriptSegment[] = [];
    let seqCursor = 0;

    for (let i = 0; i < chunks.length; i++) {
      params.onProgress?.(`Memproses bagian ${i + 1}/${chunks.length}...`);
      const chunk = chunks[i];
      const base64Audio = await blobToBase64(chunk.wavBlob);
      const res = await fetch('/api/ai/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recordingId: params.recordingId,
          base64Audio,
          mimeType: 'audio/wav',
          offsetSec: chunk.offsetSec,
          durationHintSec: chunk.durationSec,
          glossary: params.glossary,
          speakerHints: params.speakerHints,
          isChunked: true,
          chunkIndex: i,
          totalChunks: chunks.length,
          seqOffset: seqCursor,
        }),
      });
      const data = await parseApiResponse<TranscribeApiResponse>(
        res,
        `Transkripsi bagian ${i + 1}/${chunks.length} gagal.`
      );
      const mapped = mapSegments(params.recordingId, data.segments || [], seqCursor);
      seqCursor += mapped.length;
      allSegments.push(...mapped);
    }

    return allSegments;
  }

  // Jalur Cepat Rekaman Singkat (<= 90 detik): gunakan audioUrl Private Blob
  if (resolvedAudioUrl) {
    params.onProgress?.('Mentranskripsi rekaman dari cloud dengan AI...');
    const res = await fetch('/api/ai/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recordingId: params.recordingId,
        audioUrl: resolvedAudioUrl,
        mimeType: params.mimeType || workingBlob?.type || 'audio/webm',
        durationHintSec: params.durationSec,
        glossary: params.glossary,
        speakerHints: params.speakerHints,
      }),
    });
    const data = await parseApiResponse<TranscribeApiResponse>(res, 'Transkripsi gagal.');
    return mapSegments(params.recordingId, data.segments || [], 0);
  }

  // Jika tidak ada blob lokal maupun audioUrl eksplisit, coba lookup recordingId di server (Turso)
  if (!workingBlob) {
    params.onProgress?.('Mengambil referensi audio dari server...');
    const res = await fetch('/api/ai/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recordingId: params.recordingId,
        mimeType: params.mimeType || 'audio/webm',
        durationHintSec: params.durationSec,
        glossary: params.glossary,
        speakerHints: params.speakerHints,
      }),
    });
    const data = await parseApiResponse<TranscribeApiResponse>(res, 'Transkripsi gagal.');
    return mapSegments(params.recordingId, data.segments || [], 0);
  }

  // Jalur Inline Rekaman Singkat Lokal (<= 90 detik & <= 2.2MB)
  params.onProgress?.('Mentranskripsi rekaman dengan AI...');
  const base64Audio = await blobToBase64(workingBlob);
  const res = await fetch('/api/ai/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recordingId: params.recordingId,
      base64Audio,
      mimeType: workingBlob.type || params.mimeType || 'audio/webm',
      durationHintSec: params.durationSec,
      glossary: params.glossary,
      speakerHints: params.speakerHints,
    }),
  });
  const data = await parseApiResponse<TranscribeApiResponse>(res, 'Transkripsi gagal.');
  return mapSegments(params.recordingId, data.segments || [], 0);
}

function mapSegments(
  recordingId: string,
  raw: Array<{ start_sec: number; end_sec: number; speaker_label: string; content: string }>,
  startSeq: number
): TranscriptSegment[] {
  return raw.map((item, idx) => ({
    id: crypto.randomUUID(),
    recording_id: recordingId,
    seq: startSeq + idx,
    start_sec: Number(item.start_sec || 0),
    end_sec: Number(item.end_sec || 0),
    speaker_label: item.speaker_label || 'Pembicara 1',
    content: item.content,
  }));
}

async function sliceAudioBlobToWavChunks(
  blob: Blob,
  chunkDurationSec: number
): Promise<Array<{ wavBlob: Blob; offsetSec: number; durationSec: number }>> {
  const ctx = new AudioContext();
  try {
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    const targetSampleRate = 16000;
    const totalDuration = decoded.duration;
    const results: Array<{ wavBlob: Blob; offsetSec: number; durationSec: number }> = [];

    for (let offset = 0; offset < totalDuration; offset += chunkDurationSec) {
      const segDur = Math.min(chunkDurationSec, totalDuration - offset);
      const offline = new OfflineAudioContext(1, Math.ceil(segDur * targetSampleRate), targetSampleRate);
      const src = offline.createBufferSource();
      src.buffer = decoded;
      src.connect(offline.destination);
      src.start(0, offset, segDur);
      const rendered = await offline.startRendering();
      const wavBlob = encodePcmToWav(rendered.getChannelData(0), targetSampleRate);
      results.push({ wavBlob, offsetSec: offset, durationSec: segDur });
    }
    return results;
  } finally {
    await ctx.close();
  }
}

function encodePcmToWav(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}
