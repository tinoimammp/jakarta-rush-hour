import type { ServerResponse } from 'node:http';
import { handleAuthLogout } from '../../server/authHandlers.js';
import { sendJson, VercelNodeRequest } from '../../server/vercelHttp.js';

export default async function handler(req: VercelNodeRequest, res: ServerResponse) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  await handleAuthLogout(req, res);
}
