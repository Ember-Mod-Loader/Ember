const assert = require('node:assert/strict');
const { readFile, readdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { registerMoonActions } = require('../electron/moon-actions.cjs');
const { createMoonSweepersSupport } = require('../electron/moon-sweepers.cjs');
const { temporaryDirectory } = require('./temp-directory.cjs');

async function fixture(t) {
  const directory = await temporaryDirectory(t);
  const handlers = new Map();
  const found = { gameId: 'moon-sweepers', gameDir: path.join(directory, 'SteamGame'), canLaunchModded: true, canLaunchVanilla: true };
  const calls = [];
  const opened = [];
  const sources = [];
  let running = false;
  let clock = 100_000;
  let selection = { canceled: true, filePaths: [] };
  let launch = async () => true;
  let find = async () => ({ ...found });
  const source = createMoonSweepersSupport({ launcher: {} });
  const support = {
    getStatus: async gameDir => { calls.push({ method: 'status', gameDir }); return find(gameDir); },
    getRunningStatus: async () => ({ running, processCount: running ? 1 : 0 }),
    launch: async (mode, gameDir) => { calls.push({ method: 'launch', mode, gameDir }); return launch(mode, gameDir); },
    openModsPath: async gameDir => { calls.push({ method: 'folder', gameDir }); return path.join(found.gameDir, 'Mods'); },
    externalUrl: source.externalUrl,
  };
  const window = {};
  const actions = registerMoonActions({
    directory, support, now: () => clock,
    handle: (name, callback) => handlers.set(name, callback),
    getWindow: () => window,
    dialog: { showOpenDialog: async (actualWindow, options) => {
      assert.equal(actualWindow, window);
      assert.equal(options.title, 'Choose the Moon Sweepers game folder');
      assert.deepEqual(options.properties, ['openDirectory']);
      return selection;
    } },
    shell: { openPath: async value => { opened.push(value); return ''; }, openExternal: async value => { sources.push(value); } },
  });
  return { directory, found, calls, opened, sources, actions,
    invoke: (name, ...args) => handlers.get(name)(...args),
    running(value) { running = value; },
    advance(milliseconds) { clock += milliseconds; },
    selection(value) { selection = value; },
    launch(value) { launch = value; },
    find(value) { find = value; },
  };
}

test('Moon launch controls forward the selected mode and block repeated launches until the session ends', async t => {
  const f = await fixture(t);
  assert.equal(await f.invoke('launch-moon', 'modded'), true);
  assert.equal(f.actions.isBusy(), true);
  assert.deepEqual(f.calls.filter(call => call.method === 'launch'), [{ method: 'launch', mode: 'modded', gameDir: f.found.gameDir }]);
  await assert.rejects(f.invoke('launch-moon', 'vanilla'), /starting/);
  assert.equal((await f.invoke('moon-running-status')).launchPending, true);
  f.running(true);
  const active = await f.invoke('moon-status');
  assert.equal(active.running, true);
  assert.equal(active.launchPending, false);
  await assert.rejects(f.invoke('launch-moon', 'modded'), /already running/);
  f.running(false);
  assert.equal((await f.invoke('moon-status')).running, false);
  assert.equal(await f.invoke('launch-moon', 'vanilla'), true);
  assert.equal(f.calls.filter(call => call.method === 'launch').at(-1).mode, 'vanilla');
});

test('Moon launch errors clear pending state and an in-progress launch excludes concurrent operations', async t => {
  const f = await fixture(t);
  f.launch(async () => { throw new Error('Steam could not start'); });
  await assert.rejects(f.invoke('launch-moon', 'modded'), /Steam could not start/);
  assert.equal(f.actions.isBusy(), false);
  assert.equal((await f.invoke('moon-running-status')).launchPending, false);
  let entered;
  let finish;
  const started = new Promise(resolve => { entered = resolve; });
  f.launch(async () => { entered(); await new Promise(resolve => { finish = resolve; }); return true; });
  const first = f.invoke('launch-moon', 'vanilla');
  await started;
  await assert.rejects(f.invoke('choose-moon-game'), /already being prepared/);
  finish();
  assert.equal(await first, true);
  f.advance(30_000);
  assert.equal((await f.invoke('moon-running-status')).launchPending, false);
  assert.equal(f.actions.isBusy(), false);
});

test('Moon folder selection saves the validated Steam folder and cancellation keeps the current choice', async t => {
  const f = await fixture(t);
  const settings = path.join(f.directory, 'moon-sweepers.json');
  const chosen = path.join(f.directory, 'OtherSteamGame');
  f.find(async gameDir => ({ ...f.found, gameDir: gameDir ?? f.found.gameDir }));
  f.selection({ canceled: false, filePaths: [chosen] });
  const selected = await f.invoke('choose-moon-game');
  assert.equal(selected.gameDir, chosen);
  assert.deepEqual(JSON.parse(await readFile(settings, 'utf8')), { gameDir: chosen });
  assert.deepEqual(await readdir(f.directory), ['moon-sweepers.json']);
  f.selection({ canceled: true, filePaths: [] });
  assert.equal((await f.invoke('choose-moon-game')).gameDir, chosen);
  assert.deepEqual(JSON.parse(await readFile(settings, 'utf8')), { gameDir: chosen });
  f.selection({ canceled: false, filePaths: [path.join(f.directory, 'invalid')] });
  f.find(async () => null);
  await assert.rejects(f.invoke('choose-moon-game'), /Choose the Moon Sweepers folder/);
  assert.deepEqual(JSON.parse(await readFile(settings, 'utf8')), { gameDir: chosen });
});

test('Moon source and mod-folder controls use the allowed destinations', async t => {
  const f = await fixture(t);
  await writeFile(path.join(f.directory, 'moon-sweepers.json'), JSON.stringify({ gameDir: f.found.gameDir }));
  await f.invoke('open-moon-mods');
  assert.deepEqual(f.opened, [path.join(f.found.gameDir, 'Mods')]);
  assert.deepEqual(f.calls.at(-1), { method: 'folder', gameDir: f.found.gameDir });
  await f.invoke('open-moon-source', 'loader');
  await f.invoke('open-moon-source', 'mods');
  assert.deepEqual(f.sources, ['https://github.com/Wehrum/MSML', 'https://www.nexusmods.com/moonsweepers']);
  assert.throws(() => f.invoke('open-moon-source', 'https://example.com'), /Choose a Moon Sweepers page/);
  assert.equal(f.sources.length, 2);
});

test('Moon folder controls can recover when Steam moves a saved installation', async t => {
  const f = await fixture(t);
  const stale = path.join(f.directory, 'OldSteamGame');
  const settings = path.join(f.directory, 'moon-sweepers.json');
  await writeFile(settings, JSON.stringify({ gameDir: stale }));
  f.find(async gameDir => {
    if (gameDir === stale) throw new Error('Choose the game folder registered in Steam');
    return { ...f.found, gameDir: gameDir ?? f.found.gameDir };
  });
  assert.equal((await f.invoke('moon-status')).gameDir, f.found.gameDir);
  f.selection({ canceled: false, filePaths: [f.found.gameDir] });
  await f.invoke('choose-moon-game');
  assert.deepEqual(JSON.parse(await readFile(settings, 'utf8')), { gameDir: f.found.gameDir });
});
