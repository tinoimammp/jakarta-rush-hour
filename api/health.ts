import type { ServerResponse } from 'node:http';
import { getHealthStatus } from '../server/db.js';
import { sendJson, VercelNodeRequest } from '../server/vercelHttp.js';

export default async function handler(req: VercelNodeRequest, res: ServerResponse) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  const health = await getHealthStatus();
  return sendJson(res, 200, health);
}
