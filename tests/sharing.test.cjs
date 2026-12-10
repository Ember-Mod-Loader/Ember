const assert = require('node:assert/strict');
const test = require('node:test');
const { createSharingClient, MAX_PROFILE_BYTES } = require('../electron/sharing.cjs');
const { ThunderstorePackageUnavailableError } = require('../electron/thunderstore.cjs');
const { zipFixture } = require('./zip-fixture.cjs');
const yaml = require('js-yaml');
const yauzl = require('yauzl');
const { text: readText } = require('node:stream/consumers');

const key = '01a1ad5d-bee6-0706-b9fa-a899094432e0';
const code = `EMBER-${key}`;
const createUrl = 'https://thunderstore.io/api/experimental/legacyprofile/create/';
const getUrl = `https://thunderstore.io/api/experimental/legacyprofile/get/${key}/`;
const cdnUrl = `https://ccdn.thunderstore.io/live/modpacks/legacyprofile/${key}`;
const profile = JSON.stringify({
  format: 'modrelay-profile', version: 1, source: 'thunderstore', gameId: 'lethal-company', name: 'Café crew',
  mods: [{ id: 'lethal-company/Team/Plugin', version: '1.2.0', enabled: false, missingDependencies: ['lethal-company/Team/Runtime'],
    package: { namespace: 'Team', name: 'Plugin', version: '1.2.0', dependencies: [{ namespace: 'Team', name: 'Runtime', version: '1.0.0' }] } }],
  configs: { example: 'Welcome = café ☕' },
}, null, 2);

test('short sharing uploads exact profile bytes and resolves through the approved CDN on another client', async () => {
  const publisher = createSharingClient({ fetchImpl: async (url, options) => {
    assert.equal(url, createUrl);
    assert.equal(options.method, 'POST');
    assert.equal(options.headers['Content-Type'], 'application/octet-stream');
    assert.equal(options.redirect, 'manual');
    assert(options.signal instanceof AbortSignal);
    assert.equal(options.body, profile);
    return new Response(JSON.stringify({ key: key.toUpperCase() }));
  } });
  assert.equal(await publisher.publishProfile(profile), code);
  const urls = [];
  const recipient = createSharingClient({ fetchImpl: async (url, options) => {
    urls.push(url);
    assert.equal(options.redirect, 'manual');
    assert.equal(options.headers.Accept, '*/*');
    if (url === getUrl) return new Response(null, { status: 302, headers: { Location: cdnUrl } });
    assert.equal(url, cdnUrl);
    return new Response(profile);
  } });
  assert.equal(await recipient.resolveProfile(code), profile);
  assert.deepEqual(urls, [getUrl, cdnUrl]);
});

test('sharing coalesces concurrent identical snapshots and reuses a successful code', async () => {
  let calls = 0;
  let finish;
  const client = createSharingClient({ fetchImpl: async () => {
    calls++;
    await new Promise(resolve => { finish = resolve; });
    return new Response(JSON.stringify({ key }));
  } });
  const first = client.publishProfile(profile);
  const second = client.publishProfile(profile);
  finish();
  assert.deepEqual(await Promise.all([first, second]), [code, code]);
  assert.equal(await client.publishProfile(profile), code);
  assert.equal(calls, 1);
});

