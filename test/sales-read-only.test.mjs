// SALESROLE1: sales staff switch into any client and see the numbers, but every
// write control is grayed out (Tom, 2026-12-11). The OperFi Demo account is the
// one place they can work. The API refuses the write regardless
// (403 sales_read_only); this is what makes the screen say so before a click.
import { test } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
const js = fs.readFileSync(new URL('../operfi-impersonate.js', import.meta.url), 'utf8');

const CLIENTS = [{ account_id: 'a2', name: 'Marek LLC', contact_email: 'p@m.com' }];
const SALES_RO = { is_admin: false, is_sales: true, read_only: true, clients: CLIENTS };
const SALES_DEMO = { is_admin: false, is_sales: true, read_only: false, is_demo: true, clients: CLIENTS };

function boot(body) {
  const dom = new JSDOM('<!doctype html><body>' + (body || '') + '</body>',
    { runScripts: 'outside-only', url: 'https://brokers.operfi.com/portal/w/x' });
  const w = dom.window;
  w.localStorage.clear();
  const seen = [];
  w.fetch = (u, o) => { seen.push({ u, o }); return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) }); };
  w.eval(js);
  return { w, seen };
}

const PAGE =
  '<button id="submit">Submit Load</button>' +
  '<button id="add">+ Add Vendor</button>' +
  '<button id="save">Save</button>' +
  '<button id="approve">Approve</button>' +
  '<input id="file" type="file">' +
  '<button id="export">Export CSV</button>' +
  '<button id="dl">Download</button>' +
  '<button id="search">Search</button>' +
  '<button id="cancel">Cancel</button>' +
  '<button id="forced" data-write>Go</button>' +
  '<button id="okay" data-view-ok>Send to printer</button>' +
  '<a id="del" class="btn" href="#">Delete</a>';

test('a sales rep gets the client switcher with a SALES badge and VIEW ONLY', () => {
  const { w } = boot();
  w.OPERFI_IMP.apply(SALES_RO);
  const bar = w.document.getElementById('operfi-admin-bar');
  assert.ok(bar, 'bar renders for sales');
  assert.match(bar.textContent, /OPERFI SALES/);
  assert.match(bar.textContent, /VIEW ONLY/);
  assert.doesNotMatch(bar.textContent, /OPERFI ADMIN/);
  assert.ok(bar.querySelector('[data-email="p@m.com"]'), 'switcher lists clients');
});

test('write controls are grayed out on a client account', () => {
  const { w } = boot(PAGE);
  w.OPERFI_IMP.apply(SALES_RO);
  const d = w.document;
  for (const id of ['submit', 'add', 'save', 'approve', 'file', 'forced']) {
    assert.equal(d.getElementById(id).disabled, true, id + ' should be disabled');
    assert.match(d.getElementById(id).title, /View only/);
  }
});

test('viewing controls stay live so sales can still see the numbers', () => {
  const { w } = boot(PAGE);
  w.OPERFI_IMP.apply(SALES_RO);
  const d = w.document;
  for (const id of ['export', 'dl', 'search', 'cancel', 'okay']) {
    assert.equal(d.getElementById(id).disabled, false, id + ' should stay enabled');
  }
});

test('the switcher itself is never grayed out', () => {
  const { w } = boot(PAGE);
  w.localStorage.setItem('operfiImpersonate', 'p@m.com');
  w.OPERFI_IMP.apply(SALES_RO);
  const exit = w.document.getElementById('operfi-imp-exit');
  assert.ok(exit);
  assert.equal(exit.disabled, false);
  assert.equal(w.document.getElementById('operfi-imp-search').disabled, false);
});

test('a link styled as a button cannot be clicked through', () => {
  const { w } = boot(PAGE);
  let fired = false;
  w.document.getElementById('del').addEventListener('click', () => { fired = true; });
  w.OPERFI_IMP.apply(SALES_RO);
  w.document.getElementById('del').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(fired, false);
});

test('buttons a widget renders later are grayed out too', async () => {
  const { w } = boot();
  w.OPERFI_IMP.apply(SALES_RO);
  const b = w.document.createElement('button');
  b.textContent = 'Decline';
  w.document.body.appendChild(b);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(b.disabled, true);
});

test('on the demo account nothing is grayed out', () => {
  const { w } = boot(PAGE);
  w.OPERFI_IMP.apply(SALES_DEMO);
  assert.equal(w.document.getElementById('submit').disabled, false);
  assert.doesNotMatch(w.document.getElementById('operfi-admin-bar').textContent, /VIEW ONLY/);
  assert.equal(w.OPERFI_IMP.isReadOnly(), false);
});

test('an admin is never put in view-only mode', () => {
  const { w } = boot(PAGE);
  w.OPERFI_IMP.apply({ is_admin: true, read_only: true, clients: CLIENTS });
  assert.equal(w.document.getElementById('submit').disabled, false);
  assert.equal(w.OPERFI_IMP.isReadOnly(), false);
});

test('a write that slips past the gray-out never leaves the browser', async () => {
  const { w, seen } = boot();
  w.OPERFI_IMP.apply(SALES_RO);
  const before = seen.length;
  const res = await w.fetch('https://operfi-broker-api.onrender.com/draft-loads?email=c@operfi.com',
    { method: 'POST', body: '{}' });
  assert.equal(seen.length, before, 'no request sent');
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.equal(body.code, 'sales_read_only');
});

test('the shell write proxy is short-circuited too', async () => {
  const { w, seen } = boot();
  w.OPERFI_IMP.apply(SALES_RO);
  const before = seen.length;
  const res = await w.fetch('/portal/creator-write', { method: 'POST', body: '{}' });
  assert.equal(seen.length, before);
  assert.equal(res.status, 403);
});

test('reads and sign-out still go through', async () => {
  const { w, seen } = boot();
  w.OPERFI_IMP.apply(SALES_RO);
  const before = seen.length;
  await w.fetch('https://operfi-broker-api.onrender.com/aging?email=c@operfi.com');
  await w.fetch('/portal/api/logout', { method: 'POST' });
  assert.equal(seen.length, before + 2);
});

test('a client is untouched', () => {
  const { w } = boot(PAGE);
  w.OPERFI_IMP.apply({ is_admin: false, is_demo: false });
  assert.equal(w.document.getElementById('operfi-admin-bar'), null);
  assert.equal(w.document.getElementById('submit').disabled, false);
});
