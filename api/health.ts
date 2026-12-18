import type { VercelRequest, VercelResponse } from '@vercel/node';
import { formatApiError, handleHealth } from '../lib/apiHandlers.js';

export default async function handler(_req: VercelRequest, res: VercelResponse) {
  try {
    const data = await handleHealth();
    return res.status(200).json(data);
  } catch (err) {
    const { status, body } = formatApiError(err);
    return res.status(status).json(body);
  }
}
