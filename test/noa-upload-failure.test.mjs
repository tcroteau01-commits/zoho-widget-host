// NOADOC1. Princeton Logistics Group, 2026-12-17 (MONTGOMERY TRANSPORTATION,
// DOT 3487544) and 2026-12-07 (LAMTORO FREIGHT, DOT 3017382): the broker
// attached an NOA, the browser never sent it, _postDoc swallowed the error, and
// the widget went on to create the vendor and show "Update Received ... the
// document filed". Two carriers on a factor's payment terms with no NOA.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWidget } from './noa-management.test.mjs';

const ok = (body) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });

// A widget ready to submit, with /upload-doc answered by `onUpload(n, opts)`.
function setup(onUpload, { type = 'NOA Update', engine } = {}) {
  const { window: w, addCalls } = makeWidget();
  const calls = [];
  let uploads = 0;
  w.fetch = (u, opts) => {
    const url = String(u);
    calls.push({ url, opts });
    if (/\/upload-doc/.test(url)) return onUpload(++uploads, opts);
    if (/\/noa-submit/.test(url)) return engine ? engine() : ok({ ok: true });
    return ok({});
  };
  w.brokerEmail = 'b@op.com';
  w.statusPayload = { carriers: [] };
  w.selectedType = type;
  w.selectedVendorId = '1001';
  w.selectedFactoringId = 'fc_9';
  w.selectedDocFile = new w.File(['x'], 'noa.pdf', { type: 'application/pdf' });
  const count = (re) => calls.filter((c) => re.test(c.url)).length;
  return { w, addCalls, calls,
    engineRuns: () => count(/\/noa-submit/),
    uploadRuns: () => count(/\/upload-doc/),
    feedback: () => w.document.getElementById('noa-submit-feedback').textContent,
    tracked: () => !w.document.getElementById('view-track').classList.contains('hidden') };
}
const refuse = () => Promise.reject(new TypeError('Failed to fetch'));

test('THE LIVE CASE: an upload the browser refuses to send stops the submission', async () => {
  const s = setup(refuse);
  await s.w.submitNoa();
  assert.equal(s.engineRuns(), 0, 'no vendor may be created without its NOA');
  assert.equal(s.tracked(), false, 'must not show the success screen');
  assert.match(s.feedback(), /noa\.pdf/);
  assert.match(s.feedback(), /not been submitted/i);
  assert.equal(s.w.document.getElementById('noa-submit-btn').disabled, false, 'the broker can try again');
});

test('a server-side upload refusal stops the submission too', async () => {
  for (const answer of [
    () => Promise.resolve({ ok: false, status: 502, json: () => Promise.resolve({ code: 5000 }) }),
    () => ok({ code: 3001, message: 'rejected' }),
    () => Promise.resolve({ ok: true, status: 200, json: () => Promise.reject(new Error('not json')) }),
  ]) {
    const s = setup(answer);
    await s.w.submitNoa();
    assert.equal(s.engineRuns(), 0);
    assert.equal(s.tracked(), false);
  }
});

test('one dropped request is retried without bothering the broker', async () => {
  const s = setup((n) => (n === 1 ? refuse() : ok({ code: 3000 })));
  await s.w.submitNoa();
  assert.equal(s.uploadRuns(), 2);
  assert.equal(s.engineRuns(), 1);
  assert.equal(s.tracked(), true);
});

test('submitting again after a failed upload reuses the Creator record', async () => {
  let up = false;
  const s = setup(() => (up ? ok({ code: 3000 }) : refuse()));
  await s.w.submitNoa();
  up = true;
  s.w.selectedDocFile = new s.w.File(['y'], 'noa-again.pdf', { type: 'application/pdf' });
  await s.w.submitNoa();
  assert.equal(s.addCalls.length, 1, 'a second record would be a duplicate submission');
  assert.equal(s.engineRuns(), 1);
  assert.equal(s.tracked(), true);
});

test('the record is NOT reused once the submission itself changes', async () => {
  const s = setup(refuse);
  await s.w.submitNoa();
  s.w.selectedVendorId = '1002';
  await s.w.submitNoa();
  assert.equal(s.addCalls.length, 2, 'another carrier is another record');
  s.w.brokerEmail = 'other@op.com';
  await s.w.submitNoa();
  assert.equal(s.addCalls.length, 3, 'another broker must never inherit the record');
});

