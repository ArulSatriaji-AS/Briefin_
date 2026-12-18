import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  formatApiError,
  handleDeleteRecording,
  handleGetRecordingById,
  handlePatchRecording,
} from '../../lib/apiHandlers.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const id = typeof req.query.id === 'string' ? req.query.id : '';
    if (!id) {
      return res.status(400).json({ ok: false, error: 'ID rekaman wajib diisi.' });
    }
    if (req.method === 'GET') {
      const data = await handleGetRecordingById(id);
      if (!data.localOnly && !data.recording) {
        return res.status(404).json({ ok: false, error: 'Rekaman tidak ditemukan.' });
      }
      return res.status(200).json(data);
    }
    if (req.method === 'PATCH') {
      const data = await handlePatchRecording(id, req.body);
      return res.status(200).json(data);
    }
    if (req.method === 'DELETE') {
      const data = await handleDeleteRecording(id);
      return res.status(200).json(data);
    }
    return res.status(405).json({ ok: false, error: 'Metode tidak diizinkan.' });
  } catch (err) {
    const { status, body } = formatApiError(err);
    return res.status(status).json(body);
  }
}
