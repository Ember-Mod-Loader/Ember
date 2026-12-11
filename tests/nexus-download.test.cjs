const assert = require('node:assert/strict');
const { access, readFile, writeFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { downloadNexusArchive, downloadUrl } = require('../electron/nexus-download.cjs');
const { temporaryDirectory } = require('./temp-directory.cjs');

test('Nexus downloads stream with progress and never forward the API key to file servers', async t => {
  const directory = await temporaryDirectory(t);
  const target = path.join(directory, 'mod.zip');
  const progress = [];
  await downloadNexusArchive({ urls: ['https://cf-files.nexusmods.com/mod.zip?key=signed-test-only'], target, size: 7, report: p => progress.push(p),
    fetch: async (url, options) => { assert.equal(url.hostname, 'cf-files.nexusmods.com'); assert.equal(options.headers, undefined); assert.equal(options.redirect, 'manual'); return new Response('archive', { headers: { 'content-length': '7' } }); } });
  assert.equal(await readFile(target, 'utf8'), 'archive');
  assert.deepEqual(progress.at(-1), { received: 7, total: 7 });
});

test('Nexus downloads accept the official CDN hosts as initial addresses', async t => {
  const directory = await temporaryDirectory(t);
  for (const host of ['nexus-cdn.com', 'files.nexus-cdn.com', 'supporter-files.nexus-cdn.com', 'premium-files.nexus-cdn.com']) {
    const target = path.join(directory, `${host}.zip`);
    await downloadNexusArchive({ urls: [`https://${host}/mod.zip?key=test-only-approval`], target, size: 7,
      fetch: async (url, options) => { assert.equal(url.hostname, host); assert.equal(options.headers, undefined); return new Response('archive'); } });
    assert.equal(await readFile(target, 'utf8'), 'archive');
  }
});

test('Nexus downloads follow authorized redirects between Nexus and its CDN', async t => {
  const directory = await temporaryDirectory(t);
  const target = path.join(directory, 'redirected.zip');
  const visited = [];
  await downloadNexusArchive({ urls: ['https://cf-files.nexusmods.com/mod.zip?key=test-only-approval'], target, size: 7,
    fetch: async (url, options) => {
      visited.push(url.hostname);
      assert.equal(options.headers, undefined);
      assert.equal(options.credentials, 'omit');
      return visited.length === 1 ? new Response(null, { status: 302, headers: { location: 'https://files.nexus-cdn.com/mod.zip?key=test-only-approval' } })
        : visited.length === 2 ? new Response(null, { status: 307, headers: { location: '/cdn/mod.zip?key=test-only-approval' } })
        : new Response('archive');
    } });
  assert.deepEqual(visited, ['cf-files.nexusmods.com', 'files.nexus-cdn.com', 'files.nexus-cdn.com']);
  assert.equal(await readFile(target, 'utf8'), 'archive');
});

test('Nexus downloads reject foreign redirects and sanitize errors containing signed links', async t => {
  const directory = await temporaryDirectory(t);
  const target = path.join(directory, 'mod.zip');
  await assert.rejects(downloadNexusArchive({ urls: ['https://cf-files.nexusmods.com/mod.zip?key=private'], target, size: 7,
    fetch: async () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/private' } }) }), error => error.message.includes('could not finish') && !error.message.includes('private'));
  await assert.rejects(access(target), /ENOENT/);
  for (const url of ['http://cf-files.nexusmods.com/a', 'https://nexusmods.com.attacker.invalid/a', 'https://user:password@cf-files.nexusmods.com/a',
    'http://files.nexus-cdn.com/a', 'https://nexus-cdn.com.attacker.invalid/a', 'https://notnexus-cdn.com/a',
    'https://user:password@files.nexus-cdn.com/a', 'https://files.nexus-cdn.com:8443/a']) assert.throws(() => downloadUrl(url));
});

test('Nexus CDN redirects reject lookalike hosts before requesting them', async t => {
  const directory = await temporaryDirectory(t);
  const target = path.join(directory, 'foreign.zip');
  let calls = 0;
  await assert.rejects(downloadNexusArchive({ urls: ['https://files.nexus-cdn.com/mod.zip?key=private'], target, size: 7,
    fetch: async () => { calls++; return new Response(null, { status: 302, headers: { location: 'https://files.nexus-cdn.com.attacker.invalid/a?key=private' } }); }
  }), error => error.message.includes('could not finish') && !error.message.includes('private'));
  assert.equal(calls, 1);
  await assert.rejects(access(target), /ENOENT/);
});

test('Nexus downloads remove incomplete owned files and preserve existing files', async t => {
  const directory = await temporaryDirectory(t);
  const target = path.join(directory, 'mod.zip');
  const options = { urls: ['https://cf-files.nexusmods.com/mod.zip'], target, size: 7, fetch: async () => new Response('short') };
  await assert.rejects(downloadNexusArchive(options), /could not finish/);
  await assert.rejects(access(target), /ENOENT/);
  await writeFile(target, 'original download');
  await assert.rejects(downloadNexusArchive({ ...options, fetch: async () => new Response('archive') }), /could not finish/);
  assert.equal(await readFile(target, 'utf8'), 'original download');
});
