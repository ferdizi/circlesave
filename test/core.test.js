'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const core = require('../lib/core');
const store = require('../lib/store');

const members = ['a', 'b', 'c', 'd'].map(uid => ({ uid, username: 'user_' + uid }));

function activeGroup() {
  const owner = store.upsertUser('t-owner', 't_owner');
  const g = store.createGroup({ owner, name: 'Test Circle', memberCount: 4,
    contributionPi: 5, intervalDays: 7, rotationMode: 'join',
    startDate: '2027-01-01T00:00:00.000Z' });
  ['t-b', 't-c', 't-d'].forEach(uid => store.joinGroup(g, store.upsertUser(uid, uid)));
  return g;
}

test('validateGroupInput accepts a sane circle and rejects bad input', () => {
  assert.equal(core.validateGroupInput({ name: 'Neighbours', memberCount: 5, contributionPi: 2.5, intervalDays: 30 }).name, 'Neighbours');
  assert.throws(() => core.validateGroupInput({ name: 'x', memberCount: 5, contributionPi: 1, intervalDays: 7 }));
  assert.throws(() => core.validateGroupInput({ name: 'Okay name', memberCount: 2, contributionPi: 1, intervalDays: 7 }));
  assert.throws(() => core.validateGroupInput({ name: 'Okay name', memberCount: 13, contributionPi: 1, intervalDays: 7 }));
  assert.throws(() => core.validateGroupInput({ name: 'Okay name', memberCount: 5, contributionPi: 0, intervalDays: 7 }));
  assert.throws(() => core.validateGroupInput({ name: 'Okay name', memberCount: 5, contributionPi: 1, intervalDays: 3 }));
});

test('rotation: join order preserved, shuffle is a reproducible permutation', () => {
  assert.deepEqual(core.lockRotation(['a', 'b', 'c'], 'join'), ['a', 'b', 'c']);
  const s1 = core.lockRotation(['a', 'b', 'c', 'd', 'e'], 'shuffle', 'group-1CODE');
  const s2 = core.lockRotation(['a', 'b', 'c', 'd', 'e'], 'shuffle', 'group-1CODE');
  assert.deepEqual(s1, s2); // same seed, same order: auditable
  assert.deepEqual([...s1].sort(), ['a', 'b', 'c', 'd', 'e']); // everyone exactly once
  assert.throws(() => core.lockRotation(['a', 'a', 'b'], 'join'));
});

test('schedule: one period per member, recipient rotates, dates step by interval', () => {
  const sched = core.buildSchedule(['a', 'b', 'c'], '2027-01-01T00:00:00.000Z', 7);
  assert.equal(sched.length, 3);
  assert.deepEqual(sched.map(p => p.recipientUid), ['a', 'b', 'c']);
  assert.equal(sched[1].dueDate, '2027-01-08T00:00:00.000Z');
  assert.equal(core.poolForPeriod(4, 5), 20);
  assert.equal(core.poolForPeriod(3, 0.1), 0.3); // no float dust
});

test('group activates and locks rotation only when full', () => {
  const owner = store.upsertUser('f-owner', 'f_owner');
  const g = store.createGroup({ owner, name: 'Forming Circle', memberCount: 3,
    contributionPi: 1, intervalDays: 7 });
  assert.equal(g.status, 'forming');
  store.joinGroup(g, store.upsertUser('f-b', 'f_b'));
  assert.equal(g.status, 'forming');
  store.joinGroup(g, store.upsertUser('f-c', 'f_c'));
  assert.equal(g.status, 'active');
  assert.equal(g.periods.length, 3);
  assert.throws(() => store.joinGroup(g, store.upsertUser('f-d', 'f_d')), /full and locked/);
  // Re-joining as an existing member is a harmless no-op.
  assert.equal(store.joinGroup(g, owner).members.length, 3);
});

test('contribution validation: member, exact amount, no double-pay', () => {
  const g = activeGroup();
  const period = g.periods[0];
  assert.equal(core.validateContribution({ group: g, period, memberUid: 't-b', amountPi: 5 }), true);
  assert.throws(() => core.validateContribution({ group: g, period, memberUid: 'outsider', amountPi: 5 }), /not a member/);
  assert.throws(() => core.validateContribution({ group: g, period, memberUid: 't-b', amountPi: 4.9 }), /exactly 5/);
});

