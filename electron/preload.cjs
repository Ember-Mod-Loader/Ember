const { contextBridge, ipcRenderer } = require('electron');
document.addEventListener('DOMContentLoaded', () => document.documentElement.classList.add('native-caption'));

contextBridge.exposeInMainWorld('modRelayDesktop', {
  windowCommand: command => ipcRenderer.invoke('modrelay:window-command', command),
  windowState: () => ipcRenderer.invoke('modrelay:window-state'),
  presenceStatus: () => ipcRenderer.invoke('modrelay:presence-status'),
  onPresence: callback => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on('modrelay:presence-state', listener);
    return () => ipcRenderer.removeListener('modrelay:presence-state', listener);
  },
  checkClientUpdate: () => ipcRenderer.invoke('modrelay:client-update'),
  startupClientUpdate: () => ipcRenderer.invoke('modrelay:startup-client-update'),
  finishClientStartup: () => ipcRenderer.invoke('modrelay:finish-client-startup'),
  clientUpdateStatus: () => ipcRenderer.invoke('modrelay:client-update-status'),
  installClientUpdate: () => ipcRenderer.invoke('modrelay:install-client-update'),
  openClientReleasePage: () => ipcRenderer.invoke('modrelay:client-release-page'),
  setClientUiBusy: busy => ipcRenderer.invoke('modrelay:client-ui-busy', busy),
  onClientUpdate: callback => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on('modrelay:client-update-state', listener);
    return () => ipcRenderer.removeListener('modrelay:client-update-state', listener);
  },
  onWindowState: callback => {
    const listener = (_event, state) => callback({ maximized: state.maximized === true });
    ipcRenderer.on('modrelay:window-state', listener);
    return () => ipcRenderer.removeListener('modrelay:window-state', listener);
  },
  saveProfile: ({ json, filename }) => ipcRenderer.invoke('modrelay:save-profile', { json, filename }),
  shareProfile: (json, format) => ipcRenderer.invoke('modrelay:share-profile', json, format),
  resolveProfileCode: code => ipcRenderer.invoke('modrelay:resolve-profile-code', code),
  resolveThunderstoreProfile: (code, gameId) => ipcRenderer.invoke('modrelay:resolve-thunderstore-profile', code, gameId),
  fetchCatalog: options => ipcRenderer.invoke('modrelay:catalog', options),
  fetchPackage: (gameId, namespace, name) => ipcRenderer.invoke('modrelay:package-details', gameId, namespace, name),
  fetchPackageUpdate: (gameId, namespace, name) => ipcRenderer.invoke('modrelay:package-update', gameId, namespace, name),
  downloadPackages: (gameId, refs, context, thunderstoreProfile) => ipcRenderer.invoke('modrelay:download-packages', gameId, refs, context, thunderstoreProfile),
  downloadHistory: () => ipcRenderer.invoke('modrelay:download-history'),
  clearFinishedDownloads: gameId => ipcRenderer.invoke('modrelay:clear-finished-downloads', gameId),
  finishDownload: (id, error, profile) => ipcRenderer.invoke('modrelay:finish-download', id, error, profile),
  onDownloadProgress: callback => {
    const listener = (_event, record) => callback(record);
    ipcRenderer.on('modrelay:download-progress', listener);
    return () => ipcRenderer.removeListener('modrelay:download-progress', listener);
  },
  openDownloads: () => ipcRenderer.invoke('modrelay:downloads-folder'),
  openPackagePage: url => ipcRenderer.invoke('modrelay:open-package-page', url),
  gameStatus: gameId => ipcRenderer.invoke('modrelay:game-status', gameId),
  moonStatus: () => ipcRenderer.invoke('modrelay:moon-status'),
  moonCatalog: options => ipcRenderer.invoke('modrelay:moon-nexus-catalog', options),
  moonDetails: modId => ipcRenderer.invoke('modrelay:moon-nexus-details', modId),
  nexusAccount: () => ipcRenderer.invoke('modrelay:moon-nexus-account'),
  nexusConnect: key => ipcRenderer.invoke('modrelay:moon-nexus-connect', key),
  nexusDisconnect: () => ipcRenderer.invoke('modrelay:moon-nexus-disconnect'),
  nexusKeyPage: () => ipcRenderer.invoke('modrelay:moon-nexus-key-page'),
  nexusBrowserState: () => ipcRenderer.invoke('modrelay:moon-nexus-browser-state'),
  nexusShowBeta: (modId, fileId) => ipcRenderer.invoke('modrelay:moon-show-nexus-beta', modId, fileId),
  nexusExternalDownload: (modId, fileId) => ipcRenderer.invoke('modrelay:moon-external-nexus-download', modId, fileId),
  nexusEnableLinks: () => ipcRenderer.invoke('modrelay:moon-enable-nexus-links'),
  nexusReopenDownload: (modId, fileId) => ipcRenderer.invoke('modrelay:moon-reopen-nexus-download', modId, fileId),
  nexusCancelDownload: (modId, fileId) => ipcRenderer.invoke('modrelay:moon-cancel-nexus-download', modId, fileId),
  onNexusBrowser: callback => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('modrelay:moon-nexus-browser', listener);
    return () => ipcRenderer.removeListener('modrelay:moon-nexus-browser', listener);
  },
  moonModPage: (modId, fileId) => ipcRenderer.invoke('modrelay:moon-nexus-page', modId, fileId),
  moonInstalled: () => ipcRenderer.invoke('modrelay:moon-installed'),
  moonSetupLoader: () => ipcRenderer.invoke('modrelay:moon-setup-loader'),
  moonImportMod: (modId, fileId, layout) => ipcRenderer.invoke('modrelay:moon-import-mod', modId, fileId, layout),
  moonDownloadMod: (modId, fileId, layout) => ipcRenderer.invoke('modrelay:moon-download-mod', modId, fileId, layout),
  onMoonTransfer: callback => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on('modrelay:moon-transfer', listener);
    return () => ipcRenderer.removeListener('modrelay:moon-transfer', listener);
  },
  moonChangeMod: (id, enabled, remove, includeDependents) => ipcRenderer.invoke('modrelay:moon-change-mod', id, enabled, remove, includeDependents),
  onMoonProgress: callback => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on('modrelay:moon-progress', listener);
    return () => ipcRenderer.removeListener('modrelay:moon-progress', listener);
  },
  moonRunningStatus: () => ipcRenderer.invoke('modrelay:moon-running-status'),
  chooseMoonGame: () => ipcRenderer.invoke('modrelay:choose-moon-game'),
  launchMoon: mode => ipcRenderer.invoke('modrelay:launch-moon', mode),
  openMoonMods: () => ipcRenderer.invoke('modrelay:open-moon-mods'),
  openMoonSource: kind => ipcRenderer.invoke('modrelay:open-moon-source', kind),
  gameRunningStatus: gameId => ipcRenderer.invoke('modrelay:game-running-status', gameId),
  chooseGame: gameId => ipcRenderer.invoke('modrelay:choose-game', gameId),
  prepareProfile: (profileId, refs, name, gameId, configFiles, userDataFiles) => ipcRenderer.invoke('modrelay:prepare-profile', profileId, refs, name, gameId, configFiles, userDataFiles),
  openProfile: (profileId, gameId) => ipcRenderer.invoke('modrelay:open-profile', profileId, gameId),
  setupLoader: (profileId, refs, name, gameId, configFiles, userDataFiles) => ipcRenderer.invoke('modrelay:setup-loader', profileId, refs, name, gameId, configFiles, userDataFiles),
  removeLoader: gameId => ipcRenderer.invoke('modrelay:remove-loader', gameId),
  launchGame: (mode, profileId, refs, reuse, name, gameId, configFiles, userDataFiles) => ipcRenderer.invoke('modrelay:launch-game', mode, profileId, refs, reuse, name, gameId, configFiles, userDataFiles),
});
