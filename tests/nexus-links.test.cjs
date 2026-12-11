const assert = require('node:assert/strict');
const { readFile, writeFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { parseNexusLink, createNexusProtocolClient, nexusManagerPage } = require('../electron/nexus-links.cjs');
const { registerMoonActions } = require('../electron/moon-actions.cjs');
const { temporaryDirectory } = require('./temp-directory.cjs');
const expires = () => Math.floor(Date.now() / 1000) + 600;
const link = (modId = 10) => `nxm://moonsweepers/mods/${modId}/files/30?key=test-site-approval&expires=${expires()}&user_id=100`;

test('Nexus approval parsing validates game, IDs, user, expiry and duplicate auth fields without exposing tokens', () => {
  const parsed = parseNexusLink(link());
  assert.equal(parsed.modId, 10); assert.equal(parsed.fileId, 30); assert.equal(parsed.userId, 100);
  assert.equal(parsed.key, 'test-site-approval');
  for (const invalid of [link().replace('moonsweepers', 'skyrim'), link().replace('nxm:', 'https:'), link().replace('/mods/10/', '/mods/../'),
    link() + '&key=another', link().replace(/expires=\d+/, 'expires=1'), link().replace('user_id=100', 'user_id=0'), link().replace('nxm://', 'nxm://user@')]) {
    assert.throws(() => parseNexusLink(invalid), error => !error.message.includes('test-site-approval'));
  }
  const page = new URL(nexusManagerPage(9, 172));
  assert.equal(page.hostname, 'www.nexusmods.com'); assert.equal(page.searchParams.get('nmm'), '1'); assert.equal(page.searchParams.get('file_id'), '172');
});

test('Nexus protocol association is explicit and portable builds do not register transient executables', () => {
  const registrations = [];
  const app = { isDefaultProtocolClient: () => false, getApplicationNameForProtocol: () => 'Vortex', setAsDefaultProtocolClient: (...args) => { registrations.push(args); return true; } };
  const client = createNexusProtocolClient({ app, executable: 'C:\\Ember\\Ember.exe' });
  assert.deepEqual(client.status(), { available: true, owned: false, previousHandler: 'Vortex' });
  assert.deepEqual(registrations, []);
  client.enable(); assert.equal(registrations[0][0], 'nxm');
  const portable = createNexusProtocolClient({ app, portable: true });
  assert.equal(portable.status().available, false);
  assert.throws(() => portable.enable(), /installed test app/);
  assert.equal(registrations.length, 1);
});

async function fixture(t, previousHandler = '', automatic = false) {
  const directory = await temporaryDirectory(t);
  const handlers = new Map();
  const opened = [];
  const events = [];
  const installed = [];
  const archives = [];
  let owned = false;
  let enabled = 0;
  let automaticCallbacks;
  const actions = registerMoonActions({ directory, handle: (name, callback) => handlers.set(name, callback), dialog: {},
    getWindow: () => ({ webContents: { isDestroyed: () => false, send: (name, value) => events.push({ name, value }) } }),
    shell: { openExternal: async url => { opened.push(url); } },
    support: { getStatus: async () => ({ gameDir: directory, canLaunchModded: true }), getRunningStatus: async () => ({ running: false }) },
    nexusProtocol: { status: () => ({ available: true, owned, previousHandler }), enable: () => { enabled++; owned = true; return true; } },
    betaBrowser: automatic ? { start: (_request, callbacks) => { automaticCallbacks = callbacks; callbacks.onStatus({ phase: 'auto-waiting', message: 'Starting free download…' }); }, cancel() {}, show: () => true } : undefined,
    nexus: { details: async modId => ({ name: `Mod ${modId}`, requirements: [], files: [{ fileId: 30, extension: 'zip', size: 7, version: '2.5' }] }), verifyFile: async () => {} },
    account: { isBusy: () => false, downloadLinks: async (modId, fileId, _direct, approval) => {
      if (!approval) { const error = new Error('Approve on Nexus'); error.code = 'NEXUS_BROWSER_REQUIRED'; throw error; }
      assert.equal(approval.modId, modId); assert.equal(approval.fileId, fileId);
      return ['https://cf-files.nexusmods.com/mod.zip'];
    } },
    transfer: async options => { archives.push(options.target); await writeFile(options.target, 'archive'); },
    createStore: () => ({ list: async () => [], importArchive: async (_file, mod) => { installed.push(mod.id); } }),
  });
  return { actions, opened, events, installed, archives, enabled: () => enabled, automaticCallbacks: () => automaticCallbacks,
    invoke: (name, ...args) => handlers.get(name)(...args) };
}

test('Nexus free download opens approval page, accepts matching handoff and installs through the normal verified pipeline', async t => {
  const f = await fixture(t);
  const start = await f.invoke('moon-download-mod', 10, 30, 'bepinex');
  assert.equal(start.browser, true); assert.equal(start.state.phase, 'waiting');
  assert.equal(f.enabled(), 1); assert.equal(f.opened.length, 1); assert.deepEqual(f.installed, []);
  assert.equal(f.actions.isBusy(), true);
  await f.actions.receiveNxm(link());
  assert.deepEqual(f.installed, ['10']); assert.equal(f.actions.isBusy(), false);
  assert.equal(f.invoke('moon-nexus-browser-state').phase, 'complete');
  assert.equal(JSON.stringify(f.events).includes('test-site-approval'), false);
  await assert.rejects(readFile(f.archives[0]), /ENOENT/);
});

test('beta automatic free downloads return approval internally without opening an external browser or changing defaults', async t => {
  const f = await fixture(t, 'Vortex', true);
  const start = await f.invoke('moon-download-mod', 10, 30, 'bepinex');
  assert.equal(start.state.phase, 'auto-waiting'); assert.equal(start.state.auto, true);
  assert.equal(f.enabled(), 0); assert.deepEqual(f.opened, []);
  await f.automaticCallbacks().onApproval(link());
  assert.deepEqual(f.installed, ['10']);
});

test('Nexus free download does not replace another mod manager until the user chooses Ember', async t => {
  const f = await fixture(t, 'Vortex');
  const start = await f.invoke('moon-download-mod', 10, 30, 'bepinex');
  assert.equal(start.state.phase, 'handler-required'); assert.equal(f.enabled(), 0); assert.deepEqual(f.opened, []);
  assert.equal((await f.invoke('moon-enable-nexus-links')).phase, 'waiting');
  assert.equal(f.enabled(), 1); assert.equal(f.opened.length, 1);
  f.invoke('moon-cancel-nexus-download', 10, 30);
  assert.equal(f.actions.isBusy(), false);
  await assert.rejects(f.actions.receiveNxm(link()), /Start this Moon Sweepers download/);
  assert.deepEqual(f.installed, []);
});

test('Nexus callbacks cannot install unsolicited files and each requested approval is used once', async t => {
  const f = await fixture(t);
  await assert.rejects(f.actions.receiveNxm(link()), /Start this Moon Sweepers download/);
  await assert.rejects(f.actions.receiveNxm(link()), /Start this Moon Sweepers download/);
  assert.equal(f.events.filter(event => event.name === 'modrelay:moon-nexus-browser' && event.value.phase === 'error').length, 2);
  await f.invoke('moon-download-mod', 10, 30, 'bepinex');
  await assert.rejects(f.actions.receiveNxm(link(11)), /Start this Moon Sweepers download/);
  await f.actions.receiveNxm(link());
  await assert.rejects(f.actions.receiveNxm(link()), /Start this Moon Sweepers download/);
  assert.deepEqual(f.installed, ['10']);
});