test('Thunderstore codes use a native archive with exact versions, enabled states, and saved configs', async () => {
  const nativeKey = '01a1ad5d-bee6-0706-b9fa-a899094432e1';
  const snapshot = JSON.parse(profile);
  snapshot.mods.push({ id: 'lethal-company/Another-Team/Utility', version: '2.0.3', enabled: true,
    package: { namespace: 'Another-Team', name: 'Utility', version: '2.0.3', dependencies: [] } });
  snapshot.configFiles = { 'Nested/crew.cfg': 'Welcome = café ☕' };
  snapshot.userDataFiles = { 'MelonPreferences.cfg': '[Crew]\nReady = true' };
  const json = JSON.stringify(snapshot);
  const uploads = [];
  const client = createSharingClient({ fetchImpl: async (url, options) => {
    assert.equal(url, createUrl);
    assert.equal(options.method, 'POST');
    assert.equal(options.headers['Content-Type'], 'application/octet-stream');
    uploads.push(options.body);
    return Response.json({ key: options.body === json ? key : nativeKey.toUpperCase() });
  } });
  assert.deepEqual(await Promise.all([
    client.publishProfile(json, 'thunderstore'), client.publishProfile(json, 'thunderstore'), client.publishProfile(json),
  ]), [nativeKey, nativeKey, code]);
  assert.equal(await client.publishProfile(json, 'thunderstore'), nativeKey);
  assert.equal(uploads.length, 2);
  const payload = uploads.find(body => body !== json);
  assert.match(payload, /^#r2modman\n[A-Za-z0-9+/]+={0,2}$/);
  const archive = await yauzl.fromBufferPromise(Buffer.from(payload.split('\n')[1], 'base64'));
  const files = {};
  for await (const entry of archive.eachEntry()) {
    files[entry.fileName] = await readText(await archive.openReadStreamPromise(entry));
  }
  assert.deepEqual(Object.keys(files), ['export.r2x', 'config/Nested/crew.cfg', 'UserData/MelonPreferences.cfg']);
  assert.deepEqual(yaml.load(files['export.r2x']), { profileName: 'Cafe crew', mods: [
    { name: 'Team-Plugin', version: { major: 1, minor: 2, patch: 0 }, enabled: false },
    { name: 'Another-Team-Utility', version: { major: 2, minor: 0, patch: 3 }, enabled: true },
  ] });
  assert.equal(files['config/Nested/crew.cfg'], snapshot.configFiles['Nested/crew.cfg']);
  assert.equal(files['UserData/MelonPreferences.cfg'], snapshot.userDataFiles['MelonPreferences.cfg']);
  const recipient = createSharingClient({ fetchImpl: async url => {
    assert.equal(url, getUrl.replace(key, nativeKey));
    return new Response(payload);
  }, resolvePackage: (gameId, ref) => packageFor(gameId, ref) });
  const imported = JSON.parse(await recipient.resolveThunderstoreProfile(nativeKey, snapshot.gameId));
  assert.equal(imported.name, 'Cafe crew');
  assert.deepEqual(imported.mods.map(({ id, version, enabled }) => ({ id, version, enabled })),
    snapshot.mods.map(({ id, version, enabled }) => ({ id, version, enabled })));
  assert.deepEqual(imported.configFiles, snapshot.configFiles);
  assert.deepEqual(imported.userDataFiles, snapshot.userDataFiles);
});

test('invalid Thunderstore share snapshots are rejected before upload', async () => {
  let requests = 0;
  const client = createSharingClient({ fetchImpl: async () => { requests++; } });
  const snapshot = JSON.parse(profile);
  const [entry] = snapshot.mods;
  for (const [changes, error] of [
    [{ mods: [] }, /1 to 1000 mods/],
    [{ mods: [entry, entry] }, /duplicate mods/],
    [{ mods: [{ ...entry, version: 'latest' }] }, /mod or version/],
    [{ configFiles: { '../settings.cfg': 'Value = true' } }, /unsupported configuration path/],
  ]) {
    await assert.rejects(client.publishProfile(JSON.stringify({ ...snapshot, ...changes }), 'thunderstore'), error);
  }
  await assert.rejects(client.publishProfile(profile, 'unknown'), /share code format/);
  assert.equal(requests, 0);
});

test('invalid profile envelopes, oversized UTF-8, and malformed share codes never make a request', async () => {
  const client = createSharingClient({ fetchImpl: async () => { throw new Error('Network must not run'); } });
  for (const value of ['', '{', '{}', JSON.stringify({ ...JSON.parse(profile), configs: [] }),
    JSON.stringify({ ...JSON.parse(profile), source: 'sample' }), 'é'.repeat(MAX_PROFILE_BYTES / 2 + 1)]) {
    await assert.rejects(client.publishProfile(value), /profile/i);
  }
  for (const value of ['', `https://thunderstore.io/${key}`, '../' + key, code + '/', 'EMBER-' + key + '?x=1', key.repeat(4)]) {
    await assert.rejects(client.resolveProfile(value), /valid Ember share code/);
  }
});

test('a bare uppercase UUID is accepted while native Thunderstore archives get an honest format error', async () => {
  let requested;
  const client = createSharingClient({ fetchImpl: async url => {
    requested = url;
    return new Response('#r2modman\nUEsDBAoA');
  } });
  await assert.rejects(client.resolveProfile(' ' + key.toUpperCase() + ' '), /does not contain an Ember profile/);
  assert.equal(requested, getUrl);
});

test('profile downloads refuse redirects outside the fixed host and profile path before following them', async () => {
  for (const location of [
    'https://evil.example/' + key,
    `http://ccdn.thunderstore.io/live/modpacks/legacyprofile/${key}`,
    `https://ccdn.thunderstore.io:8443/live/modpacks/legacyprofile/${key}`,
    `https://user@ccdn.thunderstore.io/live/modpacks/legacyprofile/${key}`,
    `https://ccdn.thunderstore.io/package/${key}`,
    cdnUrl + '?redirect=https://evil.example',
    cdnUrl + '#fragment',
    cdnUrl.replace(key, '00000000-0000-0000-0000-000000000000'),
  ]) {
    let calls = 0;
    const client = createSharingClient({ fetchImpl: async () => {
      calls++;
      return new Response(null, { status: 302, headers: { Location: location } });
    } });
    await assert.rejects(client.resolveProfile(code), /unexpected profile download location/);
    assert.equal(calls, 1);
  }
});

test('profile downloads bound redirect chains and require a location', async () => {
  for (const headers of [{ Location: cdnUrl }, {}]) {
    let calls = 0;
    const client = createSharingClient({ fetchImpl: async () => {
      calls++;
      return new Response(null, { status: 302, headers });
    } });
    await assert.rejects(client.resolveProfile(code), /invalid profile redirect/);
    assert(calls <= 3);
  }
});

test('profile downloads enforce byte limits on headers and chunked bodies', async () => {
  let canceled = false;
  const oversized = new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(MAX_PROFILE_BYTES + 1)); },
    cancel() { canceled = true; },
  });
  const streamed = createSharingClient({ fetchImpl: async () => new Response(oversized) });
  await assert.rejects(streamed.resolveProfile(code), /too large/);
  assert.equal(canceled, true);
  const declared = createSharingClient({ fetchImpl: async () => new Response(profile, { headers: { 'Content-Length': String(MAX_PROFILE_BYTES + 1) } }) });
  await assert.rejects(declared.resolveProfile(code), /too large/);
});