test('a finished submission is not reused by an identical later one', async () => {
  const s = setup(() => ok({ code: 3000 }));
  await s.w.submitNoa();
  s.w.document.getElementById('noa-submit-btn').disabled = false;
  await s.w.submitNoa();
  assert.equal(s.addCalls.length, 2);
});

test('an unreadable file is caught BEFORE anything is created', async () => {
  const s = setup(() => ok({ code: 3000 }));
  s.w.selectedDocFile.arrayBuffer = () => Promise.reject(new Error('NotReadableError'));
  await s.w.submitNoa();
  assert.equal(s.addCalls.length, 0);
  assert.equal(s.uploadRuns(), 0);
  assert.equal(s.engineRuns(), 0);
  assert.match(s.feedback(), /noa\.pdf/);
});

test('the upload sends an in-memory copy with the same name, type and bytes', async () => {
  let sent = null;
  const s = setup((n, opts) => { sent = opts.body.get('file'); return ok({ code: 3000 }); });
  const picked = s.w.selectedDocFile;
  picked.arrayBuffer = () => Promise.resolve(new s.w.Uint8Array([7, 8, 9]).buffer);
  await s.w.submitNoa();
  assert.notEqual(sent, picked);
  assert.equal(sent.name, 'noa.pdf');
  assert.equal(sent.type, 'application/pdf');
  assert.equal(sent.size, 3);
});

test('Factoring Company Change: LOR lands, New NOA fails, nothing is processed', async () => {
  const fields = [];
  const s = setup((n, opts) => {
    const f = opts.body.get('field_name'); fields.push(f);
    return f === 'New_NOA' ? refuse() : ok({ code: 3000 });
  }, { type: 'Factoring Company Change' });
  s.w.selectedNewFactoringId = 'fc_2';
  s.w.selectedLorFile = new s.w.File(['l'], 'release.pdf', { type: 'application/pdf' });
  s.w.selectedNewNoaFile = new s.w.File(['n'], 'newnoa.pdf', { type: 'application/pdf' });
  await s.w.submitNoa();
  assert.deepEqual(fields, ['NOA_or_LOR_Upload', 'New_NOA', 'New_NOA'], 'LOR first, never parallel');
  assert.equal(s.engineRuns(), 0);
  assert.match(s.feedback(), /newnoa\.pdf/);
});

test('the server saying the document is missing reads as a plain instruction', async () => {
  const s = setup(() => ok({ code: 3000 }), { engine: () => ok({ ok: false, status: 'Rejected',
    code: 'document_missing', message: 'Your NOA did not upload. Please attach it again and resubmit.' }) });
  await s.w.submitNoa();
  assert.equal(s.feedback(), 'Your NOA did not upload. Please attach it again and resubmit.');
  assert.equal(s.tracked(), false);
});

test('picking the SAME file again after a failure is seen as a new pick', () => {
  // Browsers fire no change event when the chosen path equals input.value, so
  // "attach the file again" would silently keep the stale handle.
  const { window: w } = makeWidget();
  w.wireForm();
  const input = w.document.getElementById('file-main');
  let cleared = false;
  Object.defineProperty(input, 'value', { configurable: true, get: () => 'C:\\fakepath\\noa.pdf', set: (v) => { if (v === '') cleared = true; } });
  let clearedFirst = null;
  input.click = () => { clearedFirst = cleared; };
  w.document.getElementById('dropzone-main').onclick();
  assert.equal(clearedFirst, true);
});

test('an empty answer never leaves the button stuck on Submitting', async () => {
  const s = setup(() => ok({ code: 3000 }), { engine: () => ok(null) });
  await s.w.submitNoa();
  assert.equal(s.tracked(), true, 'unchanged: an accepted engine call is a success');
  const t = setup(() => ok({ code: 3000 }));
  t.w.ZOHO.CREATOR.DATA.addRecords = () => Promise.resolve(null);
  await t.w.submitNoa();
  assert.match(t.feedback(), /failed/i);
  assert.equal(t.w.document.getElementById('noa-submit-btn').disabled, false);
});
