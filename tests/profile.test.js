// tests/profile.test.js
// The profile an analyst reads. Pure render, so every branch is testable
// without a browser -- and the branches that matter are the empty ones, because
// a real submission arrives with almost nothing filled in.
const { test } = require('node:test');
const assert = require('node:assert');
const P = require('../customer-profile.js');

const BASE = {
  submission_id: '4455', customer_name: 'C.H. ROBINSON', broker: 'Meridian Freight',
  status: 'Awaiting Credit Decision',
  contacts: { poc: 'Dana Reed', email: 'dana@chrobinson.com',
              billing_poc: 'Aisha Khan', billing_email: 'ap@chrobinson.com' },
  engine: null, identity: null, summary: null, fv_debtor: null,
  fv_candidates: [], priors: [], priors_unavailable: false, can_act: true
};

test('an empty profile still renders', () => {
  const html = P.render(BASE);
  assert.ok(html.includes('C.H. ROBINSON'));
  assert.ok(html.includes('Meridian Freight'));
});

test('the engine verdict and its reasons are shown', () => {
  const html = P.render(Object.assign({}, BASE, {
    engine: { suggested: 'review_required', limit: null,
              reasons: ['more than one Creditsafe match'], engine_version: 'v1' } }));
  assert.ok(html.includes('more than one Creditsafe match'));
});

test('a suggested limit is shown as money, not a raw number', () => {
  const html = P.render(Object.assign({}, BASE, {
    engine: { suggested: 'auto_approve', limit: 15000, reasons: [], engine_version: 'v1' } }));
  assert.ok(html.includes('$15,000'));
});

test('FactorView candidates render as a picker when unbound', () => {
  const html = P.render(Object.assign({}, BASE, { fv_candidates: [
    { company_id: '2030', name: 'C.H. ROBINSON', buy_limit: 397500, restricted: false,
      is_active: true, state: 'IL' } ] }));
  assert.ok(html.includes('$397,500'));
  assert.ok(html.includes('data-fv-pick="2030"'));
});

test('restricted is called out, because it is the deny signal', () => {
  const html = P.render(Object.assign({}, BASE, { fv_debtor:
    { company_id: '77', name: 'ACME', buy_limit: 5000, restricted: true,
      is_active: true, state: 'TX' } }));
  assert.ok(/[Rr]estricted/.test(html));
});

test('a viewer sees the page but no action controls', () => {
  const html = P.render(Object.assign({}, BASE, { can_act: false, fv_candidates: [
    { company_id: '2030', name: 'X', buy_limit: 0, restricted: false,
      is_active: true, state: '' } ] }));
  assert.ok(!html.includes('data-fv-pick='));
  assert.ok(!html.includes('data-cs-pick='));
});

test('other clients limits render with the broker name', () => {
  const html = P.render(Object.assign({}, BASE, { priors: [
    { submission_id: '1', broker: 'Cascade Logistics', limit: 25000, decided_at: '' } ] }));
  assert.ok(html.includes('Cascade Logistics'));
  assert.ok(html.includes('$25,000'));
});

test('an unavailable priors section says so rather than showing none', () => {
  const html = P.render(Object.assign({}, BASE, { priors_unavailable: true }));
  assert.ok(/unavailable/i.test(html));
});

test('a hostile customer name cannot inject markup', () => {
  const html = P.render(Object.assign({}, BASE, {
    customer_name: '<img src=x onerror=alert(1)>' }));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('&lt;img'));
});

test('a hostile broker name and engine reason are escaped too', () => {
  const html = P.render(Object.assign({}, BASE, {
    broker: '<script>a</script>',
    engine: { suggested: 'review_required', limit: null,
              reasons: ['<script>b</script>'], engine_version: 'v1' } }));
  assert.ok(!html.includes('<script>a'));
  assert.ok(!html.includes('<script>b'));
});

test('a bound identity shows the report section instead of the picker', () => {
  const html = P.render(Object.assign({}, BASE, {
    identity: { connect_id: 'US1', fv_debtor_id: '2030', not_in_creditsafe: false },
    summary: { scored: true, score: 72, grade: 'A', recommended_limit: 1000000,
               active_trade_lines: 841, dbt: 5, established_year: 1969,
               address_type: 'Street Address' } }));
  assert.ok(!html.includes('data-cs-pick='));
  assert.ok(html.includes('841'));
});

test('a customer recorded as absent from Creditsafe says so', () => {
  const html = P.render(Object.assign({}, BASE, {
    identity: { connect_id: null, fv_debtor_id: null, not_in_creditsafe: true } }));
  assert.ok(/not in Creditsafe/i.test(html));
});

// --- every binding an analyst can set, they can take back -------------------
//
// A binding is not a display preference. "Not in Creditsafe" stops the engine
// searching for this customer forever; a wrong Connect ID points every future
// submission at another company's credit file. Both were one click with no way
// back, and for a customer OperFi has never funded there was no other control
// on the page either.

test('marking a customer absent from Creditsafe can be undone', () => {
  const html = P.render(Object.assign({}, BASE, {
    identity: { connect_id: null, fv_debtor_id: null, not_in_creditsafe: true } }));
  assert.ok(html.includes('data-cs-unabsent='));
});

test('a bound Creditsafe company can be unpinned and picked again', () => {
  const html = P.render(Object.assign({}, BASE, {
    identity: { connect_id: 'US1', fv_debtor_id: '2030', not_in_creditsafe: false } }));
  assert.ok(html.includes('data-cs-clear='));
});

// --- a stale verdict must not read like a current one ----------------------
//
// 🚨 The submit-time read is not merely old. It says "no Creditsafe record
// found" about a company whose full credit file is on the same page, because it
// ran before anyone confirmed which company this is.

test('a submit-time verdict is labelled as pre-confirmation', () => {
  const html = P.render(Object.assign({}, BASE, { engine: {
    suggested: 'review_required', limit: null, engine_version: 'v1',
    reasons: ['no Creditsafe record found'], note: null,
    at: '2026-09-25T14:56:51Z' } }));
  assert.ok(/before the company was confirmed/i.test(html));
  assert.ok(/confirmed which company this is/i.test(html));
});

test('a re-run verdict says so and drops the warning', () => {
  const html = P.render(Object.assign({}, BASE, { engine: {
    suggested: 'auto_approve', limit: 30000, engine_version: 'v1', reasons: [],
    note: 'RE-EVALUATED after the identity was confirmed',
    at: '2026-09-25T16:20:00Z' } }));
  assert.ok(/After the identity was confirmed/i.test(html));
  assert.ok(!/confirmed which company this is/i.test(html));
  assert.ok(html.includes('$30,000'));
});

