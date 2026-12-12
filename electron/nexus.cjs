const ENDPOINT = 'https://api.nexusmods.com/v2/graphql';
const GAME_ID = 10774;
const PAGE_SIZE = 24;
const FIELDS = 'modId gameId name summary version downloads author status adultContent directDownloadEnabled supportsVortex thumbnailUrl updatedAt modCategory { name }';

function nexusId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1 || id > 2 ** 31 - 1) throw new Error('Choose a valid Nexus mod or file.');
  return id;
}

function nexusPage(modId, fileId) {
  const base = `https://www.nexusmods.com/moonsweepers/mods/${nexusId(modId)}`;
  return fileId ? `${base}?tab=files&file_id=${nexusId(fileId)}` : `${base}?tab=files`;
}

function normalize(mod) {
  if (mod?.gameId !== GAME_ID || mod.status !== 'published') throw new Error('This Moon Sweepers mod is no longer available.');
  const modId = nexusId(mod.modId);
  let image = '';
  try {
    const url = new URL(mod.thumbnailUrl);
    if (url.protocol === 'https:' && url.hostname === 'staticdelivery.nexusmods.com' && !url.username && !url.password && !url.port) image = url.href;
  } catch {}
  return { id: `nexus/moonsweepers/${modId}`, modId, gameId: 'moon-sweepers', source: 'nexus',
    name: String(mod.name ?? '').slice(0, 200), author: String(mod.author ?? '').slice(0, 150),
    description: String(mod.summary ?? '').slice(0, 2000), version: String(mod.version ?? '').slice(0, 100),
    downloads: Number.isSafeInteger(mod.downloads) && mod.downloads >= 0 ? mod.downloads : 0,
    icon: image, updatedAt: mod.updatedAt, nsfw: mod.adultContent === true, directDownloadEnabled: mod.directDownloadEnabled === true, supportsManager: mod.supportsVortex === true,
    categories: mod.modCategory?.name ? [{ id: mod.modCategory.name, name: mod.modCategory.name }] : [] };
}

