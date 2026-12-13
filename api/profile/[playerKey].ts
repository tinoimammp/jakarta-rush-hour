import type { ServerResponse } from 'node:http';
import { sendJson, VercelNodeRequest } from '../../server/vercelHttp';

export default async function handler(_req: VercelNodeRequest, res: ServerResponse) {
  return sendJson(res, 403, {
    error: 'Akses langsung dinonaktifkan. Muat profil menggunakan Callsign + PIN melalui POST /api/profile/load.',
  });
}