test('create rejects unexpected API keys, redirects, and oversized API responses', async () => {
  for (const response of [
    new Response(JSON.stringify({ key: 'not-a-uuid' })),
    new Response(JSON.stringify({ key: code })),
    new Response('{'),
    new Response('x'.repeat(4097)),
    new Response(null, { status: 302, headers: { Location: 'https://evil.example' } }),
  ]) {
    const client = createSharingClient({ fetchImpl: async () => response });
    await assert.rejects(client.publishProfile(profile), /share code|too large/);
  }
});

test('interrupted response streams report a retryable download error', async () => {
  const failed = new ReadableStream({ start(controller) { controller.error(new Error('socket closed')); } });
  const client = createSharingClient({ fetchImpl: async () => new Response(failed) });
  await assert.rejects(client.resolveProfile(code), /profile download was interrupted/);
});

test('service errors explain unavailable codes, rate limits, and network failures without poisoning retries', async () => {
  for (const [status, pattern] of [[404, /could not be found/], [429, /limiting profile shares/], [503, /HTTP 503/]]) {
    const client = createSharingClient({ fetchImpl: async () => new Response(null, { status }) });
    await assert.rejects(client.resolveProfile(code), pattern);
  }
  let attempts = 0;
  const client = createSharingClient({ fetchImpl: async () => {
    if (++attempts === 1) throw new Error('offline');
    return new Response(JSON.stringify({ key }));
  } });
  await assert.rejects(client.publishProfile(profile), /Could not reach Thunderstore/);
  assert.equal(await client.publishProfile(profile), code);
  assert.equal(attempts, 2);
});

function nativePayload(mods, files = []) {
  return '#r2modman\n' + zipFixture([{ name: 'export.r2x', content: yaml.dump({ profileName: 'Thunderstore crew', mods }), deflate: true }, ...files]).toString('base64');
}

function nativeMod(name, version = '1.0.0', enabled = true) {
  const [major, minor, patch] = version.split('.').map(Number);
  return { name, version: { major, minor, patch }, enabled };
}

function packageFor(gameId, ref, dependencies = []) {
  return { ...ref, id: `${gameId}/${ref.namespace}/${ref.name}`, gameId, dependencies,
    description: '', category: 'Mods', categories: [], downloads: 1, icon: '', url: '' };
}

