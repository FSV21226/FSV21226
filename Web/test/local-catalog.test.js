const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { createLocalCatalog } = require('../services/local-catalog');

test('catalogue local: écriture atomique et refus des données invalides sans perte', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'firstseries-catalog-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = createLocalCatalog(path.join(dir, 'data.json'));
  const value = { series: [{ id: 'one', titre: 'Un film', saisons: [] }], commentaires: [{ texte: 'Conservé' }] };
  store.write(value);
  assert.deepEqual(store.read(), value);
  assert.throws(() => store.write({ series: [] }), /invalide/);
  assert.throws(() => store.write({ ...value, series: [...value.series, ...value.series] }), /dupliqué/);
  assert.deepEqual(store.read(), value);
  assert.deepEqual(fs.readdirSync(dir), ['data.json']);
  fs.writeFileSync(path.join(dir, 'data.json'), '{broken');
  assert.throws(() => store.read());
});

test('mode local: lectures et éditions ne touchent jamais PostgreSQL, même configuré', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
  let saved;
  const data = { series: [{ id: 'a', titre: 'A' }], commentaires: [] };
  const context = {
    CATALOG_STORAGE: 'local', CATALOG_CACHE_TTL_MS: 30000,
    catalogCache: null, catalogCacheTime: 0, catalogLoadPromise: null, catalogEtag: null,
    process: { env: { DATABASE_URL: 'configured' } }, crypto: require('node:crypto'),
    localCatalog: { read: () => data, write: value => { saved = value; } },
    lireDonneesDepuisPostgres: () => assert.fail('Lecture distante'),
    ecrireDonneesVersPostgres: () => assert.fail('Écriture distante'),
    lireDonneesFallback: () => assert.fail('Fallback'), ecrireDonneesFallback: () => assert.fail('Fallback'),
  };
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('async function lireDonnees()'), source.indexOf('function genererId(')), context);
  assert.equal((await context.lireDonnees()).series[0], data.series[0]);
  const updated = { ...data, series: [{ id: 'b', titre: 'B' }] };
  await context.ecrireDonnees(updated);
  assert.equal(saved, updated);
  assert.equal((await context.lireDonnees()).series[0], updated.series[0]);
});
