import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import {
  getHealthStatus,
  getLeaderboardEntries,
  loadProfileWithAuth,
  submitLeaderboardEntry,
  upsertProfile,
} from './server/db.js';
import {
  handleAuthCallback,
  handleAuthLogout,
  handleAuthStatus,
  handleAuthUrl,
} from './server/authHandlers.js';
import {
  getAuthenticatedDigitalsideSession,
  isAllowedRequestOrigin,
} from './server/oauth.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // Always trust reverse-proxy X-Forwarded-Proto for Secure SameSite=None cookies
  app.set('trust proxy', 1);

  // Baseline security headers (safe inside iframe previews and public deployments)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Lightweight per-IP rate limit for write endpoints (30 writes / minute)
  const writeHits = new Map<string, { count: number; resetAt: number }>();
  app.use('/api', (req, res, next) => {
    if (req.method !== 'POST') return next();
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    if (writeHits.size > 2000) {
      for (const [k, v] of writeHits) {
        if (now > v.resetAt) writeHits.delete(k);
      }
    }
    const record = writeHits.get(ip);
    if (!record || now > record.resetAt) {
      writeHits.set(ip, { count: 1, resetAt: now + 60_000 });
      return next();
    }
    if (record.count >= 30) {
      return res.status(429).json({ error: 'Terlalu banyak permintaan, coba lagi sebentar.' });
    }
    record.count += 1;
    return next();
  });

  app.use(express.json({ limit: '64kb' }));

  // 1. Healthcheck endpoint for Docker Compose & local runtime
  app.get('/api/health', async (_req: Request, res: Response) => {
    const health = await getHealthStatus();
    res.status(200).json(health);
  });

  // 2. Digitalside ID OAuth 2.0 routes
  app.get('/api/auth/url', async (req: Request, res: Response) => {
    await handleAuthUrl(req, res);
  });

  app.get(['/auth/callback', '/auth/callback/'], async (req: Request, res: Response) => {
    await handleAuthCallback(req, res);
  });

  app.get('/api/auth/status', async (req: Request, res: Response) => {
    await handleAuthStatus(req, res);
  });

  app.post('/api/auth/logout', async (req: Request, res: Response) => {
    await handleAuthLogout(req, res);
  });

  // 3. Leaderboard endpoints
  app.get('/api/leaderboard', async (_req: Request, res: Response) => {
    const data = await getLeaderboardEntries();
    return res.json(data);
  });

  app.post('/api/leaderboard', async (req: Request, res: Response) => {
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const result = await submitLeaderboardEntry(body);
    return res.status(201).json(result);
  });

  // 4. POST /api/profile/load - Load cloud save profile (Digitalside ID only)
  app.post('/api/profile/load', async (req: Request, res: Response) => {
    const oauthSession = await getAuthenticatedDigitalsideSession(req);
    if (!oauthSession) {
      return res.status(401).json({ error: 'Masuk dengan Digitalside ID untuk memuat progres.' });
    }
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      return res.status(403).json({ error: 'Forbidden origin' });
    }
    const result = await loadProfileWithAuth(oauthSession.user.playerKey);
    if (result.status !== 200) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({
      source: result.source,
      profile: result.profile,
    });
  });

  // Block direct profile lookup
  app.get('/api/profile/:playerKey', (_req: Request, res: Response) => {
    return res.status(403).json({
      error: 'Akses langsung dinonaktifkan. Masuk dengan Digitalside ID.',
    });
  });

  // 5. POST /api/profile - Upsert cloud save profile (Digitalside ID only)
  app.post('/api/profile', async (req: Request, res: Response) => {
    const oauthSession = await getAuthenticatedDigitalsideSession(req);
    if (!oauthSession) {
      return res.status(401).json({ error: 'Masuk dengan Digitalside ID untuk menyimpan progres.' });
    }
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      return res.status(403).json({ error: 'Forbidden origin' });
    }
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const result = await upsertProfile(body, oauthSession.user.playerKey);
    if (result.status !== 200) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({
      source: result.source,
      profile: result.profile,
    });
  });

  // Mount Vite dev server in development or static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Jakarta Rush Hour server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
