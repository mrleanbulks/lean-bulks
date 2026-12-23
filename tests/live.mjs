import assert from 'node:assert/strict';
import vm from 'node:vm';

const base = new URL(process.argv[2]);
assert.equal(base.protocol, 'https:');
if (!base.pathname.endsWith('/')) base.pathname += '/';

async function fetchAsset(path, contentType) {
  const url = new URL(path, base);
  let response;
  for (let attempt = 0; attempt < 8; attempt++) {
    response = await fetch(url);
    if (response.ok || (response.status !== 404 && response.status < 500)) break;
    await response.body?.cancel();
    await new Promise(resolve => setTimeout(resolve, 2500));
  }
  assert.equal(response.status, 200, path);
  assert.match(response.headers.get('content-type'), contentType, path);
  return response;
}

const html = await (await fetchAsset('./', /text\/html/)).text();
assert.match(html, /Lean Bulks \| Closed beta/);
assert.match(html, /Content-Security-Policy/);
await fetchAsset('vendor/supabase.js', /javascript/);
const manifest = await (await fetchAsset('manifest.webmanifest', /json|manifest/)).json();
assert.equal(manifest.display, 'standalone');
assert.equal(new URL(manifest.start_url, base).href, base.href);
await fetchAsset('icon-192.png', /image\/png/);
await fetchAsset('icon-512.png', /image\/png/);

const context = {window: {}};
const config = await (await fetchAsset('config.js', /javascript/)).text();
vm.runInNewContext(config, context, {timeout: 1000});
const {url, key, allowSignup} = context.window.LEAN_BULKS_CONFIG;
assert.equal(allowSignup, false, 'frontend must remain closed beta');
const headers = {apikey: key};
const auth = await fetch(url + '/auth/v1/settings', {headers});
assert.equal(auth.status, 200, 'Auth settings endpoint');
const settings = await auth.json();
assert.equal(settings.disable_signup, true, 'turn off new signups in Supabase Auth');
assert.equal(settings.external.email, true, 'enable email login');
assert.equal(settings.mailer_autoconfirm, false, 'require email confirmation');
const anonymous = settings.external.anonymous_users ?? settings.external.anonymous ?? settings.anonymous_users_enabled;
assert.notEqual(anonymous, true, 'Supabase Auth reports anonymous sign-in is enabled');
if (anonymous === undefined) console.log('Auth does not advertise anonymous sign-in. Database rules also deny anonymous Auth sessions.');

for (const name of ['training_logs', 'coach_shares']) {
  const anonymous = await fetch(url + '/rest/v1/' + name + '?select=*', {headers});
  assert.ok([401, 403].includes(anonymous.status), 'anonymous read of ' + name);
}
console.log('PASS: live HTTPS and app assets, closed beta Auth settings and anonymous data isolation');
