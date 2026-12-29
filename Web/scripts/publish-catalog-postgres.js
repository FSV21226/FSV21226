const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { validateCatalog } = require('../services/local-catalog');
const { indexItem, writeDetails } = require('../services/postgres-catalog');
require('dotenv').config({ quiet: true });

function mergeCatalogs(local, remote) {
  const identity = item => item.tmdbId ? `${item.type}:${item.tmdbId}` : `id:${item.id}`;
  const keys = new Set(remote.series.map(identity));
  const ids = new Set(remote.series.map(item => item.id));
  const additions = local.series.filter(item => !keys.has(identity(item)) && !ids.has(item.id));
  return {
    additions,
    catalog: { ...remote, series: [...remote.series, ...additions.map(indexItem)] },
  };
}

async function main() {
  const root = path.join(__dirname, '..');
  const local = validateCatalog(JSON.parse(fs.readFileSync(path.join(root, 'data.json'), 'utf8')));
  const connectionString = process.env.SUPABASE_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) throw new Error('SUPABASE_DATABASE_URL ou DATABASE_URL requis');
  const client = new Client({ connectionString, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 15000, query_timeout: 60000 });
  client.on('error', () => {});
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '15s'");
    await client.query(`CREATE TABLE IF NOT EXISTS app_data (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL
    )`);
    const { rows } = await client.query('SELECT value FROM app_data WHERE key=$1 FOR UPDATE', ['catalog']);
    const remote = rows[0] ? validateCatalog(rows[0].value) : { series: [], commentaires: [] };
    const { additions, catalog: merged } = mergeCatalogs(local, remote);
    console.log(JSON.stringify({ remote: remote.series.length, added: additions.length, total: merged.series.length }));
    if (!process.argv.includes('--apply')) { await client.query('ROLLBACK'); return; }
    const dir = path.join(root, '.catalog-cache'); fs.mkdirSync(dir, { recursive: true });
    const backup = path.join(dir, `postgres-before-${Date.now()}.json`);
    fs.writeFileSync(backup, JSON.stringify(remote), { flag: 'wx' });
    await writeDetails(client, additions);
    console.log('Détails complets des nouvelles séries enregistrés.');
    const payload = JSON.stringify(merged);
    await client.query(`INSERT INTO app_data (key, value) VALUES ($2, $1::jsonb)
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [payload, 'catalog']);
    const check = await client.query('SELECT value FROM app_data WHERE key=$1', ['catalog']);
    assert.deepEqual(check.rows[0].value, merged);
    const series = additions.filter(x => x.saisons?.length);
    for (let i=0; i<series.length; i+=25) {
      const batch=series.slice(i,i+25);
      const result=await client.query('SELECT key,value FROM app_data WHERE key=ANY($1::text[])', [batch.map(x=>`catalog_detail:${x.id}`)]);
      const stored=new Map(result.rows.map(x=>[x.key,x.value]));
      for(const item of batch) assert.deepEqual(stored.get(`catalog_detail:${item.id}`),item);
    }
    await client.query('COMMIT');
    console.log(JSON.stringify({ committed:true, total:merged.series.length, fullSeriesVerified:series.length, commentsPreserved:remote.commentaires.length, backup:path.relative(root,backup) }));
  } catch(e) { await client.query('ROLLBACK').catch(()=>{}); throw e; }
  finally { await client.end(); }
}
if (require.main === module) main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports = { main, mergeCatalogs };
