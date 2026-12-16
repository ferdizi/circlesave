# CircleSave

Rotating savings circles (arisan) in Pi. Pi Next Hackathon MVP, built 16 Dec 2026.
Deadline: 6 Jan 2027, 14:59 WIB. Target: Judges' Pick.

A small group (3-12 Pioneers) contributes the same amount of Pi every period.
Each period one member receives the whole pool, in a turn order locked when the
circle fills. No interest, no bidding, no yield.

## Run locally

```bash
cd app
npm start          # http://localhost:3000  (demo mode on by default)
npm test           # core logic tests (rotation, contributions, ledger, idempotency)
```

No dependencies to install: Node >= 18 only. Outside Pi Browser the app runs in
clearly labelled **demo mode** with seeded demo circles and simulated sign-in/payments.
Add `?demo=1` to force demo mode.

## Pi integration

- Frontend loads `https://sdk.minepi.com/pi-sdk.js`, calls
  `Pi.init({ version: "2.0", sandbox })` (sandbox from `PI_SANDBOX` env via `/api/config`),
  then `Pi.authenticate(['username', 'payments'], onIncompletePayment)`.
- Backend verifies the access token against Platform API `GET /v2/me`
  (`Authorization: Bearer <token>`). The frontend user object is never trusted.
- Contributions use `Pi.createPayment({ amount, memo, metadata: { groupId, periodId, memberUid } })`.
  Server callbacks `POST /api/payments/approve` and `/api/payments/complete` validate
  member + exact amount + period, call Platform API
  `POST /v2/payments/{id}/approve|complete` with `Authorization: Key $PI_NETWORK_API_KEY`,
  and are **idempotent** (Pi retries them). A contribution counts only after complete.
- Incomplete payments reported at sign-in are recovered via `POST /api/payments/incomplete`.
- `PI_NETWORK_API_KEY` is server-only env (see `.env.example`). Never in client code, chat, or repo.
  Without a key, platform calls are stubbed and labelled, so local/demo flow still works.

## Honest custody disclosure

Pi App-to-User payments are Testnet-only today, so Mainnet payouts cannot be
automated. The operator pays each period's pool manually from the app wallet and
records the txid (`POST /api/groups/:id/payout`, operator token required outside
demo). The UI shows **payout pending** until **paid + txid**. This is stated on the
home page and in the privacy policy. Not trustless, not an investment.

## PiNet embedding / headers

The server sends a Content-Security-Policy with
`frame-ancestors 'self' https://*.pinet.com https://*.minepi.com` and
`connect-src 'self' https://socialchain.app`, and deliberately **no**
`X-Frame-Options` header, so PiNet can frame the app.

## Pi MCP (developer tooling)

`.cursor/mcp.json` registers the Pi developers MCP server
(`https://developers.minepi.com/mcp`, see https://developers.minepi.com/agents).
MCP tools were not available in the build environment, so no app was registered
through MCP. Sign-in is via QR code in Pi Browser and is Gadiel's step.
**Do not register the app, add URLs/wallet, make payments, or submit for review
through MCP (or the console) without Gadiel checking first.**
Staging vs Production must be asked before registering: the choice is permanent
and only Production apps can be listed. See `REGISTRATION-FIELDS.md`.

## Layout

```
server.js          static frontend + JSON API (zero dependencies)
lib/core.js        pure logic: rotation, schedule, ledger, payout, reputation
lib/store.js       in-memory store + idempotent payment records + demo seed
lib/pi.js          Pi Platform API client (server only)
public/            mobile-first UI, privacy page, logo
test/core.test.js  node:test suite
.cursor/mcp.json   Pi developers MCP server config
```

## Production TODO before submission

1. Swap `lib/store.js` in-memory maps for Postgres (users, groups, members,
   periods, contributions with unique payment_id, payouts).
2. Deploy HTTPS on a domain that does not start with "pi"; set `PI_NETWORK_API_KEY`,
   `PI_SANDBOX=true` first, `DEMO_MODE=false`, `OPERATOR_TOKEN`.
3. One full Sandbox payment in Pi Browser, then `PI_SANDBOX=false` and one small
   Mainnet payment proof (amount approved by Gadiel).
4. Domain verification + PiNet subdomain in the Developer Console (Gadiel).
5. Demo video (max 3 min), preview images, submit by 4 Jan 2027 target.
