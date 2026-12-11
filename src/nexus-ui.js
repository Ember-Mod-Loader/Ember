export function createNexusViews({ esc, icon, button, iconButton, modArt, modLabels, compactNumber, updateDate, dialogHeader, empty, ui }) {
  function card(mod) {
    const installed = ui.moonMods?.find(entry => entry.id === String(mod.modId));
    return `<article class="mod-card">
      <div class="mod-card-top"><button type="button" class="mod-link" data-action="nexus-details" data-id="${mod.modId}">${modArt(mod)}<span class="mod-identity"><strong>${esc(mod.name)}</strong><small>by ${esc(mod.author)}</small></span></button></div>
      ${modLabels(mod)}<p class="mod-description">${esc(mod.description)}</p>
      <div class="mod-card-bottom"><div class="mod-stats"><span class="downloads" title="${mod.downloads.toLocaleString()} downloads">${icon('download', 14)} ${compactNumber.format(mod.downloads)}</span><span class="mod-updated">${updateDate(mod.updatedAt)}</span></div>
        ${button(installed ? 'Installed' : ui.nexusCardPending === String(mod.modId) ? 'Loading…' : 'Download', installed ? 'check' : 'download', installed ? 'nexus-details' : 'nexus-card-download', { id: String(mod.modId), style: installed ? 'small installed' : 'small outline-purple', disabled: !installed && (ui.gameBusy || Boolean(ui.nexusCardPending) || ui.gameStatus?.running || ui.gameStatus?.launchPending) })}
      </div></article>`;
  }

  function notice() {
    return `${browserWaiting()}<div class="nexus-notice"><span>${icon('info', 18)}<span>${ui.nexusAccount?.premium ? 'Nexus connected · Direct downloads available' : ui.nexusAccount?.configured ? 'Nexus connected · Approve free downloads on Nexus' : 'Connect Nexus to download mods with Ember.'}</span></span><div>${button(ui.nexusAccount?.configured ? 'Nexus account' : 'Connect Nexus', 'users', 'nexus-account', { style: 'small' })}${!ui.gameStatus?.canLaunchModded ? button('Set up BepInEx', 'settings', 'moon-setup', { style: 'small' }) : ''}</div></div>`;
  }

  function browserWaiting() {
    const state = ui.nexusBrowser;
    if (state?.auto && ['auto-queued', 'auto-waiting', 'auto-attention'].includes(state.phase)) {
      return `<section class="settings-panel nexus-browser-wait" role="status"><h2>${state.phase === 'auto-attention' ? 'Nexus needs your attention' : 'Starting download'} · ${esc(state.name)}</h2><p class="muted">${esc(state.message || 'Ember is handling the free download…')}${state.seconds ? ` (${state.seconds}s)` : ''}</p><div class="game-actions">${button('Show Nexus window', 'diagonal', 'nexus-beta-show')}${button('Use website instead', null, 'nexus-beta-external')}${button('Cancel', null, 'nexus-browser-cancel')}</div></section>`;
    }
    if (!state || !['waiting', 'handler-required', 'manual-required'].includes(state.phase)) return '';
    return `<section class="settings-panel nexus-browser-wait" role="status"><h2>${state.manual ? 'Download' : 'Approve'} ${esc(state.name)} on Nexus</h2><p class="muted">${state.manual ? 'The author has disabled mod manager downloads for this file. Download its ZIP on Nexus, then import it here.' : 'Choose <strong>Mod Manager Download</strong>, then <strong>Slow download</strong>, and allow your browser to open Ember. Keep Ember open; the download and installation will continue here.'}</p><div class="game-actions">${state.phase === 'handler-required' ? button('Connect download links', 'download', 'nexus-handler-dialog') : button('Open Nexus', 'diagonal', 'nexus-browser-open')}${button('Import a ZIP instead', 'file', 'nexus-browser-import')}${button('Cancel', null, 'nexus-browser-cancel')}</div></section>`;
  }

  function handlerDialog() {
    return `${dialogHeader('Use Ember for Nexus downloads?')}<div class="dialog-form"><p>Nexus approvals use download links that Windows sends to your chosen mod manager.</p><p>Your current handler is <strong>${esc(ui.nexusBrowser?.previousHandler || 'another app')}</strong>. Choosing Ember changes that default for all Nexus games. This test build accepts Moon Sweepers only.</p></div><div class="dialog-footer">${button('Cancel', null, 'close-dialog')}${button('Use Ember', 'check', 'nexus-enable-links', { style: 'primary' })}</div>`;
  }

  function accountPanel() {
    const account = ui.nexusAccount;
    return `<section class="settings-panel"><h2>Nexus Mods</h2><div class="settings-row"><div><strong>${account?.configured ? esc(account.name || 'Connected') : 'Connect your Nexus account'}</strong><p>${ui.nexusAccountError ? esc(ui.nexusAccountError) : account?.configured ? account.premium ? 'Premium · Direct downloads available' : 'Free account · Downloads start on Nexus' : 'Use your personal API key with this test build.'}</p></div>${button(account?.configured ? 'Manage connection' : 'Connect Nexus', 'users', 'nexus-account')}</div></section>`;
  }

  function accountDialog() {
    const account = ui.nexusAccount;
    return `${dialogHeader('Nexus account', account?.configured ? `${account.name} · ${account.premium ? 'Premium' : 'Free account'}` : 'Connect your personal API key')}
      <form id="dialog-form" class="dialog-form" autocomplete="off">
        <label for="nexus-api-key">${account?.configured ? 'Replace API key' : 'Personal API key'}<input id="nexus-api-key" class="field" name="nexusApiKey" type="password" autocomplete="off" spellcheck="false" autocapitalize="none" maxlength="2048" required data-initial-focus></label>
        <p class="muted">Your key is encrypted with Windows protection and saved only on this laptop.</p>
        <p class="muted">This beta can handle the free-download buttons and timer in its own Nexus window. Sign in there once if asked. Site checks may need your input.</p>
        <p class="form-error" role="alert" hidden></p>
        <div class="nexus-account-links">${button('Find my API key', 'diagonal', 'nexus-key-page')}${account?.configured ? button('Disconnect', null, 'nexus-disconnect') : ''}</div>
        <div class="dialog-footer">${button('Cancel', null, 'close-dialog')}<button type="submit" class="button primary">${account?.configured ? 'Save new key' : 'Connect account'}</button></div>
      </form>`;
  }

  function transfer() {
    const progress = ui.moonTransfer;
    if (!progress) return '';
    const percent = progress.total ? Math.min(100, Math.round(progress.received / progress.total * 100)) : null;
    return `<section class="settings-panel nexus-transfer" role="status"><h2>${progress.phase === 'installing' ? 'Installing' : 'Downloading'} ${esc(progress.name || 'Nexus mod')}</h2><progress id="nexus-transfer-progress" class="download-progress" ${percent !== null ? `max="100" value="${percent}"` : ''} aria-label="Nexus download progress"></progress><p id="nexus-transfer-label" class="muted">${progress.phase === 'installing' ? 'Verifying and installing files…' : percent !== null ? `${percent}%` : 'Connecting to Nexus…'}</p></section>`;
  }

  function library(searchField) {
    const mods = (ui.moonMods ?? []).filter(mod => [mod.name, mod.author].join(' ').toLowerCase().includes(ui.query.toLowerCase()));
    return `${browserWaiting()}<div class="section-heading"><h1>Installed mods</h1>${button('Browse mods', 'plus', 'navigate', { id: 'browse' })}</div>
      <div class="catalog-controls">${searchField('Search installed mods…')}</div>
      <p class="nexus-library-note">Moon Sweepers uses the mod setup in your game folder. Mods installed outside Ember stay under your control.</p>
      ${ui.moonError ? `<p class="form-error" role="alert">${esc(ui.moonError)}</p>${button('Try again', 'refresh', 'moon-refresh')}` : ''}
      ${mods.length ? `<div class="installed-list">${mods.map(mod => `<article class="installed-row nexus-installed-row">
        ${modArt(mod)}<div class="installed-identity"><strong>${esc(mod.name)}</strong><small>${esc(mod.author)} · v${esc(mod.version)}</small><span class="mod-labels"><span class="mod-tag">${mod.id === 'loader' || mod.id === '9' ? 'Required for BepInEx' : mod.layout === 'msml' ? 'MSML' : 'Nexus Mods'}</span></span></div>
        <div class="installed-actions">${mod.id === 'loader' || mod.id === '9' ? '<span class="muted">Required</span>' : `<label class="switch-label"><input type="checkbox" class="switch" data-moon-toggle="${esc(mod.id)}" aria-label="Enable ${esc(mod.name)}"${mod.enabled ? ' checked' : ''}${ui.gameBusy || ui.gameStatus?.running || ui.gameStatus?.launchPending ? ' disabled' : ''}><span>${mod.enabled ? 'Enabled' : 'Disabled'}</span></label>${iconButton(`Remove ${mod.name}`, 'trash', 'nexus-remove-request', mod.id)}`}
          ${mod.id !== 'loader' ? button('Files', 'diagonal', 'nexus-details', { id: mod.id, style: 'small' }) : ''}</div>
      </article>`).join('')}</div>` : empty('layers', 'No mods installed through Ember yet', 'Browse the Moon Sweepers catalog to get started.', button('Browse mods', 'compass', 'navigate', { id: 'browse', style: 'primary' }))}`;
  }

  function setup() {
    const loader = ui.moonMods?.some(mod => mod.id === 'loader') || Boolean(ui.gameStatus?.loaderName);
    const ready = ui.gameStatus?.canLaunchModded;
    return `${dialogHeader('Moon Sweepers setup', 'BepInEx 6 IL2CPP + MoonSweepers Patcher')}
      <div class="dialog-form nexus-setup-steps">
        <section><h3>1. Install BepInEx</h3><p>Ember installs the official build required by the patcher.</p>${button(loader ? 'BepInEx installed' : 'Install BepInEx', loader ? 'check' : 'download', 'moon-install-loader', { disabled: loader || ui.gameBusy || !ui.gameStatus?.gameDir || ui.gameStatus?.running || ui.gameStatus?.launchPending, style: 'primary' })}</section>
        <section><h3>2. Add the patcher</h3><p>Download the patcher from Nexus, then use “Import archive” on its file page in Ember.</p>${button(ready ? 'View patcher' : 'Get patcher', 'package', 'nexus-details', { id: '9', disabled: !loader })}</section>
        <p class="muted">The first modded launch generates game libraries and can take a little longer. Mods made for MSML need that loader instead.</p>
      </div><div class="dialog-footer">${button('Done', 'check', 'close-dialog')}</div>`;
  }

  function details() {
    const request = ui.nexusDetail;
    if (!request || request.loading) return `${dialogHeader('Nexus mod')}<div class="dialog-form"><p role="status">Loading…</p></div>`;
    if (request.error) return `${dialogHeader('Nexus mod')}<div class="dialog-form"><p class="form-error" role="alert">${esc(request.error)}</p></div><div class="dialog-footer">${button('Close', null, 'close-dialog')}${button('Try again', 'refresh', 'nexus-details', { id: String(request.modId) })}</div>`;
    const mod = request.mod;
    const installed = ui.moonMods?.find(entry => entry.id === String(mod.modId));
    const missing = mod.requirements.filter(ref => ref.modId !== null && !(ref.modId === 9 && ui.gameStatus?.canLaunchModded) && !ui.moonMods?.some(entry => entry.id === String(ref.modId) && entry.enabled));
    return `${dialogHeader(mod.name, `by ${mod.author}`)}<div class="dialog-form nexus-mod-details">
      <div class="nexus-mod-heading">${modArt(mod)}<p>${esc(mod.description)}</p></div>
      ${mod.requirements.length ? `<h3>Requirements</h3><ul class="nexus-requirements">${mod.requirements.map(ref => `<li><span>${esc(ref.name)}${ref.notes ? `<small>${esc(ref.notes)}</small>` : ''}</span>${ref.modId !== null ? button('View', 'chevron', 'nexus-details', { id: String(ref.modId), style: 'small' }) : ''}</li>`).join('')}</ul>` : ''}
      <h3>Choose a file</h3>${mod.files.length ? `<label class="sr-only" for="nexus-file">Mod file</label><select id="nexus-file" class="field">${mod.files.map(file => `<option value="${file.fileId}"${file.fileId === installed?.fileId ? ' selected' : ''}>${esc(file.name)} · v${esc(file.version)}${file.extension !== 'zip' ? ' · Install manually' : ''}</option>`).join('')}</select>` : '<p>No current files are available.</p>'}
      ${ui.gameStatus?.loaderName === 'MSML' ? '<label>Install as<select id="nexus-layout" class="field"><option value="msml">MSML mod</option><option value="bepinex">BepInEx plugin</option></select></label>' : ''}
      <p class="muted">Download and install in Ember using your Nexus account, or import a ZIP you already have. Nexus may require Premium for this file. Check the author’s instructions for any extra steps.</p>
      ${missing.length ? `<p class="nexus-warning">Install the requirements listed above first: ${missing.map(ref => esc(ref.name)).join(', ')}.</p>` : ''}
      ${!ui.gameStatus?.canLaunchModded && !ui.moonMods?.some(entry => entry.id === 'loader') ? button('Set up BepInEx', 'settings', 'moon-setup') : ''}
    </div><div class="dialog-footer">${button('Download on Nexus', 'diagonal', 'nexus-download-page', { id: String(mod.modId), disabled: !mod.files.length })}${button(installed ? 'Import update' : 'Import archive', 'download', 'nexus-import', { id: String(mod.modId), disabled: ui.gameBusy || !mod.files.length || missing.length > 0 || ui.gameStatus?.running || ui.gameStatus?.launchPending })}${button(installed ? 'Download update' : 'Download and install', 'download', 'nexus-download', { id: String(mod.modId), style: 'primary', disabled: ui.gameBusy || !mod.files.length || missing.length > 0 || ui.gameStatus?.running || ui.gameStatus?.launchPending })}</div>`;
  }
  return { card, notice, library, setup, details, accountPanel, accountDialog, transfer, browserWaiting, handlerDialog };
}