// --- internal notes and the audit trail -------------------------------------
//
// Tom, 2026-09-25: "so the team can see who made an approval or request on
// something and if they made an approval or an exception to add a note...
// Internal audit control would be great!"

const AUDIT = {
  notes: [
    { author: 'pat@operfi.com', kind: 'exception', at: '2026-09-25T22:10:00Z',
      body: 'Approved at 30k despite only 2 refs back. Owner confirmed by phone.' },
    { author: 'sam@operfi.com', kind: 'note', at: '2026-09-25T21:02:00Z',
      body: 'Called AP, they confirmed the billing address.' }
  ],
  activity: [
    { at: '2026-09-25T22:11:00Z', actor: 'pat@operfi.com',
      action: 'Decision: Approved', detail: '$30,000', note: '' },
    { at: '2026-09-25T20:30:00Z', actor: 'sam@operfi.com',
      action: 'Identity confirmed the Creditsafe company',
      detail: 'US10373976', note: '' }
  ]
};

test('the trail names who did what, and when', () => {
  const html = P.render(Object.assign({}, BASE, AUDIT));
  assert.ok(html.includes('Internal Notes and Audit'));
  assert.ok(html.includes('pat@operfi.com'));
  assert.ok(html.includes('sam@operfi.com'));
  assert.ok(html.includes('Decision: Approved'));
  assert.ok(html.includes('$30,000'));
  assert.ok(html.includes('2026-09-25 22:11 UTC'));
});

test('an exception does not read like an ordinary note', () => {
  // It is the row somebody comes looking for six months later.
  const html = P.render(Object.assign({}, BASE, AUDIT));
  assert.ok(html.includes('cp-entry-exception'));
  assert.ok(html.includes('EXCEPTION'));
});

test('the page says notes are permanent before anyone writes one', () => {
  // 🚨 Someone who expects to tidy a note later writes a different note than
  // someone who knows it is permanent.
  const html = P.render(Object.assign({}, BASE, AUDIT));
  assert.ok(/permanent/i.test(html));
  assert.ok(/add another/i.test(html));
});

test('a viewer reads the trail but cannot write to it', () => {
  const html = P.render(Object.assign({}, BASE, AUDIT, { can_act: false }));
  assert.ok(html.includes('Internal Notes and Audit'));
  assert.ok(html.includes('pat@operfi.com'));
  assert.ok(!html.includes('data-note='));
});

test('an untouched submission says so rather than showing an empty box', () => {
  const html = P.render(Object.assign({}, BASE, { notes: [], activity: [] }));
  assert.ok(/Nothing has been done to this submission yet/i.test(html));
});

test('a hostile note cannot inject markup', () => {
  // The body is free text typed by a person and replayed to every other person.
  const html = P.render(Object.assign({}, BASE, {
    notes: [{ author: '<script>a</script>', kind: 'note',
              body: '<script>b</script>', at: '2026-09-25T22:10:00Z' }],
    activity: [{ at: '2026-09-25T22:11:00Z', actor: '<script>c</script>',
                 action: '<script>d</script>', detail: '', note: '' }] }));
  ['a', 'b', 'c', 'd'].forEach((x) => assert.ok(!html.includes('<script>' + x)));
});

// --- the injected stylesheet must not touch the host page -------------------

test('every injected rule is scoped to the profile', () => {
  // 🚨 THE BUG THIS EXISTS FOR. injectStyles() appends to the HOST page's head,
  // and the profile's CSS declared a bare `.btn.primary { background:#F97316 }`.
  // The drawer uses that same class and defines it #272727, so opening a profile
  // once silently turned every primary button on the page orange until reload --
  // Tom: "why do some detail panes show black and others are orange?... i feel
  // like im going crazy." Same specificity, later in the document, so it won.
  //
  // Captured by RUNNING injectStyles, not by regexing the source: the first
  // check did regex it, matched the wrong slice, and reported zero leaks.
  let captured = '';
  const realDoc = global.document;
  global.document = {
    getElementById: () => null,
    createElement: () => ({ set textContent(v) { captured = v; }, id: '' }),
    head: { appendChild: () => {} }
  };
  try { P.injectStyles(); } finally { global.document = realDoc; }

  const selectors = [];
  captured.replace(/([^{}]+)\{[^}]*\}/g, (_, sel) => {
    sel.split(',').forEach((s) => {
      s = s.trim();
      if (s && s[0] !== '@' && !s.startsWith('to')) { selectors.push(s); }
    });
    return '';
  });
  assert.ok(selectors.length > 50, 'stylesheet did not parse');
  const leaks = selectors.filter((s) => !s.includes('.cp-'));
  assert.deepStrictEqual(leaks, [],
    'these rules escape the profile and restyle the host page');
});

// --- the fraud read, which must match the detail pane's ---------------------

const FRAUD = {
  domain: { risk: 'high',
    reasons: ["Email domain yearstrade.com (2 years 7 months old) doesn't match " +
              'the website yearsbuildingmaterials.com (6 months old)'],
    email_domain: 'yearstrade.com', website_domain: 'yearsbuildingmaterials.com',
    domain_mismatch: true, domain_age_human: '2 years 7 months',
    email_domain_age_human: '2 years 7 months',
    website_domain_age_human: '6 months', website_domain_age_days: 202,
    disposable: false, email_valid: true, unknown: false },
  phone: { number: '(678) 848 2726', valid: true, voip: true, line_type: 'VOIP',
           carrier: 'Bandwidth', risk_band: 'medium' }
};

test('the fraud read appears on the profile at all', () => {
  // 🚨 Tom saw HIGH RISK with named reasons in the drawer and NOTHING here for
  // the same customer. An analyst who reads only this page concludes they are
  // clean, which is worse than either surface alone.
  const html = P.render(Object.assign({}, BASE, { fraud: FRAUD }));
  assert.ok(html.includes('Fraud and Data Checks'));
  assert.ok(/High risk/i.test(html));
  assert.ok(html.includes('yearstrade.com'));
});

test('both domains are aged, and named', () => {
  // Tom: "It's checking 3 years but for which domain?... i still want to know
  // the age of both of them." The website domain was the young one.
  const html = P.render(Object.assign({}, BASE, { fraud: FRAUD }));
  assert.ok(html.includes('Email Domain Age'));
  assert.ok(html.includes('Website Domain Age'));
  assert.ok(html.includes('2 years 7 months'));
  assert.ok(html.includes('6 months'));
});

