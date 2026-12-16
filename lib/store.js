'use strict';
/**
 * In-memory store for the MVP/demo. Production must swap this for Postgres
 * (see README) — the interface is deliberately small so that swap is local.
 * Payment records are keyed by Pi paymentId; approve/complete are idempotent
 * because Pi retries those callbacks.
 */
const core = require('./core');

let seq = 100;
const nextId = p => `${p}-${++seq}`;
const inviteCode = () => Math.random().toString(36).slice(2, 8).toUpperCase();

const users = new Map();       // uid -> {uid, username}
const groups = new Map();      // id -> group
const payments = new Map();    // paymentId -> payment record

function upsertUser(uid, username) {
  const u = { uid, username };
  users.set(uid, u);
  return u;
}

function createGroup({ owner, name, memberCount, contributionPi, intervalDays, rotationMode, startDate }) {
  const v = core.validateGroupInput({ name, memberCount, contributionPi, intervalDays });
  const group = {
    id: nextId('group'),
    inviteCode: inviteCode(),
    ...v,
    rotationMode: rotationMode === 'shuffle' ? 'shuffle' : 'join',
    startDate: startDate || new Date().toISOString(),
    status: 'forming', // forming -> active (full, rotation locked) -> finished
    members: [{ uid: owner.uid, username: owner.username }],
    rotation: [],
    periods: [],
    createdAt: new Date().toISOString(),
  };
  groups.set(group.id, group);
  maybeActivate(group);
  return group;
}

function joinGroup(group, user) {
  if (group.members.some(m => m.uid === user.uid)) return group; // idempotent re-join
  if (group.status !== 'forming') throw new Error('This circle is already full and locked');
  if (group.members.length >= group.memberCount) throw new Error('This circle is full');
  group.members.push({ uid: user.uid, username: user.username });
  maybeActivate(group);
  return group;
}

function maybeActivate(group) {
  if (group.status === 'forming' && group.members.length === group.memberCount) {
    group.rotation = core.lockRotation(
      group.members.map(m => m.uid), group.rotationMode, group.id + group.inviteCode);
    group.periods = core.buildSchedule(group.rotation, group.startDate, group.intervalDays)
      .map(p => ({ ...p, contributions: [], payout: { status: 'pending', txid: null, amountPi: null, paidAt: null } }));
    group.status = 'active';
  }
}

function findByInvite(code) {
  return [...groups.values()].find(g => g.inviteCode === String(code || '').trim().toUpperCase()) || null;
}

/**
 * Record/approve a payment intent. Idempotent by paymentId: a retried
 * approve callback returns the existing record unchanged.
 */
function approvePayment({ paymentId, groupId, periodId, memberUid, amountPi }) {
  if (payments.has(paymentId)) return { payment: payments.get(paymentId), alreadyExisted: true };
  const group = groups.get(groupId);
  const period = group && group.periods.find(p => p.periodId === periodId);
  core.validateContribution({ group, period, memberUid, amountPi });
  const payment = {
    paymentId, groupId, periodId, memberUid, amountPi,
    status: 'approved', txid: null, createdAt: new Date().toISOString(), completedAt: null,
  };
  payments.set(paymentId, payment);
  return { payment, alreadyExisted: false };
}

/**
 * Complete a payment: only now is the contribution marked paid.
 * Idempotent: completing twice with the same txid is a no-op success;
 * a different txid for the same paymentId is rejected.
 */
function completePayment({ paymentId, txid }) {
  const payment = payments.get(paymentId);
  if (!payment) throw new Error('Unknown paymentId; approve must happen before complete');
  if (!txid || typeof txid !== 'string') throw new Error('txid is required to complete a payment');
  if (payment.status === 'completed') {
    if (payment.txid !== txid) throw new Error('Payment already completed with a different txid');
    return { payment, alreadyExisted: true };
  }
  const group = groups.get(payment.groupId);
  const period = group.periods.find(p => p.periodId === payment.periodId);
  const existing = period.contributions.find(c => c.memberUid === payment.memberUid);
  if (!existing || existing.status !== 'paid') {
    const row = {
      memberUid: payment.memberUid, amountPi: payment.amountPi,
      status: 'paid', txid, paymentId, paidAt: new Date().toISOString(),
    };
    if (existing) Object.assign(existing, row); else period.contributions.push(row);
  }
  payment.status = 'completed';
  payment.txid = txid;
  payment.completedAt = new Date().toISOString();
  return { payment, alreadyExisted: false };
}

function publicGroup(group) {
  const nameOf = uid => (group.members.find(m => m.uid === uid) || {}).username || uid;
  return {
    id: group.id, inviteCode: group.inviteCode, name: group.name,
    memberCount: group.memberCount, contributionPi: group.contributionPi,
    intervalDays: group.intervalDays, rotationMode: group.rotationMode,
    status: group.status, startDate: group.startDate,
    members: group.members,
    rotation: group.rotation.map(uid => ({ uid, username: nameOf(uid) })),
    poolPi: core.poolForPeriod(group.memberCount, group.contributionPi),
    ledger: core.groupLedger(group).map(l => ({ ...l, recipientUsername: nameOf(l.recipientUid) })),
    currentPeriodId: (core.currentPeriod(group) || {}).periodId || null,
    reputation: core.reputation(group),
  };
}

/** Seed demo data so the app is explorable without Pi Browser. Labelled demo. */
function seedDemo() {
  if (groups.size) return;
  const demo = ['demo_ana', 'demo_budi', 'demo_citra', 'demo_dodi']
    .map(u => upsertUser('uid-' + u, u));
  const g = createGroup({
    owner: demo[0], name: 'Demo Circle - Neighbours', memberCount: 4,
    contributionPi: 5, intervalDays: 7, rotationMode: 'join',
    startDate: new Date(Date.now() - 86400000).toISOString(),
  });
  demo.slice(1).forEach(u => joinGroup(g, u));
  // Period 1: three of four paid (demo records, clearly fake txids).
  demo.slice(0, 3).forEach((u, i) => {
    const pid = `demo-payment-${i + 1}`;
    approvePayment({ paymentId: pid, groupId: g.id, periodId: 'period-1', memberUid: u.uid, amountPi: 5 });
    completePayment({ paymentId: pid, txid: `DEMO-TXID-NOT-REAL-${i + 1}` });
  });
  const open = createGroup({
    owner: demo[1], name: 'Demo Circle - Open Seats', memberCount: 6,
    contributionPi: 2, intervalDays: 30, rotationMode: 'shuffle',
  });
  joinGroup(open, demo[2]);
}

module.exports = {
  users, groups, payments, upsertUser, createGroup, joinGroup,
  findByInvite, approvePayment, completePayment, publicGroup, seedDemo,
};
