const assert = require('node:assert/strict');
const test = require('node:test');
const { createNexusClient, nexusId, nexusPage } = require('../electron/nexus.cjs');
const moon = { gameId: 10774, modId: 9, status: 'published', name: 'Moon patcher', summary: 'Works with BepInEx', author: 'Author', version: '1', downloads: 200, thumbnailUrl: 'https://staticdelivery.nexusmods.com/mods/10774/image.png', modCategory: { name: 'Utilities' } };

test('Nexus catalog is scoped to Moon Sweepers, paginates, caches and sends real app identification', async () => {
  const calls = [];
  const api = createNexusClient({ fetch: async (url, options) => {
    calls.push({ url, options, body: JSON.parse(options.body) });
    return Response.json({ data: { mods: { nodes: [moon], totalCount: 50, facetsData: { categoryName: { Utilities: 7 } } } } });
  } });
  const filters = { query: 'Moon', sort: 'updated', category: 'Utilities', page: 2 };
  const result = await api.catalog(filters);
  assert.equal(result.mods[0].id, 'nexus/moonsweepers/9');
  assert.equal(result.mods[0].source, 'nexus');
  assert.equal(result.hasMore, true);
  assert.deepEqual(result.categories, [{ id: 'Utilities', name: 'Utilities' }]);
  await api.catalog(filters);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.headers['Application-Name'], 'Ember');
  assert.equal(calls[0].options.credentials, 'omit');
  assert.equal(calls[0].body.variables.filter.gameDomainName[0].value, 'moonsweepers');
  assert.equal(calls[0].body.variables.offset, 24);
  assert.deepEqual(calls[0].body.variables.filter.name, [{ value: 'Moon', op: 'WILDCARD' }]);
  assert.deepEqual(calls[0].body.variables.postFilter, { categoryName: [{ value: 'Utilities', op: 'EQUALS' }] });
  await assert.rejects(api.catalog({ page: 0 }), /valid Nexus/);
  await assert.rejects(api.catalog({ sort: 'injected' }), /valid Nexus/);
});

test('Nexus errors are actionable and failed requests can retry', async () => {
  let count = 0;
  const api = createNexusClient({ fetch: async () => ++count === 1 ? Response.json({}, { status: 429 }) : Response.json({ data: { mods: { nodes: [moon], totalCount: 1 } } }) });
  await assert.rejects(api.catalog(), /limiting requests/);
  assert.equal((await api.catalog()).mods.length, 1);
  const bad = createNexusClient({ fetch: async () => Response.json({ errors: [{ message: 'internal detail' }] }) });
  await assert.rejects(bad.catalog(), /could not load/);
});

test('Nexus rejects foreign game data and untrusted artwork, and limits external links', async () => {
  const api = createNexusClient({ fetch: async () => Response.json({ data: { mods: { nodes: [{ ...moon, gameId: 1 }], totalCount: 1 } } }) });
  await assert.rejects(api.catalog(), /no longer available/);
  const art = createNexusClient({ fetch: async () => Response.json({ data: { mods: { nodes: [{ ...moon, thumbnailUrl: 'https://attacker.invalid/image.png' }], totalCount: 1 } } }) });
  assert.equal((await art.catalog()).mods[0].icon, '');
  assert.equal(nexusPage(9, 172), 'https://www.nexusmods.com/moonsweepers/mods/9?tab=files&file_id=172');
  for (const id of ['../other', -1, 1.5, Infinity, 2 ** 32]) assert.throws(() => nexusId(id));
});

test('Nexus file import verifies the actual archive belongs to the selected game, mod and file', async () => {
  let match = false;
  const api = createNexusClient({ fetch: async () => Response.json({ data: { fileHashes: match ? [{ gameId: 10774, modFile: { modId: 9, fileId: 172 } }] : [{ gameId: 1, modFile: { modId: 9, fileId: 172 } }] } }) });
  await assert.rejects(api.verifyFile('a'.repeat(32), 9, 172), /does not match/);
  match = true;
  await api.verifyFile('b'.repeat(32), 9, 172);
});
