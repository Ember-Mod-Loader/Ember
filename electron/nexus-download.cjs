const { open, rm } = require('node:fs/promises');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

function downloadUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('Nexus returned an invalid download address.'); }
  // Nexus uses both domains for API-issued links and CDN redirects.
  const trustedHost = ['nexusmods.com', 'nexus-cdn.com'].some(domain => url.hostname === domain || url.hostname.endsWith(`.${domain}`));
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !trustedHost) throw new Error('Nexus returned an unexpected download address.');
  return url;
}

async function downloadNexusArchive({ urls, target, size, report = () => {}, fetch: fetchFile = globalThis.fetch }) {
  if (!Array.isArray(urls) || !urls.length || !Number.isSafeInteger(size) || size < 1 || size > 1024 ** 3) throw new Error('Choose a supported Nexus archive up to 1 GB.');
  // Signed URLs stay in memory and are never included in errors or sent to the renderer.
  let url = downloadUrl(urls[0]);
  const signal = AbortSignal.timeout(5 * 60_000);
  let response;
  let owned = false;
  try {
    for (let count = 0; count < 6; count++) {
      response = await fetchFile(url, { signal, redirect: 'manual', credentials: 'omit' });
      if (![301, 302, 303, 307, 308].includes(response.status)) break;
      await response.body?.cancel();
      url = downloadUrl(new URL(response.headers.get('location') ?? '', url).href);
      if (count === 5) throw new Error('Too many redirects.');
    }
    if (!response?.ok || !response.body) throw new Error('Download unavailable.');
    const declared = response.headers.get('content-length');
    if (declared !== null && Number(declared) !== size && !response.headers.get('content-encoding')) throw new Error('Unexpected download size.');
    let received = 0;
    report({ received, total: size });
    const file = await open(target, 'wx', 0o600);
    owned = true;
    await pipeline(response.body, new Transform({ transform(chunk, _encoding, callback) {
      received += chunk.length;
      if (received > size) { callback(new Error('Unexpected download size.')); return; }
      report({ received, total: size }); callback(null, chunk);
    } }), file.createWriteStream());
    if (received !== size) throw new Error('Incomplete download.');
  } catch {
    await response?.body?.cancel().catch(() => {});
    if (owned) await rm(target, { force: true }).catch(() => {});
    throw new Error('The Nexus download could not finish or did not match its expected size. Try again or download it on Nexus.');
  }
}

module.exports = { downloadNexusArchive, downloadUrl };
