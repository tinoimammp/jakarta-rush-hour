import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  DIGITALSIDE_AUTHORIZE_URL,
  DIGITALSIDE_TOKEN_URL,
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  appendSetCookie,
  consumeOAuthState,
  createOAuthState,
  fetchDigitalsideUserProfile,
  getAuthenticatedDigitalsideSession,
  getDigitalsideCredentials,
  getRedirectUri,
  isAllowedRequestOrigin,
  parseCookies,
  renderOAuthCallbackHtml,
  revokeDigitalsideSession,
  saveOAuthSession,
} from './oauth.js';
import { sendJson } from './vercelHttp.js';

const SESSION_MAX_AGE_SEC = 30 * 24 * 60 * 60; // 30 days
const STATE_MAX_AGE_SEC = 10 * 60; // 10 minutes

function sendHtml(res: ServerResponse, statusCode: number, html: string): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(html);
}

export async function handleAuthUrl(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const creds = getDigitalsideCredentials();
  if (!creds) {
    sendJson(res, 500, {
      error: 'Layanan login Digitalside ID belum diaktifkan di server ini.',
      configured: false,
    });
    return;
  }

  try {
    const { state, nonce } = await createOAuthState();
    appendSetCookie(res, STATE_COOKIE_NAME, nonce, {
      path: '/auth/callback',
      maxAge: STATE_MAX_AGE_SEC,
    });

    const params = new URLSearchParams({
      client_id: creds.clientId,
      redirect_uri: getRedirectUri(req, '/auth/callback'),
      response_type: 'code',
      state,
    });

    sendJson(res, 200, {
      url: `${DIGITALSIDE_AUTHORIZE_URL}?${params.toString()}`,
    });
  } catch {
    sendJson(res, 500, {
      error: 'Gagal menyiapkan sesi autentikasi Digitalside ID.',
    });
  }
}

export async function handleAuthCallback(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const urlObj = new URL(req.url || '/auth/callback', 'http://localhost');
  const error = urlObj.searchParams.get('error') ?? undefined;
  const errorDescription = urlObj.searchParams.get('error_description') ?? undefined;
  const code = urlObj.searchParams.get('code') ?? undefined;
  const state = urlObj.searchParams.get('state') ?? undefined;

  const cookies = parseCookies(req.headers.cookie);
  const stateNonce = cookies[STATE_COOKIE_NAME];

  // Clear single-use state nonce cookie immediately
  appendSetCookie(res, STATE_COOKIE_NAME, '', {
    path: '/auth/callback',
    maxAge: 0,
  });

  if (error) {
    sendHtml(
      res,
      400,
      renderOAuthCallbackHtml(false, errorDescription || error || 'Persetujuan login dibatalkan')
    );
    return;
  }

  const stateValid = await consumeOAuthState(state, stateNonce);
  if (!code || !stateValid) {
    sendHtml(
      res,
      400,
      renderOAuthCallbackHtml(false, 'State OAuth tidak valid atau kedaluwarsa. Coba login lagi.')
    );
    return;
  }

  const creds = getDigitalsideCredentials();
  if (!creds) {
    sendHtml(
      res,
      500,
      renderOAuthCallbackHtml(false, 'Konfigurasi client Digitalside ID belum lengkap di server.')
    );
    return;
  }

  try {
    const redirectUri = getRedirectUri(req, '/auth/callback');
    const tokenResp = await fetch(DIGITALSIDE_TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      }),
    });

    const tokenData = (await tokenResp.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (!tokenResp.ok || !tokenData.access_token) {
      const errMsg = tokenData.error_description || tokenData.error || 'Gagal menukar authorization code';
      sendHtml(res, 400, renderOAuthCallbackHtml(false, errMsg));
      return;
    }

    const userRes = await fetchDigitalsideUserProfile(tokenData.access_token);
    if (!userRes.ok) {
      sendHtml(
        res,
        500,
        renderOAuthCallbackHtml(false, 'Gagal mengambil profil pengguna dari Digitalside ID.')
      );
      return;
    }

    const sessionId = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    await saveOAuthSession(sessionId, {
      digitalsideUserId: userRes.user.id,
      email: userRes.user.email,
      fullName: userRes.user.fullName,
      avatar: userRes.user.avatar,
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token ?? null,
      tokenExpiresAt: now + Math.max(60, Number(tokenData.expires_in) || 900) * 1000,
      expiresAt: now + SESSION_MAX_AGE_SEC * 1000,
    });

    appendSetCookie(res, SESSION_COOKIE_NAME, sessionId, {
      path: '/',
      maxAge: SESSION_MAX_AGE_SEC,
    });

    sendHtml(res, 200, renderOAuthCallbackHtml(true));
  } catch {
    // Never return 502/503/504 (AI Studio proxy intercepts those with warmup.html)
    sendHtml(
      res,
      500,
      renderOAuthCallbackHtml(false, 'Terjadi kesalahan saat menghubungkan ke Digitalside ID.')
    );
  }
}

export async function handleAuthStatus(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const configured = Boolean(getDigitalsideCredentials());
  const auth = await getAuthenticatedDigitalsideSession(req);
  if (!auth) {
    sendJson(res, 200, { configured, connected: false, user: null });
    return;
  }
  sendJson(res, 200, {
    configured,
    connected: true,
    user: auth.user,
  });
}

export async function handleAuthLogout(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!isAllowedRequestOrigin(req.headers.origin, req)) {
    sendJson(res, 403, { error: 'Forbidden origin' });
    return;
  }

  const cookies = parseCookies(req.headers.cookie);
  const sessionId = cookies[SESSION_COOKIE_NAME];
  if (sessionId) {
    await revokeDigitalsideSession(sessionId);
  }

  appendSetCookie(res, SESSION_COOKIE_NAME, '', {
    path: '/',
    maxAge: 0,
  });

  sendJson(res, 200, { ok: true });
}
