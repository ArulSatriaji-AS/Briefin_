import { GoogleGenAI } from '@google/genai';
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

let cachedAi: GoogleGenAI | null = null;

export function getGeminiModel(): string {
  const envModel = process.env.GEMINI_MODEL?.trim();
  if (!envModel || DEPRECATED_MODELS.has(envModel) || !/^(models\/)?gemini-/i.test(envModel)) {
    return DEFAULT_MODEL;
  }
  return envModel;
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

function getAiClient(): GoogleGenAI {
  if (!isGeminiConfigured()) {
    throw new GeminiApiError(
      'GEMINI_API_KEY belum dikonfigurasi di server. Silakan atur melalui panel Secrets atau variabel lingkungan.',
      503,
      'MISSING_API_KEY'
    );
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

  constructor(message: string, status = 500, code = 'GEMINI_ERROR', retryAfterSec?: number) {
    super(message);
    this.name = 'GeminiApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
  }
}

export function mapGeminiError(err: unknown): GeminiApiError {
  if (err instanceof GeminiApiError) {
    return err;
  }
  const message = err instanceof Error ? err.message : String(err);
  const statusMatch = message.match(/\b(400|401|403|404|429|500|503)\b/);
  const numericStatus = statusMatch ? Number(statusMatch[1]) : 500;

  if (
    numericStatus === 429 ||
    message.includes('RESOURCE_EXHAUSTED') ||
    message.toLowerCase().includes('rate limit') ||
    message.toLowerCase().includes('quota')
  ) {
    return new GeminiApiError(
      'Kuota permintaan Gemini API sementara penuh (429 Rate Limit). Tunggu sekitar 15–30 detik lalu tekan tombol Coba Lagi.',
      429,
      'RATE_LIMIT',
      20
    );
  }

  if (
    numericStatus === 401 ||
    numericStatus === 403 ||
    message.includes('API_KEY_INVALID') ||
    message.includes('PERMISSION_DENIED')
  ) {
    return new GeminiApiError(
      'Kunci Gemini API tidak valid atau tidak memiliki izin untuk model yang dipilih. Periksa GEMINI_API_KEY di pengaturan Secrets server.',
      403,
      'INVALID_API_KEY'
    );
  }

  return new GeminiApiError(
    `Gagal memproses permintaan AI: ${message.slice(0, 220)}`,
    numericStatus >= 400 && numericStatus < 600 ? numericStatus : 500,
    'UPSTREAM_ERROR'
  );
}

function isAllowedRemoteAudioUrl(rawUrl: string): boolean {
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
    // Allow Vercel Blob public storage domains
    return (
      host.endsWith('.public.blob.vercel-storage.com') ||
      host.endsWith('.blob.vercel-storage.com')
    );
  } catch {
    return false;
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
  const ai = getAiClient();
  const model = getGeminiModel();
  const offsetSec = Number(params.offsetSec || 0);

  let audioBase64 = params.base64Audio?.trim() || '';
  if (!audioBase64 && params.audioUrl) {
    if (!isAllowedRemoteAudioUrl(params.audioUrl)) {
      throw new GeminiApiError('URL audio tidak diizinkan atau tidak valid.', 400, 'INVALID_AUDIO_URL');
    }
    const resp = await fetch(params.audioUrl);
    if (!resp.ok) {
      throw new GeminiApiError('Gagal mengunduh berkas audio dari penyimpanan cloud.', 502, 'AUDIO_FETCH_FAILED');
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    audioBase64 = buf.toString('base64');
  }

  if (!audioBase64) {
    throw new GeminiApiError('Data audio tidak ditemukan untuk ditranskripsi.', 400, 'EMPTY_AUDIO');
  }

  const normalizedMime = params.mimeType.split(';')[0].trim() || 'audio/webm';
  const glossaryBlock = formatGlossaryBlock(params.glossary || []);
  const speakerHintText =
    params.speakerHints && params.speakerHints.length > 0
      ? `Label pembicara yang diketahui atau ditandai pengguna: ${params.speakerHints.join(', ')}.`
      : 'Gunakan label Pembicara 1, Pembicara 2, dan seterusnya secara konsisten jika ada pergantian suara.';

  const instructionPrompt = `Anda adalah juru transkripsi rapat profesional berbahasa Indonesia yang sangat akurat untuk percakapan campur kode (Indonesia–Inggris).
Tugas Anda:
1. Transkripsikan seluruh ucapan pada audio ini secara utuh kata demi kata (jangan meringkas, jangan menghilangkan detail angka, tanggal, keputusan, atau istilah teknis).
2. Pertahankan istilah bahasa Inggris yang umum dipakai di rapat kerja Indonesia (misalnya: deadline, sprint, KPI, deployment, feedback, budget, invoice, milestone) secara natural.
3. Pecah hasil menjadi segmen kalimat/giliran bicara yang logis beserta perkiraan waktu mulai (start_sec) dan waktu selesai (end_sec) dalam satuan detik relatif terhadap awal klip audio ini${params.durationHintSec ? ` (durasi klip sekitar ${Math.round(params.durationHintSec)} detik)` : ''}.
4. ${speakerHintText}
5. Gunakan glosarium istilah berikut agar penulisan nama produk, perusahaan, orang, dan singkatan benar:
${glossaryBlock}
6. Jika audio hening atau tidak terdapat ucapan manusia yang jelas, kembalikan array kosong [] atau satu segmen "[Tidak ada ucapan terdengar]".`;

  try {
    const interaction = await ai.interactions.create({
      model,
      input: [
        {
          type: 'audio',
          mime_type: normalizedMime,
          data: audioBase64,
        },
        {
          type: 'text',
          text: instructionPrompt,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              start_sec: { type: 'number', description: 'Detik mulai segmen relatif dari 0' },
              end_sec: { type: 'number', description: 'Detik selesai segmen' },
              speaker_label: { type: 'string', description: 'Misal: Pembicara 1, Pembicara 2' },
              content: { type: 'string', description: 'Teks ucapan lengkap dalam Bahasa Indonesia / campuran Inggris' },
            },
            required: ['start_sec', 'end_sec', 'speaker_label', 'content'],
          },
        },
      },
      store: false,
    });

    const rawText = interaction.output_text?.trim() || '[]';
    const parsed = JSON.parse(rawText) as Array<Partial<TranscribeSegmentResult>>;
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed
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
      });
  } catch (err) {
    throw mapGeminiError(err);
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
  const ai = getAiClient();
  const model = getGeminiModel();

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
      const parsed = JSON.parse(raw) as {
        decisions?: string[];
        items?: Array<{ task: string; owner: string; due_date: string }>;
        summary_note?: string;
      };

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
    throw mapGeminiError(err);
  }
}