test('Content Warning profile codes retain the selected game, disabled mods and settings', async () => {
  const payload = nativePayload([
    nativeMod('BepInEx-BepInExPack', '5.4.2305'), nativeMod('Tests-Optional', '1.2.3', false),
  ], [{ name: 'config/content-warning.cfg', content: 'Enabled = false' }]);
  const client = createSharingClient({ fetchImpl: async () => new Response(payload), resolvePackage: packageFor });
  const json = await client.resolveThunderstoreProfile(key, 'content-warning');
  const { createManager } = await import('../src/model.js');
  const manager = createManager({ getItem: () => null, setItem: () => {} }, { live: true });
  const input = manager.readImport(json);
  manager.importProfile(json, input.mods.map(mod => mod.package));
  assert.equal(manager.game.id, 'content-warning');
  assert.equal(manager.profile.mods[1].enabled, false);
  assert.deepEqual(manager.profile.configFiles, { 'content-warning.cfg': 'Enabled = false' });
  const exported = manager.exportProfile().json;
  const publisher = createSharingClient({ fetchImpl: async (_url, options) => {
    assert.equal(options.body, exported);
    return Response.json({ key });
  } });
  assert.equal(await publisher.publishProfile(exported), code);
});

test('MIMESIS native codes and Ember share codes retain MelonLoader UserData configuration', async () => {
  const payload = nativePayload([nativeMod('LavaGang-MelonLoader', '0.7.3')], [
    { name: 'UserData/MelonPreferences.cfg', content: '[Crew]\nName = café ☕' },
  ]);
  const client = createSharingClient({ fetchImpl: async () => new Response(payload), resolvePackage: packageFor });
  const json = await client.resolveThunderstoreProfile(key, 'mimesis');
  const parsed = JSON.parse(json);
  assert.equal(parsed.gameId, 'mimesis');
  assert.deepEqual(parsed.userDataFiles, { 'MelonPreferences.cfg': '[Crew]\nName = café ☕' });
  const { createManager } = await import('../src/model.js');
  const manager = createManager({ getItem: () => null, setItem: () => {} }, { live: true });
  const input = manager.readImport(json);
  manager.importProfile(json, input.mods.map(mod => mod.package));
  const exported = manager.exportProfile().json;
  const publisher = createSharingClient({ fetchImpl: async (url, options) => {
    assert.equal(options.body, exported);
    return Response.json({ key });
  } });
  assert.equal(await publisher.publishProfile(exported), code);
  const recipient = createSharingClient({ fetchImpl: async () => new Response(exported) });
  assert.deepEqual(JSON.parse(await recipient.resolveProfile(code)).userDataFiles, parsed.userDataFiles);
});

test('Thunderstore import resolves exact versions, disabled choices, missing dependencies, and config files through the approved CDN', async () => {
  const selectedGame = 'repo';
  const calls = [];
  const payload = nativePayload([
    nativeMod('Team-Enabled'), nativeMod('Team-Disabled', '2.0.0', false), nativeMod('Team-ExplicitOff', '1.0.0', false),
  ], [{ name: 'config/Nested/settings.cfg', content: 'Value = original' }, { name: 'custom.ini', content: 'unsupported=root' }]);
  const client = createSharingClient({ fetchImpl: async url => url === getUrl
    ? new Response(null, { status: 302, headers: { Location: cdnUrl } }) : new Response(payload),
  resolvePackage: async (gameId, ref) => {
    calls.push({ gameId, ...ref });
    const deps = ref.name === 'Enabled' ? [
      { namespace: 'Team', name: 'Runtime', version: '1.2.0' },
      { namespace: 'Team', name: 'ExplicitOff', version: '1.0.0' },
    ] : ref.name === 'Disabled' ? [{ namespace: 'Team', name: 'OffRuntime', version: '1.0.0' }] : [];
    return packageFor(gameId, ref, deps);
  } });
  const result = JSON.parse(await client.resolveThunderstoreProfile(key, selectedGame));
  assert.equal(result.format, 'modrelay-profile');
  assert.equal(result.gameId, selectedGame);
  assert.equal(result.name, 'Thunderstore crew');
  assert.equal(calls.length, 5);
  assert(calls.every(call => call.gameId === selectedGame));
  const mods = new Map(result.mods.map(mod => [mod.package.name, mod]));
  assert.equal(mods.get('Runtime').version, '1.2.0');
  assert.equal(mods.get('Runtime').enabled, true);
  assert.equal(mods.get('OffRuntime').enabled, false);
  assert.equal(mods.get('ExplicitOff').enabled, false);
  assert.equal(mods.get('Disabled').version, '2.0.0');
  assert.deepEqual(result.configFiles, { 'Nested/settings.cfg': 'Value = original' });
  assert.match(result.importWarnings[0], /custom.ini/);
  const { createManager } = await import('../src/model.js');
  const storage = { getItem: () => null, setItem: () => {} };
  const manager = createManager(storage, { live: true });
  assert.equal(manager.readImport(JSON.stringify(result)).mods.length, 5);
});

