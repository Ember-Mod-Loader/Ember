const { randomUUID } = require('node:crypto');
const { readFile, rename, rm, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { createMoonSweepersSupport } = require('./moon-sweepers.cjs');

function registerMoonActions({ directory, handle, dialog, shell, getWindow, support = createMoonSweepersSupport(), now = Date.now }) {
  const settingsFile = path.join(directory, 'moon-sweepers.json');
  let busy = false;
  let pendingUntil = 0;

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
    try { return await task(); } finally { busy = false; }
  }

  handle('moon-status', status);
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
  return { isBusy: () => busy || pendingUntil > now() };
}

module.exports = { registerMoonActions };
