const assert = require('node:assert/strict');
const { mkdir, readFile, symlink, writeFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { createMoonSweepersSupport } = require('../electron/moon-sweepers.cjs');
const { temporaryDirectory } = require('./temp-directory.cjs');

async function fixture(t, loaderName = 'MSML') {
  const gameDir = await temporaryDirectory(t);
  const calls = [];
  const found = { gameId: 'moon-sweepers', gameDir, steamExe: 'Steam.exe', loader: 'existing',
    loaderKind: 'bepinex', doorstopMajor: 4, canLaunchVanilla: true };
  const launcher = {
    findGame: async () => found,
    getLaunchStatus: async directory => { assert.equal(directory, gameDir); return found; },
    launchInstalledGame: async value => { calls.push(value); },
  };
  const files = {
    'doorstop_config.ini': `[General]\nenabled = true\ntarget_assembly = BepInEx\\core\\${loaderName === 'MSML' ? 'MSML.Boot' : 'BepInEx.Unity.IL2CPP'}.dll\nignore_disable_switch = false\n[Il2Cpp]\ncoreclr_path = dotnet\\coreclr.dll\ncorlib_dir = dotnet`,
    'dotnet/coreclr.dll': 'fixture coreclr',
    'dotnet/System.Private.CoreLib.dll': 'fixture core library',
    'BepInEx/core/BepInEx.Unity.IL2CPP.dll': 'fixture loader',
  };
  if (loaderName === 'MSML') {
    files['BepInEx/core/MSML.Boot.dll'] = 'fixture bootstrap';
    files['BepInEx/interop/Assembly-CSharp.dll'] = 'fixture generated interop';
    files['BepInEx/MoonSweepMods.install.json'] = '{}';
  } else files['BepInEx/patchers/MoonSweepers.ModEngine/MoonSweepers.ModEngine.dll'] = 'fixture patcher';
  for (const [relative, content] of Object.entries(files)) {
    const filename = path.join(gameDir, ...relative.split('/'));
    await mkdir(path.dirname(filename), { recursive: true });
    await writeFile(filename, content);
  }
  return { gameDir, found, calls, launcher, files, support: createMoonSweepersSupport({ launcher }) };
}

for (const loaderName of ['MSML', 'BepInEx 6 IL2CPP']) {
  test(`Moon Sweepers detects an installed ${loaderName} and launches through its current setup`, async t => {
    const f = await fixture(t, loaderName);
    const mods = loaderName === 'MSML' ? 'Mods' : 'BepInEx/plugins';
    await mkdir(path.join(f.gameDir, mods), { recursive: true });
    const status = await f.support.getStatus();
    assert.equal(status.loaderName, loaderName);
    assert.equal(status.canLaunchModded, true);
    assert.equal(status.canLaunchVanilla, true);
    assert.equal(status.experimental, true);
    assert.equal(await f.support.openModsPath(f.gameDir), path.join(f.gameDir, mods));
    assert.equal(await f.support.launch('modded', f.gameDir), true);
    assert.equal(await f.support.launch('vanilla', f.gameDir), true);
    assert.deepEqual(f.calls, [{ gameDir: f.gameDir, mode: 'modded' }, { gameDir: f.gameDir, mode: 'vanilla' }]);
    for (const [relative, content] of Object.entries(f.files)) {
      assert.equal(await readFile(path.join(f.gameDir, relative), 'utf8'), content);
    }
  });
}

test('Moon Sweepers clean, missing, incompatible and changed loader setups explain what is needed', async t => {
  const f = await fixture(t);
  f.found.loader = 'clean';
  assert.equal((await f.support.getStatus()).canLaunchModded, false);
  await assert.rejects(f.support.launch('modded', f.gameDir), /Install a Moon Sweepers loader/);
  await f.support.launch('vanilla', f.gameDir);
  f.found.loader = 'unsupported';
  f.found.canLaunchVanilla = false;
  await assert.rejects(f.support.launch('modded', f.gameDir), /Install MSML/);
  await assert.rejects(f.support.launch('vanilla', f.gameDir), /cannot be disabled/);
  assert.equal(f.calls.length, 1);
  const missing = createMoonSweepersSupport({ launcher: { findGame: async () => null } });
  assert.equal(await missing.getStatus(), null);
  await assert.rejects(missing.launch('modded'), /Choose the Moon Sweepers/);
  await assert.rejects(f.support.launch('invalid', f.gameDir), /Choose a launch mode/);
});

test('Moon Sweepers checks loader paths instead of following foreign targets or linked mod folders', async t => {
  const f = await fixture(t);
  const configPath = path.join(f.gameDir, 'doorstop_config.ini');
  const config = f.files['doorstop_config.ini'];
  for (const changed of [
    config.replace('MSML.Boot.dll', 'Unknown.dll'),
    config.replace('BepInEx\\core\\MSML.Boot.dll', '..\\elsewhere\\MSML.Boot.dll'),
    config.replace('corlib_dir = dotnet', 'corlib_dir = C:\\outside'),
    config + '\n[General]\nenabled = true',
  ]) {
    await writeFile(configPath, changed);
    assert.equal((await f.support.getStatus()).canLaunchModded, false);
  }
  await writeFile(configPath, config);
  const external = await temporaryDirectory(t);
  await symlink(external, path.join(f.gameDir, 'Mods'), 'junction');
  assert.equal(await f.support.openModsPath(f.gameDir), f.gameDir);
  assert.throws(() => f.support.externalUrl('https://example.com'), /Choose a Moon Sweepers page/);
  assert.equal(f.support.externalUrl('loader'), 'https://github.com/Wehrum/MSML');
  assert.equal(f.support.externalUrl('mods'), 'https://www.nexusmods.com/moonsweepers');
});
