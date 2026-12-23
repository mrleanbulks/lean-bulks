import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import vm from 'node:vm';

if (!process.env.LEAN_BULKS_TEST_ACCOUNTS) {
  console.log('Authenticated cloud checks skipped. No disposable beta accounts were supplied.');
  process.exit(0);
}

const credentials = JSON.parse(process.env.LEAN_BULKS_TEST_ACCOUNTS);
assert.ok(Array.isArray(credentials) && credentials.length === 2, 'two disposable accounts required');
assert.ok(credentials.every(c => c && typeof c.email === 'string' && typeof c.password === 'string'),
  'disposable accounts require email and password fields');
assert.notEqual(credentials[0].email, credentials[1].email, 'test accounts must be different');

const require = createRequire(import.meta.url);
const {createClient} = require('../dist/vendor/supabase.js');
const context = {window: {}};
vm.runInNewContext(await readFile(new URL('../dist/config.js', import.meta.url), 'utf8'), context, {timeout: 1000});
const {url, key} = context.window.LEAN_BULKS_CONFIG;
const client = () => createClient(url, key, {auth: {
  persistSession: false, autoRefreshToken: false, detectSessionInUrl: false
}});
const fresh = () => ({version: 1, sessions: {}, body: [], prefs: {goal: null, autoTimer: true}, lastView: {}});
const bucket = 'lean-bulks-progress';
const refs = [];
const fileName = randomUUID() + '.jpg';
// A one-pixel JPEG fixture. No user or repository profile image is used.
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAB//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AUH//2Q==', 'base64');
let uploaded = false;

async function expectSuccess(response, label) {
  assert.ok(!response.error, label + (response.error?.code ? ' (' + response.error.code + ')' : ''));
  return response.data;
}

async function openAccount(auth) {
  const db = client();
  const login = await expectSuccess(await db.auth.signInWithPassword(auth), 'email/password sign-in');
  return {db, id: login.user.id};
}

async function rowFor({db, id}) {
  return expectSuccess(await db.from('training_logs').select('data,revision').eq('user_id', id).maybeSingle(),
    'read own cloud log');
}

async function writeLog({db, id}, row, data) {
  const next = await expectSuccess(await db.from('training_logs')
    .update({data, revision: row.revision + 1})
    .eq('user_id', id).eq('revision', row.revision).select('data,revision').single(), 'save own cloud log');
  assert.equal(next.revision, row.revision + 1, 'cloud revision increments');
  return next;
}

function baseline(weight, muscle, fat) {
  const date = new Date().toISOString().slice(0, 10);
  return {
    ...fresh(),
    onboardingComplete: true,
    onboardingBaselineDate: date,
    trainingDeferred: false,
    body: [{date, weight, muscle, fat, baseline: true}],
    sessions: {
      [date + '|0']: {
        date, day: 0, programId: 'starter', finished: true,
        plan: {day: 'Mon', name: 'Synthetic beta workout', focus: 'Test', ex: [['Goblet squat', 1, '8', 90]]},
        sets: [[{w: '50', r: '8', done: true}]]
      }
    }
  };
}

try {
  for (const auth of credentials) {
    const member = await openAccount(auth);
    refs.push(member);
    let row = await rowFor(member);
    if (!row) {
      row = await expectSuccess(await member.db.from('training_logs').insert({
        user_id: member.id, data: fresh(), revision: 0
      }).select('data,revision').single(), 'initialize empty cloud log');
    }
    assert.deepEqual(row.data, fresh(), 'use empty test-only accounts to preserve any beta records');
    member.ready = true;
    member.row = row;
  }
  const [a, b] = refs;
  const invalid = await a.db.from('training_logs').update({
    data: {...fresh(), onboardingComplete: true}, revision: a.row.revision + 1
  }).eq('user_id', a.id);
  assert.equal(invalid.error?.code, '23514', 'server requires baseline before completion');

  a.row = await writeLog(a, a.row, baseline(181, 78, 17.5));
  b.row = await writeLog(b, b.row, baseline(153, null, null));
  const anotherBrowser = await openAccount(credentials[0]);
  try {
    const saved = await rowFor(anotherBrowser);
    assert.equal(saved.data.body[0].weight, 181, 'body measurements persist after a fresh sign-in');
    assert.equal(Object.values(saved.data.sessions)[0].finished, true, 'workout persists after a fresh sign-in');
  } finally {
    await anotherBrowser.db.auth.signOut({scope: 'local'});
  }

  for (const [owner, other] of [[a, b], [b, a]]) {
    const visible = await expectSuccess(await owner.db.from('training_logs').select('user_id,data'),
      'read from authenticated data API');
    assert.deepEqual(visible.map(log => log.user_id), [owner.id], 'user can read only their own training data');
    const foreign = await expectSuccess(await owner.db.from('training_logs').select('data').eq('user_id', other.id),
      'server filters foreign training data');
    assert.equal(foreign.length, 0);
  }

  const path = a.id + '/' + fileName;
  await expectSuccess(await a.db.storage.from(bucket).upload(path, jpeg, {
    contentType: 'image/jpeg', cacheControl: '0', upsert: false
  }), 'upload private progress photo');
  uploaded = true;
  a.row = await writeLog(a, a.row, {...a.row.data, photos: [{
    id: fileName.slice(0, -4), date: a.row.data.body[0].date, label: 'Other', object: fileName
  }]});
  const ownerPhoto = await expectSuccess(await a.db.storage.from(bucket).download(path), 'owner downloads photo');
  assert.equal(Buffer.compare(Buffer.from(await ownerPhoto.arrayBuffer()), jpeg), 0);
  const foreignPhoto = await b.db.storage.from(bucket).download(path);
  assert.ok(foreignPhoto.error && !foreignPhoto.data, 'other account cannot download photo');
  const guestUrl = client().storage.from(bucket).getPublicUrl(path).data.publicUrl;
  const guestPhoto = await fetch(guestUrl);
  assert.ok([400, 401, 403, 404].includes(guestPhoto.status), 'guest cannot download photo');
  await writeLog(a, a.row, {...a.row.data, photos: []});
  await expectSuccess(await a.db.storage.from(bucket).remove([path]), 'owner deletes an unlinked photo');
  uploaded = false;
  const removed = await a.db.storage.from(bucket).download(path);
  assert.ok(removed.error, 'deleted photo cannot be downloaded');
  console.log('PASS: real Auth sign-ins, persisted onboarding and workouts, two-account data isolation and private Storage');
} finally {
  for (const member of refs) {
    try {
      if (member.ready) {
        const row = await rowFor(member);
        if (row.data.onboardingComplete) await writeLog(member, row, fresh());
        if (uploaded && member === refs[0]) {
          await expectSuccess(await member.db.storage.from(bucket).remove([member.id + '/' + fileName]),
            'clean up disposable photo');
        }
      }
    } finally {
      await member.db.auth.signOut({scope: 'local'});
    }
  }
}
