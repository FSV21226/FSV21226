const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const { indexItem } = require('../services/postgres-catalog');

test('le catalogue ne charge aucun épisode, et une fiche ne charge que sa série sans gonfler le cache', async t => {
  process.env.CATALOG_STORAGE = 'postgres';
  process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:1/test';
  const detail = { id: 'series-test', titre: 'Série test', type: 'serie', saisons: [{ id: 's1', episodes: [{ id: 'e1', titre: 'Test' }] }] };
  const index = { series: [indexItem(detail)], commentaires: [] };
  const reads = [];
  t.mock.method(Pool.prototype, 'query', async (sql, params) => {
    reads.push(params[0]);
    assert.ok(['catalog', 'catalog_detail:series-test'].includes(params[0]));
    return { rows: [{ value: params[0] === 'catalog' ? index : detail }] };
  });
  const { app } = require('../server');
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const catalog = await (await fetch(base + '/api/catalog')).json();
  assert.deepEqual(reads, ['catalog']);
  assert.equal(catalog.series[0].nombreEpisodes, 1);
  assert.equal(catalog.series[0].nombreSaisons, 1);
  assert.ok(!catalog.series[0].saisons);
  assert.ok(!catalog.series[0].catalogDetailKey);
  assert.deepEqual(await (await fetch(base + '/api/series/series-test')).json(), detail);
  assert.deepEqual(reads, ['catalog', 'catalog_detail:series-test']);
  const cached = await (await fetch(base + '/api/data')).json();
  assert.equal(cached.series[0].saisons[0].episodes.length, 0);
});

test('une édition de l’index ne remplace jamais les épisodes par des listes vides', async () => {
  const { writeDetails } = require('../services/postgres-catalog');
  const item = indexItem({ id: 's', titre: 'T', saisons: [{ episodes: [{ id: 'e' }] }] });
  await writeDetails({ query: () => assert.fail('Un résumé ne doit pas écraser les détails') }, [item]);
  assert.equal(indexItem(item), item);
});
