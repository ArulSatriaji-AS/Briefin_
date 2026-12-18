import { GoogleGenAI } from '@google/genai';
import { get as getVercelBlob } from '@vercel/blob';
import type { GlossaryTerm, TranscriptSegment } from '../src/types/briefin.js';

const DEFAULT_MODEL = 'gemini-4-hydrogen';
const DEPRECATED_MODELS = new Set([
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
]);

const BLOB_FETCH_TIMEOUT_MS = 15_000;
const GEMINI_REQUEST_TIMEOUT_MS = 48_000;

let cachedAi: GoogleGenAI | null = null;
let cachedBetaAi: GoogleGenAI | null = null;

function formatBytesLabel(bytes: number): string {
  const kb = Math.round(bytes / 1024);
  if (kb >= 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB (${kb} KB)`;
  }
  return `${kb} KB (${bytes} B)`;
}

export function getGeminiModel(): string {
  const envModel = process.env.GEMINI_MODEL?.trim();
  if (!envModel) {
    return DEFAULT_MODEL;
  }
  // Abaikan nilai token/kredensial tak sengaja di environment preview
  if (/^AQ\./i.test(envModel)) {
    return DEFAULT_MODEL;
  }
  if (DEPRECATED_MODELS.has(envModel)) {
    throw new GeminiApiError(
      `Model GEMINI_MODEL="${envModel}" sudah dihentikan. Gunakan model aktif seperti "${DEFAULT_MODEL}".`,
      400,
      'DEPRECATED_MODEL',
      undefined,
      `GEMINI_MODEL=${envModel}`
    );
  }
  if (!/^(models\/)?gemini-/i.test(envModel)) {
    throw new GeminiApiError(
      `Konfigurasi GEMINI_MODEL="${envModel}" tidak valid. Nama model harus diawali "gemini-" (misal: "${DEFAULT_MODEL}").`,
      400,
      'INVALID_MODEL',
      undefined,
      `GEMINI_MODEL=${envModel}`
    );
  }
  return envModel.replace(/^models\//i, '');
}

export function getSafeGeminiModelLabel(): string {
  try {
    return getGeminiModel();
  } catch {
    return process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  }
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

function getAiClient(useBeta = false): GoogleGenAI {
  if (!isGeminiConfigured()) {
    throw new GeminiApiError(
      'GEMINI_API_KEY belum dikonfigurasi di server. Tambahkan GEMINI_API_KEY di Environment Variables Vercel / panel Secrets.',
      503,
      'MISSING_API_KEY',
      undefined,
      'process.env.GEMINI_API_KEY kosong atau tidak ditemukan'
    );
  }
  if (useBeta) {
    if (!cachedBetaAi) {
      cachedBetaAi = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY!.trim(),
        apiVersion: 'v1beta',
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
    }
    return cachedBetaAi;
  }
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY!.trim(),
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAi;
}

export class GeminiApiError extends Error {
  status: number;
  code: string;
  retryAfterSec?: number;
  detail?: string;

  constructor(
    message: string,
    status = 500,
    code = 'GEMINI_ERROR',
    retryAfterSec?: number,
    detail?: string
  ) {
    super(message);
    this.name = 'GeminiApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
    this.detail = detail;
  }
}

function extractNumericHttpStatus(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const record = err as Record<string, unknown>;
  for (const key of ['status', 'statusCode', 'httpStatus']) {
    const val = record[key];
    if (typeof val === 'number' && val >= 400 && val < 600) {
      return val;
    }
  }
  if (record.error && typeof record.error === 'object') {
    const inner = record.error as Record<string, unknown>;
    if (typeof inner.code === 'number' && inner.code >= 400 && inner.code < 600) {
      return inner.code;
    }
  }
  const message = err instanceof Error ? err.message : String(err);
  const match = message.match(/\b(400|401|403|404|408|413|429|500|502|503|504)\b/);
  return match ? Number(match[1]) : null;
}

export function mapGeminiError(err: unknown, modelName?: string): GeminiApiError {
  if (err instanceof GeminiApiError) {
    return err;
  }
  const rawMessage = err instanceof Error ? err.message : String(err);
  const numericStatus = extractNumericHttpStatus(err) ?? 500;
  const detail = rawMessage.slice(0, 350);
  const modelInfo = modelName ? ` (model: ${modelName})` : '';

  if (numericStatus === 504 || /timeout|timed out|abort/i.test(rawMessage)) {
    return new GeminiApiError(
      'Waktu proses server habis (504). Coba proses ulang dengan mode potongan audio.',
      504,
      'TIMEOUT',
      undefined,
      detail
    );
  }

  if (
    numericStatus === 429 ||
    rawMessage.includes('RESOURCE_EXHAUSTED') ||
    rawMessage.toLowerCase().includes('rate limit') ||
    rawMessage.toLowerCase().includes('quota')
  ) {
    return new GeminiApiError(
      `Kuota Gemini API penuh (HTTP 429)${modelInfo}. Tunggu 15–30 detik lalu coba lagi.`,
      429,
      'RATE_LIMIT',
      20,
      detail
    );
  }

  if (
    numericStatus === 401 ||
    rawMessage.includes('UNAUTHENTICATED') ||
    rawMessage.includes('API_KEY_INVALID')
  ) {
    return new GeminiApiError(
      `Autentikasi Gemini API gagal (HTTP ${numericStatus === 401 ? 401 : 400}). Periksa nilai GEMINI_API_KEY di Environment Variables server.`,
      numericStatus === 401 ? 401 : 400,
      'INVALID_API_KEY',
      undefined,
      detail
    );
  }

  if (numericStatus === 403 || rawMessage.includes('PERMISSION_DENIED')) {
    return new GeminiApiError(
      `Akses Gemini API ditolak (HTTP 403)${modelInfo}. Pastikan GEMINI_API_KEY valid dan memiliki izin untuk model ini.`,
      403,
      'PERMISSION_DENIED',
      undefined,
      detail
    );
  }

  if (numericStatus === 404 || rawMessage.includes('NOT_FOUND')) {
    return new GeminiApiError(
      `Model atau resource Gemini tidak ditemukan (HTTP 404)${modelInfo}. Periksa GEMINI_MODEL di pengaturan server.`,
      404,
      'MODEL_NOT_FOUND',
      undefined,
      detail
    );
  }

  if (numericStatus === 400 || rawMessage.includes('INVALID_ARGUMENT')) {
    return new GeminiApiError(
      `Permintaan ke Gemini ditolak (HTTP 400)${modelInfo}: ${detail.slice(0, 180)}`,
      400,
      'INVALID_ARGUMENT',
      undefined,
      detail
    );
  }

  return new GeminiApiError(
    `Gagal memproses permintaan Gemini AI (HTTP ${numericStatus})${modelInfo}: ${detail.slice(0, 200)}`,
    numericStatus >= 400 && numericStatus < 600 ? numericStatus : 500,
    'UPSTREAM_ERROR',
    undefined,
    detail
  );
}

export function isAllowedRemoteAudioUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host === '169.254.169.254'
    ) {
      return false;
    }
    return (
      host.endsWith('.public.blob.vercel-storage.com') ||
      host.endsWith('.private.blob.vercel-storage.com') ||
      host.endsWith('.blob.vercel-storage.com')
    );
  } catch {
    return false;
  }
}

export async function fetchAudioFromVercelBlob(
  audioUrl: string
): Promise<{ buffer: Buffer; mimeType?: string }> {
  if (!isAllowedRemoteAudioUrl(audioUrl)) {
    throw new GeminiApiError(
      'URL audio cloud tidak valid atau bukan domain Vercel Blob yang diizinkan.',
      400,
      'INVALID_AUDIO_URL',
      undefined,
      audioUrl.slice(0, 160)
    );
  }

  const startMs = Date.now();
  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  const errors: string[] = [];

  console.log(`[transcribe][blob] Mulai mengambil audio dari Vercel Blob | hasToken=${Boolean(token)} | url=${audioUrl.slice(0, 90)}`);

  // 1. Akses resmi via @vercel/blob SDK (prioritaskan private store) dengan timeout agar tidak menggantung
  if (token) {
    const preferredOrder: Array<'private' | 'public'> = audioUrl.includes('.public.blob.')
      ? ['public', 'private']
      : ['private', 'public'];

    for (const access of preferredOrder) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), BLOB_FETCH_TIMEOUT_MS);
      try {
        const result = await getVercelBlob(audioUrl, {
          access,
          token,
          abortSignal: controller.signal,
        });
        if (result && result.stream) {
          const ab = await new Response(result.stream).arrayBuffer();
          const buffer = Buffer.from(ab);
          const contentType = result.blob?.contentType || 'audio/webm';
          console.log(
            `[transcribe][blob] Selesai mengambil audio (${Date.now() - startMs} ms) | method=@vercel/blob(${access}) | size=${formatBytesLabel(buffer.length)} | contentType=${contentType}`
          );
          return { buffer, mimeType: contentType };
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`blob.get(${access}): ${msg}`);
      } finally {
        clearTimeout(timer);
      }
    }
  }

  // 2. Fallback fetch dengan Authorization: Bearer BLOB_READ_WRITE_TOKEN + AbortController timeout
  const fetchController = new AbortController();
  const fetchTimer = setTimeout(() => fetchController.abort(), BLOB_FETCH_TIMEOUT_MS);
  try {
    const resp = await fetch(audioUrl, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      signal: fetchController.signal,
    });
    if (resp.ok) {
      const ab = await resp.arrayBuffer();
      const buffer = Buffer.from(ab);
      const ct = resp.headers.get('content-type') || 'audio/webm';
      console.log(
        `[transcribe][blob] Selesai mengambil audio (${Date.now() - startMs} ms) | method=fetch(Bearer) | size=${formatBytesLabel(buffer.length)} | contentType=${ct}`
      );
      return { buffer, mimeType: ct };
    }
    const errText = await resp.text().catch(() => '');
    errors.push(`fetch(${resp.status}): ${errText.slice(0, 160)}`);
    console.error(`[transcribe][blob] Gagal mengambil audio (${Date.now() - startMs} ms) | status=${resp.status} | detail=${errors.join(' | ')}`);
    throw new GeminiApiError(
      `Gagal mengambil audio dari Vercel Blob (HTTP ${resp.status}). Pastikan BLOB_READ_WRITE_TOKEN sesuai dengan store Private Blob.`,
      resp.status === 401 || resp.status === 403 || resp.status === 404 ? resp.status : 502,
      'AUDIO_FETCH_FAILED',
      undefined,
      errors.join(' | ').slice(0, 350)
    );
  } catch (err) {
    if (err instanceof GeminiApiError) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    const isTimeout = /abort/i.test(msg);
    console.error(`[transcribe][blob] Error mengambil audio (${Date.now() - startMs} ms) | ${msg}`);
    throw new GeminiApiError(
      isTimeout
        ? 'Pengambilan audio dari Vercel Blob melebihi batas waktu (15 detik).'
        : 'Gagal mengunduh berkas audio dari Vercel Blob.',
      isTimeout ? 504 : 502,
      isTimeout ? 'BLOB_TIMEOUT' : 'AUDIO_FETCH_FAILED',
      undefined,
      [...errors, msg].join(' | ').slice(0, 350)
    );
  } finally {
    clearTimeout(fetchTimer);
  }
}

function formatGlossaryBlock(glossary: GlossaryTerm[]): string {
  if (!glossary || glossary.length === 0) return 'Tidak ada glosarium tambahan.';
  return glossary
    .slice(0, 60)
    .map((g) => `- ${g.term}${g.note ? ` (${g.note})` : ''}`)
    .join('\n');
}

function formatTranscriptForPrompt(segments: TranscriptSegment[]): string {
  return segments
    .map((seg) => {
      const m = Math.floor(seg.start_sec / 60)
        .toString()
        .padStart(2, '0');
      const s = Math.floor(seg.start_sec % 60)
        .toString()
        .padStart(2, '0');
      return `[${m}:${s}] ${seg.speaker_label}: ${seg.content}`;
    })
    .join('\n');
}

function parseJsonLoose<T>(rawText: string): T {
  const trimmed = rawText.trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced && fenced[1]) {
      return JSON.parse(fenced[1].trim()) as T;
    }
    const firstBracket = trimmed.indexOf('[');
    const lastBracket = trimmed.lastIndexOf(']');
    if (firstBracket >= 0 && lastBracket > firstBracket) {
      return JSON.parse(trimmed.slice(firstBracket, lastBracket + 1)) as T;
    }
    throw new Error(`Output AI bukan JSON valid: ${trimmed.slice(0, 180)}`);
  }
}

function getFastTranscriptionThinkingLevel(model: string): 'minimal' | 'low' | undefined {
  if (/gemini-3\.5-flash-lite/i.test(model)) {
    return 'minimal';
  }
  if (/^gemini-(3|4)/i.test(model) && model !== 'gemini-3.5-transcribe') {
    return 'low';
  }
  return undefined;
}

function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => {
        reject(new GeminiApiError(timeoutMessage, 504, 'TIMEOUT', undefined, `Timeout internal setelah ${ms} ms`));
      }, ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

export interface TranscribeSegmentResult {
  start_sec: number;
  end_sec: number;
  speaker_label: string;
  content: string;
}

export async function transcribeAudioWithGemini(params: {
  base64Audio?: string;
  audioUrl?: string;
  mimeType: string;
  offsetSec?: number;
  durationHintSec?: number;
  glossary?: GlossaryTerm[];
  speakerHints?: string[];
}): Promise<TranscribeSegmentResult[]> {
  const model = getGeminiModel();
  const useBeta = model === 'gemini-3.5-transcribe';
  const ai = getAiClient(useBeta);
  const offsetSec = Number(params.offsetSec || 0);
  const durationHintSec = Number(params.durationHintSec || 0);

  let audioBuffer: Buffer | null = null;
  let normalizedMime = (params.mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';

  if (params.audioUrl && !params.base64Audio) {
    const fetched = await fetchAudioFromVercelBlob(params.audioUrl);
    audioBuffer = fetched.buffer;
    if (fetched.mimeType && fetched.mimeType.startsWith('audio/')) {
      normalizedMime = fetched.mimeType.split(';')[0].trim();
    }
  } else if (params.base64Audio?.trim()) {
    audioBuffer = Buffer.from(params.base64Audio.trim(), 'base64');
    console.log(
      `[transcribe][input] Menerima potongan audio inline | size=${formatBytesLabel(audioBuffer.length)} | mime=${normalizedMime} | offsetSec=${offsetSec}`
    );
  }

  if (!audioBuffer || audioBuffer.length === 0) {
    throw new GeminiApiError(
      'Data audio tidak ditemukan untuk ditranskripsi.',
      400,
      'EMPTY_AUDIO',
      undefined,
      'audioUrl dan base64Audio kosong atau ukuran file 0 byte'
    );
  }

  const glossaryBlock = formatGlossaryBlock(params.glossary || []);
  const speakerHintText =
    params.speakerHints && params.speakerHints.length > 0
      ? `Label pembicara yang diketahui atau ditandai pengguna: ${params.speakerHints.join(', ')}.`
      : 'Gunakan label Pembicara 1, Pembicara 2, dan seterusnya secara konsisten jika ada pergantian suara.';

  const instructionPrompt = `Transkripsikan audio rapat bahasa Indonesia–Inggris ini kata demi kata secara akurat (pertahankan angka, tanggal, keputusan, istilah teknis seperti deadline, sprint, KPI).
Pecah menjadi segmen bicara berurutan dengan start_sec dan end_sec relatif terhadap awal klip ini${durationHintSec > 0 ? ` (~${Math.round(durationHintSec)} detik)` : ''}.
${speakerHintText}
Glosarium: ${glossaryBlock}
Jika hening, kembalikan [].`;

  const thinkingLevel = getFastTranscriptionThinkingLevel(model);
  // Kirim langsung inline data jika ukuran <= 8 MB agar tidak lambat polling Files API
  const shouldUseFilesApi = audioBuffer.length > 8 * 1024 * 1024;

  let uploadedFileName: string | null = null;
  let uploadedFileUri: string | null = null;
  const geminiStartMs = Date.now();

  try {
    console.log(
      `[transcribe][gemini] Mulai panggil Gemini API | model=${model} | thinking=${thinkingLevel || 'none'} | transport=${shouldUseFilesApi ? 'files-api' : 'inline'} | audioSize=${formatBytesLabel(audioBuffer.length)} | mime=${normalizedMime}`
    );

    if (shouldUseFilesApi) {
      const blobForUpload = new Blob([new Uint8Array(audioBuffer)], { type: normalizedMime });
      let uploaded = await ai.files.upload({
        file: blobForUpload,
        config: { mimeType: normalizedMime },
      });
      uploadedFileName = uploaded.name || null;

      let attempts = 0;
      while (uploaded.name && uploaded.state === 'PROCESSING' && attempts < 10) {
        await new Promise((r) => setTimeout(r, 500));
        uploaded = await ai.files.get({ name: uploaded.name });
        attempts += 1;
      }
      if (uploaded.state === 'FAILED') {
        throw new Error('Gemini Files API gagal memproses berkas audio.');
      }
      uploadedFileUri = uploaded.uri || null;
    }

    const runInteraction = async (audioBlock: { type: 'audio'; mime_type: string; uri?: string; data?: string }) => {
      const responseFormat = useBeta
        ? undefined
        : {
            type: 'text' as const,
            mime_type: 'application/json' as const,
            schema: {
              type: 'array' as const,
              items: {
                type: 'object' as const,
                properties: {
                  start_sec: { type: 'number' as const },
                  end_sec: { type: 'number' as const },
                  speaker_label: { type: 'string' as const },
                  content: { type: 'string' as const },
                },
                required: ['start_sec', 'end_sec', 'speaker_label', 'content'],
              },
            },
          };

      const promptText = useBeta
        ? `${instructionPrompt}\n\nKembalikan HASIL MURNI dalam format JSON array of objects [{"start_sec":number,"end_sec":number,"speaker_label":string,"content":string}] tanpa teks tambahan.`
        : instructionPrompt;

      return withTimeout(
        ai.interactions.create({
          model,
          input: [
            audioBlock,
            {
              type: 'text',
              text: promptText,
            },
          ],
          ...(responseFormat ? { response_format: responseFormat } : {}),
          ...(thinkingLevel ? { generation_config: { thinking_level: thinkingLevel } } : {}),
          store: false,
        }),
        GEMINI_REQUEST_TIMEOUT_MS,
        'Waktu proses server habis (504). Coba proses ulang dengan mode potongan audio.'
      );
    };

    let interaction;
    if (uploadedFileUri) {
      interaction = await runInteraction({
        type: 'audio',
        mime_type: normalizedMime,
        uri: uploadedFileUri,
      });
    } else {
      const inlineBase64 = audioBuffer.toString('base64');
      audioBuffer = null;
      interaction = await runInteraction({
        type: 'audio',
        mime_type: normalizedMime,
        data: inlineBase64,
      });
    }

    const rawText = interaction.output_text?.trim() || '[]';
    const parsed = parseJsonLoose<Array<Partial<TranscribeSegmentResult>>>(rawText);
    const results = Array.isArray(parsed)
      ? parsed
          .filter((item) => typeof item.content === 'string' && item.content.trim().length > 0)
          .map((item, idx) => {
            const start = Math.max(0, Number(item.start_sec ?? idx * 5)) + offsetSec;
            const end = Math.max(start + 1, Number(item.end_sec ?? (idx + 1) * 5) + offsetSec);
            return {
              start_sec: Number(start.toFixed(2)),
              end_sec: Number(end.toFixed(2)),
              speaker_label: (item.speaker_label || 'Pembicara 1').trim(),
              content: item.content!.trim(),
            };
          })
      : [];

    console.log(
      `[transcribe][gemini] Respons Gemini diterima (${Date.now() - geminiStartMs} ms) | model=${model} | segmen=${results.length}`
    );

    return results;
  } catch (err) {
    console.error(`[transcribe][gemini] Gagal setelah ${Date.now() - geminiStartMs} ms | model=${model}:`, err);
    throw mapGeminiError(err, model);
  } finally {
    audioBuffer = null;
    if (uploadedFileName) {
      ai.files.delete({ name: uploadedFileName }).catch(() => {});
    }
  }
}

export type AnalyzeMode =
  | 'summary'
  | 'simple_explain'
  | 'action_items'
  | 'qa'
  | 'explain_selection'
  | 'custom';

const TEMPLATE_GUIDES: Record<string, string> = {
  rapat_kantor:
    'Fokuskan pada agenda rapat kantor, pembaruan progres tiap divisi, hambatan operasional, dan tindak lanjut lintas tim.',
  zoom_klien:
    'Soroti kebutuhan klien, ekspektasi ruang lingkup, kesepakatan harga/timeline, poin revisi, dan komitmen tindak lanjut ke klien.',
  daily_standup:
    'Susun dalam format ringkas: (1) Yang sudah dikerjakan, (2) Rencana hari ini, (3) Kendala/Blocker per anggota tim.',
  catatan_kuliah:
    'Susun menjadi catatan belajar terstruktur: konsep utama, definisi penting, contoh kasus, dan rangkuman poin ujian.',
};

export async function analyzeTranscriptWithGemini(params: {
  mode: AnalyzeMode;
  title: string;
  segments: TranscriptSegment[];
  glossary?: GlossaryTerm[];
  question?: string;
  selectedText?: string;
  template?: string;
  customPrompt?: string;
  chatHistory?: Array<{ role: 'user' | 'assistant'; text: string }>;
}): Promise<{
  markdown: string;
  actionItems?: Array<{ task: string; owner: string; due_date: string }>;
  decisions?: string[];
}> {
  const model = getGeminiModel();
  const ai = getAiClient(false);

  if (!params.segments || params.segments.length === 0) {
    throw new GeminiApiError('Transkrip masih kosong sehingga belum dapat dianalisis.', 400, 'EMPTY_TRANSCRIPT');
  }

  const transcriptText = formatTranscriptForPrompt(params.segments);
  const glossaryBlock = formatGlossaryBlock(params.glossary || []);
  const systemInstruction = `Anda adalah Briefin AI, asisten notulen dan penjelas isi rapat profesional.
WAJIB menjawab seluruh output dalam Bahasa Indonesia yang jernih, natural, ramah dibaca, dan terstruktur Markdown rapi.
Gunakan referensi timestamp persis seperti format [MM:SS] dari transkrip bila merujuk momen tertentu agar pengguna dapat mengklik dan melompat ke rekaman audio.
Patuhi ejaan istilah pada Glosarium berikut:
${glossaryBlock}`;

  try {
    if (params.mode === 'action_items') {
      const interaction = await ai.interactions.create({
        model,
        system_instruction: systemInstruction,
        input: `Judul Rapat: ${params.title}

Transkrip Lengkap:
${transcriptText}

Ekstrak seluruh keputusan final rapat dan daftar tugas (action items) yang muncul. Pastikan setiap tugas memiliki nama penanggung jawab (owner, tulis "Belum ditentukan" jika tidak disebut) dan tenggat waktu (due_date, tulis "Belum ditentukan" jika tidak disebut). Sertakan ringkasan keputusan dengan referensi timestamp [MM:SS].`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              decisions: {
                type: 'array',
                items: { type: 'string' },
                description: 'Daftar keputusan final yang disepakati beserta timestamp [MM:SS]',
              },
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    task: { type: 'string' },
                    owner: { type: 'string' },
                    due_date: { type: 'string' },
                  },
                  required: ['task', 'owner', 'due_date'],
                },
              },
              summary_note: { type: 'string' },
            },
            required: ['decisions', 'items', 'summary_note'],
          },
        },
        store: false,
      });

      const raw = interaction.output_text?.trim() || '{}';
      const parsed = parseJsonLoose<{
        decisions?: string[];
        items?: Array<{ task: string; owner: string; due_date: string }>;
        summary_note?: string;
      }>(raw);

      const decisions = Array.isArray(parsed.decisions) ? parsed.decisions : [];
      const items = Array.isArray(parsed.items) ? parsed.items : [];
      const decisionsMd =
        decisions.length > 0
          ? decisions.map((d) => `- ${d}`).join('\n')
          : '- Belum ada keputusan final yang tercatat secara eksplisit.';
      const itemsMd =
        items.length > 0
          ? items
              .map(
                (it) =>
                  `- **${it.task}** — PIC: ${it.owner || 'Belum ditentukan'} | Tenggat: ${it.due_date || 'Belum ditentukan'}`
              )
              .join('\n')
          : '- Belum ada tugas tindak lanjut spesifik yang ditemukan.';

      const markdown = `### Keputusan Final\n${decisionsMd}\n\n### Daftar Tugas (Action Items)\n${itemsMd}${
        parsed.summary_note ? `\n\n### Catatan Koordinasi\n${parsed.summary_note}` : ''
      }`;

      return { markdown, decisions, actionItems: items };
    }

    let userPrompt = '';

    if (params.mode === 'summary') {
      userPrompt = `Judul Rapat: ${params.title}

Transkrip Lengkap:
${transcriptText}

Buat **Ringkasan Eksekutif Poin Penting** dengan struktur:
1. **Inti Pembahasan (2–3 kalimat)**
2. **Poin-Poin Utama** (bullet points ringkas dan padat, wajib sertakan timestamp [MM:SS] pada tiap poin)
3. **Kesepakatan / Sorotan Angka & Jadwal Penting** (bila ada, sertakan [MM:SS])
4. **Topik yang Perlu Ditindaklanjuti**`;
    } else if (params.mode === 'simple_explain') {
      userPrompt = `Judul Rapat: ${params.title}

Transkrip Lengkap:
${transcriptText}

Jelaskan isi rapat ini dengan **bahasa yang sangat mudah dipahami, santai namun tetap informatif**.
- Terjemahkan istilah teknis, singkatan, atau obrolan campur bahasa Inggris yang rumit menjadi penjelasan gamblang.
- Susun secara runtut dari awal hingga akhir cerita rapat ("Jadi intinya tim membahas...").
- Sertakan **analogi sehari-hari** bila ada konsep teknis/bisnis yang kompleks, serta cantumkan timestamp [MM:SS] agar pembaca mudah mengecek bagian aslinya.`;
    } else if (params.mode === 'explain_selection') {
      userPrompt = `Judul Rapat: ${params.title}

Konteks Transkrip Lengkap:
${transcriptText}

Pengguna menyorot kutipan berikut dan meminta penjelasan:
"${params.selectedText || ''}"

Jelaskan maksud kutipan tersebut dalam konteks keseluruhan rapat dengan Bahasa Indonesia yang jernih, uraikan implikasi praktisnya, dan sebutkan istilah terkait jika ada.`;
    } else if (params.mode === 'qa') {
      const historyBlock =
        params.chatHistory && params.chatHistory.length > 0
          ? `\nRiwayat Percakapan Sebelumnya:\n${params.chatHistory
              .slice(-6)
              .map((h) => `${h.role === 'user' ? 'Pengguna' : 'Briefin AI'}: ${h.text}`)
              .join('\n')}\n`
          : '';
      userPrompt = `Judul Rapat: ${params.title}

Transkrip Lengkap:
${transcriptText}
${historyBlock}
Pertanyaan Pengguna:
"${params.question || ''}"

Jawab pertanyaan pengguna secara akurat **hanya berdasarkan isi transkrip rapat di atas**. Sertakan kutipan/timestamp [MM:SS] yang mendukung jawaban. Jika informasi memang tidak dibahas di rapat, sampaikan dengan jujur bahwa hal tersebut belum disebut dalam rekaman.`;
    } else {
      const templateGuide = params.template && TEMPLATE_GUIDES[params.template] ? TEMPLATE_GUIDES[params.template] : '';
      userPrompt = `Judul Rapat: ${params.title}

Transkrip Lengkap:
${transcriptText}

${templateGuide ? `Panduan Template: ${templateGuide}\n` : ''}Instruksi Tambahan Pengguna:
${params.customPrompt || 'Susun catatan rapat yang rapi dan siap dibagikan ke tim beserta timestamp [MM:SS].'}`;
    }

    const interaction = await ai.interactions.create({
      model,
      system_instruction: systemInstruction,
      input: userPrompt,
      store: false,
    });

    return {
      markdown: interaction.output_text?.trim() || 'Tidak ada hasil yang dihasilkan oleh AI.',
    };
  } catch (err) {
    throw mapGeminiError(err, model);
  }
}