test('Thunderstore import reviews changes to pinned versions and keeps enabled choices', async () => {
  const rootMods = [nativeMod('Team-First'), nativeMod('Team-Second')];
  const resolvePackage = async (gameId, ref) => packageFor(gameId, ref,
    ref.name === 'First' || ref.name === 'Second' ? [{ namespace: 'Team', name: 'Runtime', version: ref.name === 'First' ? '1.0.0' : '2.0.0' }] : []);
  const client = createSharingClient({ fetchImpl: async () => new Response(nativePayload(rootMods)), resolvePackage });
  const result = JSON.parse(await client.resolveThunderstoreProfile(key, 'peak'));
  assert.equal(result.mods.find(mod => mod.package.name === 'Runtime').version, '2.0.0');
  assert.deepEqual(result.versionChanges, []);
  const conflict = createSharingClient({
    fetchImpl: async () => new Response(nativePayload([...rootMods, nativeMod('Team-Runtime', '1.0.0', false)])), resolvePackage,
  });
  const reviewed = JSON.parse(await conflict.resolveThunderstoreProfile(key, 'peak'));
  const runtime = reviewed.mods.find(mod => mod.package.name === 'Runtime');
  assert.equal(runtime.version, '2.0.0');
  assert.equal(runtime.enabled, false);
  assert.deepEqual(reviewed.versionChanges, [{ namespace: 'Team', name: 'Runtime', from: '1.0.0', to: '2.0.0' }]);
});

test('an unavailable pinned upgrade leaves usable lower requirements and the original profile intact', async () => {
  const roots = [
    nativeMod('Team-Parent'), nativeMod('Team-NeedsMissing'), nativeMod('Team-NeedsAvailable'), nativeMod('Team-Runtime', '1.0.0'),
  ];
  const client = createSharingClient({
    fetchImpl: async () => new Response(nativePayload(roots)),
    resolvePackage: async (gameId, ref) => {
      if (ref.name === 'Runtime' && ref.version === '3.0.0') throw new ThunderstorePackageUnavailableError('Version missing.');
      const dependencies = ({
        Parent: [{ name: 'NeedsMissing', version: '1.0.0' }],
        NeedsMissing: [{ name: 'Runtime', version: '3.0.0' }],
        NeedsAvailable: [{ name: 'Runtime', version: '2.0.0' }],
      })[ref.name] ?? [];
      return packageFor(gameId, ref, dependencies.map(dependency => ({ namespace: 'Team', ...dependency })));
    },
  });
  const result = JSON.parse(await client.resolveThunderstoreProfile(key, 'lethal-company'));
  assert.deepEqual(result.mods.map(({ package: mod, version }) => [mod.name, version]), [['NeedsAvailable', '1.0.0'], ['Runtime', '2.0.0']]);
  assert.deepEqual(result.versionChanges, [{ namespace: 'Team', name: 'Runtime', from: '1.0.0', to: '2.0.0' }]);
  assert.deepEqual(result.skippedMods, [
    'Team/Parent v1.0.0 — requires unavailable Team/Runtime v3.0.0.',
    'Team/NeedsMissing v1.0.0 — requires unavailable Team/Runtime v3.0.0.',
  ]);
});

test('mods skipped for missing dependencies do not cause upgrades to retained pins', async () => {
  const roots = [nativeMod('Team-Runtime', '1.0.0'), nativeMod('Team-Skipped')];
  const client = createSharingClient({
    fetchImpl: async () => new Response(nativePayload(roots)),
    resolvePackage: async (gameId, ref) => {
      if (ref.name === 'Unlisted') throw new ThunderstorePackageUnavailableError('Not listed.');
      assert.notEqual(ref.version, '2.0.0');
      return packageFor(gameId, ref, ref.name === 'Skipped' ? [
        { namespace: 'Team', name: 'Runtime', version: '2.0.0' },
        { namespace: 'Team', name: 'Unlisted', version: '1.0.0' },
      ] : []);
    },
  });
  const result = JSON.parse(await client.resolveThunderstoreProfile(key, 'lethal-company'));
  assert.deepEqual(result.mods.map(({ package: mod, version }) => [mod.name, version]), [['Runtime', '1.0.0']]);
  assert.deepEqual(result.versionChanges, []);
  assert.equal(result.skippedMods.length, 1);
});