test('matching domains say so rather than showing a dash', () => {
  const html = P.render(Object.assign({}, BASE, { fraud: { domain: Object.assign(
    {}, FRAUD.domain, { domain_mismatch: false, website_domain_age_human: '' }) } }));
  assert.ok(html.includes('same domain'));
});

test('a website with no email shows its own age, not "same domain"', () => {
  // SITEAGE1: UW prospect checks arrive with a website and no contact email.
  const html = P.render(Object.assign({}, BASE, { fraud: { domain: Object.assign(
    {}, FRAUD.domain, { email_domain: '', email_domain_age_human: '', domain_age_human: '',
      domain_mismatch: false, website_domain: 'swiftlogixs.com',
      website_domain_age_human: '20 days ago' }) } }));
  assert.ok(html.includes('20 days ago'));
  assert.ok(!html.includes('same domain'));
  assert.ok(!/Domains Match<\/div><div class="field-val">Yes/.test(html));
});

// CREDITRDAP1 (Tom 2026-12-11, Belfiore Cheese): IPQS capped, no email age, and the
// website column said "same domain" -- pointing at an age that did not exist.
test('same domain with no email age says not checked, not "same domain"', () => {
  const html = P.render(Object.assign({}, BASE, { fraud: { domain: Object.assign(
    {}, FRAUD.domain, { domain_mismatch: false, website_domain: 'yearstrade.com',
      email_domain_age_human: '', domain_age_human: '', website_domain_age_human: '',
      risk: 'unknown', unknown: true }) } }));
  assert.ok(!html.includes('same domain'));
  assert.ok(html.includes('not checked'));
});

test('an age from the domain registry is labelled as such', () => {
  const html = P.render(Object.assign({}, BASE, { fraud: { domain: Object.assign(
    {}, FRAUD.domain, { email_domain_age_human: '10 years 9 months',
      email_domain_age_source: 'registry' }) } }));
  assert.ok(html.includes('10 years 9 months'));
  assert.ok(html.includes('domain registry'));
});

test('disposable is a dash, not "No", when IPQS did not answer', () => {
  const html = P.render(Object.assign({}, BASE, { fraud: { domain: Object.assign(
    {}, FRAUD.domain, { disposable: false, unknown: true, risk: 'unknown' }) } }));
  assert.ok(!/Disposable<\/div><div class="field-val">No/.test(html));
});

test('the domain checks carry a Re-check domains button', () => {
  const html = P.render(Object.assign({}, BASE, { fraud: FRAUD }));
  assert.ok(html.includes('data-recheck-domains'));
  assert.ok(html.includes('Re-check domains'));
});

test('a VOIP number is flagged', () => {
  // Free, instant and disposable, where a landline takes an account. On a
  // corporate AP contact that is the classic tell.
  const html = P.render(Object.assign({}, BASE, { fraud: FRAUD }));
  assert.ok(/VOIP<\/div><div class="field-val"><span class="cp-flag">Yes/.test(html));
  assert.ok(html.includes('Bandwidth'));
});

test('placeholder data is flagged as quality, not as fraud', () => {
  // "00" in a contact box is far more likely a broker hurrying through a form
  // than a fraudster, and presenting it as fraud trains the team to ignore the
  // flags that matter.
  const html = P.render(Object.assign({}, BASE, {
    quality: { placeholder: [{ field: 'Point of contact', value: '00' }],
               missing: ['Billing contact'] } }));
  assert.ok(html.includes('Point of contact is "00"'));
  assert.ok(/not on its own a fraud signal/i.test(html));
  assert.ok(html.includes('Not provided: Billing contact'));
});

test('the fraud read sits above everything it should override', () => {
  const html = P.render(Object.assign({}, BASE, {
    fraud: FRAUD, submitted: SUBMITTED }));
  assert.ok(html.indexOf('Fraud and Data Checks') < html.indexOf('As Submitted'));
});

test('a clean customer gets no fraud section at all', () => {
  const html = P.render(Object.assign({}, BASE, { fraud: null, quality: null }));
  assert.ok(!html.includes('Fraud and Data Checks'));
});

test('the address links out to Google Maps', () => {
  // Tom: "Can we have the address link out to google maps so they can see that
  // corporate address?" Street View tells a warehouse from a mailbox store.
  const html = P.render(Object.assign({}, BASE, { submitted: SUBMITTED }));
  assert.ok(html.includes('google.com/maps/search'));
  assert.ok(html.includes(encodeURIComponent(SUBMITTED.address)));
  assert.ok(/rel="noopener noreferrer"/.test(html));
});

// --- what the broker submitted ---------------------------------------------
//
// Tom, 2026-09-25: "it needs to show somewhere prominent so you know who you're
// searching for." The address in particular decides which of five companies
// called QUADREL, INC. this one is, and it was on the page nowhere at all.

const SUBMITTED = {
  company_name: 'QUADREL, INC. DBA QUADREL LABELING SYSTEMS',
  address: '7670 JENTHER DRIVE, MENTOR, OH, 44060',
  address_parts: { line1: '7670 JENTHER DRIVE', city: 'MENTOR', state: 'OH',
                   postal: '44060' },
  phone: '440-602-4700', website: 'https://www.quadrel.com/',
  linkedin: null, social: null, comments: null, credit_notes: null,
  fv_id: null, credit_app_sent: false, credit_app_sent_to: null,
  submitted_at: '25-Sep-2026 09:56:45', supporting_documents: 0
};

test('the address is in the header, not buried further down', () => {
  const html = P.render(Object.assign({}, BASE, { submitted: SUBMITTED }));
  const header = html.slice(0, html.indexOf('As Submitted'));
  assert.ok(header.includes('7670 JENTHER DRIVE, MENTOR, OH, 44060'));
  assert.ok(header.includes('440-602-4700'));
});

test('every submitted box has a field, even the ones left blank', () => {
  const html = P.render(Object.assign({}, BASE, { submitted: SUBMITTED }));
  ['Company Name', 'Address', 'City', 'State', 'Postal Code', 'Phone',
   'Website', 'LinkedIn', 'Other Social', 'FactorView ID', 'Credit App Sent',
   'Submitted', 'Documents', 'Submitted As', 'MC / DOT', 'FMCSA Authority'].forEach((label) => {
    assert.ok(html.includes(label), 'no field for: ' + label);
  });
});

test('a website renders as a usable link', () => {
  const html = P.render(Object.assign({}, BASE, { submitted: SUBMITTED }));
  assert.ok(html.includes('href="https://www.quadrel.com/"'));
  assert.ok(html.includes('rel="noopener noreferrer"'));
});

