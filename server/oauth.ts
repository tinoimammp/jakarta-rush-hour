import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ensureSchema, getPool } from './db.js';

export const DIGITALSIDE_BASE_URL = 'https://auth.digitalside.my.id';
export const DIGITALSIDE_AUTHORIZE_URL = `${DIGITALSIDE_BASE_URL}/oauth/authorize`;
export const DIGITALSIDE_TOKEN_URL = `${DIGITALSIDE_BASE_URL}/oauth/token`;
export const DIGITALSIDE_REVOKE_URL = `${DIGITALSIDE_BASE_URL}/oauth/revoke`;
export const DIGITALSIDE_USER_URL = `${DIGITALSIDE_BASE_URL}/api/user`;

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days (matches Digitalside ID default)
const MAX_SESSIONS = 5000;

export interface DigitalsideUser {
  id: string;
  email: string | null;
  emailVerified: boolean;
  fullName: string | null;
  avatar: string | null;
  playerKey: string;
}

interface PendingStateEntry {
  nonceHash: string;
  expiresAt: number;
}

export interface StoredOAuthSession {
  digitalsideUserId: string;
  email: string | null;
  fullName: string | null;
  avatar: string | null;
  accessToken: string;
  refreshToken: string | null;
  tokenExpiresAt: number;
  expiresAt: number;
}

const globalOAuthStore = globalThis as typeof globalThis & {
  __jrhOAuthStates?: Map<string, PendingStateEntry>;
  __jrhOAuthSessions?: Map<string, StoredOAuthSession>;
  __jrhOAuthRefreshLocks?: Map<string, Promise<StoredOAuthSession | null>>;
  __jrhOAuthSchemaReady?: boolean;
};

const pendingStates = (globalOAuthStore.__jrhOAuthStates ??= new Map());
const memorySessions = (globalOAuthStore.__jrhOAuthSessions ??= new Map());
const refreshLocks = (globalOAuthStore.__jrhOAuthRefreshLocks ??= new Map());

async function ensureOAuthTables(): Promise<boolean> {
  const db = getPool();
  if (!db) return false;
  if (!(await ensureSchema(db))) return false;
  if (globalOAuthStore.__jrhOAuthSchemaReady) return true;
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS oauth_states (
        state TEXT PRIMARY KEY,
        nonce_hash TEXT NOT NULL,
        expires_at BIGINT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS oauth_sessions (
        session_id_hash TEXT PRIMARY KEY,
        digitalside_user_id VARCHAR(128) NOT NULL,
        email VARCHAR(255),
        full_name VARCHAR(128),
        avatar TEXT,
        access_token TEXT NOT NULL,
        refresh_token TEXT,
        token_expires_at BIGINT NOT NULL,
        expires_at BIGINT NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);
    globalOAuthStore.__jrhOAuthSchemaReady = true;
    return true;
  } catch (err) {
    console.warn('OAuth PostgreSQL tables fallback to memory:', (err as Error).message);
    return false;
  }
}

