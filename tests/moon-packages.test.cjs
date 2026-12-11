const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { mkdir, readFile, writeFile, access, symlink } = require('node:fs/promises');
const { createMoonPackageStore, mappedPath } = require('../electron/moon-packages.cjs');
const { zipFixture } = require('./zip-fixture.cjs');
const { temporaryDirectory } = require('./temp-directory.cjs');

async function fixture(t) {
  const root = await temporaryDirectory(t);
  const gameDir = path.join(root, 'game');
  await mkdir(gameDir);
  const store = createMoonPackageStore({ gameDir, temporaryRoot: path.join(root, 'staging') });
  let sequence = 0;
  async function install(id, content = id, requirements = [], entries) {
    const zip = path.join(root, `mod-${sequence++}.zip`);
    await writeFile(zip, zipFixture(entries ?? [{ name: `BepInEx/plugins/${id}.dll`, content }]));
    return store.importArchive(zip, { id, name: `Mod ${id}`, version: '1.0', requirements });
  }
  return { root, gameDir, store, install, file: id => path.join(gameDir, 'BepInEx/plugins', id + '.dll') };
}

test('Moon installs multiple mods, toggles only the selected one, updates and removes its own files', async t => {
  const f = await fixture(t);
  await f.install('10'); await f.install('11');
  await f.store.change('10', false);
  await assert.rejects(access(f.file('10')), /ENOENT/);
  assert.equal(await readFile(f.file('11'), 'utf8'), '11');
  await f.store.change('10', true);
  await f.install('10', 'updated');
  assert.equal(await readFile(f.file('10'), 'utf8'), 'updated');
  await f.store.change('10', false, true);
  assert.equal((await f.store.list()).length, 1);
  assert.equal(await readFile(f.file('11'), 'utf8'), '11');
});

test('Moon disables and removes the transitive dependent group only when requested', async t => {
  const f = await fixture(t);
  await f.install('10'); await f.install('11', '11', ['10']); await f.install('12', '12', ['11']);
  await assert.rejects(f.store.change('10', false), /affected mods together/);
  await f.store.change('10', false, false, true);
  assert.equal((await f.store.list()).filter(mod => mod.enabled).length, 0);
  await assert.rejects(f.store.change('12', true), /required Nexus mods/);
  await f.store.change('10', true); await f.store.change('11', true); await f.store.change('12', true);
  await f.store.change('10', false, true, true);
  assert.deepEqual(await f.store.list(), []);
});

test('Moon preserves outside files, modified managed files, other mods and the game executable', async t => {
  const f = await fixture(t);
  await f.install('10');
  await writeFile(f.file('11'), 'outside manager');
  await assert.rejects(f.install('11'), /outside Ember/);
  assert.equal(await readFile(f.file('11'), 'utf8'), 'outside manager');
  await writeFile(f.file('10'), 'custom changes');
  await assert.rejects(f.store.change('10', false), /changed outside Ember/);
  assert.equal(await readFile(f.file('10'), 'utf8'), 'custom changes');
  await assert.rejects(f.install('12', '', [], [{ name: 'MoonSweepers.exe', content: 'bad' }]), /separate installer/);
  await assert.rejects(f.install('12', '', [], [{ name: 'BepInEx/core/loader.dll', content: 'bad' }]), /loader files/);
  await assert.rejects(f.install('12', '', [], [{ name: '../escape.dll', content: 'bad' }]));
});

test('Moon rejects shared enabled paths and junction targets without damaging installed mods', async t => {
  const f = await fixture(t);
  await f.install('10');
  await assert.rejects(f.install('11', '', [], [{ name: 'BepInEx/plugins/10.dll', content: 'other' }]), /Two enabled mods/);
  assert.equal(await readFile(f.file('10'), 'utf8'), '10');
  const outside = await temporaryDirectory(t);
  await symlink(outside, path.join(f.gameDir, 'Mods'), 'junction');
  await assert.rejects(f.install('12', '', [], [{ name: 'Mods/12.dll', content: 'other' }]), /link or file/);
});

test('Moon maps wrapped BepInEx plugins, rootless plugins, MSML files and the required patcher', () => {
  assert.equal(mappedPath('Package/BepInEx/plugins/Mod.dll', '10', 'bepinex'), 'BepInEx/plugins/Mod.dll');
  assert.equal(mappedPath('Mod.dll', '10', 'bepinex'), 'BepInEx/plugins/Ember-Nexus-10/Mod.dll');
  assert.equal(mappedPath('Example/Mod.dll', '10', 'msml'), 'Mods/Ember-Nexus-10/Example/Mod.dll');
  assert.equal(mappedPath('MoonSweepers.ModEngine.dll', '9', 'bepinex'), 'BepInEx/patchers/MoonSweepers.ModEngine/MoonSweepers.ModEngine.dll');
});

test('Moon recovers an interrupted transaction and keeps the previous mod index', async t => {
  const f = await fixture(t);
  await f.install('10', 'original');
  const directory = path.join(f.gameDir, '.ember-nexus');
  const before = createHash('sha256').update('original').digest('hex');
  const after = createHash('sha256').update('interrupted').digest('hex');
  await writeFile(path.join(directory, 'blobs', after), 'interrupted');
  await writeFile(f.file('10'), 'interrupted');
  await writeFile(path.join(directory, 'transaction.json'), JSON.stringify({ transaction: 'interrupted-test', files: [{ path: 'BepInEx/plugins/10.dll', before, after }] }));
  assert.equal((await f.store.list()).length, 1);
  assert.equal(await readFile(f.file('10'), 'utf8'), 'original');
  await assert.rejects(access(path.join(directory, 'transaction.json')), /ENOENT/);
});

test('Moon verifies BepInEx downloads before installing any files', async t => {
  const f = await fixture(t);
  const store = createMoonPackageStore({ gameDir: f.gameDir, temporaryRoot: path.join(f.root, 'staging'), fetch: async () => new Response(zipFixture([{ name: 'winhttp.dll', content: 'wrong' }])) });
  await assert.rejects(store.installLoader(), /verified official build/);
  await assert.rejects(access(path.join(f.gameDir, 'winhttp.dll')), /ENOENT/);
});

test('Moon rechecks game state before committing a staged mod to disk', async t => {
  const f = await fixture(t);
  const zip = path.join(f.root, 'running.zip');
  await writeFile(zip, zipFixture([{ name: 'BepInEx/plugins/10.dll', content: 'plugin' }]));
  const store = createMoonPackageStore({ gameDir: f.gameDir, temporaryRoot: path.join(f.root, 'stage'),
    assertEditable: async () => { throw new Error('Close Moon Sweepers before changing its mods.'); } });
  await assert.rejects(store.importArchive(zip, { id: '10', name: 'Example', version: '1', requirements: [] }), /Close Moon Sweepers/);
  await assert.rejects(access(f.file('10')), /ENOENT/);
  assert.deepEqual(await store.list(), []);
});
