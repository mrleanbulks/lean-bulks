import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import vm from 'node:vm';

class VerificationError extends Error {}

function check(condition, label) {
  if (!condition) throw new VerificationError(label);
}

const fresh = () => ({version: 1, sessions: {}, body: [], prefs: {goal: null, autoTimer: true}, lastView: {}});
const bucket = 'lean-bulks-progress';
const readPhoto = (db, path) => db.storage.from(bucket).download(
  path, {cacheNonce: randomUUID()}, {cache: 'no-store'}
);
const fileName = randomUUID() + '.jpg';
// One-pixel JPEG fixture. Contains no user image.
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAB//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AUH//2Q==', 'base64');

function credentialsFrom(value) {
  let credentials;
  try {
    credentials = JSON.parse(value);
  } catch {
    throw new VerificationError('The disposable-account secret is not valid JSON.');
  }
  check(Array.isArray(credentials) && credentials.length === 2, 'Supply exactly two disposable accounts.');
  check(credentials.every(c => c && typeof c.email === 'string' && typeof c.password === 'string'),
    'Each disposable account needs an email and password.');
  check(credentials[0].email !== credentials[1].email, 'Supply two distinct disposable accounts.');
  return credentials;
}

function success(response, label) {
  const code = response.error?.code;
  check(!response.error, label + (typeof code === 'string' && /^[a-z0-9_-]+$/i.test(code) ? ' (' + code + ')' : ''));
  return response.data;
}

async function rowFor({db, id}) {
  return success(await db.from('training_logs').select('data,revision').eq('user_id', id).maybeSingle(),
    'Read own cloud log failed.');
}

async function writeLog({db, id}, row, data) {
  const next = success(await db.from('training_logs')
    .update({data, revision: row.revision + 1})
    .eq('user_id', id).eq('revision', row.revision).select('data,revision').single(), 'Save own cloud log failed.');
  check(next.revision === row.revision + 1, 'The cloud log revision did not advance.');
  return next;
}

function makeFixture(data) {
  const onboarded = data.onboardingComplete === true;
  check(onboarded || isDeepStrictEqual(data, fresh()),
    'Complete onboarding for the first disposable account before running against an existing log.');
  const day = onboarded ? new Date('2000-01-01T12:00:00Z') : new Date();
  const occupied = new Set([
    ...data.body.map(entry => entry.date),
    ...Object.values(data.sessions).map(entry => entry.date)
  ]);
  while (occupied.has(day.toISOString().slice(0, 10))) day.setUTCDate(day.getUTCDate() + 1);
  const date = day.toISOString().slice(0, 10);
  const sessionKey = date + '|0';
  const checkIn = {date, weight: 181, muscle: 78, fat: 17.5, baseline: !onboarded};
  const workout = {
    date, day: 0, programId: 'starter', finished: true,
    plan: {day: 'Mon', name: 'Synthetic beta workout', focus: 'Test', ex: [['Goblet squat', 1, '8', 90]]},
    sets: [[{w: '50', r: '8', done: true}]]
  };
  return {
    date, sessionKey, checkIn, workout,
    data: {
      ...data,
      ...(onboarded ? {} : {onboardingComplete: true, onboardingBaselineDate: date, trainingDeferred: false}),
      body: [...data.body, checkIn], sessions: {...data.sessions, [sessionKey]: workout}
    }
  };
}

