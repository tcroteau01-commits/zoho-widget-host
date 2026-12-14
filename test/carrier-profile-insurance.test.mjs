import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const HTML = readFileSync(new URL('../carrier-profile.html', import.meta.url), 'utf8');

// TMSONBOARD1: the COI card (carrier provided vs agent verified) and the fire-and-forget
// /carrier-approved notify after a Carrier_Risk_Decision save. Same jsdom harness as
// carrier-profile-decision-save.test.mjs. fetchImpl(url, opts) decides each response.
function makeWidget({ addResult = { code: 3000, result: [{}] }, fetchImpl } = {}) {
  const addCalls = [];
  const fetchCalls = [];
  const warnings = [];
  const profileResponse = {
    vendor: { ID: '9001' }, carrierok: {}, ipqs: {}, bank: {},
    account_vendor: { av_id: 'av_1' }, broker_contact_id: 'c_77',
    risk_decisions: [], comments: [], system_recommendation: 'Approve',
  };
  const dom = new JSDOM(HTML, {
    runScripts: 'dangerously',
    url: 'https://tcroteau01-commits.github.io/carrier-profile.html',
    beforeParse(window) {
      window.ZOHO = {
        CREATOR: {
          UTIL: { getInitParams: () => new Promise(() => {}) },
          DATA: {
            getRecords: () => Promise.resolve({ data: [] }),
            addRecords: (args) => { addCalls.push(args); return Promise.resolve(addResult); },
          },
        },
      };
      window.fetch = (url, opts) => {
        fetchCalls.push({ url: String(url), opts: opts || {} });
        if (fetchImpl) {
          const r = fetchImpl(String(url), opts || {});
          if (r) return r;
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve(profileResponse) });
      };
      window.console.warn = (...a) => { warnings.push(a.map(String).join(' ')); };
    },
  });
  return { window: dom.window, addCalls, fetchCalls, warnings };
}

const FIXTURE = {
  carrier_provided: {
    lines: [
      { type: 'auto_liability', insurer: 'Progressive Commercial', policy_number: 'AL-111',
        effective_date: '2026-01-01', expiration_date: '2027-01-01', amount: 1000000, status: 'active' },
      { type: 'cargo', insurer: 'Great West Casualty', policy_number: 'CG-222',
        effective_date: '2026-01-01', expiration_date: '2027-01-01', amount: 100000, status: 'active' },
    ],
    agency: { name: 'Desert Insurance Agency', phone: '602-555-0100', email: 'agent@desertins.com' },
    insured_match: { match: true, reason: 'matches the carrier legal name' },
    issues: [], read_at: '2026-12-10T15:00:00+00:00', read_failed: false, reefer_breakdown: null,
  },
  agent_verified: {
    lines: [
      { type: 'auto_liability', insurer: 'Progressive Commercial', policy_number: 'AL-111',
        effective_date: '2026-01-01', expiration_date: '2027-01-01', amount: 750000, status: 'active' },
      { type: 'cargo', insurer: 'Great West Casualty', policy_number: 'CG-222',
        effective_date: '2026-01-01', expiration_date: '2027-01-01', amount: 100000, status: 'active' },
    ],
    agency: { name: 'Desert Insurance Agency', phone: '602-555-0100', email: 'agent@desertins.com', known: true },
    received_at: '2026-12-11T16:00:00+00:00', document_id: null, document_shared: false,
    reefer_breakdown: null,
  },
  other_received: false,
  differences: [
    { type: 'auto_liability', field: 'amount', carrier_provided: 1000000, agent_verified: 750000 },
  ],
};

function clone(o) { return JSON.parse(JSON.stringify(o)); }
function card(window) { return window.document.getElementById('cp-coi-insurance'); }

test('renders both columns with Insurer / Effective / Expires / Amount / Policy # per line', () => {
  const { window } = makeWidget();
  window.renderCoiInsurance(clone(FIXTURE));
  const el = card(window);
  assert.ok(el, 'the COI card container must exist');
  const cols = el.querySelectorAll('.cp-coi-col');
  assert.equal(cols.length, 2);
  assert.match(cols[0].textContent, /Carrier provided/);
  assert.match(cols[1].textContent, /Agent verified/);
  for (const label of ['Insurer', 'Effective', 'Expires', 'Amount', 'Policy #']) {
    assert.ok(cols[0].textContent.includes(label), 'carrier column missing ' + label);
    assert.ok(cols[1].textContent.includes(label), 'agent column missing ' + label);
  }
  assert.match(cols[0].textContent, /Progressive Commercial/);
  assert.match(cols[0].textContent, /AL-111/);
  assert.match(cols[0].textContent, /\$1,000,000/);
  assert.match(cols[1].textContent, /\$750,000/);
  assert.match(cols[0].textContent, /Auto Liability/);
  assert.match(cols[0].textContent, /Cargo/);
});

