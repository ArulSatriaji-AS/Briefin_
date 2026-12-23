import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  formatFocusError,
  handleDeleteFocusTask,
  handleListFocusTasks,
  handleUpsertFocusTask,
} from '../../lib/focusHandlers.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (req.method === 'GET') {
      const data = await handleListFocusTasks();
      return res.status(200).json(data);
    }

    if (req.method === 'POST') {
      const body =
        typeof req.body === 'string'
          ? (JSON.parse(req.body || '{}') as Record<string, unknown>)
          : req.body && typeof req.body === 'object'
          ? (req.body as Record<string, unknown>)
          : {};
      const data = await handleUpsertFocusTask(body);
      return res.status(200).json(data);
    }

    if (req.method === 'DELETE') {
      const bodyObj =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : undefined;
      const id = typeof req.query.id === 'string' ? req.query.id : bodyObj?.id;
      const data = await handleDeleteFocusTask(id);
      return res.status(200).json(data);
    }

    return res.status(405).json({ ok: false, error: 'Metode tidak diizinkan.' });
  } catch (err) {
    const { status, body } = formatFocusError(err);
    return res.status(status).json(body);
  }
}
