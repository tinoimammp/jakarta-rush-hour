import type { ServerResponse } from 'node:http';
import { getLeaderboardEntries, submitLeaderboardEntry } from '../server/db.js';
import { readJsonBody, sendJson, VercelNodeRequest } from '../server/vercelHttp.js';

export default async function handler(req: VercelNodeRequest, res: ServerResponse) {
  if (req.method === 'GET') {
    const data = await getLeaderboardEntries();
    return sendJson(res, 200, data);
  }

  if (req.method === 'POST') {
    const parsed = await readJsonBody(req);
    if (!parsed.ok) {
      return sendJson(res, parsed.status, { error: parsed.error });
    }
    const result = await submitLeaderboardEntry(parsed.data);
    return sendJson(res, 201, result);
  }

  return sendJson(res, 405, { error: 'Method not allowed' });
}