function createNexusClient({ fetch: fetchApi = globalThis.fetch, version = require('../package.json').version, now = Date.now } = {}) {
  const cache = new Map();
  async function query(document, variables = {}) {
    const key = JSON.stringify([document, variables]);
    const cached = cache.get(key);
    if (cached && now() - cached.at < 60_000) return cached.promise;
    const promise = (async () => {
      let response;
      try {
        response = await fetchApi(ENDPOINT, { method: 'POST', redirect: 'error', credentials: 'omit',
          signal: AbortSignal.timeout(25_000), headers: { 'Content-Type': 'application/json', 'Application-Name': 'Ember', 'Application-Version': version },
          body: JSON.stringify({ query: document, variables }) });
      } catch { throw new Error('Could not reach Nexus Mods. Try again.'); }
      if (!response.ok) { await response.body?.cancel(); throw new Error(response.status === 429 ? 'Nexus Mods is limiting requests. Try again shortly.' : `Nexus Mods is unavailable (HTTP ${response.status}).`); }
      let text = '';
      const reader = response.body.getReader();
      try {
        let size = 0;
        const decoder = new TextDecoder();
        while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > 3 * 1024 * 1024) throw new Error('Nexus Mods returned too much data.'); text += decoder.decode(value, { stream: true }); }
        text += decoder.decode();
      } finally { await reader.cancel().catch(() => {}); }
      let result;
      try { result = JSON.parse(text); } catch { throw new Error('Nexus Mods returned an invalid response.'); }
      if (result.errors?.length || !result.data) throw new Error('Nexus Mods could not load these results. Try again.');
      return result.data;
    })();
    if (cache.size > 100) cache.delete(cache.keys().next().value);
    cache.set(key, { at: now(), promise });
    try { return await promise; } catch (error) { if (cache.get(key)?.promise === promise) cache.delete(key); throw error; }
  }

  async function catalog({ query: search = '', category = '', sort = '', page = 1 } = {}) {
    if (typeof search !== 'string' || search.length > 200 || typeof category !== 'string' || category.length > 150 ||
        !Number.isSafeInteger(page) || page < 1 || page > 1000 || !['', 'popular', 'updated', 'rating', 'newest'].includes(sort)) throw new Error('Choose valid Nexus search filters.');
    const filter = { gameDomainName: [{ value: 'moonsweepers', op: 'EQUALS' }], status: [{ value: 'published', op: 'EQUALS' }], adultContent: [{ value: false, op: 'EQUALS' }] };
    // Nexus's WILDCARD operation adds its own substring matching.
    if (search.trim()) filter.name = [{ value: search.trim(), op: 'WILDCARD' }];
    const sortField = { popular: 'downloads', updated: 'updatedAt', rating: 'endorsements', newest: 'createdAt' }[sort] ?? 'downloads';
    const data = await query(`query EmberMoonCatalog($filter: ModsFilter!, $postFilter: ModsFilter, $sort: [ModsSort!], $offset: Int!) {
      mods(filter: $filter, postFilter: $postFilter, sort: $sort, offset: $offset, count: ${PAGE_SIZE}, facets: {categoryName: []}) { totalCount facetsData nodes { ${FIELDS} } }
    }`, { filter, postFilter: category ? { categoryName: [{ value: category, op: 'EQUALS' }] } : {},
      sort: [{ [sortField]: { direction: 'DESC' } }], offset: (page - 1) * PAGE_SIZE });
    const result = data.mods;
    if (!Array.isArray(result?.nodes) || !Number.isSafeInteger(result.totalCount) || result.totalCount < 0) throw new Error('Nexus Mods returned invalid search results.');
    return { mods: result.nodes.map(normalize), count: result.totalCount, page,
      categories: Object.keys(result.facetsData?.categoryName ?? {}).sort().map(name => ({ id: name, name })),
      hasMore: result.nodes.length > 0 && (page - 1) * PAGE_SIZE + result.nodes.length < result.totalCount };
  }

  async function details(modId) {
    modId = nexusId(modId);
    const data = await query(`query EmberMoonMod($modId: ID!) {
      mod(gameId: "${GAME_ID}", modId: $modId) { ${FIELDS} modRequirements { nexusRequirements { nodes { modId modName url notes externalRequirement } } } }
      modFiles(gameId: "${GAME_ID}", modId: $modId) { fileId name version categoryId sizeInBytes detectedFileExtension }
    }`, { modId: String(modId) });
    return { ...normalize(data.mod), requirements: (data.mod.modRequirements?.nexusRequirements?.nodes ?? []).map(item => ({
      modId: item.externalRequirement ? null : nexusId(item.modId), name: String(item.modName ?? '').slice(0, 200), notes: String(item.notes ?? '').slice(0, 1000),
    })), files: (data.modFiles ?? []).filter(file => [1, 2, 3, 6].includes(file.categoryId)).map(file => ({
      fileId: nexusId(file.fileId), name: String(file.name ?? '').slice(0, 200), version: String(file.version ?? '').slice(0, 100),
      size: Number(file.sizeInBytes), extension: String(file.detectedFileExtension ?? '').toLowerCase(), categoryId: file.categoryId,
    })) };
  }

  async function verifyFile(md5, modId, fileId) {
    if (!/^[a-f0-9]{32}$/.test(md5)) throw new Error('Invalid download checksum.');
    const data = await query('query EmberMoonFile($md5: [String!]!) { fileHashes(md5s: $md5) { gameId modFile { modId fileId } } }', { md5: [md5] });
    if (!data.fileHashes?.some(file => file.gameId === GAME_ID && file.modFile?.modId === nexusId(modId) && file.modFile?.fileId === nexusId(fileId))) {
      throw new Error('That file does not match the selected Nexus download. Choose the original archive from its Files page.');
    }
  }
  return { catalog, details, verifyFile };
}

module.exports = { createNexusClient, nexusId, nexusPage };
