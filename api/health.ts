import type { ServerResponse } from 'node:http';
import { getHealthStatus } from '../server/db';
import { sendJson, VercelNodeRequest } from '../server/vercelHttp';

export default async function handler(req: VercelNodeRequest, res: ServerResponse) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  const health = await getHealthStatus();
  return sendJson(res, 200, health);
}
