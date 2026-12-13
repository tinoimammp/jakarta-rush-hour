import type { ServerResponse } from 'node:http';
import { upsertProfile } from '../../server/db.js';
import {
  getAuthenticatedDigitalsideSession,
  isAllowedRequestOrigin,
} from '../../server/oauth.js';
import { readJsonBody, sendJson, VercelNodeRequest } from '../../server/vercelHttp.js';

export default async function handler(req: VercelNodeRequest, res: ServerResponse) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const oauthSession = await getAuthenticatedDigitalsideSession(req);
  if (!oauthSession) {
    return sendJson(res, 401, {
      error: 'Masuk dengan Digitalside ID untuk menyimpan progres.',
    });
  }
  if (!isAllowedRequestOrigin(req.headers.origin, req)) {
    return sendJson(res, 403, { error: 'Forbidden origin' });
  }

  const parsed = await readJsonBody(req);
  if (!parsed.ok) {
    return sendJson(res, parsed.status, { error: parsed.error });
  }

  const result = await upsertProfile(parsed.data, oauthSession.user.playerKey);
  if (result.status !== 200) {
    return sendJson(res, result.status, { error: result.error });
  }
  return sendJson(res, 200, {
    source: result.source,
    profile: result.profile,
  });
}
