import type { VercelRequest, VercelResponse } from '@vercel/node';
import { formatApiError, handleListRecordings, handleUpsertRecording } from '../../lib/apiHandlers.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (req.method === 'GET') {
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const data = await handleListRecordings(q);
      return res.status(200).json(data);
    }
    if (req.method === 'POST') {
      const data = await handleUpsertRecording(req.body);
      return res.status(200).json(data);
    }
    return res.status(405).json({ ok: false, error: 'Metode tidak diizinkan.' });
  } catch (err) {
    const { status, body } = formatApiError(err);
    return res.status(status).json(body);
  }
}
