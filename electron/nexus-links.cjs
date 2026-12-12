const { nexusId, nexusPage } = require('./nexus.cjs');

function parseNexusLink(value, now = Date.now()) {
  if (typeof value !== 'string' || value.length > 8192) throw new Error('Invalid Nexus download approval.');
  let url;
  try { url = new URL(value); } catch { throw new Error('Invalid Nexus download approval.'); }
  const match = /^\/mods\/([1-9][0-9]*)\/files\/([1-9][0-9]*)\/?$/.exec(url.pathname);
  if (url.protocol !== 'nxm:' || url.hostname.toLowerCase() !== 'moonsweepers' || url.port || url.username || url.password || url.hash || !match) throw new Error('Ember currently accepts Nexus download approvals for Moon Sweepers only.');
  for (const name of ['key', 'expires', 'user_id']) if (url.searchParams.getAll(name).length !== 1) throw new Error('Nexus did not provide a valid download approval.');
  const key = url.searchParams.get('key');
  const expiresText = url.searchParams.get('expires');
  const userText = url.searchParams.get('user_id');
  const expires = Number(expiresText);
  if (!key || key.length > 2048 || /[\x00-\x20\x7f]/.test(key) || !/^\d{1,12}$/.test(expiresText) || !Number.isSafeInteger(expires) || expires * 1000 <= now) throw new Error('This Nexus download approval expired. Start the download again.');
  if (!/^[1-9][0-9]{0,12}$/.test(userText)) throw new Error('Nexus did not identify the account for this approval.');
  const userId = Number(userText);
  return { modId: nexusId(match[1]), fileId: nexusId(match[2]), key, expires, userId };
}

function nexusManagerPage(modId, fileId) {
  const url = new URL(nexusPage(modId, fileId));
  url.searchParams.set('nmm', '1');
  return url.href;
}

function createNexusProtocolClient({ app, executable = process.execPath, appPath, portable = false }) {
  const args = appPath ? [appPath] : undefined;
  function status() {
    return { available: !portable, owned: app.isDefaultProtocolClient('nxm', executable, args),
      previousHandler: app.getApplicationNameForProtocol('nxm://moonsweepers/') || '' };
  }
  function enable() {
    if (portable) throw new Error('Use the installed Ember app to receive Nexus links, or import a downloaded archive.');
    if (!app.setAsDefaultProtocolClient('nxm', executable, args)) throw new Error('Windows could not set Ember as the Nexus download handler.');
    return true;
  }
  return { status, enable };
}

module.exports = { parseNexusLink, nexusManagerPage, createNexusProtocolClient };
