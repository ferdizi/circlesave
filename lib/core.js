'use strict';
/**
 * CircleSave core logic — pure, dependency-free, unit-tested.
 * A rotating savings circle (arisan): N members each contribute the same
 * amount every period; each period one member (in a locked rotation order)
 * receives the whole pool. No interest, no bidding, no yield.
 */

function assert(cond, msg) { if (!cond) throw new Error(msg); }

function validateGroupInput({ name, memberCount, contributionPi, intervalDays }) {
  assert(typeof name === 'string' && name.trim().length >= 3 && name.trim().length <= 60,
    'Group name must be 3-60 characters');
  assert(Number.isInteger(memberCount) && memberCount >= 3 && memberCount <= 12,
    'Member count must be between 3 and 12');
  assert(typeof contributionPi === 'number' && Number.isFinite(contributionPi) &&
    contributionPi > 0 && contributionPi <= 1000,
    'Contribution must be more than 0 and at most 1000 Pi');
  // Pi amounts: at most 7 decimal places (Pi's smallest unit precision in practice)
  assert(Math.round(contributionPi * 1e7) === contributionPi * 1e7 ||
    Math.abs(Math.round(contributionPi * 1e7) / 1e7 - contributionPi) < 1e-12,
    'Contribution has too many decimal places');
  assert([7, 14, 30].includes(intervalDays), 'Interval must be 7, 14 or 30 days');
  return { name: name.trim(), memberCount, contributionPi, intervalDays };
}

/** Deterministic PRNG (mulberry32) so a locked shuffle is reproducible/auditable. */
function seededRandom(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/**
 * Lock the rotation order once the group is full.
 * mode 'join' = join order; mode 'shuffle' = seeded shuffle (seed stored on
 * the group so anyone can re-derive and verify the order was not rigged).
 */
function lockRotation(memberUids, mode = 'join', seedString = '') {
  assert(Array.isArray(memberUids) && memberUids.length >= 3, 'Need at least 3 members');
  assert(new Set(memberUids).size === memberUids.length, 'Duplicate members in rotation');
  const order = [...memberUids];
  if (mode === 'shuffle') {
    const rand = seededRandom(hashSeed(seedString || order.join(',')));
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
  } else {
    assert(mode === 'join', 'Rotation mode must be join or shuffle');
  }
  return order;
}

/** One period per member; period i pays rotation[i]. Dates are ISO strings. */
function buildSchedule(rotation, startDateISO, intervalDays) {
  const start = new Date(startDateISO);
  assert(!Number.isNaN(start.getTime()), 'Invalid start date');
  return rotation.map((recipientUid, i) => {
    const due = new Date(start.getTime() + i * intervalDays * 86400000);
    return {
      index: i,
      periodId: `period-${i + 1}`,
      recipientUid,
      dueDate: due.toISOString(),
    };
  });
}

function poolForPeriod(memberCount, contributionPi) {
  return roundPi(memberCount * contributionPi);
}

function roundPi(n) { return Math.round(n * 1e7) / 1e7; }

/**
 * Validate a contribution attempt against group state. Server-side only
 * trust boundary: amount, member and period must all match exactly.
 */
function validateContribution({ group, period, memberUid, amountPi }) {
  assert(group, 'Group not found');
  assert(group.status === 'active', 'Group is not active yet (waiting for members or finished)');
  assert(period, 'Period not found');
  assert(group.members.some(m => m.uid === memberUid), 'Payer is not a member of this group');
  assert(amountPi === group.contributionPi,
    `Amount must be exactly ${group.contributionPi} Pi for this circle`);
  const existing = (period.contributions || []).find(c => c.memberUid === memberUid);
  assert(!existing || existing.status !== 'paid', 'This member already paid for this period');
  return true;
}

/** Summarise one period: who paid, who is pending, pool collected so far. */
function periodLedger(group, period) {
  const paid = new Set((period.contributions || [])
    .filter(c => c.status === 'paid').map(c => c.memberUid));
  const rows = group.members.map(m => ({
    uid: m.uid,
    username: m.username,
    status: paid.has(m.uid) ? 'paid' : 'pending',
    txid: ((period.contributions || []).find(c => c.memberUid === m.uid) || {}).txid || null,
  }));
  return {
    periodId: period.periodId,
    index: period.index,
    recipientUid: period.recipientUid,
    dueDate: period.dueDate,
    rows,
    paidCount: paid.size,
    memberCount: group.members.length,
    collectedPi: roundPi(paid.size * group.contributionPi),
    poolPi: poolForPeriod(group.members.length, group.contributionPi),
    fullyFunded: paid.size === group.members.length,
    payout: period.payout || { status: 'pending', txid: null, amountPi: null, paidAt: null },
  };
}

/** Whole-group ledger across all periods. */
function groupLedger(group) {
  return (group.periods || []).map(p => periodLedger(group, p));
}

/** Current period = first period not fully funded + paid out. */
function currentPeriod(group) {
  if (!group.periods || group.periods.length === 0) return null;
  return group.periods.find(p => {
    const l = periodLedger(group, p);
    return !(l.fullyFunded && l.payout.status === 'paid');
  }) || null;
}

/** On-time / late reputation, visible only inside the group. */
function reputation(group, nowISO = new Date().toISOString()) {
  const now = new Date(nowISO).getTime();
  return group.members.map(m => {
    let onTime = 0, late = 0, missed = 0;
    for (const p of group.periods || []) {
      const c = (p.contributions || []).find(x => x.memberUid === m.uid && x.status === 'paid');
      const due = new Date(p.dueDate).getTime();
      if (c) {
        if (new Date(c.paidAt).getTime() <= due + 86400000) onTime++; else late++;
      } else if (now > due + 86400000) missed++;
    }
    return { uid: m.uid, username: m.username, onTime, late, missed };
  });
}

/**
 * Record a manual payout. App-to-User payments are Testnet-only on Pi
 * Mainnet today, so the operator pays the pool from the app wallet and
 * records the txid here. This must stay honest in the UI: pending until
 * a real txid is recorded, never shown as automatic/trustless.
 */
function recordPayout(group, periodId, { txid, amountPi, paidAt }) {
  const period = (group.periods || []).find(p => p.periodId === periodId);
  assert(period, 'Period not found');
  assert(typeof txid === 'string' && txid.trim().length >= 8, 'A real transaction id (txid) is required');
  const ledger = periodLedger(group, period);
  assert(ledger.fullyFunded, 'Pool is not fully funded yet; payout cannot be recorded');
  assert(amountPi === ledger.poolPi, `Payout must equal the pool (${ledger.poolPi} Pi)`);
  if (period.payout && period.payout.status === 'paid') {
    // Idempotent: same txid re-recorded is a no-op, different txid is an error.
    assert(period.payout.txid === txid.trim(), 'Period already paid out with a different txid');
    return period.payout;
  }
  period.payout = {
    status: 'paid', txid: txid.trim(), amountPi,
    paidAt: paidAt || new Date().toISOString(),
    recipientUid: period.recipientUid,
  };
  return period.payout;
}

module.exports = {
  validateGroupInput, lockRotation, buildSchedule, poolForPeriod, roundPi,
  validateContribution, periodLedger, groupLedger, currentPeriod,
  reputation, recordPayout, hashSeed, seededRandom,
};
