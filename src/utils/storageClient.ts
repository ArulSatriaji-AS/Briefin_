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

export async function fetchHealthStatus(): Promise<HealthStatus> {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) throw new Error('Health check gagal');
    return (await res.json()) as HealthStatus;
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
    const data = (await res.json()) as { localOnly?: boolean; recordings?: RecordingRecord[] };
    if (data.localOnly || !Array.isArray(data.recordings)) {
      return local;
    }

    // Merge remote metadata with any local-only records or richer local fields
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
    const data = (await res.json()) as { localOnly?: boolean; recording?: RecordingRecord | null };
    if (data.localOnly || !data.recording) {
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

  // Batas aman serverless body upload (~3.8 MB base64-encoded ~ 2.7MB raw).
  // Rekaman sangat besar tetap tersimpan lokal atau diunggah jika dalam batas.
  if (blob.size > 3.2 * 1024 * 1024) {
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
    const data = (await res.json()) as { localOnly?: boolean; audioUrl?: string | null };
    return data.audioUrl || null;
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
    return recording.audio_url;
  }
  return null;
}

export async function loadGlossaryTerms(): Promise<GlossaryTerm[]> {
  const local = await listLocalGlossary();
  try {
    const res = await fetch('/api/glossary');
    if (!res.ok) return local;
    const data = (await res.json()) as { localOnly?: boolean; terms?: GlossaryTerm[] };
    if (data.localOnly || !Array.isArray(data.terms)) {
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

/**
 * Mengirim audio untuk ditranskripsi ke /api/ai/transcribe.
 * Mendukung pemotongan otomatis (chunking) via AudioContext -> WAV 16kHz mono terkompresi
 * untuk audio berdurasi panjang atau melebihi batas body serverless Vercel.
 */
export async function transcribeBlobWithChunking(params: {
  recordingId: string;
  blob: Blob;
  audioUrl?: string | null;
  durationSec: number;
  glossary: GlossaryTerm[];
  speakerHints?: string[];
  onProgress?: (label: string) => void;
}): Promise<TranscriptSegment[]> {
  const MAX_DIRECT_BYTES = 2.6 * 1024 * 1024; // ~3.5MB base64

  // Jalur 1: Jika sudah ada audio_url cloud (Vercel Blob) atau ukuran blob <= 2.6MB
  if (params.blob.size <= MAX_DIRECT_BYTES) {
    params.onProgress?.('Mentranskripsi rekaman dengan AI...');
    const base64Audio = await blobToBase64(params.blob);
    const res = await fetch('/api/ai/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        base64Audio,
        mimeType: params.blob.type || 'audio/webm',
        durationHintSec: params.durationSec,
        glossary: params.glossary,
        speakerHints: params.speakerHints,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new ApiClientError(data.error || 'Transkripsi gagal.', res.status, data.code, data.retryAfterSec);
    }
    return mapSegments(params.recordingId, data.segments || [], 0);
  }

  // Jalur 2: Chunking otomatis menjadi potongan 90 detik 16kHz Mono WAV ringan
  params.onProgress?.('Memecah audio panjang menjadi beberapa segmen...');
  const chunks = await sliceAudioBlobToWavChunks(params.blob, 90);
  const allSegments: TranscriptSegment[] = [];
  let seqCursor = 0;

  for (let i = 0; i < chunks.length; i++) {
    params.onProgress?.(`Mentranskripsi bagian ${i + 1} dari ${chunks.length}...`);
    const chunk = chunks[i];
    const base64Audio = await blobToBase64(chunk.wavBlob);
    const res = await fetch('/api/ai/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        base64Audio,
        mimeType: 'audio/wav',
        offsetSec: chunk.offsetSec,
        durationHintSec: chunk.durationSec,
        glossary: params.glossary,
        speakerHints: params.speakerHints,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new ApiClientError(data.error || 'Transkripsi potongan gagal.', res.status, data.code, data.retryAfterSec);
    }
    const mapped = mapSegments(params.recordingId, data.segments || [], seqCursor);
    seqCursor += mapped.length;
    allSegments.push(...mapped);
  }

  return allSegments;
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
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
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

export class ApiClientError extends Error {
  status: number;
  code?: string;
  retryAfterSec?: number;

  constructor(message: string, status = 500, code?: string, retryAfterSec?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
  }
}
