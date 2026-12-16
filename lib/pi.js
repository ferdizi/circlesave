'use strict';
/**
 * Pi Platform API client — SERVER ONLY.
 * PI_NETWORK_API_KEY is read from the environment here and never sent to the client,
 * never logged. Without a key (local/demo), calls return a labelled stub so
 * the full flow can be exercised outside Pi Browser.
 * Docs: https://developers.minepi.com/docs/accept-payment/Payments
 */
const API_BASE = process.env.PI_API_BASE || 'https://api.minepi.com';

function apiKey() { return process.env.PI_NETWORK_API_KEY || process.env.PI_API_KEY || ''; }
function hasKey() { return Boolean(apiKey()); }

async function platform(path, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;               // user access token (/v2/me)
  else if (hasKey()) headers.Authorization = `Key ${apiKey()}`; // server key
  const res = await fetch(API_BASE + path, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Pi Platform API ${method} ${path} failed (${res.status})`);
  return data;
}

/** Verify a frontend access token. The frontend user object is never trusted. */
async function verifyUser(accessToken) {
  if (typeof accessToken === 'string' && accessToken.startsWith('demo:')) {
    if (process.env.DEMO_MODE === 'false') throw new Error('Demo sign-in is disabled');
    const username = accessToken.slice(5).trim() || 'demo_user';
    return { uid: 'uid-' + username, username, demo: true };
  }
  const me = await platform('/v2/me', { token: accessToken });
  if (!me || !me.uid) throw new Error('Pi /v2/me did not return a user');
  return { uid: me.uid, username: me.username, demo: false };
}

async function approveOnPlatform(paymentId) {
  if (!hasKey()) return { stub: true, note: 'No PI_NETWORK_API_KEY set; approval stubbed for local/demo use' };
  return platform(`/v2/payments/${encodeURIComponent(paymentId)}/approve`, { method: 'POST' });
}

async function completeOnPlatform(paymentId, txid) {
  if (!hasKey()) return { stub: true, note: 'No PI_NETWORK_API_KEY set; completion stubbed for local/demo use' };
  return platform(`/v2/payments/${encodeURIComponent(paymentId)}/complete`,
    { method: 'POST', body: { txid } });
}

module.exports = { verifyUser, approveOnPlatform, completeOnPlatform, hasKey };
