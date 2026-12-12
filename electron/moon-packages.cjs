const { createHash, randomUUID } = require('node:crypto');
const { createReadStream, createWriteStream } = require('node:fs');
const { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, unlink, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { extractArchive } = require('./archive.cjs');

const LOADER_URL = 'https://builds.bepinex.dev/projects/bepinex_be/791/BepInEx-Unity.IL2CPP-win-x64-6.0.0-be.791%2Bb782da4.zip';
const LOADER_HASH = 'bb1c510909b69522733791f3a0817a487379a52da6468a492f1c9c19b3ec6f9a';
const HASH = /^[a-f0-9]{64}$/;
const ID = /^(?:loader|[1-9][0-9]{0,9})$/;
const ROOT_FILES = new Set(['winhttp.dll', 'doorstop_config.ini', '.doorstop_version', 'changelog.txt']);
const key = value => value.normalize('NFC').toUpperCase();
const stat = file => lstat(file).catch(error => { if (error.code === 'ENOENT') return null; throw error; });

function parts(relative) {
  if (typeof relative !== 'string' || relative.length > 1000) throw new Error('Invalid Moon Sweepers mod path.');
  const result = relative.split('/');
  if (result.length > 30 || result.some(part => !part || part === '.' || part === '..' || part.length > 255 ||
    /[<>:"\\|?*\x00-\x1f\x7f]/.test(part) || /[. ]$/.test(part) || /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(part))) throw new Error('Unsafe Moon Sweepers mod path.');
  return result;
}

function allowed(relative, loader = false) {
  const segments = parts(relative);
  if (loader && (ROOT_FILES.has(relative) || /^(?:BepInEx\/core|dotnet)\/.+/i.test(relative))) return segments;
  if (/^BepInEx\/(?:plugins|patchers|config)\/.+/i.test(relative) || /^Mods\/.+/i.test(relative)) {
    if (/\.(?:exe|com|bat|cmd|ps1|vbs|lnk|msi)$/i.test(relative)) throw new Error('This archive needs a separate installer. Open its Nexus page for instructions.');
    return segments;
  }
  throw new Error('This file is outside the Moon Sweepers mod folders.');
}

async function safe(root, relative, create = false) {
  const segments = parts(relative);
  const base = await stat(root);
  if (!base?.isDirectory() || base.isSymbolicLink()) throw new Error('The Moon Sweepers folder must be a regular folder.');
  let current = root;
  for (const segment of segments.slice(0, -1)) {
    current = path.join(current, segment);
    if (create && !(await stat(current))) await mkdir(current);
    const entry = await stat(current);
    if (entry && (!entry.isDirectory() || entry.isSymbolicLink())) throw new Error('A Moon Sweepers mod path crosses a link or file.');
  }
  const file = path.join(root, ...segments);
  const metadata = await stat(file);
  if (metadata && (!metadata.isFile() || metadata.isSymbolicLink())) throw new Error('A Moon Sweepers mod file is not a regular file.');
  return file;
}

async function digest(file, algorithm = 'sha256') {
  if (!(await stat(file))) return null;
  const hash = createHash(algorithm);
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function atomic(file, content) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try { await writeFile(temporary, content, { flag: 'wx' }); await rename(temporary, file); }
  finally { await rm(temporary, { force: true }); }
}

async function tree(root, prefix = '') {
  const files = [];
  for (const entry of await readdir(path.join(root, prefix), { withFileTypes: true })) {
    const relative = prefix + entry.name;
    const metadata = await lstat(path.join(root, relative));
    if (metadata.isSymbolicLink()) throw new Error('Mod archives cannot contain links.');
    if (metadata.isDirectory()) files.push(...await tree(root, relative + '/'));
    else if (metadata.isFile()) files.push(relative);
    else throw new Error('Mod archives cannot contain special files.');
  }
  return files;
}

function mappedPath(relative, id, layout) {
  let segments = parts(relative);
  const marker = segments.findIndex(part => /^(?:BepInEx|plugins|patchers|config|Mods)$/i.test(part));
  if (marker > 0) segments = segments.slice(marker);
  const [first, second] = segments;
  if (/^(?:readme|license|changelog|installing)(?:[._ -]|$)/i.test(segments.at(-1)) && !/^(?:BepInEx|Mods|plugins|patchers|config)$/i.test(first)) return null;
  if (/^BepInEx$/i.test(first)) {
    if (!/^(?:plugins|patchers|config)$/i.test(second ?? '')) throw new Error('This archive includes loader files. Use BepInEx setup instead of importing it as a mod.');
    return ['BepInEx', second.toLowerCase(), ...segments.slice(2)].join('/');
  }
  if (/^(?:plugins|patchers|config)$/i.test(first)) return ['BepInEx', first.toLowerCase(), ...segments.slice(1)].join('/');
  if (/^Mods$/i.test(first)) return ['Mods', ...segments.slice(1)].join('/');
  if (/^(?:winhttp\.dll|doorstop_config\.ini|\.doorstop_version|GameAssembly\.dll|UnityPlayer\.dll)$/i.test(first) || /^dotnet$/i.test(first)) throw new Error('This archive includes loader or game files. Check its Nexus installation instructions.');
  if (id === '9' && segments.at(-1).toLowerCase() === 'moonsweepers.modengine.dll') return 'BepInEx/patchers/MoonSweepers.ModEngine/MoonSweepers.ModEngine.dll';
  return `${layout === 'msml' ? 'Mods' : 'BepInEx/plugins'}/Ember-Nexus-${id}/${relative}`;
}

function createMoonPackageStore({ gameDir, temporaryRoot, fetch: fetchFile = globalThis.fetch, assertEditable = async () => {} }) {
  const managed = path.join(gameDir, '.ember-nexus');
  const stateFile = path.join(managed, 'state.json');
  const journalFile = path.join(managed, 'transaction.json');
  const blobs = path.join(managed, 'blobs');
  let locked = false;

  async function initialize() {
    for (const directory of [managed, blobs]) {
      if (!(await stat(directory))) await mkdir(directory);
      const info = await stat(directory);
      if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Ember’s Moon Sweepers storage is not a regular folder.');
    }
  }

  function validateState(state) {
    if (state?.version !== 1 || typeof state.transaction !== 'string' || !Array.isArray(state.mods) || state.mods.length > 2000) throw new Error('Ember’s Nexus mod index is invalid.');
    const ids = new Set();
    let count = 0;
    for (const mod of state.mods) {
      if (!ID.test(mod.id) || ids.has(mod.id) || typeof mod.name !== 'string' || mod.name.length > 200 || typeof mod.version !== 'string' || mod.version.length > 100 ||
        typeof mod.enabled !== 'boolean' || !Array.isArray(mod.files) || !Array.isArray(mod.requirements) || mod.requirements.some(id => !/^[1-9][0-9]{0,9}$/.test(id))) throw new Error('Ember’s Nexus mod index is invalid.');
      ids.add(mod.id);
      for (const file of mod.files) { allowed(file.path, mod.id === 'loader'); if (!HASH.test(file.hash) || ++count > 20_000) throw new Error('Ember’s Nexus file index is invalid.'); }
    }
    return state;
  }

  async function json(file) {
    const filename = await safe(managed, path.basename(file));
    const info = await stat(filename);
    if (!info) return null;
    if (info.size > 8 * 1024 * 1024) throw new Error('Ember’s Nexus index exceeds its supported size.');
    return JSON.parse(await readFile(filename, 'utf8'));
  }

  function desired(state) {
    const plan = new Map();
    for (const mod of state.mods.filter(mod => mod.enabled)) for (const file of mod.files) {
      const id = key(file.path);
      if (plan.has(id)) throw new Error(`Two enabled mods contain ${file.path}. Disable the other mod first.`);
      plan.set(id, file);
    }
    return plan;
  }

  async function putBlob(source, hash) {
    const file = await safe(blobs, hash);
    if (await stat(file)) { if (await digest(file) !== hash) throw new Error('An Ember mod backup changed.'); return; }
    await copyFile(source, file, require('node:fs').constants.COPYFILE_EXCL);
    if (await digest(file) !== hash) throw new Error('A mod file changed while copying. Try again.');
  }

  async function replace(relative, hash) {
    const target = await safe(gameDir, relative, hash !== null);
    if (hash === null) { if (await stat(target)) await unlink(target); return; }
    const source = await safe(blobs, hash);
    if (await digest(source) !== hash) throw new Error('An Ember mod backup is missing or changed.');
    const temporary = `${target}.ember-${randomUUID()}.tmp`;
    try { await copyFile(source, temporary, require('node:fs').constants.COPYFILE_EXCL); await rename(temporary, target); }
    finally { await rm(temporary, { force: true }); }
  }

  async function recover() {
    const journal = await json(journalFile);
    if (!journal) return;
    if (typeof journal.transaction !== 'string' || !Array.isArray(journal.files) || journal.files.length > 20_000) throw new Error('Keep Ember’s Moon Sweepers recovery folder: the transaction is invalid.');
    const state = await json(stateFile);
    if (state) validateState(state);
    if (state?.transaction !== journal.transaction) {
      await assertEditable();
      const seen = new Set();
      for (const file of journal.files) {
        allowed(file.path, true);
        if (seen.has(key(file.path)) || ![file.before, file.after].every(hash => hash === null || HASH.test(hash))) throw new Error('Ember’s Moon Sweepers recovery index is invalid.');
        seen.add(key(file.path));
        const current = await digest(await safe(gameDir, file.path));
        if (current !== file.before && current !== file.after) throw new Error(`Keep the recovery folder: ${file.path} changed outside Ember.`);
      }
      for (const file of journal.files) await replace(file.path, file.before);
    }
    await unlink(journalFile);
  }

  async function readState() {
    if (!(await stat(managed))) return { version: 1, transaction: '', mods: [] };
    await initialize();
    await recover();
    return validateState(await json(stateFile) ?? { version: 1, transaction: '', mods: [] });
  }

  async function commit(old, next) {
    await assertEditable();
    const before = desired(old);
    const after = desired(next);
    const files = [];
    for (const id of new Set([...before.keys(), ...after.keys()])) {
      const previous = before.get(id);
      const selected = after.get(id);
      const relative = previous?.path ?? selected.path;
      const current = await digest(await safe(gameDir, relative));
      if (!previous && current !== null) throw new Error(`${relative} is already installed outside Ember. Keep that setup or remove it before managing this file here.`);
      if (previous && current !== null && current !== previous.hash) throw new Error(`${relative} changed outside Ember. Restore it or keep managing it manually.`);
      if (current !== (selected?.hash ?? null)) {
        if (current !== null) await putBlob(await safe(gameDir, relative), current);
        files.push({ path: relative, before: current, after: selected?.hash ?? null });
      }
    }
    next.transaction = randomUUID();
    validateState(next);
    await assertEditable();
    await atomic(journalFile, JSON.stringify({ transaction: next.transaction, files }));
    try {
      for (const file of files) await replace(file.path, file.after);
      await atomic(stateFile, JSON.stringify(next));
      await unlink(journalFile);
    } catch (error) {
      try { await recover(); } catch { throw new Error(`${error.message} Keep .ember-nexus in the game folder for recovery.`); }
      throw error;
    }
  }

  async function exclusive(task) {
    if (locked) throw new Error('Wait for Moon Sweepers mod changes to finish.');
    locked = true;
    try { return await task(); } finally { locked = false; }
  }

  async function list() {
    // Status reads do not roll back an in-flight transaction.
    if (locked) throw new Error('Wait for Moon Sweepers mod changes to finish.');
    const state = await readState();
    return state.mods.map(({ files, ...mod }) => ({ ...mod, fileCount: files.length }));
  }

  async function install(zip, info, loader = false) {
    await initialize();
    const old = await readState();
    await mkdir(temporaryRoot, { recursive: true });
    const stage = await mkdtemp(path.join(temporaryRoot, 'moon-'));
    try {
      await extractArchive(zip, stage);
      const entries = await tree(stage);
      const files = [];
      const paths = new Set();
      let binary = false;
      for (const entry of entries) {
        const relative = loader ? entry : mappedPath(entry, info.id, info.layout);
        if (!relative) continue;
        allowed(relative, loader);
        if (paths.has(key(relative))) throw new Error('The mod archive contains conflicting paths.');
        paths.add(key(relative));
        const source = await safe(stage, entry);
        const hash = await digest(source);
        await putBlob(source, hash);
        files.push({ path: relative, hash });
        if (/\.dll$/i.test(relative)) binary = true;
      }
      if (!files.length || (!loader && !binary && !old.mods.some(mod => mod.id === info.id))) throw new Error('This archive has no supported Moon Sweepers plugin. Check its installation instructions on Nexus.');
      if (info.id === '9' && !paths.has(key('BepInEx/patchers/MoonSweepers.ModEngine/MoonSweepers.ModEngine.dll'))) throw new Error('Choose the MoonSweepers BepInEx Patcher archive.');
      const replacement = { id: info.id, name: info.name, author: info.author ?? 'BepInEx', version: info.version,
        fileId: info.fileId ?? null, layout: info.layout ?? 'bepinex', icon: info.icon ?? '',
        requirements: info.requirements ?? [], enabled: true, files };
      const next = { ...old, mods: [...old.mods.filter(mod => mod.id !== info.id), replacement] };
      await commit(old, next);
    } finally {
      if (path.dirname(path.resolve(stage)) !== path.resolve(temporaryRoot) || !path.basename(stage).startsWith('moon-')) throw new Error('Invalid Moon Sweepers staging folder.');
      await rm(stage, { recursive: true, force: true });
    }
    return true;
  }

  async function installLoader(report = () => {}) {
    return exclusive(async () => {
      await mkdir(temporaryRoot, { recursive: true });
      const archive = path.join(temporaryRoot, `bepinex-${randomUUID()}.zip`);
      try {
        const response = await fetchFile(LOADER_URL, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(180_000) });
        if (!response.ok || !response.body) throw new Error('Could not download BepInEx from its official build server.');
        let size = 0;
        const hash = createHash('sha256');
        const total = Number(response.headers.get('content-length')) || null;
        await pipeline(response.body, new Transform({ transform(chunk, _encoding, done) {
          size += chunk.length;
          if (size > 100 * 1024 * 1024) { done(new Error('The BepInEx download is larger than expected.')); return; }
          hash.update(chunk); report({ received: size, total }); done(null, chunk);
        } }), createWriteStream(archive, { flags: 'wx' }));
        if (hash.digest('hex') !== LOADER_HASH) throw new Error('BepInEx did not match the verified official build. Nothing was installed.');
        await install(archive, { id: 'loader', name: 'BepInEx 6 IL2CPP', version: '6.0.0-be.791' }, true);
        return true;
      } finally { await rm(archive, { force: true }); }
    });
  }

  async function change(id, enabled, remove = false, includeDependents = false) {
    if (!ID.test(id) || id === 'loader' || typeof enabled !== 'boolean' || typeof remove !== 'boolean') throw new Error('Choose an installed Nexus mod.');
    return exclusive(async () => {
      const old = await readState();
      const entry = old.mods.find(mod => mod.id === id);
      if (!entry) throw new Error('This mod is no longer installed.');
      const affected = new Set([id]);
      if (!enabled) {
        let previous;
        do { previous = affected.size; for (const mod of old.mods) if (mod.enabled && mod.requirements.some(ref => affected.has(ref))) affected.add(mod.id); } while (affected.size !== previous);
        if (affected.size > 1 && !includeDependents) throw new Error('Other enabled mods require this mod. Disable the affected mods together.');
      } else {
        const missing = entry.requirements.filter(ref => !old.mods.some(mod => mod.id === ref && mod.enabled));
        if (missing.length) throw new Error('Enable this mod’s required Nexus mods first.');
      }
      const next = { ...old, mods: old.mods.filter(mod => !(remove && affected.has(mod.id))).map(mod => affected.has(mod.id) ? { ...mod, enabled } : mod) };
      await commit(old, next);
      return true;
    });
  }

  return { list, installLoader, importArchive: (zip, info) => exclusive(() => install(zip, info)), change };
}

module.exports = { createMoonPackageStore, mappedPath, LOADER_URL, LOADER_HASH, digest };