test('a difference is highlighted in both columns, matching fields are not', () => {
  const { window } = makeWidget();
  window.renderCoiInsurance(clone(FIXTURE));
  const el = card(window);
  const diffs = el.querySelectorAll('.cp-coi-diff');
  assert.equal(diffs.length, 2, 'the amount cell in each column');
  diffs.forEach((d) => assert.equal(d.getAttribute('data-field'), 'amount'));
  assert.match(el.textContent, /does not match/i);
});

test('empty state when nothing has been read', () => {
  const { window } = makeWidget();
  window.renderCoiInsurance({ carrier_provided: null, agent_verified: null, other_received: false, differences: [] });
  assert.match(card(window).textContent, /No COI read yet/);
  assert.equal(card(window).querySelectorAll('.cp-coi-col').length, 0);
});

test('insured mismatch and edited issues show as warnings', () => {
  const { window } = makeWidget();
  const v = clone(FIXTURE);
  v.carrier_provided.insured_match = { match: false, reason: 'named insured does not match the carrier name or DBA' };
  v.carrier_provided.issues = ['edited: produced with a PDF editor', 'VIN: not given yet for unit 4'];
  window.renderCoiInsurance(v);
  const warns = Array.from(card(window).querySelectorAll('.cp-coi-warn')).map((w) => w.textContent);
  assert.ok(warns.some((t) => /named insured does not match/i.test(t)), warns.join(' | '));
  assert.ok(warns.some((t) => /edited/i.test(t)), warns.join(' | '));
  assert.ok(!warns.some((t) => /VIN/.test(t)), 'non-edit issues are not tamper warnings');
});

test('"Received, not from the agent we asked" when other_received', () => {
  const { window } = makeWidget();
  const v = clone(FIXTURE);
  v.agent_verified = null;
  v.differences = [];
  v.other_received = true;
  window.renderCoiInsurance(v);
  assert.match(card(window).textContent, /Received, not from the agent we asked/);
});

test('agent copy not shared: limits shown, no document link or button', () => {
  const { window } = makeWidget();
  window.renderCoiInsurance(clone(FIXTURE));
  const col = card(window).querySelectorAll('.cp-coi-col')[1];
  assert.match(col.textContent, /\$750,000/);
  assert.equal(col.querySelectorAll('a, button').length, 0);
});

test('no holder text and no dashes in rendered copy', () => {
  const { window } = makeWidget();
  const v = clone(FIXTURE);
  v.agent_verified.document_id = 'abc123';
  v.agent_verified.document_shared = true;
  window.renderCoiInsurance(v);
  const t = card(window).textContent;
  assert.ok(!/holder/i.test(t), 'holder must never be shown');
  assert.ok(!/[–—]/.test(t), 'no em or en dashes');
});

test('the card loads from /carrier-coi with email and vendor_id', async () => {
  const { window, fetchCalls } = makeWidget({
    fetchImpl: (url) => url.includes('/carrier-coi')
      ? Promise.resolve({ ok: true, json: () => Promise.resolve({ insurance: FIXTURE }) })
      : null,
  });
  window.brokerEmail = 'broker@op.com';
  window.vendorId = '9001';
  await window.loadCoiInsurance();
  const call = fetchCalls.find((c) => c.url.includes('/carrier-coi'));
  assert.ok(call);
  assert.match(call.url, /email=broker%40op\.com/);
  assert.match(call.url, /vendor_id=9001/);
  assert.match(card(window).textContent, /AL-111/);
});

test('a /carrier-coi failure leaves a quiet message, never throws', async () => {
  const { window } = makeWidget({
    fetchImpl: (url) => url.includes('/carrier-coi')
      ? Promise.resolve({ ok: false, status: 403, json: () => Promise.resolve({ error: 'Forbidden' }) })
      : null,
  });
  window.brokerEmail = 'broker@op.com';
  window.vendorId = '9001';
  await window.loadCoiInsurance();
  assert.match(card(window).textContent, /not available/i);
});

function primeDecision(window) {
  window.brokerEmail = 'broker@op.com';
  window.vendorId = '9001';
  window.profilePayload = {
    account_vendor: { av_id: 'av_1' }, broker_contact_id: 'c_77',
    system_recommendation: 'Approve', risk_decisions: [],
  };
  window.checklistState = {
    Checklist_COI_Truck_Driver: true, Checklist_Authority_Active: true,
    Checklist_Remittance_Matches: true, Checklist_Identity_Verified_FMCSA: true,
    Checklist_DOT_MC_Match_Pickup: true, Checklist_OOS_HOS_Reviewed: true,
  };
  window.selectedDecision = 'Approve';
  window.document.getElementById('cp-notes').value = 'looks fine';
}

test('approval POST is sent after a successful save, coi_viewed true when the COI was opened', async () => {
  const { window, fetchCalls } = makeWidget();
  primeDecision(window);
  window.cpViewedTypes.coi = true;
  await window.submitDecision();
  const posts = fetchCalls.filter((c) => c.url.endsWith('/carrier-approved'));
  assert.equal(posts.length, 1);
  assert.equal(posts[0].opts.method, 'POST');
  assert.equal(posts[0].opts.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(posts[0].opts.body), { email: 'broker@op.com', vendor_id: '9001', coi_viewed: true });
});

