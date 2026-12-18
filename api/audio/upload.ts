import type { VercelRequest, VercelResponse } from '@vercel/node';
import { formatApiError, handleFetchPrivateAudio, handleUploadAudio } from '../../lib/apiHandlers.js';

export const maxDuration = 30;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (req.method === 'GET') {
      const recordingId = typeof req.query.recordingId === 'string' ? req.query.recordingId : undefined;
      const url = typeof req.query.url === 'string' ? req.query.url : undefined;
      const { buffer, contentType } = await handleFetchPrivateAudio({ recordingId, url });
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader('Cache-Control', 'private, max-age=3600');
      return res.status(200).send(buffer);
    }

    if (req.method !== 'POST') {
      return res.status(405).json({
        ok: false,
        code: 'METHOD_NOT_ALLOWED',
        error: 'Metode tidak diizinkan.',
        detail: `Method ${req.method || 'UNKNOWN'} tidak didukung`,
      });
    }

    const rawBody =
      typeof req.body === 'string'
        ? (JSON.parse(req.body || '{}') as Record<string, unknown>)
        : ((req.body || {}) as Record<string, unknown>);

    const recordingId = typeof rawBody.recordingId === 'string' ? rawBody.recordingId : '';
    const filename = typeof rawBody.filename === 'string' ? rawBody.filename : `briefin-${recordingId}.webm`;
    const mimeType = typeof rawBody.mimeType === 'string' ? rawBody.mimeType : 'audio/webm';
    const base64 = typeof rawBody.base64 === 'string' ? rawBody.base64 : '';

    if (!recordingId || !base64) {
      return res.status(400).json({
        ok: false,
        code: 'BAD_REQUEST',
        error: 'Data audio unggahan tidak lengkap.',
        detail: 'recordingId dan base64 wajib diisi.',
      });
    }

    const buffer = Buffer.from(base64, 'base64');
    const data = await handleUploadAudio({ recordingId, filename, mimeType, buffer });
    return res.status(200).json(data);
  } catch (err) {
    const { status, body } = formatApiError(err);
    return res.status(status).json(body);
  }
}