export function getDigitalsideCredentials(): { clientId: string; clientSecret: string } | null {
  const clientId = (process.env['DIGITALSIDE_CLIENT_ID'] || '').trim();
  const clientSecret = (process.env['DIGITALSIDE_CLIENT_SECRET'] || '').trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

function extractSafeForwardedOrigin(req?: IncomingMessage): string | null {
  if (!req) return null;
  const fwdHostRaw = req.headers['x-forwarded-host'] ?? req.headers.host;
  const firstHost = (Array.isArray(fwdHostRaw) ? fwdHostRaw[0] : fwdHostRaw || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!firstHost || firstHost.startsWith('localhost') || firstHost.startsWith('127.0.0.1')) {
    return null;
  }
  if (!/^[a-z0-9.-]+(:\d+)?$/.test(firstHost)) {
    return null;
  }
  const fwdProtoRaw = req.headers['x-forwarded-proto'];
  const firstProto = (Array.isArray(fwdProtoRaw) ? fwdProtoRaw[0] : fwdProtoRaw || 'https')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const proto = firstProto === 'http' ? 'http' : 'https';
  return `${proto}://${firstHost}`;
}

export function getAppUrl(req?: IncomingMessage): string {
  const envUrl = (process.env['APP_URL'] || '').trim();
  if (envUrl && envUrl !== 'MY_APP_URL' && /^https?:\/\//i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }

  // On Vercel or trusted reverse proxy (e.g. Nginx in front of Docker),
  // prefer the actual custom domain host (e.g. jakrush.wnisimulator.com)
  if (process.env['VERCEL'] === '1' || process.env['TRUST_PROXY'] === '1') {
    const reqOrigin = extractSafeForwardedOrigin(req);
    if (reqOrigin) return reqOrigin;
  }

  const explicitRedirect = (process.env['DIGITALSIDE_REDIRECT_URI'] || '').trim();
  if (explicitRedirect && /^https?:\/\//i.test(explicitRedirect)) {
    try {
      return new URL(explicitRedirect).origin;
    } catch {
      // ignore invalid URL
    }
  }

  // Vercel runtime fallback when no request header is available
  const vercelProd = (process.env['VERCEL_PROJECT_PRODUCTION_URL'] || '').trim();
  if (vercelProd) {
    return `https://${vercelProd.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`;
  }
  const vercelUrl = (process.env['VERCEL_URL'] || '').trim();
  if (vercelUrl) {
    return `https://${vercelUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`;
  }

  const fallbackReqOrigin = extractSafeForwardedOrigin(req);
  if (fallbackReqOrigin) return fallbackReqOrigin;

  const port = Number(process.env['PORT'] || 3000);
  return `http://localhost:${port}`;
}

export function getExpectedOrigin(req?: IncomingMessage): string {
  return new URL(getAppUrl(req)).origin;
}

export function isAllowedRequestOrigin(
  originHeader: string | undefined,
  req?: IncomingMessage
): boolean {
  if (!originHeader) return false;
  try {
    return new URL(originHeader).origin === getExpectedOrigin(req);
  } catch {
    return false;
  }
}

export function getRedirectUri(req?: IncomingMessage, callbackPath = '/auth/callback'): string {
  const explicitRedirect = (process.env['DIGITALSIDE_REDIRECT_URI'] || '').trim();
  if (explicitRedirect && /^https?:\/\//i.test(explicitRedirect)) {
    try {
      const explicitOrigin = new URL(explicitRedirect).origin;
      if (explicitOrigin === getExpectedOrigin(req)) {
        return explicitRedirect;
      }
    } catch {
      // fall through to computed origin
    }
  }
  return `${getAppUrl(req)}${callbackPath}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

export function appendSetCookie(
  res: ServerResponse,
  name: string,
  value: string,
  options: { path: string; maxAge: number }
): void {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path}`,
    `Max-Age=${options.maxAge}`,
    'HttpOnly',
    'Secure',
    'SameSite=None',
  ];
  const serialized = parts.join('; ');
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', serialized);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, serialized]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), serialized]);
  }
}

export async function createOAuthState(): Promise<{ state: string; nonce: string }> {
  const now = Date.now();
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const nonceHash = sha256Hex(nonce);
  const expiresAt = now + STATE_TTL_MS;

  if (await ensureOAuthTables()) {
    try {
      const db = getPool()!;
      await db.query(`DELETE FROM oauth_states WHERE expires_at <= $1`, [now]);
      await db.query(
        `INSERT INTO oauth_states (state, nonce_hash, expires_at) VALUES ($1, $2, $3)`,
        [state, nonceHash, expiresAt]
      );
      return { state, nonce };
    } catch (err) {
      console.warn('OAuth state DB write fallback to memory:', (err as Error).message);
    }
  }

  for (const [k, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(k);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  pendingStates.set(state, { nonceHash, expiresAt });
  return { state, nonce };
}

export async function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): Promise<boolean> {
  if (!incomingState || !cookieNonce) return false;
  const now = Date.now();

  let entry: PendingStateEntry | undefined;
  if (await ensureOAuthTables()) {
    try {
      const db = getPool()!;
      const delRes = await db.query(
        `DELETE FROM oauth_states WHERE state = $1 RETURNING nonce_hash, expires_at`,
        [incomingState]
      );
      const row = delRes.rows[0] as { nonce_hash: string; expires_at: string | number } | undefined;
      if (row) {
        entry = { nonceHash: row.nonce_hash, expiresAt: Number(row.expires_at) };
      }
    } catch (err) {
      console.warn('OAuth state DB read fallback to memory:', (err as Error).message);
    }
  }
  if (!entry) {
    entry = pendingStates.get(incomingState);
    if (entry) pendingStates.delete(incomingState);
  }

  if (!entry || entry.expiresAt <= now) return false;
  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  return (
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf)
  );
}

