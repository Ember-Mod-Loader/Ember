export function createNexusViews({ esc, icon, button, iconButton, modArt, modLabels, compactNumber, updateDate, dialogHeader, empty, ui }) {
  function card(mod) {
    const installed = ui.moonMods?.find(entry => entry.id === String(mod.modId));
    return `<article class="mod-card">
      <div class="mod-card-top"><button type="button" class="mod-link" data-action="nexus-details" data-id="${mod.modId}">${modArt(mod)}<span class="mod-identity"><strong>${esc(mod.name)}</strong><small>by ${esc(mod.author)}</small></span></button></div>
      ${modLabels(mod)}<p class="mod-description">${esc(mod.description)}</p>
      <div class="mod-card-bottom"><div class="mod-stats"><span class="downloads" title="${mod.downloads.toLocaleString()} downloads">${icon('download', 14)} ${compactNumber.format(mod.downloads)}</span><span class="mod-updated">${updateDate(mod.updatedAt)}</span></div>
        ${button(installed ? 'Installed' : 'View files', installed ? 'check' : 'download', 'nexus-details', { id: String(mod.modId), style: installed ? 'small installed' : 'small outline-purple' })}
      </div></article>`;
  }

  function notice() {
    return `<div class="nexus-notice"><span>${icon('info', 18)}<span>Download on Nexus, then import the archive here.</span></span>${!ui.gameStatus?.canLaunchModded ? button('Set up BepInEx', 'settings', 'moon-setup', { style: 'small' }) : ''}</div>`;
  }

  function library(searchField) {
    const mods = (ui.moonMods ?? []).filter(mod => [mod.name, mod.author].join(' ').toLowerCase().includes(ui.query.toLowerCase()));
    return `<div class="section-heading"><h1>Installed mods</h1>${button('Browse mods', 'plus', 'navigate', { id: 'browse' })}</div>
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
      <p class="muted">Use “Download on Nexus,” choose Manual download, then come back and import the original ZIP. Check the author’s instructions for any extra steps.</p>
      ${missing.length ? `<p class="nexus-warning">Install the requirements listed above first: ${missing.map(ref => esc(ref.name)).join(', ')}.</p>` : ''}
      ${!ui.gameStatus?.canLaunchModded && !ui.moonMods?.some(entry => entry.id === 'loader') ? button('Set up BepInEx', 'settings', 'moon-setup') : ''}
    </div><div class="dialog-footer">${button('Download on Nexus', 'diagonal', 'nexus-download-page', { id: String(mod.modId), disabled: !mod.files.length })}${button(installed ? 'Import update' : 'Import archive', 'download', 'nexus-import', { id: String(mod.modId), style: 'primary', disabled: ui.gameBusy || !mod.files.length || missing.length > 0 || ui.gameStatus?.running || ui.gameStatus?.launchPending })}</div>`;
  }
  return { card, notice, library, setup, details };
}