test('coi_viewed is false when the COI was not opened', async () => {
  const { window, fetchCalls } = makeWidget();
  primeDecision(window);
  await window.submitDecision();
  const post = fetchCalls.find((c) => c.url.endsWith('/carrier-approved'));
  assert.equal(JSON.parse(post.opts.body).coi_viewed, false);
});

test('no approval POST when the save fails', async () => {
  const { window, fetchCalls } = makeWidget({ addResult: { code: 3001, message: 'nope' } });
  primeDecision(window);
  await window.submitDecision();
  assert.equal(fetchCalls.filter((c) => c.url.endsWith('/carrier-approved')).length, 0);
});

test('save success is unaffected when the approval POST rejects', async () => {
  const { window, warnings } = makeWidget({
    fetchImpl: (url) => url.endsWith('/carrier-approved') ? Promise.reject(new Error('network down')) : null,
  });
  primeDecision(window);
  await window.submitDecision();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(window.document.getElementById('cp-notes').value, '');
  assert.equal(window.document.getElementById('cp-rail-feedback').textContent, '');
  assert.equal(window.document.getElementById('cp-submit').textContent, 'Save Decision & Update Hiring Status');
  assert.ok(warnings.some((w) => /carrier-approved/.test(w)), 'the failure is logged to the console');
});

test('save success is unaffected when fetch throws synchronously for the approval POST', async () => {
  const { window } = makeWidget({
    fetchImpl: (url) => { if (url.endsWith('/carrier-approved')) throw new Error('boom'); return null; },
  });
  primeDecision(window);
  await window.submitDecision();
  assert.equal(window.document.getElementById('cp-notes').value, '');
  assert.equal(window.document.getElementById('cp-rail-feedback').textContent, '');
});

// Carrier switch race: A's /carrier-coi response lands after the broker moved to carrier B.
function deferredCoiWidget() {
  const pending = {};
  const w = makeWidget({
    fetchImpl: (url) => {
      if (!url.includes('/carrier-coi')) return null;
      const vid = new URL(url).searchParams.get('vendor_id');
      return new Promise((resolve, reject) => { pending[vid] = { resolve, reject }; });
    },
  });
  const respond = (vid, view) => pending[vid].resolve({ ok: true, json: () => Promise.resolve({ insurance: view }) });
  return { ...w, pending, respond };
}

function viewWithPolicy(policy) {
  const v = clone(FIXTURE);
  v.differences = [];
  v.carrier_provided.lines[0].policy_number = policy;
  v.agent_verified.lines[0].policy_number = policy;
  return v;
}

test('switching carriers resets the card and a late response for A never lands on B', async () => {
  const { window, pending, respond } = deferredCoiWidget();
  window.brokerEmail = 'broker@op.com';
  window.vendorId = 'A';
  const loadA = window.loadCoiInsurance();
  // A's earlier render must not linger once B starts loading.
  window.renderCoiInsurance(viewWithPolicy('POLICY-A-OLD'));
  window.vendorId = 'B';
  const loadB = window.loadCoiInsurance();
  assert.ok(!/POLICY-A/.test(card(window).textContent), 'B starts from a reset card');
  assert.match(card(window).textContent, /Loading/);

  respond('B', viewWithPolicy('POLICY-B'));
  await loadB;
  respond('A', viewWithPolicy('POLICY-A'));
  await loadA;
  const t = card(window).textContent;
  assert.match(t, /POLICY-B/);
  assert.ok(!/POLICY-A/.test(t), 'A\'s limits must never show on B');
  assert.ok(pending.A && pending.B);
});

test('a late failure for A does not overwrite B\'s card', async () => {
  const { window, pending, respond } = deferredCoiWidget();
  window.brokerEmail = 'broker@op.com';
  window.vendorId = 'A';
  const loadA = window.loadCoiInsurance();
  window.vendorId = 'B';
  const loadB = window.loadCoiInsurance();
  respond('B', viewWithPolicy('POLICY-B'));
  await loadB;
  pending.A.reject(new Error('timeout'));
  await loadA;
  const t = card(window).textContent;
  assert.match(t, /POLICY-B/);
  assert.ok(!/not available/i.test(t));
});

test('A response landing while B is still loading leaves B on the loading note', async () => {
  const { window, respond } = deferredCoiWidget();
  window.brokerEmail = 'broker@op.com';
  window.vendorId = 'A';
  const loadA = window.loadCoiInsurance();
  window.vendorId = 'B';
  window.loadCoiInsurance();
  respond('A', viewWithPolicy('POLICY-A'));
  await loadA;
  const t = card(window).textContent;
  assert.ok(!/POLICY-A/.test(t));
  assert.match(t, /Loading/);
});
