'use strict';
/* CircleSave frontend. Pi SDK is loaded in index.html from sdk.minepi.com.
   Outside Pi Browser (or with ?demo=1) everything runs in labelled demo mode. */
const $ = s => document.querySelector(s);
const state = { config: null, user: null, accessToken: null, demo: false, groups: [], selected: null };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(path, body) {
  const res = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json',
      ...(state.accessToken ? { Authorization: 'Bearer ' + state.accessToken } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || ('Request failed (' + res.status + ')'));
  return data;
}

function setMode() {
  const inPi = typeof window.Pi !== 'undefined' && !new URLSearchParams(location.search).has('demo');
  state.demo = !inPi || (state.config && state.config.demoMode && !inPi);
  $('#modeBadge').textContent = state.demo ? 'Demo mode'
    : (state.config && state.config.sandbox ? 'Pi Sandbox' : 'Pi Mainnet');
  $('#demoBanner').hidden = !state.demo;
  $('#demoBtn').hidden = !state.demo;
}

let piInitPromise = null;
function piSandbox() {
  // sandbox:true is ONLY for the Pi Sandbox proxy (sandbox.minepi.com framing
  // a localhost dev server). In Pi Browser (pinet.com staging/production)
  // sandbox must be false, otherwise authenticate hangs with no response.
  const ref = document.referrer || '';
  return /sandbox\.minepi\.com/.test(ref) || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
}
function initPi() {
  if (!piInitPromise) {
    // Pi.init is async: authenticate before it settles silently hangs.
    piInitPromise = Promise.resolve(window.Pi.init({ version: '2.0', sandbox: piSandbox() }));
  }
  return piInitPromise;
}
async function signIn() {
  try {
    if (state.demo || typeof window.Pi === 'undefined') return demoSignIn();
    $('#userLine').textContent = 'Opening Pi sign-in… approve in Pi Browser if prompted.';
    await initPi();
    const auth = await Promise.race([
      window.Pi.authenticate(['username', 'payments'], onIncompletePayment),
      new Promise((_, reject) => setTimeout(() => reject(new Error(
        'Pi sign-in timed out. Open this app in Pi Browser via circlesave7914.pinet.com, or in the Pi Sandbox with the localhost dev server.')), 30000)),
    ]);
    state.accessToken = auth.accessToken;
    const { user } = await api('/api/auth/verify', { accessToken: auth.accessToken });
    state.user = user;
    $('#userLine').textContent = 'Signed in as @' + user.username + ' (verified by server).';
    await loadGroups();
  } catch (e) { $('#userLine').textContent = 'Sign-in failed: ' + e.message; }
}

async function demoSignIn() {
  const name = 'demo_' + Math.random().toString(36).slice(2, 7);
  state.accessToken = 'demo:' + name;
  const { user } = await api('/api/auth/verify', { accessToken: state.accessToken });
  state.user = user;
  $('#userLine').textContent = 'Demo sign-in as @' + user.username + ' (simulated, not a real Pi account).';
  await loadGroups();
}

/* Pi calls this during authenticate for a payment that never completed. */
async function onIncompletePayment(payment) {
  try {
    await api('/api/payments/incomplete', { accessToken: state.accessToken, payment });
    await loadGroups();
  } catch (e) { console.warn('Incomplete payment recovery:', e.message); }
}

async function payContribution(group, period) {
  if (!state.user) { $('#userLine').textContent = 'Sign in first, then pay your contribution.'; return; }
  const memo = 'CircleSave contribution: ' + group.name + ' ' + period.periodId;
  const metadata = { groupId: group.id, periodId: period.periodId, memberUid: state.user.uid };
  try {
    if (state.demo || typeof window.Pi === 'undefined') {
      const paymentId = 'demo-payment-' + Date.now();
      await api('/api/payments/approve', { paymentId, groupId: group.id, periodId: period.periodId, amountPi: group.contributionPi });
      const done = await api('/api/payments/complete', { paymentId, txid: 'DEMO-TXID-NOT-REAL-' + Date.now() });
      selectGroup(done.group);
      $('#formMsg').textContent = 'Demo contribution recorded (simulated payment, no real Pi moved).';
      return;
    }
    window.Pi.createPayment(
      { amount: group.contributionPi, memo, metadata },
      {
        onReadyForServerApproval: async paymentId => {
          await api('/api/payments/approve', { paymentId, groupId: group.id, periodId: period.periodId, amountPi: group.contributionPi });
        },
        onReadyForServerCompletion: async (paymentId, txid) => {
          const done = await api('/api/payments/complete', { paymentId, txid });
          selectGroup(done.group);
        },
        onCancel: () => { $('#formMsg').textContent = 'Payment cancelled. Nothing was charged.'; },
        onError: (error) => { $('#formMsg').textContent = 'Payment error: ' + (error && error.message ? error.message : error); },
      });
  } catch (e) { $('#formMsg').textContent = e.message; }
}