async function main() {
  if (!process.env.LEAN_BULKS_TEST_ACCOUNTS) {
    console.log('Authenticated cloud checks skipped. No disposable accounts were supplied.');
    return;
  }
  const credentials = credentialsFrom(process.env.LEAN_BULKS_TEST_ACCOUNTS);
  const {createClient} = await import('@supabase/supabase-js');
  const context = {window: {}};
  vm.runInNewContext(await readFile(new URL('../site/config.js', import.meta.url), 'utf8'), context, {timeout: 1000});
  const {url, key} = context.window.LEAN_BULKS_CONFIG;
  const client = () => createClient(url, key, {auth: {
    persistSession: false, autoRefreshToken: false, detectSessionInUrl: false
  }});
  const openAccount = async auth => {
    const db = client();
    const login = success(await db.auth.signInWithPassword(auth), 'Email/password sign-in failed.');
    return {db, id: login.user.id};
  };

  const members = [];
  let owner, original, row, fixtureRevision, path;
  let uploaded = false;

  async function restoreOriginal() {
    if (fixtureRevision === undefined) return;
    const current = await rowFor(owner);
    check(current?.revision === fixtureRevision, 'The test account changed during testing. Existing edits were preserved.');
    await writeLog(owner, current, original);
    fixtureRevision = undefined;
    check(isDeepStrictEqual((await rowFor(owner))?.data, original), 'Could not confirm the original log was restored.');
  }

  try {
    for (const auth of credentials) {
      const member = await openAccount(auth);
      members.push(member);
      const existing = await rowFor(member);
      member.row = existing || success(await member.db.from('training_logs').insert({
        user_id: member.id, data: fresh(), revision: 0
      }).select('data,revision').single(), 'Initialize empty cloud log failed.');
    }
    const [a, b] = members;
    owner = a;
    path = a.id + '/' + fileName;
    original = a.row.data;
    const fixture = makeFixture(original);

    for (const [member, other] of [[a, b], [b, a]]) {
      const visible = success(await member.db.from('training_logs').select('user_id'),
        'Read from the signed-in data API failed.');
      check(visible.length === 1 && visible[0].user_id === member.id,
        'A signed-in account could not verify exclusive access to its own log.');
      const foreign = success(await member.db.from('training_logs').select('user_id').eq('user_id', other.id),
        'Check another account’s log failed.');
      check(foreign.length === 0, 'Another account’s log was visible.');
    }

    if (!original.onboardingComplete) {
      const invalid = await a.db.from('training_logs').update({
        data: {...fresh(), onboardingComplete: true}, revision: a.row.revision + 1
      }).eq('user_id', a.id);
      check(invalid.error?.code === '23514', 'The server accepted onboarding without a baseline.');
    }

    row = await writeLog(a, a.row, fixture.data);
    fixtureRevision = row.revision;

    const newSession = await openAccount(credentials[0]);
    members.push(newSession);
    const saved = await rowFor(newSession);
    check(saved?.data.body.some(entry => isDeepStrictEqual(entry, fixture.checkIn)),
      'The measurements did not persist after a fresh sign-in.');
    check(isDeepStrictEqual(saved?.data.sessions[fixture.sessionKey], fixture.workout),
      'The workout did not persist after a fresh sign-in.');

    success(await a.db.storage.from(bucket).upload(path, jpeg, {
      contentType: 'image/jpeg', cacheControl: '0', upsert: false
    }), 'Private photo upload failed.');
    uploaded = true;
    row = await writeLog(a, row, {...row.data, photos: [...(row.data.photos || []), {
      id: fileName.slice(0, -4), date: fixture.date, label: 'Other', object: fileName
    }]});
    fixtureRevision = row.revision;
    const ownerPhoto = success(await readPhoto(a.db, path), 'Owner photo download failed.');
    check(Buffer.compare(Buffer.from(await ownerPhoto.arrayBuffer()), jpeg) === 0,
      'The downloaded photo did not match the upload.');
    const foreignPhoto = await readPhoto(b.db, path);
    check(foreignPhoto.error && !foreignPhoto.data, 'Another signed-in account could read the photo.');
    const urlForGuest = client().storage.from(bucket).getPublicUrl(path).data.publicUrl;
    const guestPhoto = await fetch(urlForGuest);
    check([400, 401, 403, 404].includes(guestPhoto.status), 'A public request could read the photo.');
    await guestPhoto.body?.cancel();

    await restoreOriginal();
    const deleted = success(await a.db.storage.from(bucket).remove([path]), 'Owner photo cleanup failed.');
    check(deleted.length === 1, 'Storage did not confirm deletion of the test photo.');
    uploaded = false;
    const stillListed = success(await a.db.storage.from(bucket).list(a.id, {search: fileName}),
      'Could not verify that Storage removed the test photo.');
    check(!stillListed.some(object => object.name === fileName), 'The deleted photo remained in Storage metadata.');
    let removed;
    for (let attempt = 0; attempt < 5; attempt++) {
      removed = await readPhoto(a.db, path);
      if (removed.error && !removed.data) break;
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    check(removed?.error && !removed?.data, 'An uncached request could still read the deleted photo.');
    console.log('PASS: real signed-in accounts, workout and measurement sync, privacy, private photos, and fixture cleanup.');
  } finally {
    try {
      await restoreOriginal();
      if (uploaded) success(await owner.db.storage.from(bucket).remove([path]), 'Disposable photo cleanup failed.');
    } finally {
      await Promise.allSettled(members.map(member => member.db.auth.signOut({scope: 'local'})));
    }
  }
}

main().catch(error => {
  console.error('CHECK: ' + (error instanceof VerificationError ? error.message : 'The authenticated check ended unexpectedly.'));
  process.exitCode = 1;
});