test('approve/complete are idempotent; paid only after complete', () => {
  const g = activeGroup();
  const args = { paymentId: 'pay-1', groupId: g.id, periodId: 'period-1', memberUid: 't-b', amountPi: 5 };
  const first = store.approvePayment(args);
  const retry = store.approvePayment(args); // Pi retries approve callbacks
  assert.equal(first.alreadyExisted, false);
  assert.equal(retry.alreadyExisted, true);
  // Approved but not completed: ledger still shows pending.
  let ledger = core.periodLedger(g, g.periods[0]);
  assert.equal(ledger.rows.find(r => r.uid === 't-b').status, 'pending');
  const done = store.completePayment({ paymentId: 'pay-1', txid: 'tx-abc' });
  const doneRetry = store.completePayment({ paymentId: 'pay-1', txid: 'tx-abc' });
  assert.equal(done.alreadyExisted, false);
  assert.equal(doneRetry.alreadyExisted, true);
  assert.throws(() => store.completePayment({ paymentId: 'pay-1', txid: 'tx-DIFFERENT' }), /different txid/);
  ledger = core.periodLedger(g, g.periods[0]);
  assert.equal(ledger.rows.find(r => r.uid === 't-b').status, 'paid');
  assert.equal(ledger.paidCount, 1);
  assert.equal(ledger.collectedPi, 5);
  assert.equal(ledger.fullyFunded, false);
  // Double contribution for the same period is rejected at approve time.
  assert.throws(() => store.approvePayment({ ...args, paymentId: 'pay-2' }), /already paid/);
  assert.throws(() => store.completePayment({ paymentId: 'never-approved', txid: 'x' }), /Unknown paymentId/);
});

test('ledger + payout: pending until fully funded, then paid with txid, idempotent', () => {
  const g = activeGroup();
  g.members.forEach((m, i) => {
    store.approvePayment({ paymentId: 'lp-' + i, groupId: g.id, periodId: 'period-1', memberUid: m.uid, amountPi: 5 });
    store.completePayment({ paymentId: 'lp-' + i, txid: 'tx-' + i });
  });
  const ledger = core.periodLedger(g, g.periods[0]);
  assert.equal(ledger.fullyFunded, true);
  assert.equal(ledger.poolPi, 20);
  assert.equal(ledger.payout.status, 'pending'); // honest until operator pays
  assert.throws(() => core.recordPayout(g, 'period-1', { txid: 'payout-tx-1', amountPi: 19 }), /must equal the pool/);
  const payout = core.recordPayout(g, 'period-1', { txid: 'payout-tx-1', amountPi: 20 });
  assert.equal(payout.status, 'paid');
  assert.equal(core.recordPayout(g, 'period-1', { txid: 'payout-tx-1', amountPi: 20 }).txid, 'payout-tx-1');
  assert.throws(() => core.recordPayout(g, 'period-1', { txid: 'payout-tx-OTHER', amountPi: 20 }), /different txid/);
  // Current period advances once period 1 is funded and paid out.
  assert.equal(core.currentPeriod(g).periodId, 'period-2');
});

test('payout cannot be recorded before the pool is fully funded', () => {
  const g = activeGroup();
  assert.throws(() => core.recordPayout(g, 'period-1', { txid: 'early-tx-1', amountPi: 20 }), /not fully funded/);
});

test('reputation counts on-time, late and missed', () => {
  const g = { members, periods: [{
    periodId: 'period-1', index: 0, recipientUid: 'a', dueDate: '2027-01-01T00:00:00.000Z',
    contributions: [
      { memberUid: 'a', status: 'paid', paidAt: '2027-01-01T12:00:00.000Z' },
      { memberUid: 'b', status: 'paid', paidAt: '2027-01-10T00:00:00.000Z' },
    ],
    payout: { status: 'pending' },
  }] };
  const rep = core.reputation(g, '2027-01-20T00:00:00.000Z');
  assert.deepEqual(rep.map(r => [r.onTime, r.late, r.missed]),
    [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 1]]);
});
