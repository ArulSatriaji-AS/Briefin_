import type { VercelRequest, VercelResponse } from '@vercel/node';
import { formatApiError, handleTranscribe } from '../../lib/apiHandlers.js';

export const maxDuration = 60;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const reqStartMs = Date.now();
  try {
    if (req.method !== 'POST') {
      return res.status(405).json({
        ok: false,
        code: 'METHOD_NOT_ALLOWED',
        error: 'Metode tidak diizinkan. Gunakan POST.',
        detail: `Method ${req.method || 'UNKNOWN'} tidak didukung`,
      });
    }

    let body: Record<string, unknown> = {};
    if (typeof req.body === 'string') {
      try {
        body = JSON.parse(req.body || '{}') as Record<string, unknown>;
      } catch (parseErr) {
        return res.status(400).json({
          ok: false,
          code: 'INVALID_JSON',
          error: 'Format JSON pada body permintaan tidak valid.',
          detail: parseErr instanceof Error ? parseErr.message : String(parseErr),
        });
      }
    } else if (req.body && typeof req.body === 'object') {
      body = req.body as Record<string, unknown>;
    }

    const recordingId = typeof body.recordingId === 'string' ? body.recordingId : '-';
    const hasAudioUrl = Boolean(typeof body.audioUrl === 'string' && body.audioUrl.trim());
    const hasBase64 = Boolean(typeof body.base64Audio === 'string' && body.base64Audio.length > 0);
    const isChunked = Boolean(body.isChunked);
    const chunkLabel =
      isChunked && typeof body.chunkIndex === 'number' && typeof body.totalChunks === 'number'
        ? `${body.chunkIndex + 1}/${body.totalChunks}`
        : 'single';

    console.log(
      `[transcribe] Request masuk | recordingId=${recordingId} | hasAudioUrl=${hasAudioUrl} | hasBase64=${hasBase64} | mode=${chunkLabel} | offsetSec=${Number(body.offsetSec || 0)} | durationHintSec=${Number(body.durationHintSec || 0)}`
    );

    const data = await handleTranscribe(body as Parameters<typeof handleTranscribe>[0]);
    console.log(
      `[transcribe] Selesai sukses (${Date.now() - reqStartMs} ms) | recordingId=${recordingId} | segments=${data.segments.length}`
    );
    return res.status(200).json(data);
  } catch (err) {
    try {
      const { status, body } = formatApiError(err);
      console.error(
        `[transcribe] Selesai error HTTP ${status} (${Date.now() - reqStartMs} ms) | code=${String(body.code || 'ERROR')} | error=${String(body.error || '')}`
      );
      return res.status(status).json(body);
    } catch (fatalErr) {
      console.error(`[transcribe] Fatal error (${Date.now() - reqStartMs} ms):`, fatalErr);
      return res.status(500).json({
        ok: false,
        code: 'FATAL_ERROR',
        error: 'Terjadi kegagalan internal pada layanan transkripsi.',
        detail: fatalErr instanceof Error ? fatalErr.message : String(fatalErr),
      });
    }
  }
}