export async function saveOAuthSession(
  sessionId: string,
  session: StoredOAuthSession
): Promise<void> {
  const sidHash = sha256Hex(sessionId);

  if (await ensureOAuthTables()) {
    try {
      const db = getPool()!;
      await db.query(
        `INSERT INTO oauth_sessions (
          session_id_hash, digitalside_user_id, email, full_name, avatar,
          access_token, refresh_token, token_expires_at, expires_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CURRENT_TIMESTAMP)
        ON CONFLICT (session_id_hash) DO UPDATE SET
          digitalside_user_id = EXCLUDED.digitalside_user_id,
          email = EXCLUDED.email,
          full_name = EXCLUDED.full_name,
          avatar = EXCLUDED.avatar,
          access_token = EXCLUDED.access_token,
          refresh_token = EXCLUDED.refresh_token,
          token_expires_at = EXCLUDED.token_expires_at,
          expires_at = EXCLUDED.expires_at,
          updated_at = CURRENT_TIMESTAMP`,
        [
          sidHash,
          session.digitalsideUserId,
          session.email,
          session.fullName,
          session.avatar,
          session.accessToken,
          session.refreshToken,
          session.tokenExpiresAt,
          session.expiresAt,
        ]
      );
      return;
    } catch (err) {
      console.warn('OAuth session DB write fallback to memory:', (err as Error).message);
    }
  }

  const now = Date.now();
  for (const [k, s] of memorySessions.entries()) {
    if (s.expiresAt <= now) memorySessions.delete(k);
  }
  while (memorySessions.size >= MAX_SESSIONS) {
    const oldest = memorySessions.keys().next().value;
    if (!oldest) break;
    memorySessions.delete(oldest);
  }
  memorySessions.set(sidHash, session);
}

async function getRawOAuthSession(sessionId: string | undefined): Promise<StoredOAuthSession | null> {
  if (!sessionId) return null;
  const sidHash = sha256Hex(sessionId);
  const now = Date.now();

  if (await ensureOAuthTables()) {
    try {
      const db = getPool()!;
      const res = await db.query(
        `SELECT * FROM oauth_sessions WHERE session_id_hash = $1 LIMIT 1`,
        [sidHash]
      );
      const row = res.rows[0];
      if (!row) return null;
      const expiresAt = Number(row.expires_at);
      if (expiresAt <= now) {
        await db.query(`DELETE FROM oauth_sessions WHERE session_id_hash = $1`, [sidHash]);
        return null;
      }
      return {
        digitalsideUserId: row.digitalside_user_id,
        email: row.email ?? null,
        fullName: row.full_name ?? null,
        avatar: row.avatar ?? null,
        accessToken: row.access_token,
        refreshToken: row.refresh_token ?? null,
        tokenExpiresAt: Number(row.token_expires_at),
        expiresAt,
      };
    } catch (err) {
      console.warn('OAuth session DB read fallback to memory:', (err as Error).message);
    }
  }

  const entry = memorySessions.get(sidHash);
  if (!entry) return null;
  if (entry.expiresAt <= now) {
    memorySessions.delete(sidHash);
    return null;
  }
  return entry;
}

export async function deleteOAuthSession(sessionId: string | undefined): Promise<void> {
  if (!sessionId) return;
  const sidHash = sha256Hex(sessionId);
  if (await ensureOAuthTables()) {
    const db = getPool()!;
    await db.query(`DELETE FROM oauth_sessions WHERE session_id_hash = $1`, [sidHash]);
  }
  memorySessions.delete(sidHash);
}

export function toDigitalsidePlayerKey(userId: string): string {
  const clean = userId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 42);
  return `ds_${clean || 'user'}`;
}

export async function fetchDigitalsideUserProfile(accessToken: string): Promise<{
  ok: true;
  user: DigitalsideUser;
} | { ok: false; status: number }> {
  const resp = await fetch(DIGITALSIDE_USER_URL, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });

  if (!resp.ok) {
    return { ok: false, status: resp.status };
  }

  const payload = (await resp.json()) as {
    data?: {
      id?: string;
      email?: string | null;
      emailVerified?: boolean;
      profile?: {
        fullName?: string | null;
        avatar?: string | null;
      } | null;
    };
  };

  const d = payload?.data;
  if (!d?.id) {
    return { ok: false, status: 500 };
  }

  return {
    ok: true,
    user: {
      id: String(d.id),
      email: d.email ? String(d.email) : null,
      emailVerified: Boolean(d.emailVerified),
      fullName: d.profile?.fullName ? String(d.profile.fullName) : null,
      avatar: d.profile?.avatar ? String(d.profile.avatar) : null,
      playerKey: toDigitalsidePlayerKey(String(d.id)),
    },
  };
}