function periodHtml(group, period) {
  const isCurrent = group.currentPeriodId === period.periodId;
  const myRow = state.user && period.rows.find(r => r.uid === state.user.uid);
  const canPay = isCurrent && myRow && myRow.status === 'pending';
  const payout = period.payout.status === 'paid'
    ? '<span class="pill">Payout paid</span> <code>' + esc(period.payout.txid) + '</code>'
    : '<span class="pill pending">Payout pending</span>';
  return '<div class="period"><strong>Period ' + (period.index + 1) + '</strong> — pool ' +
    period.poolPi + ' Pi to @' + esc(period.recipientUsername) +
    ' <span class="muted">(due ' + new Date(period.dueDate).toLocaleDateString() + ')</span><br>' +
    '<span class="muted">' + period.paidCount + '/' + period.memberCount + ' contributed · ' +
    period.collectedPi + ' Pi collected</span> ' + payout +
    '<table>' + period.rows.map(r =>
      '<tr><td>@' + esc(r.username) + '</td><td>' +
      (r.status === 'paid' ? '<span class="pill">paid</span>' : '<span class="pill pending">pending</span>') +
      '</td></tr>').join('') + '</table>' +
    (canPay ? '<button class="primary" data-pay="' + esc(period.periodId) + '">Pay contribution (' +
      group.contributionPi + ' Pi)</button>' : '') + '</div>';
}

function selectGroup(group) {
  state.selected = group;
  $('#detail').hidden = false;
  $('#detailTitle').textContent = group.name;
  $('#detailMeta').textContent =
    group.members.length + '/' + group.memberCount + ' members · ' + group.contributionPi +
    ' Pi per period · pool ' + group.poolPi + ' Pi · invite code ' + group.inviteCode +
    ' · ' + group.status;
  $('#rotation').innerHTML = group.rotation.length
    ? group.rotation.map(r => '<li>@' + esc(r.username) + '</li>').join('')
    : '<li>Order locks when the circle is full</li>';
  $('#ledger').innerHTML = group.ledger.length
    ? group.ledger.map(p => periodHtml(group, p)).join('')
    : '<p class="muted">The ledger starts once the circle is full.</p>';
  $('#members').innerHTML = group.reputation.map(r =>
    '<p>@' + esc(r.username) + ' <span class="muted">on time ' + r.onTime +
    ' · late ' + r.late + ' · missed ' + r.missed + '</span></p>').join('');
  document.querySelectorAll('[data-pay]').forEach(btn => btn.addEventListener('click', () => {
    const period = group.ledger.find(p => p.periodId === btn.dataset.pay);
    payContribution(group, period);
  }));
  updateDueBanner();
  $('#detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function updateDueBanner() {
  const banner = $('#dueBanner');
  if (!state.user) { banner.hidden = true; return; }
  const due = [];
  for (const g of state.groups) {
    const cur = g.ledger.find(p => p.periodId === g.currentPeriodId);
    if (cur && cur.rows.some(r => r.uid === state.user.uid && r.status === 'pending')) {
      due.push(g.name + ' (due ' + new Date(cur.dueDate).toLocaleDateString() + ')');
    }
  }
  banner.hidden = due.length === 0;
  banner.textContent = due.length ? 'Your contribution is still pending in: ' + due.join(', ') : '';
}

async function loadGroups() {
  const { groups } = await api('/api/groups');
  state.groups = groups;
  $('#groups').innerHTML = groups.length ? groups.map(g =>
    '<button class="card" data-group="' + esc(g.id) + '"><strong>' + esc(g.name) + '</strong> ' +
    '<span class="pill ' + (g.status === 'forming' ? 'forming' : '') + '">' + esc(g.status) + '</span>' +
    '<div class="meta">' + g.members.length + '/' + g.memberCount + ' members · ' +
    g.contributionPi + ' Pi per period · pool ' + g.poolPi + ' Pi · invite ' + esc(g.inviteCode) +
    '</div></button>').join('')
    : '<p class="muted">No circles yet. Start the first one below.</p>';
  document.querySelectorAll('[data-group]').forEach(el => el.addEventListener('click', () =>
    selectGroup(state.groups.find(g => g.id === el.dataset.group))));
  updateDueBanner();
}

$('#signInBtn').addEventListener('click', signIn);
$('#demoBtn').addEventListener('click', demoSignIn);
$('#createForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!state.user) { $('#formMsg').textContent = 'Sign in first to create a circle.'; return; }
  const f = new FormData(e.target);
  try {
    const { group } = await api('/api/groups', {
      name: f.get('name'), memberCount: Number(f.get('memberCount')),
      contributionPi: Number(f.get('contributionPi')), intervalDays: Number(f.get('intervalDays')),
      rotationMode: f.get('rotationMode'),
    });
    $('#formMsg').textContent = 'Circle created. Share invite code ' + group.inviteCode + ' with your group.';
    await loadGroups(); selectGroup(group);
  } catch (err) { $('#formMsg').textContent = err.message; }
});
$('#joinForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!state.user) { $('#formMsg').textContent = 'Sign in first to join a circle.'; return; }
  try {
    const { group } = await api('/api/groups/join', { inviteCode: new FormData(e.target).get('inviteCode') });
    $('#formMsg').textContent = 'Joined ' + group.name + '.';
    await loadGroups(); selectGroup(group);
  } catch (err) { $('#formMsg').textContent = err.message; }
});

(async () => {
  try { state.config = await api('/api/config'); } catch { state.config = null; }
  setMode();
  if (typeof window.Pi !== 'undefined' && !state.demo) initPi().catch(() => {});
  await loadGroups().catch(e => { $('#groups').innerHTML = '<p class="muted">' + esc(e.message) + '</p>'; });
})();
