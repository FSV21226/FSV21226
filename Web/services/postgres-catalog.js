// Les séries volumineuses sont stockées une par ligne pour éviter un JSON géant.
function indexItem(item) {
  if (item.catalogDetailKey) return item;
  if (!item.saisons?.length) return item;
  return {
    ...item, catalogDetailKey: `catalog_detail:${item.id}`,
    nombreSaisons: item.saisons.length,
    nombreEpisodes: item.saisons.reduce((n, s) => n + (s.episodes?.length || 0), 0),
    saisons: item.saisons.map(({ episodes, ...season }) => ({ ...season, episodes: [] })),
  };
}

async function writeDetails(client, items) {
  let batch = {};
  let bytes = 0;
  const flush = async () => {
    if (!Object.keys(batch).length) return;
    await client.query(`INSERT INTO app_data (key, value)
      SELECT key, value FROM jsonb_each($1::jsonb)
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [JSON.stringify(batch)]);
    batch = {}; bytes = 0;
  };
  for (const item of items) {
    if (item.catalogDetailKey || !item.saisons?.length) continue;
    const size = Buffer.byteLength(JSON.stringify(item));
    if (bytes && bytes + size > 1024 * 1024) await flush();
    batch[`catalog_detail:${item.id}`] = item;
    bytes += size;
  }
  await flush();
}

async function hydrateCatalog(client, catalog) {
  const keys = catalog.series.map(x => x.catalogDetailKey).filter(Boolean);
  if (!keys.length) return catalog;
  const details = new Map();
  for (let offset = 0; offset < keys.length; offset += 50) {
    const result = await client.query('SELECT key, value FROM app_data WHERE key = ANY($1::text[])', [keys.slice(offset, offset + 50)]);
    result.rows.forEach(row => details.set(row.key, row.value));
  }
  return { ...catalog, series: catalog.series.map(item => {
    if (!item.catalogDetailKey) return item;
    if (!details.has(item.catalogDetailKey)) throw new Error(`Détails manquants: ${item.id}`);
    return details.get(item.catalogDetailKey);
  }) };
}

async function hydrateSeries(client, item) {
  if (!item?.catalogDetailKey) return item;
  const result = await client.query('SELECT value FROM app_data WHERE key = $1', [item.catalogDetailKey]);
  const detail = result.rows[0]?.value;
  if (!detail || detail.id !== item.id) throw new Error(`Détails manquants: ${item.id}`);
  return detail;
}

async function saveCatalog(pool, catalog) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await writeDetails(client, catalog.series);
    const index = { ...catalog, series: catalog.series.map(indexItem) };
    await client.query('INSERT INTO app_data (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', ['catalog', JSON.stringify(index)]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}
module.exports = { indexItem, writeDetails, hydrateCatalog, hydrateSeries, saveCatalog };