test('a Creator URL object never reaches the page as [object Object]', () => {
  // Company_Website arrives as {value, url} and LinkedIn_Profile as {} when
  // empty. The server flattens them; this is the guard that it stays flattened.
  const html = P.render(Object.assign({}, BASE, { submitted: SUBMITTED }));
  assert.ok(!html.includes('[object Object]'));
});

test('a hostile URL is never made clickable', () => {
  // 🚨 esc() alone is not enough for an href: "javascript:alert(1)" survives it
  // intact and runs on click. Only http and https become links.
  const html = P.render(Object.assign({}, BASE, { submitted: Object.assign(
    {}, SUBMITTED, { website: 'javascript:alert(1)',
                     linkedin: '" onmouseover="alert(1)' }) }));
  assert.ok(!/href\s*=\s*["']?javascript:/i.test(html));
  assert.ok(!/"\s+on[a-z]+\s*=/.test(html));   // no attribute escaped its quotes
  assert.ok(html.includes('&quot; onmouseover=&quot;'));  // shown as inert text
});

test('the profile renders without a submitted block at all', () => {
  assert.ok(P.render(Object.assign({}, BASE, { submitted: null }))
             .includes('Credit Submission'));
});

// --- the Creditsafe picker, ranked by address ------------------------------

test('the candidate whose street matches is flagged as such', () => {
  const html = P.render(Object.assign({}, BASE, {
    submitted: SUBMITTED, cs_total: 27,
    cs_candidates: [
      { connect_id: 'US10373976', name: 'QUADREL, INC.', status: 'Active',
        address: '7670 JENTHER DR, MENTOR, OH, 44060',
        address_score: 100, address_street_match: true, address_same_area: true },
      { connect_id: 'US80400643', name: 'QUADREL, INC', status: 'Active',
        address: '5001 BAUM BLVD STE 799, PITTSBURGH, PA, 15213',
        address_score: 0, address_street_match: false, address_same_area: false }
    ] }));
  assert.ok(html.includes('address matches'));
  assert.strictEqual(html.split('address matches').length - 1, 1);
});

test('same town is not the same address', () => {
  // 🚨 The GW COUNTRY case. Two live rows in Winfield, KS -- 16590 121ST RD and
  // 3512 LAKESHORE DR -- against a submitted 3105 CENTRAL AVENUE. They share
  // only the town and the zip, and BOTH used to read "address matches".
  const html = P.render(Object.assign({}, BASE, {
    cs_total: 2,
    cs_candidates: [
      { connect_id: 'A', name: 'GW COUNTRY LLC', office_type: 'Branch',
        address: '16590 121ST RD, WINFIELD, KS, 67156',
        address_score: 40, address_street_match: false, address_same_area: true },
      { connect_id: 'B', name: 'GW COUNTRY OF WINFIELD INC', office_type: 'Headquarters',
        address: '3512 LAKESHORE DR, WINFIELD, KS, 67156',
        address_score: 40, address_street_match: false, address_same_area: true }
    ] }));
  assert.ok(!html.includes('address matches'), 'overstated the match');
  assert.strictEqual(html.split('same city, different street').length - 1, 2);
});

test('head office and branch are visible on the candidate', () => {
  // Tom: "if i were selecting this in Creditsafe, I'd pick the headquarters one."
  const html = P.render(Object.assign({}, BASE, {
    cs_total: 2,
    cs_candidates: [
      { connect_id: 'A', name: 'GW COUNTRY LLC', office_type: 'Branch',
        address: '16590 121ST RD, WINFIELD, KS, 67156' },
      { connect_id: 'B', name: 'GW COUNTRY OF WINFIELD INC', office_type: 'Headquarters',
        address: '3512 LAKESHORE DR, WINFIELD, KS, 67156' }] }));
  assert.ok(html.includes('Headquarters'));
  assert.ok(html.includes('Branch'));
});

test('with no address to compare, no candidate claims anything', () => {
  const html = P.render(Object.assign({}, BASE, {
    cs_total: 2,
    cs_candidates: [
      { connect_id: 'A', name: 'ONE', address: 'X', address_score: 0 },
      { connect_id: 'B', name: 'TWO', address: 'Y', address_score: 0 }] }));
  assert.ok(!html.includes('address matches'));
  assert.ok(!html.includes('same city'));
});

// --- one status in the header ----------------------------------------------

test('a settled decision does not sit beside a competing engine pill', () => {
  // 🚨 Tom, seeing APPROVED and REVIEW REQUIRED together: "These 2 pills don't
  // make sense either. Review Required but Approved?"
  const html = P.render(Object.assign({}, BASE, {
    status: 'Approved',
    engine: { suggested: 'review_required', limit: null, engine_version: 'v1',
              reasons: ['more than one Creditsafe match'], note: null } }));
  // The Credit Engine section always renders, so it is a reliable boundary;
  // "As Submitted" is not, and slicing on a -1 quietly tests nothing.
  const header = html.slice(0, html.indexOf('Credit Engine'));
  assert.ok(header.length > 0);
  assert.ok(!/Review Required/i.test(header), 'engine pill still in the header');
  // ...but the engine's read is still available where it belongs
  assert.ok(/Review Required/i.test(html));
});

test('while the decision is open the engine read IS the headline', () => {
  const html = P.render(Object.assign({}, BASE, {
    status: 'Awaiting Credit Decision',
    engine: { suggested: 'review_required', limit: null, engine_version: 'v1',
              reasons: [], note: null } }));
  const header = html.slice(0, html.indexOf('Credit Engine'));
  assert.ok(/Review Required/i.test(header));
});

test('every status wears its own colour', () => {
  // 🚨 A record at "Credit App Sent - Awaiting Customer" wore the same grey chip
  // as one nobody had touched. Tom: "The Credit App Sent pill is still hard to
  // see." Telling states apart at a glance is the whole job of the chip.
  const tones = {
    'Approved': 'cp-status-approved',
    'Denied': 'cp-status-denied',
    'Pending Credit Application': 'cp-status-pending',
    'Credit App Sent - Awaiting Customer': 'cp-status-sent',
    "Credit App Rec'd - Pending Review": 'cp-status-back',
    'Credit Boost Requested': 'cp-status-back',
    'Expired': 'cp-status-expired',
    'Awaiting Credit Decision': 'cp-status-open'
  };
  const seen = new Set();
  Object.keys(tones).forEach((status) => {
    const html = P.render(Object.assign({}, BASE, { status }));
    const m = html.match(/cp-status-pill (cp-status-[a-z]+)/);
    assert.ok(m, 'no status chip for ' + status);
    assert.strictEqual(m[1], tones[status], status);
    seen.add(m[1]);
  });
  // and they are genuinely different colours, not all aliased to one class
  assert.ok(seen.size >= 6, 'statuses collapse onto too few tones');
});

test('any status past the opening one counts as decided', () => {
  // 🚨 The list of states that COUNT kept missing new ones -- first Pending
  // Credit App, then Credit App Sent -- and each miss looked the same to Tom:
  // a stale engine pill beside a status the record had plainly moved on from,
  // and no banner saying a decision already exists. Inverted, so only an
  // untouched record is open and a new status cannot reintroduce the bug.
  ["Credit App Sent - Awaiting Customer", "Credit App Rec'd - Pending Review",
   'Credit Boost Requested', 'Expired'].forEach((status) => {
    const html = P.render(Object.assign({}, BASE, {
      status,
      engine: { suggested: 'review_required', limit: null, reasons: [],
                engine_version: 'v1' } }));
    const header = html.slice(0, html.indexOf('Credit Engine'));
    assert.ok(!/Review Required/i.test(header), status + ': stale engine pill');
    assert.ok(/cp-decided /.test(header), status + ': no decided banner');
  });
});

test('an untouched submission is still open', () => {
  ['Awaiting Credit Decision', ''].forEach((status) => {
    const html = P.render(Object.assign({}, BASE, {
      status,
      engine: { suggested: 'review_required', limit: null, reasons: [],
                engine_version: 'v1' } }));
    const header = html.slice(0, html.indexOf('Credit Engine'));
    assert.ok(/Review Required/i.test(header), 'engine read should lead here');
    assert.ok(!/cp-decided /.test(header), 'claimed a decision that never happened');
  });
});

test('Pending Credit App is a decision too', () => {
  // 🚨 It was missing from the "has a human decided" test, so after choosing it
  // the engine's Review Required stayed in the header beside it and the chip
  // stayed neutral -- the page read as undecided on a record just decided.
  const html = P.render(Object.assign({}, BASE, {
    status: 'Pending Credit Application',
    engine: { suggested: 'review_required', limit: null, reasons: [],
              engine_version: 'v1' } }));
  const header = html.slice(0, html.indexOf('Credit Engine'));
  assert.ok(!/Review Required/i.test(header), 'engine pill still competing');
  assert.ok(html.includes('cp-status-pending'), 'chip still neutral');
  // and amber, not the red a binary approved/denied split would have given it
  assert.ok(html.includes('cp-decided-wait'));
});

test('Denied is visually a refusal, not another grey chip', () => {
  const denied = P.render(Object.assign({}, BASE, { status: 'Denied' }));
  const approved = P.render(Object.assign({}, BASE, { status: 'Approved' }));
  const open = P.render(Object.assign({}, BASE, { status: 'Awaiting Credit Decision' }));
  assert.ok(denied.includes('cp-status-denied'));
  assert.ok(approved.includes('cp-status-approved'));
  assert.ok(open.includes('cp-status-open'));
});

test('neither decision button is pre-selected by colour', () => {
  // An orange Approve beside a plain Denied reads as the recommended action on
  // every customer, including the ones we should refuse.
  const html = P.render(BASE);
  assert.ok(!/data-decide="Approved"[^>]*class="[^"]*primary/.test(html));
  assert.ok(!/class="[^"]*primary[^"]*"[^>]*data-decide="Approved"/.test(html));
  assert.ok(html.includes('cp-decide-approve'));
  assert.ok(html.includes('cp-decide-deny'));
});

test('the three human decisions are offered and no others', () => {
  // Tom: "The only ones our team should be able to choose should be Approved,
  // Denied, or Pending Credit App."
  const html = P.render(BASE);
  const offered = (html.match(/data-decide="([^"]+)"/g) || [])
    .map((m) => m.slice(13, -1));
  assert.deepStrictEqual(offered.sort(),
    ['Approved', 'Denied', 'Pending Credit Application']);
});

// --- CREDITAPP1: the customer's own application and its references ---------
//
// The only first-hand evidence on the page. Shaped from the REAL CH ROBINSON
// document in Atlas rather than invented: app completed, trade2 back with a
// risk flag, trade1/trade3/bank still out.

const APP = {
  status: 'references_pending', sent_at: '2026-09-25T04:30:00Z',
  app_received_at: '2026-09-25T04:40:41Z',
  references_completed: 1, references_total: 4,
  customer: { slot: 'customer', status: 'completed', response: {
    business_type: 'Freight Broker',
    company: { name: 'CH ROBINSON', dba: 'CHRW', ein: '123132123', mc: '123456',
               dot: '4324322', currently_factoring: 'No',
               address: { formatted: '6026 West Poncho Lane, Magna, UT 84044' } },
    bank: { name: 'National Bank', officer: 'Billy Banker' },
    signer: { name: 'John Smith', title: 'CEO' },
    verified_email: 't.croteau01@gmail.com',
    billing: { ap_email: 'ap@chrobinson.com', instructions: 'Send the BOL' } } },
  references: [
    { slot: 'trade1', name: 'John A', company: 'ABC 1', status: 'sent', response: null },
    { slot: 'trade2', name: 'Jane John', company: 'ABC 2', status: 'completed',
      completed_at: '2026-09-25T04:43:00Z', risk_level: 'review',
      risk_signals: [{ code: 'domain_does_not_match_company', detail: 'gmail.com vs ABC 2' }],
      response: { legal_name: 'ABC LLC 2', customer_since: '2 years',
                  credit_limit: '40000', high_credit: '40000', rating: 5,
                  net_terms: '34', last_sale: '2026-09-14', balance: '40000',
                  comments: 'Good to go',
                  aging: { d0_30: '40000', d31_60: '0', d61_plus: '0' } } },
    { slot: 'trade3', name: 'Jeff Smith', company: 'ABC 3', status: 'sent', response: null },
    { slot: 'bank', name: 'Billy Banker', company: 'National Bank', status: 'sent', response: null }
  ]
};

test('the application the customer submitted is shown in full', () => {
  const html = P.render(Object.assign({}, BASE, { credit_app: APP }));
  ['CH ROBINSON', 'CHRW', '123132123', '6026 West Poncho Lane',
   'Freight Broker', 'John Smith', 'ap@chrobinson.com',
   't.croteau01@gmail.com'].forEach((v) => {
    assert.ok(html.includes(v), 'missing from the application: ' + v);
  });
});

test('a completed reference shows the numbers it gave us', () => {
  // The four reference CARDS are one table now -- an analyst reads references by
  // comparing them, which a table does and a stack of cards fights. What matters
  // is that every number survived the change.
  const html = P.render(Object.assign({}, BASE, { credit_app: APP }));
  ['ABC LLC 2', '2 years', '$40,000', 'Good to go'].forEach((v) => {
    assert.ok(html.includes(v), 'missing from the reference: ' + v);
  });
  assert.ok(html.includes('cp-reftable'), 'not rendered as a table');
  // the aging buckets, which is how a limit gets sized rather than guessed
  assert.ok(html.includes('31-60') && html.includes('61+'));
  assert.ok(html.includes('Terms'), 'net terms column missing');
});

test('one reference per row, not one per card', () => {
  const html = P.render(Object.assign({}, BASE, { credit_app: APP }));
  const rows = (html.match(/<tr[ >]/g) || []).length;
  assert.strictEqual(rows, 5, 'want a header row plus one per reference');
  assert.ok(!html.includes('cp-ref-head'), 'still rendering reference cards');
});

test('a reference we are still waiting on is visibly outstanding', () => {
  const html = P.render(Object.assign({}, BASE, { credit_app: APP }));
  assert.ok(html.includes('1 of 4'));
  assert.ok(html.includes('Trade Reference 3'));
  assert.ok(html.includes('Bank Reference'));
});

test('a reference risk signal is shown to the credit team', () => {
  // 🚨 The rule is that a fraud signal never reaches the SUBMITTER, who may be
  // the fraudster. It was never that the credit team should be blind to it.
  const html = P.render(Object.assign({}, BASE, { credit_app: APP }));
  // Below the table now: risk is prose and would wreck the column widths, but
  // it is still the thing worth reading once the numbers line up.
  assert.ok(/risk: review/i.test(html));
  assert.ok(html.includes('domain does not match company'));
  assert.ok(html.includes('gmail.com vs ABC 2'));
  // and the row it belongs to is marked, so the prose has something to point at
  assert.ok(html.includes('has-risk'));
});

test('"currently factoring" is not buried', () => {
  // A customer already factoring changes the whole question: the receivable
  // may already be assigned to somebody else.
  const html = P.render(Object.assign({}, BASE, { credit_app: APP }));
  assert.ok(html.includes('Currently Factoring'));
});

test('no application says so rather than rendering an empty shell', () => {
  const html = P.render(Object.assign({}, BASE, { credit_app: null }));
  assert.ok(/No credit application has been sent/i.test(html));
});

test('an application sent but not returned still lists who we are waiting on', () => {
  const html = P.render(Object.assign({}, BASE, { credit_app: {
    status: 'sent', sent_at: '2026-09-25T04:30:00Z', app_received_at: null,
    references_completed: 0, references_total: 0,
    customer: { slot: 'customer', status: 'sent', response: null }, references: [] } }));
  assert.ok(/awaiting the customer/i.test(html));
  assert.ok(/not yet/i.test(html));
});

test('a hostile reference comment cannot inject markup', () => {
  const html = P.render(Object.assign({}, BASE, { credit_app: {
    status: 'ready_for_review', references_completed: 1, references_total: 1,
    customer: null,
    references: [{ slot: 'trade1', name: '<script>a</script>', company: 'X',
                   status: 'completed',
                   risk_signals: [{ code: 'x', detail: '<script>c</script>' }],
                   risk_level: 'high',
                   response: { comments: '<script>b</script>' } }] } }));
  assert.ok(!html.includes('<script>a'));
  assert.ok(!html.includes('<script>b'));
  assert.ok(!html.includes('<script>c'));
});

// --- the credit report, which is the whole reason the page exists ----------

const REPORT = {
  scored: true, score: 72, previous_score: 78, grade: 'A',
  grade_label: 'Very Low Risk', recommended_limit: 1000000,
  previous_limit: 1250000, dbt: 5, industry_dbt: 11, active_trade_lines: 841,
  balance: 52000000, range91plus: 310000, pct_91plus: 0.596,
  bankruptcy: false, possible_ofac: false, tax_liens: 0, judgments: 2,
  suits: 0, ucc: 14, cautionary_ucc: 1, tax_id: '41-1883630',
  established_year: 1969, employees: 15000, address_type: 'Street Address',
  dbt_history: [{ date: '2026-07-01', dbt: 6 }, { date: '2026-08-01', dbt: 5 }]
};

test('the report shows payment, legal and firmographic detail, not just a score', () => {
  const html = P.render(Object.assign({}, BASE, { summary: REPORT }));
  ['Industry DBT', '91+ Days', 'Bankruptcy', 'Possible OFAC', 'Judgments',
   'UCC Filings', 'Employees', 'Tax ID', 'DBT history'].forEach((label) => {
    assert.ok(html.includes(label), 'missing section: ' + label);
  });
});

test('a zero count reads as zero, not as a dash', () => {
  // "0 judgments" is a finding an analyst can rely on; a dash is an absence
  // they cannot. Coercing one to the other loses the whole point of the check.
  const html = P.render(Object.assign({}, BASE, { summary: REPORT }));
  const suits = html.match(/Suits<\/div><div class="field-val">([^<]*)</);
  assert.strictEqual(suits[1].trim(), '0');
});

test('a falling credit limit is shown as a fall, and reads as English', () => {
  // 🚨 Creditsafe's own limit collapsing is the loudest signal in the file and
  // is invisible from the current value alone. money(-250000) renders
  // "$-250,000", which reads as a typo on the one line that matters most.
  const html = P.render(Object.assign({}, BASE, { summary: REPORT }));
  assert.ok(html.includes('down $250,000 from $1,250,000'));
  assert.ok(html.includes('down 6 from 78'));
  assert.ok(!html.includes('$-'));
  assert.ok(html.includes('cp-trend-down'));
});

test('large counts are readable', () => {
  const html = P.render(Object.assign({}, BASE, { summary: REPORT }));
  assert.ok(html.includes('15,000'));
});

test('a Not Rated report is not treated as a missing one', () => {
  // Not Rated is a real answer from a report we paid for. Offering "Get credit
  // report" again would charge twice for the same answer.
  const html = P.render(Object.assign({}, BASE, {
    summary: { scored: false, judgments: 1 }, can_pull_report: true }));
  assert.ok(/has not scored this company/i.test(html));
  assert.ok(!html.includes('data-pull-report='));
});

test('a bound company with no report offers to buy one, and says it is paid', () => {
  const html = P.render(Object.assign({}, BASE, {
    summary: null, can_pull_report: true,
    identity: { connect_id: 'US1', not_in_creditsafe: false } }));
  assert.ok(html.includes('data-pull-report='));
  assert.ok(/paid lookup/i.test(html));
});

test('with nothing bound there is nothing to buy', () => {
  // Guessing which of 39 candidates to charge for is the mistake the picker
  // exists to prevent.
  const html = P.render(Object.assign({}, BASE, {
    summary: null, can_pull_report: false }));
  assert.ok(!html.includes('data-pull-report='));
  assert.ok(/Confirm the Creditsafe company/i.test(html));
});

test('a viewer is never offered a billable button', () => {
  const html = P.render(Object.assign({}, BASE, {
    summary: null, can_pull_report: true, can_act: false,
    identity: { connect_id: 'US1' } }));
  assert.ok(!html.includes('data-pull-report='));
});

test('a viewer who may not act gets neither undo control', () => {
  const absent = P.render(Object.assign({}, BASE, {
    can_act: false,
    identity: { connect_id: null, fv_debtor_id: null, not_in_creditsafe: true } }));
  const bound = P.render(Object.assign({}, BASE, {
    can_act: false,
    identity: { connect_id: 'US1', fv_debtor_id: null, not_in_creditsafe: false } }));
  assert.ok(!absent.includes('data-cs-unabsent='));
  assert.ok(!bound.includes('data-cs-clear='));
});

test('the decision controls are in the header for someone who may act', () => {
  const html = P.render(BASE);
  assert.ok(html.includes('data-decide="Approved"'));
  assert.ok(html.includes('data-decide="Denied"'));
  assert.ok(html.includes('id="cp-limit"'));
});

test('a viewer gets no decision controls at all', () => {
  const html = P.render(Object.assign({}, BASE, { can_act: false }));
  assert.ok(!html.includes('data-decide='));
  assert.ok(!html.includes('id="cp-limit"'));
});

test('a suggested limit prefills the box but never names the button', () => {
  // 🚨 The button used to read "Approve $20,000" and kept saying it while the
  // analyst typed a different number into the box beside it. The click approved
  // what was TYPED, so the label was simply wrong. Tom: "Can we remove that
  // $5000 and just make it an approve button and let my user input limit
  // dictate that". The box is the amount; the button is the verb.
  const html = P.render(Object.assign({}, BASE, {
    engine: { suggested: 'auto_approve', limit: 20000, reasons: [], engine_version: 'v1' } }));
  assert.ok(/id="cp-limit"[^>]*value="20000"/.test(html), 'lost the prefill');
  assert.ok(!/Approve \$/.test(html), 'button still names an amount');
  assert.ok(/data-decide="Approved"[^>]*>Approved</.test(html));
});

test('the creditsafe candidates render as a picker', () => {
  const html = P.render(Object.assign({}, BASE, {
    cs_total: 39,
    cs_candidates: [{ connect_id: 'US001-X-1', name: 'C.H. ROBINSON WORLDWIDE',
                      address: 'Eden Prairie, MN', status: 'Active' }] }));
  assert.ok(html.includes('data-cs-pick="US001-X-1"'));
  assert.ok(html.includes('C.H. ROBINSON WORLDWIDE'));
  assert.ok(html.includes('39'));
});

test('a failed creditsafe search does not look like no matches', () => {
  const html = P.render(Object.assign({}, BASE, { cs_search_failed: true }));
  assert.ok(/unavailable|could not|failed/i.test(html));
});

test('a viewer gets no creditsafe pick controls', () => {
  const html = P.render(Object.assign({}, BASE, {
    can_act: false, cs_total: 39,
    cs_candidates: [{ connect_id: 'US1', name: 'X', address: '', status: '' }] }));
  assert.ok(!html.includes('data-cs-pick='));
  assert.ok(!html.includes('data-cs-absent='));
});

test('a hostile candidate name cannot inject markup', () => {
  const html = P.render(Object.assign({}, BASE, {
    cs_candidates: [{ connect_id: 'US1', name: '<img src=x onerror=alert(1)>',
                      address: '', status: '' }] }));
  assert.ok(!html.includes('<img src=x'));
});

test('a missing limit is not shown as a decided zero', function () {
  var missing = P.render(Object.assign({}, BASE, {
    fv_debtor: { company_id: '2030', name: 'C.H. ROBINSON', buy_limit: null,
                 restricted: false, is_active: true, state: 'IL' } }));
  assert.ok(!/\$0\b/.test(missing));

  // A real zero still reads as a real zero. At OperFi a $0 FactorView limit is
  // meaningful -- it means the team walked that debtor down -- so it must not
  // be hidden behind the same dash that means "no record".
  var zero = P.render(Object.assign({}, BASE, {
    fv_debtor: { company_id: '2030', name: 'C.H. ROBINSON', buy_limit: 0,
                 restricted: false, is_active: true, state: 'IL' } }));
  assert.ok(/\$0\b/.test(zero));
});

test('a missing prior limit and a missing candidate limit read the same way', function () {
  var html = P.render(Object.assign({}, BASE, {
    priors: [{ submission_id: '1', broker: 'Cascade', limit: null, decided_at: '' }],
    fv_candidates: [{ company_id: '9271', name: 'CH ROBINSON INTERNATIONAL',
                      buy_limit: null, restricted: false, is_active: true, state: '' }] }));
  assert.ok(!/\$0\b/.test(html));
});

// --- shipper or broker, and the files attached -------------------------------

const TYPED_SUB = { company_name: 'VAB LOGISTICS', address_parts: {}, documents: [] };

test('the customer type and MC/DOT are shown in As Submitted', () => {
  const html = P.render(Object.assign({}, BASE, { submitted: Object.assign({}, TYPED_SUB, {
    customer_type: 'Freight Broker', customer_mc: '1484200', customer_dot: '3971532',
    authority_class: 'dual' }) }));
  assert.ok(html.includes('Submitted As'));
  assert.ok(html.includes('Freight Broker'));
  assert.ok(html.includes('MC 1484200 / DOT 3971532'));
  assert.ok(html.includes('Broker and carrier'));
});

test('a shipper with no lookup says so rather than leaving a blank', () => {
  const html = P.render(Object.assign({}, BASE, { submitted: Object.assign({}, TYPED_SUB, {
    customer_type: 'Shipper' }) }));
  assert.ok(html.includes('Shipper'));
  assert.ok(html.includes('Not looked up'));
  assert.ok(!html.includes('Classification conflict'));
});

test('a shipper over broker authority is flagged in Fraud and Data Checks', () => {
  const html = P.render(Object.assign({}, BASE, { fraud: null, submitted: Object.assign({}, TYPED_SUB, {
    customer_type: 'Shipper', authority_class: 'broker_only',
    classification_conflict: 'submitted as a Shipper but MC/DOT carries broker authority' }) }));
  assert.ok(html.includes('Fraud and Data Checks'));
  assert.ok(html.includes('Classification conflict'));
  assert.ok(html.includes('carries broker authority'));
});

test('documents link to the profile doc route by slot', () => {
  const html = P.render(Object.assign({}, BASE, { api_base: 'https://api.example',
    submitted: Object.assign({}, TYPED_SUB, { documents: [
      { field: 'co_broker', idx: 0, label: 'Co-broker agreement', ext: 'PDF' },
      { field: 'supporting', idx: 1, label: 'Supporting document 2', ext: 'PNG' }] }) }));
  assert.ok(html.includes('href="https://api.example/customer-profile/4455/doc?field=co_broker&amp;idx=0"'));
  assert.ok(html.includes('field=supporting&amp;idx=1'));
  assert.ok(html.includes('Supporting document 2'));
});

test('no documents says so', () => {
  const html = P.render(Object.assign({}, BASE, { submitted: TYPED_SUB }));
  assert.ok(html.includes('No documents attached.'));
});

// --- reminders to references, and imported apps ------------------------------

function appWith(ref, extra) {
  return Object.assign({}, BASE, { credit_app: Object.assign({
    status: 'references_pending', references_completed: 0, references_total: 1,
    customer: null, references: [ref] }, extra || {}) });
}

test('a waiting reference that may be reminded gets a Send reminder button', () => {
  const html = P.render(appWith({ slot: 'trade1', company: 'Preferred Pump', status: 'sent',
                                  response: null, can_nudge: true, reminders: 0 }));
  assert.ok(html.includes('data-nudge="trade1"'));
  assert.ok(html.includes('Send reminder'));
});

test('a reference shows its contact name, phone and email while still waiting', () => {
  const html = P.render(appWith({ slot: 'trade1', company: 'Amx Logistics', name: 'Muhamed',
                                  phone: '+1 210 319 6939', email: 'availableloads+dat@amxtrucking.com',
                                  status: 'sent', response: null, can_nudge: true, reminders: 0 }));
  assert.ok(html.includes('class="cp-refcontact">Muhamed &middot; +1 210 319 6939 &middot; availableloads+dat@amxtrucking.com</div>'));
});

test('a reference with no company does not repeat the name in its contact line', () => {
  const html = P.render(appWith({ slot: 'bank', company: '', name: 'Azur', email: 'abuse@jpmorgan.com',
                                  status: 'sent', response: null }));
  assert.ok(html.includes('class="cp-refcontact">abuse@jpmorgan.com</div>'));
});

test('a reference with no contact details gets no empty contact line', () => {
  const html = P.render(appWith({ slot: 'trade1', company: 'Preferred Pump', status: 'sent', response: null }));
  assert.ok(!html.includes('class="cp-refcontact"'));
});

test('FRAUDTABLE1: the fraud box carries the detail pane party table', () => {
  const html = P.render(appWith({ slot: 'trade2', company: 'All Green Freight LLC', status: 'completed',
    response: null, risk_level: 'high', risk_signals: [{ code: 'same_ip_as_applicant', detail: 'x' }] }, {
    fraud: { level: 'high', reasons: ['Applicant and Trade 2 submitted from the same IP address (212.102.44.84).'],
      parties: [
        { label: 'Applicant', company: 'EXXONMOBIL CHEMICAL', email_domain: 'exxonmobchemical.com',
          domain_age_days: 69, ip: '212.102.44.84', ip_captured: true },
        { label: 'Trade 2', company: 'ALL GREEN FREIGHT LLC', email_domain: 'allgreenfreight.com',
          domain_age_days: 2598, ip: '212.102.44.84', ip_captured: true }],
      repeats: { ip: ['212.102.44.84'] } } }));
  const box = html.indexOf('cp-fraud-high');
  const table = html.indexOf('cfp-table');
  const risk = html.indexOf('Trade Reference 2 risk: high');
  const refs = html.indexOf('<table class="cp-reftable"');
  assert.ok(box > -1 && table > box, 'party table under the verdict');
  assert.ok(risk > box && risk < refs, 'reference risk lines above the references table');
  assert.ok(html.includes('<th>Email domain</th><th>Domain age</th>'));
  assert.ok(html.includes('69 days'));
  assert.ok(html.includes('class="cfp-repeat"'), 'a shared IP is highlighted as on the pane');
});

test('FRAUDTABLE1: an older payload with no party rows renders no empty table', () => {
  const html = P.render(appWith({ slot: 'trade1', company: 'X', status: 'sent', response: null },
    { fraud: { level: 'review', reasons: ['r'] } }));
  assert.ok(!html.includes('cfp-table'));
  assert.ok(!html.includes('cp-fraud-parties'));
});

test('a reference that may not be reminded shows why, and no button', () => {
  const html = P.render(appWith({ slot: 'trade2', company: 'Trojan', status: 'sent', response: null,
                                  can_nudge: false, nudge_blocked: 'reminded 3h ago', reminders: 1 }));
  assert.ok(!html.includes('data-nudge='));
  assert.ok(html.includes('reminded 3h ago'));
  assert.ok(html.includes('1 reminder sent'));
});

test('an imported app says it came from the old Zoho Forms application', () => {
  const html = P.render(appWith({ slot: 'trade1', status: 'sent', response: null }, { legacy: true }));
  assert.ok(html.includes('Imported from the old Zoho Forms credit application'));
  const fresh = P.render(appWith({ slot: 'trade1', status: 'sent', response: null }));
  assert.ok(!fresh.includes('Imported from the old Zoho Forms'));
});

test('CREDFRAUD1: the credit application shows the fraud verdict line', () => {
  const html = P.render(Object.assign({}, BASE, { credit_app: {
    status: 'ready_for_review', references: [], references_completed: 0, references_total: 0,
    fraud: { level: 'high', reasons: ['Trade 1 and Trade 3 submitted from the same IP address.'] } } }));
  assert.ok(html.includes('cp-fraud-high'));
  assert.ok(html.includes('same IP address'));
});

test('CREDFRAUD1: no fraud object, no fraud line', () => {
  const html = P.render(Object.assign({}, BASE, { credit_app: {
    status: 'sent', references: [], references_completed: 0, references_total: 0 } }));
  assert.ok(!html.includes('cp-fraud-'));
});
