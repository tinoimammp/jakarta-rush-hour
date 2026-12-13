import type { ServerResponse } from 'node:http';
import { sendJson, VercelNodeRequest } from '../../server/vercelHttp.js';

export default async function handler(_req: VercelNodeRequest, res: ServerResponse) {
  return sendJson(res, 403, {
    error: 'Akses langsung dinonaktifkan. Masuk dengan Digitalside ID.',
  });
}
