const { lstat, readFile, rename, rm, writeFile } = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { nexusId } = require('./nexus.cjs');

function createNexusAccount({ directory, safeStorage, fetch: fetchApi = globalThis.fetch, version = require('../package.json').version }) {
  const filename = path.join(directory, 'nexus-account.bin');
  let account = null;
  let changing = false;
  let generation = 0;

  async function encryptionAvailable() {
    if (!(await safeStorage?.isAsyncEncryptionAvailable())) throw new Error('Windows could not secure your Nexus key. Try signing in to Windows again.');
  }
  function validKey(value) {
    if (typeof value !== 'string' || value.trim().length < 20 || value.trim().length > 2048 || /[^\x21-\x7e]/.test(value.trim())) throw new Error('Enter your Nexus personal API key.');
    return value.trim();
  }
  async function readKey() {
    const info = await lstat(filename).catch(error => { if (error.code === 'ENOENT') return null; throw new Error('Could not read your saved Nexus connection.'); });
    if (!info) return null;
    if (!info.isFile() || info.isSymbolicLink() || info.size > 16_384) throw new Error('Reconnect your Nexus account in Settings.');
    await encryptionAvailable();
    try { return validKey((await safeStorage.decryptStringAsync(await readFile(filename))).result); }
    catch { throw new Error('Windows could not unlock your saved Nexus key. Reconnect in Settings.'); }
  }
  async function request(route, apiKey) {
    let response;
    try {
      response = await fetchApi(`https://api.nexusmods.com/v1/${route}`, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(25_000),
        headers: { apikey: apiKey, 'Application-Name': 'Ember', 'Application-Version': version, 'Protocol-Version': '1.0.0' } });
    } catch { throw new Error('Could not reach Nexus Mods. Your key was not changed.'); }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error([401, 403].includes(response.status) ? 'Nexus rejected this key or download permission. Check your personal key and account access.'
        : response.status === 429 ? 'Nexus is limiting requests. Try again shortly.' : 'Nexus could not complete this request. Try again.');
    }
    let text = '';
    const reader = response.body.getReader();
    try {
      let bytes = 0;
      const decoder = new TextDecoder();
      while (true) { const chunk = await reader.read(); if (chunk.done) break; bytes += chunk.value.length; if (bytes > 1024 ** 2) throw new Error('Nexus returned too much account data.'); text += decoder.decode(chunk.value, { stream: true }); }
      text += decoder.decode();
    } finally { await reader.cancel().catch(() => {}); }
    try { return JSON.parse(text); } catch { throw new Error('Nexus returned invalid account data.'); }
  }
  async function validate(apiKey) {
    const user = await request('users/validate.json', apiKey);
    if (!Number.isSafeInteger(user.user_id) || user.user_id < 1 || typeof user.name !== 'string') throw new Error('Nexus could not verify this account.');
    // Only the public name and download entitlement cross the renderer boundary.
    return { name: user.name.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 100), premium: user.is_premium === true, userId: user.user_id };
  }
  const publicAccount = value => ({ configured: true, name: value.name, premium: value.premium });
  async function exclusive(task) {
    if (changing) throw new Error('Wait for the Nexus connection to finish.');
    changing = true;
    try { return await task(); } finally { changing = false; }
  }
  async function connect(value) {
    return exclusive(async () => {
      const apiKey = validKey(value);
      await encryptionAvailable();
      const verified = await validate(apiKey);
      const temporary = `${filename}.${randomUUID()}.tmp`;
      try { await writeFile(temporary, await safeStorage.encryptStringAsync(apiKey), { flag: 'wx', mode: 0o600 }); await rename(temporary, filename); }
      catch { throw new Error('Could not securely save your Nexus key.'); }
      finally { await rm(temporary, { force: true }).catch(() => {}); }
      generation++;
      account = verified;
      return publicAccount(verified);
    });
  }
  async function status(refresh = false) {
    const current = generation;
    const apiKey = await readKey();
    if (!apiKey) return { configured: false };
    if (!account || refresh) {
      const verified = await validate(apiKey);
      if (current !== generation) return status();
      account = verified;
    }
    return publicAccount(account);
  }
  async function disconnect() {
    return exclusive(async () => { await rm(filename, { force: true }); generation++; account = null; return { configured: false }; });
  }
  async function downloadLinks(modId, fileId, directDownloadEnabled = false, approval) {
    modId = nexusId(modId); fileId = nexusId(fileId);
    if (changing) throw new Error('Wait for the Nexus connection to finish.');
    const current = generation;
    const apiKey = await readKey();
    if (!apiKey) throw new Error('Connect your Nexus account in Settings first.');
    const verified = await validate(apiKey);
    if (current !== generation) throw new Error('Your Nexus connection changed. Try again.');
    account = verified;
    let suffix = '';
    if (approval) {
      if (approval.modId !== modId || approval.fileId !== fileId || approval.userId !== verified.userId || typeof approval.key !== 'string' ||
        !approval.key || approval.key.length > 2048 || !Number.isSafeInteger(approval.expires) || approval.expires * 1000 <= Date.now()) throw new Error('Approve this file on Nexus using the same account connected to Ember.');
      suffix = `?${new URLSearchParams({ key: approval.key, expires: String(approval.expires) })}`;
    } else if (!verified.premium && directDownloadEnabled !== true) {
      const error = new Error('Approve this download on Nexus first.');
      error.code = 'NEXUS_BROWSER_REQUIRED';
      throw error;
    }
    const links = await request(`games/moonsweepers/mods/${modId}/files/${fileId}/download_link.json${suffix}`, apiKey);
    if (!Array.isArray(links) || !links.length || links.length > 30 || links.some(link => typeof link.URI !== 'string')) throw new Error('Nexus did not return a download for this file.');
    if (current !== generation) throw new Error('Your Nexus connection changed. Try again.');
    return links.map(link => link.URI);
  }
  return { connect, status, disconnect, downloadLinks, isBusy: () => changing };
}

module.exports = { createNexusAccount };