test('a pinned upgrade with a missing dependency preserves the working original version', async () => {
  const roots = [nativeMod('Team-Runtime', '1.0.0'), nativeMod('Team-NeedsUpgrade')];
  const client = createSharingClient({
    fetchImpl: async () => new Response(nativePayload(roots)),
    resolvePackage: async (gameId, ref) => {
      if (ref.name === 'Missing') throw new ThunderstorePackageUnavailableError('Not listed.');
      const deps = ref.name === 'NeedsUpgrade' ? [{ name: 'Runtime', version: '2.0.0' }]
        : ref.version === '2.0.0' ? [{ name: 'Missing', version: '1.0.0' }] : [];
      return packageFor(gameId, ref, deps.map(dep => ({ namespace: 'Team', ...dep })));
    },
  });
  const result = JSON.parse(await client.resolveThunderstoreProfile(key, 'lethal-company'));
  assert.deepEqual(result.mods.map(({ package: mod, version }) => [mod.name, version]), [['Runtime', '1.0.0']]);
  assert.deepEqual(result.versionChanges, []);
  assert.deepEqual(result.skippedMods, ['Team/NeedsUpgrade v1.0.0 — requires unavailable Team/Runtime v2.0.0.']);
});

test('Thunderstore import reviews unavailable mods and their dependents, keeping other exact versions and settings', async () => {
  const roots = [nativeMod('Team-Affected'), nativeMod('Team-Unlisted', '1.2.3'), nativeMod('Team-Available', '2.0.0', false)];
  const files = [{ name: 'BepInEx/config/settings.cfg', content: 'Keep this' }];
  const client = createSharingClient({
    fetchImpl: async () => new Response(nativePayload(roots, files)),
    resolvePackage: async (gameId, ref) => {
      if (ref.name === 'Unlisted') throw new ThunderstorePackageUnavailableError('Thunderstore no longer lists this mod for the selected game.');
      const dependencies = ({
        Affected: [{ name: 'Middle', version: '1.0.0' }, { name: 'Orphan', version: '1.0.0' }],
        Middle: [{ name: 'Unlisted', version: '1.2.3' }],
      })[ref.name] ?? [];
      return packageFor(gameId, ref, dependencies.map(dependency => ({ namespace: 'Team', ...dependency })));
    },
  });
  const result = JSON.parse(await client.resolveThunderstoreProfile(key, 'lethal-company'));
  assert.deepEqual(result.mods.map(({ package: mod, version, enabled }) => [mod.name, version, enabled]), [['Available', '2.0.0', false]]);
  assert.deepEqual(result.configFiles, { 'settings.cfg': 'Keep this' });
  assert.deepEqual(result.skippedMods, [
    'Team/Affected v1.0.0 — requires unavailable Team/Unlisted v1.2.3.',
    'Team/Unlisted v1.2.3 — Thunderstore no longer lists this mod for the selected game.',
  ]);
  const { createManager } = await import('../src/model.js');
  const manager = createManager({ getItem: () => null, setItem: () => {} }, { live: true });
  assert.equal(manager.readImport(JSON.stringify(result)).mods.length, 1);
});

test('Thunderstore import distinguishes an unavailable profile from retryable service failures', async () => {
  const payload = nativePayload([nativeMod('Team-Plugin')]);
  const fetchImpl = async () => new Response(payload);
  const missing = createSharingClient({ fetchImpl, resolvePackage: async () => {
    throw new ThunderstorePackageUnavailableError('Not listed for this game.');
  } });
  await assert.rejects(() => missing.resolveThunderstoreProfile(key, 'peak'), /None of the mods.*selected the right game/);
  const offline = createSharingClient({ fetchImpl, resolvePackage: async () => { throw new Error('Thunderstore is unavailable right now (HTTP 503).'); } });
  await assert.rejects(() => offline.resolveThunderstoreProfile(key, 'peak'), /Could not check Team\/Plugin v1\.0\.0.*HTTP 503/);
});

