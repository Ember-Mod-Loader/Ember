const { randomUUID } = require('node:crypto');
const { lstat, mkdir, readFile, rename, rm, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { createMoonSweepersSupport } = require('./moon-sweepers.cjs');
const { createNexusClient, nexusId, nexusPage } = require('./nexus.cjs');
const { createMoonPackageStore, digest } = require('./moon-packages.cjs');
const { downloadNexusArchive } = require('./nexus-download.cjs');
const { parseNexusLink, nexusManagerPage } = require('./nexus-links.cjs');

function registerMoonActions({ directory, handle, dialog, shell, getWindow, support = createMoonSweepersSupport(), now = Date.now,
  nexus = createNexusClient(), createStore = createMoonPackageStore, account, transfer = downloadNexusArchive, nexusProtocol, betaBrowser }) {
  const settingsFile = path.join(directory, 'moon-sweepers.json');
  let busy = false;
  let pendingUntil = 0;
  const stores = new Map();
  const waiting = new Map();
  const approvals = [];
  let draining = false;
  let browserState = { phase: 'idle' };
  const requestKey = (modId, fileId) => `${modId}/${fileId}`;
  function publishBrowser(state) {
    browserState = state;
    const window = getWindow();
    if (window?.webContents && !window.webContents.isDestroyed()) window.webContents.send('modrelay:moon-nexus-browser', state);
    return state;
  }
  function removeWaiting(request) {
    clearTimeout(request.timer);
    betaBrowser?.cancel(request.modId, request.fileId);
    waiting.delete(requestKey(request.modId, request.fileId));
  }
  async function openBrowser(request, enable = false) {
    if (request.public.manual) {
      await shell.openExternal(nexusPage(request.modId, request.fileId));
      return publishBrowser({ ...request.public, phase: 'manual-required' });
    }
    if (betaBrowser && !request.external) {
      request.public.auto = true;
      betaBrowser.start(request.public, {
        onStatus: state => publishBrowser({ ...request.public, ...state }),
        onApproval: value => receiveNxm(value),
      });
      return browserState;
    }
    const protocol = nexusProtocol?.status();
    if (!protocol?.available) throw new Error('Install the test client to receive approved Nexus downloads, or import a ZIP downloaded from Nexus.');
    if (!protocol.owned) {
      if (protocol.previousHandler && !enable) return publishBrowser({ ...request.public, phase: 'handler-required', previousHandler: protocol.previousHandler.slice(0, 120) });
      nexusProtocol.enable();
    }
    await shell.openExternal(nexusManagerPage(request.modId, request.fileId));
    return publishBrowser({ ...request.public, phase: 'waiting' });
  }
  async function startBrowserDownload(modId, fileId, layout) {
    const mod = await nexus.details(modId);
    const id = requestKey(modId, fileId);
    if (waiting.has(id)) return { browser: true, state: await openBrowser(waiting.get(id)) };
    if (waiting.size >= 8) throw new Error('Finish or cancel a waiting Nexus download before starting another.');
    const request = { modId, fileId, layout, receiving: false, public: { modId, fileId, name: mod.name, manual: mod.supportsManager === false } };
    request.timer = setTimeout(() => {
      if (request.receiving) return;
      removeWaiting(request);
      publishBrowser({ ...request.public, phase: 'error', message: 'Nexus approval timed out. Click Download again.' });
    }, 15 * 60_000);
    request.timer.unref?.();
    waiting.set(id, request);
    try { return { browser: true, state: await openBrowser(request) }; }
    catch (error) { removeWaiting(request); throw error; }
  }
  async function drainApprovals() {
    if (busy || draining || !approvals.length) return;
    const item = approvals.shift();
    draining = true;
    publishBrowser({ ...item.request.public, phase: 'processing' });
    try {
      await action(() => installMod(item.request.modId, item.request.fileId, item.request.layout, true, item.approval));
      publishBrowser({ ...item.request.public, phase: 'complete' });
      item.resolve(true);
    } catch (error) {
      publishBrowser({ ...item.request.public, phase: 'error', message: error.message });
      item.reject(error);
    } finally { removeWaiting(item.request); draining = false; void drainApprovals(); }
  }
  async function receiveNxm(value) {
    let queued = false;
    try {
      const approval = parseNexusLink(value, now());
      const request = waiting.get(requestKey(approval.modId, approval.fileId));
      if (!request) throw new Error('Start this Moon Sweepers download in Ember first, then approve it on Nexus. Keep Ember open while approving.');
      if (request.receiving) return false;
      request.receiving = true;
      queued = true;
      return await new Promise((resolve, reject) => { approvals.push({ request, approval, resolve, reject }); void drainApprovals(); });
    } catch (error) {
      if (!queued) publishBrowser({ phase: 'error', message: error.message });
      throw error;
    }
  }
  function store(gameDir) {
    if (!stores.has(gameDir)) stores.set(gameDir, createStore({ gameDir, temporaryRoot: path.join(directory, 'nexus-staging'),
      assertEditable: async () => {
        const state = withPending(await support.getRunningStatus());
        if (state?.running || state?.launchPending) throw new Error('Close Moon Sweepers before changing its mods.');
      } }));
    return stores.get(gameDir);
  }
  async function editable() {
    const found = await status();
    if (!found) throw new Error('Choose the Moon Sweepers Steam folder in Settings.');
    if (found.running || found.launchPending) throw new Error('Close Moon Sweepers before changing its mods.');
    return found;
  }

  async function savedFolder() {
    try {
      const saved = JSON.parse(await readFile(settingsFile, 'utf8'));
      return typeof saved.gameDir === 'string' ? saved.gameDir : undefined;
    } catch {
      return undefined;
    }
  }

  function withPending(status) {
    if (status?.running || now() >= pendingUntil) pendingUntil = 0;
    return status && { ...status, launchPending: pendingUntil > now() };
  }

  async function status() {
    const folder = await savedFolder();
    const found = await support.getStatus(folder).catch(error => {
      if (folder) return support.getStatus();
      throw error;
    });
    return found && withPending({ ...found, ...await support.getRunningStatus() });
  }

  async function action(task) {
    if (busy) throw new Error('Moon Sweepers is already being prepared.');
    busy = true;
    try { return await task(); } finally { busy = false; void drainApprovals(); }
  }

  handle('moon-status', status);
  handle('moon-nexus-browser-state', () => browserState);
  handle('moon-show-nexus-beta', (modId, fileId) => betaBrowser?.show(nexusId(modId), nexusId(fileId)) ?? false);
  handle('moon-external-nexus-download', (modId, fileId) => {
    const request = waiting.get(requestKey(nexusId(modId), nexusId(fileId)));
    if (!request || request.receiving) throw new Error('Start the Nexus download again.');
    betaBrowser?.cancel(request.modId, request.fileId);
    request.external = true; request.public.auto = false;
    return openBrowser(request);
  });
  handle('moon-enable-nexus-links', async () => {
    const request = waiting.get(requestKey(browserState.modId, browserState.fileId));
    if (!request) throw new Error('Start the Nexus download again.');
    return openBrowser(request, true);
  });
  handle('moon-reopen-nexus-download', (modId, fileId) => {
    const request = waiting.get(requestKey(nexusId(modId), nexusId(fileId)));
    if (!request || request.receiving) throw new Error('Start the Nexus download again.');
    return openBrowser(request);
  });
  handle('moon-cancel-nexus-download', (modId, fileId) => {
    const request = waiting.get(requestKey(nexusId(modId), nexusId(fileId)));
    if (!request) return false;
    if (request.receiving) throw new Error('The approved download is already being installed.');
    removeWaiting(request);
    publishBrowser({ ...request.public, phase: 'cancelled' });
    return true;
  });
  handle('moon-nexus-account', () => account?.status() ?? { configured: false });
  handle('moon-nexus-connect', key => {
    if (!account) throw new Error('Nexus account connections are unavailable in this build.');
    return account.connect(key);
  });
  handle('moon-nexus-disconnect', () => {
    if (busy) throw new Error('Wait for Moon Sweepers downloads to finish.');
    return account?.disconnect() ?? { configured: false };
  });
  handle('moon-nexus-key-page', () => shell.openExternal('https://www.nexusmods.com/users/myaccount?tab=api'));
  handle('moon-nexus-catalog', options => nexus.catalog(options));
  handle('moon-nexus-details', modId => nexus.details(nexusId(modId)));
  handle('moon-nexus-page', (modId, fileId) => shell.openExternal(nexusPage(modId, fileId)));
  handle('moon-installed', async () => {
    if (busy) throw new Error('Wait for Moon Sweepers mod changes to finish.');
    const found = await status();
    return found ? store(found.gameDir).list() : [];
  });
  handle('moon-setup-loader', () => action(async () => {
    const found = await editable();
    const managed = await store(found.gameDir).list();
    if (found.loader !== 'clean' && !managed.some(mod => mod.id === 'loader')) throw new Error('A loader is already installed outside Ember. Keep using it, or remove it before setting up BepInEx here.');
    await store(found.gameDir).installLoader(progress => {
      const window = getWindow();
      if (window && !window.webContents.isDestroyed()) window.webContents.send('modrelay:moon-progress', progress);
    });
    return status();
  }));
  async function installMod(modId, fileId, layout, download = false, approval) {
    const found = await editable();
    modId = nexusId(modId); fileId = nexusId(fileId);
    if (!['bepinex', 'msml'].includes(layout)) throw new Error('Choose the mod’s loader.');
    if (layout === 'msml' && found.loaderName !== 'MSML') throw new Error('This mod needs MSML. Install MSML before importing it.');
    const mod = await nexus.details(modId);
    const file = mod.files.find(file => file.fileId === fileId);
    if (!file || file.extension !== 'zip') throw new Error('Choose a ZIP file from this mod’s Nexus Files page. Other archive types need manual installation.');
    const installed = await store(found.gameDir).list();
    if (!installed.some(mod => mod.id === 'loader') && !found.canLaunchModded) throw new Error('Set up BepInEx before importing Moon Sweepers mods.');
    // The patcher is a protected part of the game loader; it can also be installed outside Ember.
    const requirements = mod.requirements.filter(ref => ref.modId !== null && ref.modId !== 9).map(ref => String(ref.modId));
    const missing = mod.requirements.filter(ref => ref.modId !== null && !(ref.modId === 9 && found.canLaunchModded) && !installed.some(mod => mod.id === String(ref.modId) && mod.enabled));
    if (missing.length) throw new Error(`Install and enable these requirements first: ${missing.map(ref => ref.name).join(', ')}.`);
    let filename;
    let downloaded = false;
    const report = progress => {
      const window = getWindow();
      if (window?.webContents && !window.webContents.isDestroyed()) window.webContents.send('modrelay:moon-transfer', { ...progress, name: mod.name });
    };
    try {
    if (download) {
      if (!account) throw new Error('Connect your Nexus account in Settings first.');
      const urls = await account.downloadLinks(modId, fileId, mod.directDownloadEnabled === true, approval);
      const staging = path.join(directory, 'nexus-staging');
      await mkdir(staging, { recursive: true });
      filename = path.join(staging, `download-${randomUUID()}.zip`);
      downloaded = true;
      report({ phase: 'downloading', received: 0, total: file.size });
      await transfer({ urls, target: filename, size: file.size, report: progress => report({ ...progress, phase: 'downloading' }) });
    } else {
      const selected = await dialog.showOpenDialog(getWindow(), { title: `Import ${mod.name}`, properties: ['openFile'],
        filters: [{ name: 'Nexus mod archive', extensions: ['zip'] }] });
      if (selected.canceled) return false;
      filename = selected.filePaths[0];
    }
    const metadata = await lstat(filename);
    if (!metadata.isFile() || metadata.isSymbolicLink() || metadata.size !== file.size || metadata.size > 1024 ** 3) throw new Error('Choose the original archive for the selected Nexus file version.');
    await nexus.verifyFile(await digest(filename, 'md5'), modId, fileId);
    // Recheck after the native picker and network request, before any game files change.
    await editable();
    if (downloaded) report({ phase: 'installing', received: file.size, total: file.size });
    await store(found.gameDir).importArchive(filename, { id: String(modId), name: mod.name, author: mod.author, version: file.version,
      fileId, layout, icon: mod.icon, requirements });
    return true;
    } finally {
      if (downloaded) { await rm(filename, { force: true }).catch(() => {}); report({ phase: 'idle' }); }
    }
  }
  handle('moon-import-mod', (modId, fileId, layout) => action(async () => {
    const installed = await installMod(modId, fileId, layout);
    const request = waiting.get(requestKey(modId, fileId));
    if (installed && request && !request.receiving) { removeWaiting(request); publishBrowser({ ...request.public, phase: 'cancelled' }); }
    return installed;
  }));
  handle('moon-download-mod', (modId, fileId, layout) => action(async () => {
    try { return await installMod(modId, fileId, layout, true); }
    catch (error) {
      if (error.code !== 'NEXUS_BROWSER_REQUIRED') throw error;
      return startBrowserDownload(nexusId(modId), nexusId(fileId), layout);
    }
  }));
  handle('moon-change-mod', (id, enabled, remove, includeDependents) => action(async () => {
    if (typeof id !== 'string' || !/^[1-9][0-9]{0,9}$/.test(id) || typeof enabled !== 'boolean' ||
      typeof remove !== 'boolean' || typeof includeDependents !== 'boolean') throw new Error('Choose an installed Nexus mod.');
    const found = await editable();
    if (id === '9' && !enabled) throw new Error('The Moon Sweepers patcher is required to launch BepInEx mods.');
    return store(found.gameDir).change(id, enabled, remove, includeDependents);
  }));
  handle('moon-running-status', async () => withPending(await support.getRunningStatus()));
  handle('choose-moon-game', () => action(async () => {
    const found = await status();
    const selected = await dialog.showOpenDialog(getWindow(), {
      title: 'Choose the Moon Sweepers game folder',
      defaultPath: found?.gameDir,
      properties: ['openDirectory'],
    });
    if (selected.canceled) return found;
    const result = await support.getStatus(selected.filePaths[0]);
    if (!result) throw new Error('Choose the Moon Sweepers folder from your Steam library.');
    const temporary = `${settingsFile}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, JSON.stringify({ gameDir: result.gameDir }), { flag: 'wx' });
      await rename(temporary, settingsFile);
    } finally {
      await rm(temporary, { force: true }).catch(() => {});
    }
    return withPending({ ...result, ...await support.getRunningStatus() });
  }));
  handle('launch-moon', mode => action(async () => {
    const found = await status();
    if (!found) throw new Error('Choose the Moon Sweepers Steam folder in Settings.');
    if (found.running) throw new Error('Moon Sweepers is already running.');
    if (found.launchPending) throw new Error('Moon Sweepers is starting. Wait for the game to open.');
    pendingUntil = now() + 30_000;
    try { return await support.launch(mode, found.gameDir); }
    catch (error) { pendingUntil = 0; throw error; }
  }));
  handle('open-moon-mods', async () => {
    const error = await shell.openPath(await support.openModsPath(await savedFolder()));
    if (error) throw new Error('Could not open the Moon Sweepers mod folder.');
  });
  handle('open-moon-source', kind => shell.openExternal(support.externalUrl(kind)));
  return { receiveNxm, isBusy: () => busy || waiting.size > 0 || draining || pendingUntil > now() || account?.isBusy() === true };
}

module.exports = { registerMoonActions };
