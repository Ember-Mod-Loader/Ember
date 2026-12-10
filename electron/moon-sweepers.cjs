const { lstat, readFile, realpath } = require('node:fs/promises');
const path = require('node:path');
const { createSteamAdapter } = require('./steam.cjs');

const GAME_ID = 'moon-sweepers';
const MAX_CONFIG_BYTES = 128 * 1024;
const LINKS = Object.freeze({
  loader: 'https://github.com/Wehrum/MSML',
  mods: 'https://www.nexusmods.com/moonsweepers',
});
const TARGETS = new Map([
  ['bepinex/core/msml.boot.dll', 'MSML'],
  ['bepinex/core/bepinex.unity.il2cpp.dll', 'BepInEx 6 IL2CPP'],
]);

async function localEntry(root, relative, directory = false) {
  if (typeof relative !== 'string' || !relative || relative.includes('\0')) return null;
  const normalized = relative.replaceAll('\\', '/');
  if (normalized.startsWith('/') || normalized.split('/').some(part => !part || part === '.' || part === '..' || /[<>:"|?*]/.test(part))) return null;
  const expected = path.join(root, ...normalized.split('/'));
  let metadata;
  try { metadata = await lstat(expected); }
  catch (error) { if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null; throw error; }
  if (metadata.isSymbolicLink() || (directory ? !metadata.isDirectory() : !metadata.isFile())) return null;
  const canonical = await realpath(expected);
  const key = value => process.platform === 'win32' ? value.toLowerCase() : value;
  return key(canonical) === key(expected) ? { path: canonical, size: metadata.size } : null;
}

function loaderConfig(text) {
  const sections = new Map();
  let section;
  for (const line of text.split(/\r?\n/)) {
    const label = /^\s*\[([\w]+)\]\s*$/.exec(line)?.[1].toLowerCase();
    if (label) {
      if (sections.has(label)) return null;
      section = new Map();
      sections.set(label, section);
    } else if (section) {
      const pair = /^\s*([\w]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (!pair) continue;
      const key = pair[1].toLowerCase();
      if (section.has(key)) return null;
      section.set(key, pair[2]);
    }
  }
  return sections;
}

function createMoonSweepersSupport({ launcher = createSteamAdapter({ gameId: GAME_ID }) } = {}) {
  async function getStatus(gameDir) {
    const found = gameDir ? await launcher.getLaunchStatus(gameDir) : await launcher.findGame();
    if (!found) return null;
    if (found.gameId !== GAME_ID) throw new Error('Choose Moon Sweepers from your Steam library.');
    const base = { ...found, experimental: true, canLaunchModded: false, loaderName: '' };
    if (found.loader === 'clean') {
      return { ...base, canLaunchVanilla: true, message: 'Install a Moon Sweepers loader to play with mods.' };
    }
    const blocked = { ...base, canLaunchVanilla: found.canLaunchVanilla === true,
      message: 'Install MSML or the Moon Sweepers BepInEx 6 loader, then refresh the game setup.' };
    if (!['existing', 'managed'].includes(found.loader) || found.doorstopMajor !== 4 || found.loaderKind !== 'bepinex') return blocked;
    const ini = await localEntry(found.gameDir, 'doorstop_config.ini');
    if (!ini || ini.size > MAX_CONFIG_BYTES) return blocked;
    const config = loaderConfig(await readFile(ini.path, 'utf8'));
    const general = config?.get('general');
    const il2cpp = config?.get('il2cpp');
    const target = general?.get('target_assembly')?.replaceAll('\\', '/');
    const loaderName = typeof target === 'string' && TARGETS.get(target.toLowerCase());
    if (!loaderName || !il2cpp || !(await localEntry(found.gameDir, target))) return blocked;
    const runtime = il2cpp.get('coreclr_path');
    const libraries = il2cpp.get('corlib_dir');
    if (!(await localEntry(found.gameDir, runtime)) || !(await localEntry(found.gameDir, libraries, true)) ||
        !(await localEntry(found.gameDir, `${libraries}/System.Private.CoreLib.dll`)) ||
        !(await localEntry(found.gameDir, 'BepInEx/core/BepInEx.Unity.IL2CPP.dll'))) return blocked;
    if (loaderName === 'MSML') {
      if (!(await localEntry(found.gameDir, 'BepInEx/interop/Assembly-CSharp.dll')) ||
          !(await localEntry(found.gameDir, 'BepInEx/MoonSweepMods.install.json'))) return blocked;
    } else if (!(await localEntry(found.gameDir, 'BepInEx/patchers/MoonSweepers.ModEngine/MoonSweepers.ModEngine.dll'))) return blocked;
    return { ...base, canLaunchModded: true, loaderName,
      message: `${loaderName} is installed. Moon Sweepers mods are managed in the game folder.` };
  }

  async function launch(mode, gameDir) {
    if (mode !== 'modded' && mode !== 'vanilla') throw new Error('Choose a launch mode.');
    const state = await getStatus(gameDir);
    if (!state) throw new Error('Choose the Moon Sweepers game folder in Settings.');
    if (mode === 'modded' && !state.canLaunchModded) throw new Error(state.message);
    if (mode === 'vanilla' && !state.canLaunchVanilla) throw new Error('The installed Moon Sweepers loader cannot be disabled for a vanilla launch.');
    await launcher.launchInstalledGame({ gameDir: state.gameDir, mode });
    return true;
  }

  async function openModsPath(gameDir) {
    const state = await getStatus(gameDir);
    if (!state) throw new Error('Choose the Moon Sweepers game folder in Settings.');
    const relative = state.loaderName === 'MSML' ? 'Mods' : 'BepInEx/plugins';
    return (await localEntry(state.gameDir, relative, true))?.path ?? state.gameDir;
  }

  async function getRunningStatus() {
    return launcher.getRunningStatus();
  }

  function externalUrl(kind) {
    if (!Object.hasOwn(LINKS, kind)) throw new Error('Choose a Moon Sweepers page.');
    return LINKS[kind];
  }

  return { getStatus, getRunningStatus, launch, openModsPath, externalUrl };
}

module.exports = { createMoonSweepersSupport };
