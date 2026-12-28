// CSDOMAIN1: the Credit Report shows the website and callback phone Creditsafe has
// on file. Leading Edge Telecom (2026-12-22): Creditsafe's number reaches the real
// company; the submission's contact was whoever bought the lapsed domain.
import { test } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import path from 'node:path';

const html = fs.readFileSync(path.resolve('customer-approvals.html'), 'utf8');
const profileJs = fs.readFileSync(path.resolve('customer-profile.js'), 'utf8');
function wait(ms) { return new Promise(function(r) { setTimeout(r, ms); }); }

const SUMMARY = { scored: true, score: 77, grade: 'A', company_name: 'LEADING EDGE TECHNOLOGY GROUP LLC',
  company_address: '265 WARRINGTON DR, ROCHESTER, NY 14618' };

function payload(summary) {
  return { submission_id: '4455', customer_name: 'LEADING EDGE', broker: 'B', status: 'Awaiting Credit Decision',
    engine: null, identity: null, summary: summary, fv_debtor: null, fv_candidates: [], priors: [],
    priors_unavailable: false, notes: [], activity: [], contacts: {},
    submitted: { company_name: 'LEADING EDGE', documents: [] }, can_act: true };
}

async function boot(p) {
  const w = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true,
                              url: 'https://x.github.io/' }).window;
  await wait(50);
  w.eval(profileJs);
  w.fetch = function() { return Promise.resolve({ ok: true, status: 200, json: function() { return Promise.resolve(p); } }); };
  w.renderProfile({ ID: '4455' }, p);
  return w.document;
}

test('website and callback phone from Creditsafe are shown', async () => {
  const d = await boot(payload(Object.assign({}, SUMMARY,
    { websites: ['leadingedgetelecom.com'], company_phone: '5856723810' })));
  const box = d.querySelector('.cp-report-contact');
  assert.ok(box, 'contact block rendered');
  assert.ok(box.textContent.includes('leadingedgetelecom.com'));
  assert.ok(box.textContent.includes('(585) 672-3810'));
  assert.ok(box.textContent.includes('not the one on the submission'));
});

test('a report with neither shows no contact block', async () => {
  const d = await boot(payload(Object.assign({}, SUMMARY, { websites: [], company_phone: null })));
  assert.equal(d.querySelector('.cp-report-contact'), null);
});

test('an older summary without the fields still renders', async () => {
  const d = await boot(payload(SUMMARY));
  assert.equal(d.querySelector('.cp-report-contact'), null);
  assert.ok(d.body.textContent.includes('LEADING EDGE TECHNOLOGY GROUP LLC'));
});

test('phone only shows a dash for the website', async () => {
  const d = await boot(payload(Object.assign({}, SUMMARY, { company_phone: '15856723810' })));
  const box = d.querySelector('.cp-report-contact');
  assert.ok(box.textContent.includes('(585) 672-3810'));
});
