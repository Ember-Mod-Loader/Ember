const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const test = require('node:test');
const { createBetaNexusBrowser, trustedNexusPage, FREE_DELAY_MS } = require('../electron/nexus-browser.cjs');

function fixture() {
  let clock = 10_000;
  let poll;
  const windows = [];
  const timers = [];
  const states = [];
  const approvals = [];
  class Window extends EventEmitter {
    constructor(options) {
      super(); this.options = options; this.hidden = true; this.destroyed = false; this.showCount = 0;
      const session = new EventEmitter();
      session.setPermissionRequestHandler = handler => { session.permission = handler; };
      session.setPermissionCheckHandler = handler => { session.permissionCheck = handler; };
      this.webContents = new EventEmitter();
      Object.assign(this.webContents, { session, getURL: () => this.url,
        setWindowOpenHandler: handler => { this.open = handler; }, executeJavaScript: async source => { this.source = source; return this.result ?? { state: 'loading' }; } });
      windows.push(this);
    }
    removeMenu() {} setTitle() {} hide() { this.hidden = true; } show() { this.hidden = false; this.showCount++; } focus() {}
    isDestroyed() { return this.destroyed; } destroy() { this.destroyed = true; }
    async loadURL(url) { this.url = url; }
  }
  const browser = createBetaNexusBrowser({ BrowserWindow: Window, now: () => clock,
    interval: callback => { poll = callback; return { unref() {} }; }, clearPoll: () => { poll = undefined; },
    later: (callback, delay) => { const timer = { callback, delay, cancelled: false, unref() {} }; timers.push(timer); return timer; },
    clearLater: timer => { if (timer) timer.cancelled = true; } });
  const callbacks = { onStatus: state => states.push(state), onApproval: async value => { approvals.push(value); } };
  return { browser, callbacks, windows, states, approvals, timers, advance: milliseconds => { clock += milliseconds; },
    tick: async () => { poll?.(); await new Promise(resolve => setImmediate(resolve)); } };
}
const link = id => `nxm://moonsweepers/mods/${id}/files/172?key=test-only-approval&expires=2000000000&user_id=100`;

test('beta Nexus browser isolates remote content and limits navigation and permissions', () => {
  const f = fixture();
  f.browser.start({ modId: 9, fileId: 172, name: 'Patcher' }, f.callbacks);
  const window = f.windows[0];
  assert.equal(window.options.show, false);
  assert.deepEqual(window.options.webPreferences, { partition: 'persist:ember-nexus-beta', sandbox: true, contextIsolation: true,
    nodeIntegration: false, webSecurity: true, allowRunningInsecureContent: false, backgroundThrottling: false, devTools: false });
  assert.equal(window.webContents.session.permissionCheck(), false);
  let permission;
  window.webContents.session.permission(null, 'camera', value => { permission = value; }); assert.equal(permission, false);
  let prevented = false;
  window.webContents.emit('will-navigate', { url: 'https://attacker.invalid/', preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  for (const url of ['file:///secret', 'http://www.nexusmods.com/', 'https://nexusmods.com.attacker.invalid/', 'https://name:password@www.nexusmods.com/']) assert.equal(trustedNexusPage(url), false);
  assert.equal(trustedNexusPage('https://users.nexusmods.com/auth/sign_in'), true);
  f.browser.dispose(); assert.equal(window.destroyed, true);
});

test('beta Nexus browser keeps the complete free timer before passing approval to Ember', async () => {
  const f = fixture(); f.browser.start({ modId: 9, fileId: 172, name: 'Patcher' }, f.callbacks);
  const window = f.windows[0]; window.result = { state: 'slow-clicked' };
  await f.tick(); f.advance(800);
  let prevented = false;
  window.webContents.emit('will-navigate', { url: link(9), preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true); assert.deepEqual(f.approvals, []);
  assert.equal(f.timers[0].delay, FREE_DELAY_MS - 800);
  f.advance(f.timers[0].delay); f.timers[0].callback();
  assert.deepEqual(f.approvals, [link(9)]);
  assert.equal(JSON.stringify(f.states).includes('test-only-approval'), false);
  f.browser.dispose();
});

test('beta Nexus browser pauses for login and challenges without repeatedly focusing its window', async () => {
  const f = fixture(); f.browser.start({ modId: 9, fileId: 172, name: 'Patcher' }, f.callbacks);
  const window = f.windows[0]; window.result = { state: 'login' };
  await f.tick(); await f.tick(); assert.equal(window.showCount, 1);
  assert.equal(f.states.at(-1).phase, 'auto-attention');
  window.result = { state: 'challenge' }; await f.tick();
  assert.equal(window.showCount, 2); assert.match(f.states.at(-1).message, /site check/);
  assert.deepEqual(f.approvals, []);
  f.browser.dispose();
});

test('beta Nexus browser rejects another file, cancels pending approvals and queues requests', async () => {
  const f = fixture();
  f.browser.start({ modId: 9, fileId: 172, name: 'Patcher' }, f.callbacks);
  f.browser.start({ modId: 41, fileId: 172, name: 'Framework' }, f.callbacks);
  const window = f.windows[0];
  window.open({ url: link(41) }); assert.deepEqual(f.approvals, []); assert.match(f.states.at(-1).message, /different file/);
  window.open({ url: link(9) }); assert.equal(f.timers.length, 1);
  f.browser.cancel(9, 172); assert.equal(f.timers[0].cancelled, true);
  assert.match(window.url, /\/mods\/41\?/);
  assert.equal(f.browser.show(41, 172), true);
  f.browser.dispose();
});
