import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  formatApiError,
  handleAddGlossaryTerm,
  handleDeleteGlossaryTerm,
  handleListGlossary,
} from '../lib/apiHandlers.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (req.method === 'GET') {
      const data = await handleListGlossary();
      return res.status(200).json(data);
    }
    if (req.method === 'POST') {
      const data = await handleAddGlossaryTerm(req.body);
      return res.status(200).json(data);
    }
    if (req.method === 'DELETE') {
      const id = typeof req.query.id === 'string' ? req.query.id : req.body?.id;
      if (!id) {
        return res.status(400).json({ ok: false, error: 'ID istilah wajib diisi.' });
      }
      const data = await handleDeleteGlossaryTerm(id);
      return res.status(200).json(data);
    }
    return res.status(405).json({ ok: false, error: 'Metode tidak diizinkan.' });
  } catch (err) {
    const { status, body } = formatApiError(err);
    return res.status(status).json(body);
  }
}
