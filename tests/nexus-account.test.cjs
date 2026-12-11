const assert = require('node:assert/strict');
const { createCipheriv, createDecipheriv, randomBytes } = require('node:crypto');
const { access, mkdir, readFile, writeFile, symlink } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { createNexusAccount } = require('../electron/nexus-account.cjs');
const { temporaryDirectory } = require('./temp-directory.cjs');
const TEST_KEY = 'test-only-Nexus-key-1234567890';

async function fixture(t) {
  const directory = await temporaryDirectory(t);
  const encryptionKey = randomBytes(32);
  const calls = [];
  let available = true;
  let premium = true;
  let rejected = false;
  const safeStorage = {
    isAsyncEncryptionAvailable: async () => available,
    encryptStringAsync: async text => { const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv); const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]); return Buffer.concat([iv, cipher.getAuthTag(), encrypted]); },
    decryptStringAsync: async bytes => { const decipher = createDecipheriv('aes-256-gcm', encryptionKey, bytes.subarray(0, 12)); decipher.setAuthTag(bytes.subarray(12, 28)); return { result: Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8'), shouldReEncrypt: false }; },
  };
  const options = { directory, safeStorage, fetch: async (url, options) => {
    calls.push({ url, options });
    if (rejected) return Response.json({ error: TEST_KEY }, { status: 401 });
    return Response.json(url.endsWith('validate.json') ? { user_id: 100, name: 'Test user', email: 'private@example.invalid', key: TEST_KEY, is_premium: premium }
      : [{ URI: 'https://cf-files.nexusmods.com/file.zip?key=temporary-secret' }]);
  } };
  const account = createNexusAccount(options);
  return { directory, options, account, calls, available: value => { available = value; }, premium: value => { premium = value; }, rejected: value => { rejected = value; } };
}

test('Nexus account stores only encrypted credentials and returns only safe public account data', async t => {
  const f = await fixture(t);
  assert.deepEqual(await f.account.status(), { configured: false });
  const connected = await f.account.connect(TEST_KEY);
  assert.deepEqual(connected, { configured: true, name: 'Test user', premium: true });
  const encrypted = await readFile(path.join(f.directory, 'nexus-account.bin'));
  assert.equal(encrypted.includes(TEST_KEY), false);
  assert.deepEqual(await createNexusAccount(f.options).status(), connected);
  assert.equal(f.calls[0].options.headers.apikey, TEST_KEY);
  assert.equal(f.calls[0].options.redirect, 'error');
  assert.equal(f.calls[0].options.headers['Application-Name'], 'Ember');
  assert.equal(JSON.stringify(connected).includes('private@example.invalid'), false);
});

test('Nexus encryption failure never falls back to plaintext or makes an account request', async t => {
  const f = await fixture(t);
  f.available(false);
  await assert.rejects(f.account.connect(TEST_KEY), /Windows could not secure/);
  assert.equal(f.calls.length, 0);
  await assert.rejects(access(path.join(f.directory, 'nexus-account.bin')), /ENOENT/);
});

test('Nexus account errors never expose submitted keys and a failed replacement preserves the saved account', async t => {
  const f = await fixture(t);
  await f.account.connect(TEST_KEY);
  const before = await readFile(path.join(f.directory, 'nexus-account.bin'));
  f.rejected(true);
  await assert.rejects(f.account.connect('replacement-test-key-1234567890'), error => error.message.includes('Nexus rejected') && !error.message.includes(TEST_KEY));
  assert.deepEqual(await readFile(path.join(f.directory, 'nexus-account.bin')), before);
  await assert.rejects(f.account.connect(TEST_KEY + '\r\nheader: value'), /personal API key/);
});

test('Nexus direct download checks the current account entitlement and is fixed to Moon Sweepers', async t => {
  const f = await fixture(t);
  await f.account.connect(TEST_KEY);
  assert.deepEqual(await f.account.downloadLinks(9, 172), ['https://cf-files.nexusmods.com/file.zip?key=temporary-secret']);
  assert.equal(f.calls.at(-1).url, 'https://api.nexusmods.com/v1/games/moonsweepers/mods/9/files/172/download_link.json');
  f.premium(false);
  const before = f.calls.length;
  await assert.rejects(f.account.downloadLinks(9, 172), error => error.code === 'NEXUS_BROWSER_REQUIRED');
  assert.equal(f.calls.length, before + 1);
  await f.account.disconnect();
  assert.deepEqual(await f.account.status(), { configured: false });
  await assert.rejects(f.account.downloadLinks(9, 172), /Connect your Nexus/);
});

test('Nexus free downloads redeem website approval only for the connected user and selected file', async t => {
  const f = await fixture(t);
  f.premium(false);
  await f.account.connect(TEST_KEY);
  const approval = { modId: 9, fileId: 172, userId: 100, key: 'test-site-approval', expires: Math.floor(Date.now() / 1000) + 600 };
  await f.account.downloadLinks(9, 172, false, approval);
  const request = new URL(f.calls.at(-1).url);
  assert.equal(request.pathname, '/v1/games/moonsweepers/mods/9/files/172/download_link.json');
  assert.equal(request.searchParams.get('key'), approval.key);
  assert.equal(request.searchParams.get('expires'), String(approval.expires));
  assert.equal(request.href.includes(TEST_KEY), false);
  await assert.rejects(f.account.downloadLinks(9, 172, false, { ...approval, userId: 999 }), /same account/);
  await assert.rejects(f.account.downloadLinks(9, 172, false, { ...approval, fileId: 999 }), /same account/);
  await assert.rejects(f.account.downloadLinks(9, 172, false, { ...approval, expires: 1 }), /same account/);
});

test('Nexus account refuses unreadable encrypted data and linked credential files', async t => {
  const f = await fixture(t);
  await writeFile(path.join(f.directory, 'nexus-account.bin'), 'broken encrypted data');
  await assert.rejects(f.account.status(), /could not unlock/);
  await f.account.disconnect();
  const other = path.join(f.directory, 'outside.bin');
  await mkdir(other);
  await symlink(other, path.join(f.directory, 'nexus-account.bin'), 'junction');
  await assert.rejects(f.account.status(), /Reconnect/);
});
