const { parseNexusLink, nexusManagerPage } = require('./nexus-links.cjs');

const FREE_DELAY_MS = 5000;

function trustedNexusPage(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password &&
      (url.hostname === 'nexusmods.com' || url.hostname.endsWith('.nexusmods.com'));
  } catch { return false; }
}

// Runs in the unprivileged Nexus page. It never reads input values, cookies,
// API keys or hidden download links. Only visible free-download controls are clicked.
function inspectNexusPage({ fileId, clickSlow, clickManager, clickLogin, readyForLink }) {
  const visible = element => Boolean(element && element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden');
  const usable = element => visible(element) && !element.disabled && element.getAttribute('aria-disabled') !== 'true';
  const controls = [...document.querySelectorAll('button, a, input[type="button"], input[type="submit"]')];
  const label = element => (element.innerText || element.textContent || element.getAttribute('value') || '').trim().replace(/\s+/g, ' ');
  const challenge = [...document.querySelectorAll('#challenge-stage, #cf-challenge-running, iframe[src*="challenges.cloudflare.com"], .cf-turnstile')].some(visible);
  if (challenge) return { state: 'challenge' };
  if ([...document.querySelectorAll('input[type="password"], input[autocomplete="one-time-code"]')].some(visible)) return { state: 'login' };
  const login = controls.find(element => usable(element) && /^(?:log in|login|sign in)$/i.test(label(element)));
  if (login) {
    const href = login.closest('a')?.href;
    if (clickLogin && href) {
      try { const url = new URL(href); if (url.protocol === 'https:' && (url.hostname === 'nexusmods.com' || url.hostname.endsWith('.nexusmods.com'))) { login.click(); return { state: 'login-clicked' }; } } catch {}
    }
    return { state: 'login' };
  }
  const text = document.body?.innerText || '';
  const countdown = /(?:your\s+)?download\s+(?:will\s+)?start(?:s)?\s+in\s+(\d+)\s*seconds?/i.exec(text);
  if (countdown && Number(countdown[1]) > 0) return { state: 'countdown', seconds: Math.min(999, Number(countdown[1])) };
  const slow = controls.find(element => usable(element) && !/premium|trial|subscribe|purchase|buy/i.test(label(element)) &&
    (/^(?:slow download|free download|download at free speed)$/i.test(label(element)) || (element.id === 'slowDownloadButton' && /slow|free/i.test(label(element)))));
  if (slow && clickSlow) { slow.click(); return { state: 'slow-clicked' }; }
  const approved = controls.find(element => usable(element) && element.tagName === 'A' && /^nxm:/i.test(element.getAttribute('href') || ''));
  if (approved && readyForLink) { approved.click(); return { state: 'link-clicked' }; }
  const manager = controls.find(element => {
    if (!usable(element) || !/^(?:mod manager download|download with (?:a )?mod manager|download with manager)$/i.test(label(element))) return false;
    const href = element.closest('a')?.getAttribute('href') || '';
    const linked = new RegExp(`(?:file_id=|/files/)${fileId}(?:[&#/?]|$)`).test(href);
    const scoped = element.closest(`[data-file-id="${fileId}"], [data-fileid="${fileId}"], [data-id="${fileId}"]`);
    return linked || Boolean(scoped) || Boolean(element.closest('[role="dialog"], .modal'));
  });
  if (manager && clickManager) { manager.click(); return { state: 'manager-clicked' }; }
  if (document.readyState !== 'complete') return { state: 'loading' };
  return { state: 'waiting' };
}

function createBetaNexusBrowser({ BrowserWindow, now = Date.now, interval = setInterval, clearPoll = clearInterval,
  later = setTimeout, clearLater = clearTimeout } = {}) {
  let window;
  let active;
  let disposed = false;
  let evaluating = false;
  const queue = [];
  let poller;

  function emit(request, phase, message, extra = {}) {
    const state = { phase, message, ...extra };
    const signature = JSON.stringify(state);
    if (request.lastState === signature) return;
    request.lastState = signature;
    request.callbacks.onStatus(state);
  }
  function attention(message) {
    if (!active || !window || window.isDestroyed()) return;
    emit(active, 'auto-attention', message);
    window.setTitle('Nexus sign-in / download · Ember beta');
    if (active.attentionShown !== message) { active.attentionShown = message; window.show(); }
  }
  function intercept(value) {
    if (!active || typeof value !== 'string' || !/^nxm:/i.test(value)) return false;
    try {
      const approval = parseNexusLink(value, now());
      if (approval.modId !== active.modId || approval.fileId !== active.fileId) {
        attention('Nexus selected a different file. Choose the requested mod file, or use the website option in Ember.');
        return true;
      }
      if (active.approvalTimer || active.approved) return true;
      const request = active;
      const delay = Math.max(0, FREE_DELAY_MS - (now() - (request.slowClickedAt ?? request.startedAt)));
      emit(request, 'auto-waiting', delay ? 'Waiting for the free-download timer…' : 'Approval received. Starting the download…');
      request.approved = true;
      request.approvalTimer = later(() => {
        if (active !== request || disposed) return;
        active = undefined;
        window?.hide();
        void Promise.resolve(request.callbacks.onApproval(value)).catch(() => {});
        void next();
      }, delay);
      request.approvalTimer.unref?.();
    } catch { attention('This Nexus approval is invalid or expired. Retry the download from Ember.'); }
    return true;
  }
  function guardNavigation(event, legacyUrl) {
    const value = event.url || legacyUrl;
    if (intercept(value)) { event.preventDefault(); return; }
    if (event.isMainFrame === false) return;
    if (!trustedNexusPage(value)) { event.preventDefault(); attention('Nexus opened an unsupported page. Continue using the website option in Ember.'); }
  }
  function ensureWindow() {
    if (window && !window.isDestroyed()) return;
    window = new BrowserWindow({ title: 'Nexus download · Ember beta', width: 1060, height: 800, minWidth: 760, minHeight: 580,
      show: false, backgroundColor: '#171717', autoHideMenuBar: true,
      webPreferences: { partition: 'persist:ember-nexus-beta', sandbox: true, contextIsolation: true, nodeIntegration: false,
        webSecurity: true, allowRunningInsecureContent: false, backgroundThrottling: false, devTools: false } });
    window.removeMenu();
    window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    window.webContents.session.setPermissionCheckHandler(() => false);
    window.webContents.session.on('will-download', event => {
      event.preventDefault();
      attention('Nexus started a manual file download. Use Mod Manager Download, or import its ZIP through Ember.');
    });
    window.webContents.on('page-title-updated', event => event.preventDefault());
    window.webContents.on('will-navigate', guardNavigation);
    window.webContents.on('will-redirect', guardNavigation);
    window.webContents.on('will-frame-navigate', guardNavigation);
    window.webContents.setWindowOpenHandler(({ url }) => {
      if (!intercept(url)) {
        if (trustedNexusPage(url)) void window.loadURL(url).catch(() => attention('Nexus could not open this page. Use the website option in Ember.'));
        else attention('Use your Nexus sign-in in this window, or continue with the website option in Ember.');
      }
      return { action: 'deny' };
    });
    window.webContents.on('dom-ready', () => { void tick(); });
    window.on('close', event => {
      if (disposed) return;
      event.preventDefault();
      window.hide();
      if (active) emit(active, 'auto-attention', 'Nexus needs your attention. Open its window to continue, or cancel this download.');
    });
    if (!poller) { poller = interval(() => { void tick(); }, 750); poller.unref?.(); }
  }
  async function tick() {
    const request = active;
    if (!request || request.approved || evaluating || disposed || !window || window.isDestroyed()) return;
    const page = window.webContents.getURL();
    if (!trustedNexusPage(page)) return;
    evaluating = true;
    try {
      const result = await window.webContents.executeJavaScript(`(${inspectNexusPage.toString()})(${JSON.stringify({ fileId: request.fileId,
        clickSlow: request.slowClickedAt === undefined, clickManager: !request.managerClicked, clickLogin: !request.loginClicked,
        readyForLink: now() - (request.slowClickedAt ?? request.startedAt) >= FREE_DELAY_MS })})`, true);
      if (active !== request || !result || request.approved) return;
      if (result.state === 'slow-clicked') {
        request.slowClickedAt = now(); window.hide(); emit(request, 'auto-waiting', 'Waiting for the free-download timer…');
      } else if (result.state === 'manager-clicked') {
        request.managerClicked = true; emit(request, 'auto-waiting', 'Starting the free Nexus download…');
      } else if (result.state === 'login-clicked') {
        request.loginClicked = true; attention('Sign in to Nexus in this window once. Use the same account connected to Ember.');
      } else if (result.state === 'login') {
        attention('Sign in to Nexus in this window once. Use the same account connected to Ember.');
      } else if (result.state === 'challenge') {
        attention('Complete the Nexus site check in this window. Ember will continue afterward.');
      } else if (result.state === 'countdown') {
        window.hide(); emit(request, 'auto-waiting', 'Waiting for the free-download timer…', { seconds: result.seconds });
      } else if (now() - request.startedAt > 12_000 && result.state === 'waiting') {
        attention('The beta could not identify the next free-download control. Continue in this Nexus window, or use the website option.');
      }
    } catch { /* Navigating pages can discard an evaluation; the next poll retries. */ }
    finally { evaluating = false; }
  }
  async function next() {
    if (disposed || active || !queue.length) return;
    active = queue.shift();
    active.startedAt = now();
    const request = active;
    ensureWindow();
    emit(request, 'auto-waiting', 'Opening the free Nexus download…');
    try { await window.loadURL(nexusManagerPage(request.modId, request.fileId)); }
    catch { if (active === request && !request.approved) attention('Nexus could not load in the beta window. Use the website option in Ember.'); }
  }
  function start(request, callbacks) {
    if (disposed) throw new Error('The beta Nexus browser has closed. Restart Ember.');
    if (active?.modId === request.modId && active?.fileId === request.fileId) { void tick(); return; }
    if (queue.some(item => item.modId === request.modId && item.fileId === request.fileId)) return;
    const item = { ...request, callbacks };
    emit(item, 'auto-queued', 'Queued for automatic free download…');
    queue.push(item);
    void next();
  }
  function cancel(modId, fileId) {
    const index = queue.findIndex(item => item.modId === modId && item.fileId === fileId);
    if (index >= 0) queue.splice(index, 1);
    if (active?.modId === modId && active?.fileId === fileId) {
      clearLater(active.approvalTimer); active = undefined; window?.hide(); void next();
    }
  }
  function show(modId, fileId) {
    if (active?.modId === modId && active?.fileId === fileId && window && !window.isDestroyed()) { window.show(); window.focus(); return true; }
    return false;
  }
  function dispose() {
    disposed = true; clearPoll(poller); clearLater(active?.approvalTimer); active = undefined; queue.length = 0;
    if (window && !window.isDestroyed()) window.destroy();
  }
  return { start, show, cancel, dispose };
}

module.exports = { createBetaNexusBrowser, inspectNexusPage, trustedNexusPage, FREE_DELAY_MS };
