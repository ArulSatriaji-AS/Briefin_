import type { VercelRequest, VercelResponse } from '@vercel/node';
import { formatApiError, handleUploadAudio } from '../../lib/apiHandlers.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Metode tidak diizinkan.' });
  }
  try {
    const { recordingId, filename, mimeType, base64 } = req.body || {};
    if (!recordingId || !base64) {
      return res.status(400).json({ ok: false, error: 'Data audio unggahan tidak lengkap.' });
    }
    const buffer = Buffer.from(base64, 'base64');
    const data = await handleUploadAudio({ recordingId, filename, mimeType, buffer });
    return res.status(200).json(data);
  } catch (err) {
    const { status, body } = formatApiError(err);
    return res.status(status).json(body);
  }
}