// Refresh access token using single-flight lock per session to avoid concurrent reuse of rotated refresh_token
async function refreshSessionTokens(
  sessionId: string,
  current: StoredOAuthSession
): Promise<StoredOAuthSession | null> {
  const sidHash = sha256Hex(sessionId);
  const existingLock = refreshLocks.get(sidHash);
  if (existingLock) return existingLock;

  const task = (async (): Promise<StoredOAuthSession | null> => {
    const creds = getDigitalsideCredentials();
    if (!creds || !current.refreshToken) {
      await deleteOAuthSession(sessionId);
      return null;
    }

    try {
      const tokenResp = await fetch(DIGITALSIDE_TOKEN_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
          grant_type: 'refresh_token',
          refresh_token: current.refreshToken,
        }),
      });

      const tokenData = (await tokenResp.json().catch(() => ({}))) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error?: string;
      };

      if (!tokenResp.ok || !tokenData.access_token) {
        if (tokenData.error === 'invalid_grant' || tokenResp.status === 400 || tokenResp.status === 401) {
          await deleteOAuthSession(sessionId);
          return null;
        }
        return null;
      }

      const nextSession: StoredOAuthSession = {
        ...current,
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token || current.refreshToken,
        tokenExpiresAt: Date.now() + Math.max(60, Number(tokenData.expires_in) || 900) * 1000,
        expiresAt: Date.now() + SESSION_TTL_MS,
      };

      // Refresh profile fields safely if available
      const userCheck = await fetchDigitalsideUserProfile(nextSession.accessToken);
      if (userCheck.ok) {
        nextSession.email = userCheck.user.email;
        nextSession.fullName = userCheck.user.fullName;
        nextSession.avatar = userCheck.user.avatar;
      }

      await saveOAuthSession(sessionId, nextSession);
      return nextSession;
    } catch {
      return null;
    } finally {
      refreshLocks.delete(sidHash);
    }
  })();

  refreshLocks.set(sidHash, task);
  return task;
}

export async function getAuthenticatedDigitalsideSession(
  req: IncomingMessage
): Promise<{ sessionId: string; session: StoredOAuthSession; user: DigitalsideUser } | null> {
  const cookies = parseCookies(req.headers.cookie);
  const sessionId = cookies[SESSION_COOKIE_NAME];
  if (!sessionId) return null;

  let session = await getRawOAuthSession(sessionId);
  if (!session) return null;

  // Proactively refresh within 60s of expiry
  if (session.tokenExpiresAt - Date.now() <= 60_000) {
    session = await refreshSessionTokens(sessionId, session);
    if (!session) return null;
  }

  return {
    sessionId,
    session,
    user: {
      id: session.digitalsideUserId,
      email: session.email,
      emailVerified: true,
      fullName: session.fullName,
      avatar: session.avatar,
      playerKey: toDigitalsidePlayerKey(session.digitalsideUserId),
    },
  };
}

export async function revokeDigitalsideSession(sessionId: string): Promise<void> {
  const session = await getRawOAuthSession(sessionId);
  const creds = getDigitalsideCredentials();
  if (session?.refreshToken && creds) {
    try {
      await fetch(DIGITALSIDE_REVOKE_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
          token: session.refreshToken,
        }),
      });
    } catch {
      // Ignore upstream revoke network failure on logout
    }
  }
  await deleteOAuthSession(sessionId);
}

export function renderOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Autentikasi Digitalside ID gagal' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Login Digitalside ID berhasil. Jendela ini akan tertutup otomatis.'
    : 'Autentikasi gagal. Anda dapat menutup jendela ini dan mencoba lagi.';

  return `<!doctype html>
<html lang="id">
  <head><meta charset="utf-8" /><title>Digitalside ID Callback</title></head>
  <body style="font-family:sans-serif;background:#0B101E;color:#F8FAFC;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
