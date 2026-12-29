const { test } = require('node:test');
const assert = require('node:assert/strict');
const { indexItem, hydrateCatalog, saveCatalog } = require('../services/postgres-catalog');
const series = { id: 'tv-1', titre: 'Test', saisons: [{ id: 's1', episodes: [{ id: 'e1', titre: 'Episode', videoUrl: 'https://example.com/video' }] }] };

test('index léger et restauration intégrale des épisodes', async () => {
  const index = indexItem(series);
  assert.equal(index.nombreEpisodes, 1);
  assert.equal(index.saisons[0].episodes.length, 0);
  const catalog = { series: [index, { id: 'film', titre: 'Film' }], commentaires: ['conservé'] };
  const client = { query: async () => ({ rows: [{ key: index.catalogDetailKey, value: series }] }) };
  const restored = await hydrateCatalog(client, catalog);
  assert.deepEqual(restored.series[0], series);
  assert.deepEqual(restored.commentaires, catalog.commentaires);
  await assert.rejects(hydrateCatalog({ query: async () => ({ rows: [] }) }, catalog), /Détails manquants/);
});

test('écriture des détails et index atomique avec rollback si la sauvegarde échoue', async () => {
  const calls = [];
  const client = { query: async sql => { calls.push(sql); if (sql.startsWith('INSERT')) throw new Error('disque plein'); }, release: () => calls.push('release') };
  await assert.rejects(saveCatalog({ connect: async () => client }, { series: [series], commentaires: [] }), /disque plein/);
  assert.equal(calls[0], 'BEGIN');
  assert.deepEqual(calls.slice(-2), ['ROLLBACK', 'release']);
  assert.ok(!calls.includes('COMMIT'));
});
