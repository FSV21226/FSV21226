const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createLocalCatalog } = require('../services/local-catalog');

test('catalogue massif: identifiants uniques, API légère, détails complets et cache HTTP', async t => {
  process.env.CATALOG_STORAGE = 'local';
  process.env.CATALOG_DATA_PATH = path.join(__dirname, '../data.json');
  const catalog = createLocalCatalog(process.env.CATALOG_DATA_PATH).read();
  const report = require('../docs/local-catalog-report.json');
  assert.equal(report.addedCount, 2200);
  assert.ok(catalog.series.length >= report.total);
  const addedIds = new Set(report.added.map(x => x.id));
  const added = catalog.series.filter(x => addedIds.has(x.id));
  assert.equal(added.length, 2200);
  assert.equal(new Set(added.map(x => `${x.type}:${x.tmdbId}`)).size, 2200);
  for (const item of added) {
    assert.ok(item.titre && item.synopsis && item.miniature && item.date);
    assert.ok(Array.isArray(item.genres)); // Certaines fiches TMDB récentes n'ont pas encore de genre.
    const episodeIds = item.saisons.flatMap(s => s.episodes.map(e => e.id));
    assert.equal(new Set(episodeIds).size, episodeIds.length);
  }
  const { app } = require('../server');
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const response = await fetch(`${base}/api/catalog`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.series.length, catalog.series.length);
  assert.ok(body.series.every(x => !('saisons' in x)));
  assert.equal((await fetch(`${base}/api/catalog`, { headers: { 'If-None-Match': response.headers.get('etag') } })).status, 304);
  const series = added.find(x => x.type === 'serie' && x.saisons.length > 0);
  const detail = await fetch(`${base}/api/series/${series.id}`);
  assert.equal(detail.status, 200);
  assert.deepEqual((await detail.json()).saisons, series.saisons);
});
