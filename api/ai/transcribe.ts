import type { VercelRequest, VercelResponse } from '@vercel/node';
import { formatApiError, handleTranscribe } from '../../lib/apiHandlers.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Metode tidak diizinkan.' });
  }
  try {
    const data = await handleTranscribe(req.body || {});
    return res.status(200).json(data);
  } catch (err) {
    const { status, body } = formatApiError(err);
    return res.status(status).json(body);
  }
}
