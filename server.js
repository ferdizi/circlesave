'use strict';
/**
 * CircleSave server: static frontend + JSON API. Zero dependencies (Node >= 18)
 * so it runs anywhere, including a fresh Vercel/VM deploy, with `npm start`.
 * Production TODO (see README): swap lib/store.js in-memory maps for Postgres.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const store = require('./lib/store');
const core = require('./lib/core');
const pi = require('./lib/pi');

const PORT = Number(process.env.PORT || 3000);
const DEMO = process.env.DEMO_MODE !== 'false';
const SANDBOX = process.env.PI_SANDBOX !== 'false'; // default sandbox until production proof
if (DEMO) store.seedDemo();

// PiNet embedding: the app is framed by pinet.com / minepi.com, so
// frame-ancestors must allow them and X-Frame-Options must NOT be set.
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://sdk.minepi.com",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self' https://socialchain.app https://*.minepi.com https://*.pinet.com",
  "frame-src 'self' https://*.minepi.com https://*.pinet.com https://socialchain.app",
  "frame-ancestors 'self' https://*.pinet.com https://*.minepi.com",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function send(res, status, body, type = 'application/json') {
  const data = type === 'application/json' ? JSON.stringify(body) : body;
  res.writeHead(status, {
    'Content-Type': type + (type.startsWith('text/') || type === 'application/json' ? '; charset=utf-8' : ''),
    'Content-Security-Policy': CSP,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    // Deliberately no X-Frame-Options: it would block PiNet embedding.
  });
  res.end(res.req && res.req.method === 'HEAD' ? undefined : data);
}
const ok = (res, body) => send(res, 200, body);
const fail = (res, status, message) => send(res, status, { error: message });

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', c => { raw += c; if (raw.length > 1e6) reject(new Error('Body too large')); });
    req.on('end', () => {
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new Error('Invalid JSON body')); }
    });
    req.on('error', reject);
  });
}

async function requireUser(req, body) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || body.accessToken;
  if (!token) throw Object.assign(new Error('Sign in with Pi first'), { status: 401 });
  const user = await pi.verifyUser(token); // verified against GET /v2/me (or labelled demo)
  return store.upsertUser(user.uid, user.username);
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
function serveStatic(res, file) {
  const full = path.join(__dirname, 'public', file);
  if (!full.startsWith(path.join(__dirname, 'public')) || !fs.existsSync(full)) {
    return fail(res, 404, 'Not found');
  }
  send(res, 200, fs.readFileSync(full), MIME[path.extname(full)] || 'text/plain');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  try {
    // ---- pages ----
    const isGet = req.method === 'GET' || req.method === 'HEAD';
    if (isGet && (p === '/' || p === '/index.html')) return serveStatic(res, 'index.html');
    if (isGet && p === '/privacy') return serveStatic(res, 'privacy.html');
    if (isGet && p === '/terms') return serveStatic(res, 'terms.html');
    if (isGet && ['/app.js', '/styles.css', '/logo.svg'].includes(p)) return serveStatic(res, p.slice(1));
    if (isGet && p === '/healthz') return ok(res, { ok: true, demo: DEMO, sandbox: SANDBOX });
    if (isGet && p === '/validation-key.txt') {
      const key = process.env.PI_VALIDATION_KEY;
      if (!key) return fail(res, 404, 'Validation key not configured');
      return send(res, 200, key, 'text/plain');
    }

    // ---- API ----
    if (req.method === 'GET' && p === '/api/config') {
      return ok(res, {
        appName: 'CircleSave', sandbox: SANDBOX, demoMode: DEMO,
        piSdkUrl: 'https://sdk.minepi.com/pi-sdk.js',
        platformKeyConfigured: pi.hasKey(), // boolean only, never the key
      });
    }
    if (req.method === 'GET' && p === '/api/groups') {
      return ok(res, { groups: [...store.groups.values()].map(store.publicGroup), demo: DEMO });
    }
    const groupMatch = p.match(/^\/api\/groups\/([\w-]+)$/);
    if (req.method === 'GET' && groupMatch) {
      const g = store.groups.get(groupMatch[1]);
      return g ? ok(res, { group: store.publicGroup(g) }) : fail(res, 404, 'Group not found');
    }

    if (req.method === 'POST') {
      const body = await readBody(req);

      if (p === '/api/auth/verify') {
        const user = await requireUser(req, body);
        return ok(res, { user, demo: user.uid.startsWith('uid-demo') || String(body.accessToken || '').startsWith('demo:') });
      }
      if (p === '/api/groups') {
        const user = await requireUser(req, body);
        const g = store.createGroup({ owner: user, ...body });
        return ok(res, { group: store.publicGroup(g) });
      }
      if (p === '/api/groups/join') {
        const user = await requireUser(req, body);
        const g = store.findByInvite(body.inviteCode);
        if (!g) return fail(res, 404, 'No circle with that invite code');
        return ok(res, { group: store.publicGroup(store.joinGroup(g, user)) });
      }
      const joinMatch = p.match(/^\/api\/groups\/([\w-]+)\/join$/);
      if (joinMatch) {
        const user = await requireUser(req, body);
        const g = store.groups.get(joinMatch[1]);
        if (!g) return fail(res, 404, 'Group not found');
        return ok(res, { group: store.publicGroup(store.joinGroup(g, user)) });
      }
      // Pi payment callbacks. Both idempotent: Pi retries them.
      if (p === '/api/payments/approve') {
        const user = await requireUser(req, body);
        const { payment, alreadyExisted } = store.approvePayment({
          paymentId: body.paymentId, groupId: body.groupId, periodId: body.periodId,
          memberUid: user.uid, amountPi: body.amountPi,
        });
        if (!alreadyExisted) await pi.approveOnPlatform(body.paymentId);
        return ok(res, { payment, alreadyExisted });
      }
      if (p === '/api/payments/complete') {
        await requireUser(req, body);
        const existing = store.payments.get(body.paymentId);
        if (!existing) return fail(res, 404, 'Unknown paymentId; approve must happen before complete');
        if (existing.status !== 'completed') await pi.completeOnPlatform(body.paymentId, body.txid);
        const { payment, alreadyExisted } = store.completePayment({ paymentId: body.paymentId, txid: body.txid });
        const g = store.groups.get(payment.groupId);
        return ok(res, { payment, alreadyExisted, group: store.publicGroup(g) });
      }
      if (p === '/api/payments/incomplete') {
        // Fired from Pi.authenticate's onIncompletePayment. Recover by
        // completing with the txid Pi reports, if we know the payment.
        await requireUser(req, body);
        const inc = body.payment || {};
        const known = store.payments.get(inc.identifier);
        if (known && inc.transaction && inc.transaction.txid) {
          if (known.status !== 'completed') await pi.completeOnPlatform(inc.identifier, inc.transaction.txid);
          const { payment } = store.completePayment({ paymentId: inc.identifier, txid: inc.transaction.txid });
          return ok(res, { recovered: true, payment });
        }
        return ok(res, { recovered: false, note: 'Incomplete payment noted; no matching approved contribution' });
      }
      const payoutMatch = p.match(/^\/api\/groups\/([\w-]+)\/payout$/);
      if (payoutMatch) {
        // Operator-only: A2U is Testnet-only, so payout is manual + txid record.
        const token = process.env.OPERATOR_TOKEN;
        if (!token && !DEMO) return fail(res, 403, 'Payout recording disabled: set OPERATOR_TOKEN');
        if (token && req.headers['x-operator-token'] !== token) return fail(res, 403, 'Operator token required');
        const g = store.groups.get(payoutMatch[1]);
        if (!g) return fail(res, 404, 'Group not found');
        const payout = core.recordPayout(g, body.periodId, body);
        return ok(res, { payout, group: store.publicGroup(g) });
      }
    }
    return fail(res, 404, 'Not found');
  } catch (err) {
    return fail(res, err.status || 400, err.message || 'Request failed');
  }
});

if (require.main === module) {
  server.listen(PORT, () => console.log(
    `CircleSave on http://localhost:${PORT} (demo=${DEMO}, sandbox=${SANDBOX}, platformKey=${pi.hasKey()})`));
}
module.exports = server;
