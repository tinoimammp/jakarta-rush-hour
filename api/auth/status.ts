import type { ServerResponse } from 'node:http';
import { handleAuthStatus } from '../../server/authHandlers';
import { sendJson, VercelNodeRequest } from '../../server/vercelHttp';

export default async function handler(req: VercelNodeRequest, res: ServerResponse) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  await handleAuthStatus(req, res);
}
