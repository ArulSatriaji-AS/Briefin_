import type { VercelRequest, VercelResponse } from '@vercel/node';
import { formatApiError, handleAnalyze } from '../../lib/apiHandlers.js';

export const maxDuration = 60;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (req.method !== 'POST') {
      return res.status(405).json({
        ok: false,
        code: 'METHOD_NOT_ALLOWED',
        error: 'Metode tidak diizinkan. Gunakan POST.',
        detail: `Method ${req.method || 'UNKNOWN'} tidak didukung`,
      });
    }

    const parsedBody =
      typeof req.body === 'string'
        ? (JSON.parse(req.body || '{}') as Record<string, unknown>)
        : ((req.body || {}) as Record<string, unknown>);

    const data = await handleAnalyze(parsedBody as Parameters<typeof handleAnalyze>[0]);
    return res.status(200).json(data);
  } catch (err) {
    const { status, body } = formatApiError(err);
    return res.status(status).json(body);
  }
}