test('profile review and stored profile retain an exact unlisted dependency', async () => {
  const client = createSharingClient({
    fetchImpl: async () => new Response(nativePayload([nativeMod('Team-Plugin')])),
    resolvePackage: async (gameId, ref) => ref.name === 'Plugin'
      ? packageFor(gameId, ref, [{ namespace: 'Team', name: 'Legacy', version: '1.2.3' }])
      : { ...packageFor(gameId, ref), unlisted: true },
  });
  const json = await client.resolveThunderstoreProfile(key, 'lethal-company');
  assert.deepEqual(JSON.parse(json).unlistedMods, [{ namespace: 'Team', name: 'Legacy', version: '1.2.3' }]);
  const { createManager } = await import('../src/model.js');
  const manager = createManager({ getItem: () => null, setItem: () => {} }, { live: true });
  const plan = manager.readImport(json);
  const imported = manager.importProfile(json, plan.mods.map(entry => entry.package));
  const legacy = imported.mods.find(entry => entry.package.name === 'Legacy');
  assert.equal(legacy.package.unlisted, true);
  assert.equal(legacy.version, '1.2.3');
  assert.equal(legacy.enabled, true);
});

test('Thunderstore import validates inputs before network use, preserves Ember-mode checks, and refuses cross-game metadata', async () => {
  let calls = 0;
  const client = createSharingClient({ fetchImpl: async () => { calls++; return new Response(nativePayload([nativeMod('Team-Plugin')])); },
    resolvePackage: async (_gameId, ref) => packageFor('peak', ref) });
  await assert.rejects(() => client.resolveThunderstoreProfile('../invalid', 'repo'), /valid Thunderstore profile code/);
  await assert.rejects(() => client.resolveThunderstoreProfile(key, 'valheim'), /supported game/);
  assert.equal(calls, 0);
  await assert.rejects(() => client.resolveThunderstoreProfile(key, 'repo'), /selected game/);
  await assert.rejects(() => client.resolveProfile(key), /does not contain an Ember profile/);
});

test('a compatible inferred upgrade removes dependencies that only the superseded version required', async () => {
  const client = createSharingClient({ fetchImpl: async () => new Response(nativePayload([nativeMod('Team-First'), nativeMod('Team-Second')])),
    resolvePackage: async (gameId, ref) => {
      const dependencies = ref.name === 'First' ? [['Runtime', '1.0.0']]
        : ref.name === 'Second' ? [['Middle', '1.0.0']]
        : ref.name === 'Middle' ? [['Runtime', '2.0.0']]
        : ref.name === 'Runtime' ? [[ref.version === '1.0.0' ? 'OldLeaf' : 'NewLeaf', '1.0.0']] : [];
      return packageFor(gameId, ref, dependencies.map(([name, version]) => ({ namespace: 'Team', name, version })));
    } });
  const result = JSON.parse(await client.resolveThunderstoreProfile(key, 'repo'));
  assert(!result.mods.some(mod => mod.package.name === 'OldLeaf'));
  assert.equal(result.mods.find(mod => mod.package.name === 'Runtime').version, '2.0.0');
  assert.equal(result.mods.find(mod => mod.package.name === 'NewLeaf').enabled, true);
});

test('Thunderstore import limits parallel package resolution and rejects oversized dependency closures', async () => {
  let active = 0, maximum = 0;
  const mods = Array.from({ length: 8 }, (_, index) => nativeMod(`Team-Plugin${index}`));
  const client = createSharingClient({ fetchImpl: async () => new Response(nativePayload(mods)), resolvePackage: async (gameId, ref) => {
    active++; maximum = Math.max(maximum, active);
    await new Promise(resolve => setImmediate(resolve)); active--;
    return packageFor(gameId, ref);
  } });
  await client.resolveThunderstoreProfile(key, 'repo');
  assert.equal(maximum, 3);
  const roots = Array.from({ length: 4 }, (_, index) => nativeMod(`Team-Root${index}`));
  const tooLarge = createSharingClient({ fetchImpl: async () => new Response(nativePayload(roots)),
    resolvePackage: async (gameId, ref) => packageFor(gameId, ref, ref.name.startsWith('Root')
      ? Array.from({ length: 250 }, (_, index) => ({ namespace: 'Team', name: `${ref.name}Dependency${index}`, version: '1.0.0' }))
      : []) });
  await assert.rejects(() => tooLarge.resolveThunderstoreProfile(key, 'repo'), /exceed 1000/);
});
