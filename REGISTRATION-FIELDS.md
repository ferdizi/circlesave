# CircleSave — Registration / Submission Fields (paste-ready)

Pi Next Hackathon. Deadline 6 Jan 2027, 14:59 WIB. Target submit 4 Jan 2027.
Everything below is copy-paste ready for the Pi Developer Console. Fields marked
[GADIEL] need his account, his check, or a value only he can supply.
Nothing here has been submitted. No app has been registered yet.

## Before registering — read this first

1. **Staging vs Production: ASK GADIEL FIRST.** When registering the app (console
   or Pi MCP), you must choose Staging or Production. The choice is **permanent**
   and **only Production apps can be listed** on Mainnet. Do not pick one without
   Gadiel explicitly deciding. For a hackathon entry that must be listable, the
   expected answer is Production, but Gadiel confirms before anyone clicks.
2. **Pi MCP route:** https://developers.minepi.com/agents — MCP server
   `https://developers.minepi.com/mcp`, configured in this project at
   `.cursor/mcp.json` (server name `pi-developers`). MCP tools were unavailable in
   the build environment, so nothing was registered through MCP.
3. **Sign-in QR is Gadiel's step:** MCP/console sign-in uses a QR code scanned in
   Pi Browser with Gadiel's own Pi account. Agent does not sign in as Gadiel.
4. **Do NOT** register the app, add development/production URLs, add a wallet,
   make any payment, or submit for review — via MCP or console — without Gadiel
   checking first. Capital/payment steps always need his explicit go and amount.
5. Read the full 22-clause hackathon rules at registration and record them
   (18+, one valid Pi account per person, eligibility) before agreeing. [GADIEL]
6. Developer KYC is required for Mainnet listing. Check KYC / Fast Track KYC
   status in the Pi app as early as possible and record the exact status. [GADIEL]

## App name

```
CircleSave
```

## Tagline / short description

```
Rotating savings circles (arisan) in Pi: save together, take turns receiving the pool.
```

## Full description (English)

```
CircleSave brings the arisan, the rotating savings circle trusted by millions of
people in Indonesia and around the world, to Pi.

A small group of 3 to 12 Pioneers forms a circle and agrees on a contribution
amount in Pi and a period, weekly or monthly. When the circle is full, the turn
order locks, either in join order or by a verifiable shuffle. Every period, each
member contributes the same amount of Pi through a Pi payment, and one member
receives the whole pool. Over the life of the circle, everyone contributes the
same total and everyone receives the pool once.

CircleSave keeps the part that makes arisan work, trust between people who know
each other, and fixes the part that breaks it, bookkeeping. The schedule, the
turn order, who has paid, who is still pending, and every payout transaction id
are in one transparent ledger that every member of the circle can see. There is
no interest, no bidding for turns, and no yield. It is a savings habit, not an
investment product.

Sign-in is Pi only, using Pi Authentication. Contributions are Pi payments,
confirmed by the server before they count in the ledger. Because Pi App-to-User
payments are not yet available on Mainnet, each period's pool is paid to the
recipient manually by the operator and recorded in the ledger with its
transaction id, shown honestly as payout pending until paid.
```

## Category suggestion

```
Finance / Community utility
```

## Who it is for

```
Small groups of Pioneers who already save together informally: neighbours,
coworkers, family, and community groups, starting with Indonesia where arisan
is an everyday savings habit.
```

## Problem it solves

```
Rotating savings circles run on notebooks and chat messages. Records get lost,
turn order gets disputed, and nobody can prove who paid. CircleSave puts the
schedule, contributions, and payouts into one shared, verifiable ledger in Pi.
```

## Role of Pi (sign-in and payments)

```
Pi Authentication is the only sign-in (username and payments scopes), verified
on the server against the Platform API. Contributions are User-to-App Pi
payments created with the Pi SDK, approved and completed by the server, and
recorded in the circle ledger only after completion. Pi is both the identity
layer and the money layer; there are no other tokens and no fiat in the app.
```

## URLs and identifiers

```
Production URL:        [GADIEL - after deploy, domain must not start with "pi"]
Development URL:       [GADIEL - only if asked; check Staging vs Production first]
PiNet subdomain:       [GADIEL - requested in Developer Console]
Privacy policy URL:    <production URL>/privacy
Demo video URL:        [GADIEL - public, max 3 minutes, link must open without login]
App wallet address:    [GADIEL - only with his check; never paste a passphrase anywhere]
Server API Key:        [GADIEL - stored only in server env PI_API_KEY, never in chat or repo]
```

## Team

```
Solo entrant: Gadiel (one submitter submits the app; every team member must
register individually in the Developer Console Hackathon tab)
```

## Demo video script outline (max 3 minutes)

```
0:00 What CircleSave is: arisan, rotating savings circles, in Pi.
0:30 The problem: notebooks and chat records, disputed turns and payments.
1:00 Walkthrough: sign in with Pi, create a circle, invite code, turn order locks.
1:45 Contribute with a Pi payment; ledger updates after server confirmation.
2:20 Payout pending, then paid with transaction id; honest custody note.
2:45 Who it is for and why Pi: identity plus payments, no other token or fiat.
```

## Preview images checklist

```
[ ] Home / how it works (mobile)
[ ] Circle list
[ ] Circle detail: turn order + ledger, paid and pending rows
[ ] Pay contribution flow in Pi Browser
[ ] Payout paid with txid
```

## Submission checklist

```
[ ] Gadiel registered for Pi Next in Developer Console (Hackathon tab)
[ ] Full rules read and recorded before agreeing
[ ] Developer KYC status checked and recorded
[ ] Staging vs Production decided by Gadiel (permanent; only Production listable)
[ ] App registered, production URL + domain verification done
[ ] Pi sign-in works in Pi Browser; no other login exists
[ ] One Sandbox payment completed end to end
[ ] One small Mainnet payment proof (amount approved by Gadiel)
[ ] PiNet URL opens in a normal browser; landing needs no login
[ ] English name, trademark-safe logo, domain does not start with "pi"
[ ] Privacy policy public at /privacy
[ ] Demo video public, max 3 minutes, tested without login
[ ] Submit by 4 Jan 2027 target; save proof of submission; recheck 5 Jan
```
