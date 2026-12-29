// Import de métadonnées TMDB, sans écriture dans la base distante.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { serializeCatalog } = require('../services/local-catalog');
require('dotenv').config({ quiet: true });

const root = path.join(__dirname, '..');
const cacheDir = path.join(root, '.catalog-cache');
const image = (value, size = 'w500') => value ? `https://image.tmdb.org/t/p/${size}${value}` : '';
const key = item => `${item.type === 'film' ? 'movie' : 'tv'}:${item.tmdbId}`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function request(endpoint, params = {}) {
  const token = (process.env.TMDB_API_TOKEN || process.env.TMDB_READ_ACCESS_TOKEN || process.env.TMDB_API_KEY || '').trim();
  if (!token) throw new Error('TMDB_API_TOKEN ou TMDB_API_KEY requis');
  const url = new URL(`https://api.themoviedb.org/3${endpoint}`);
  Object.entries({ language: 'fr-FR', ...params }).forEach(([k, v]) => url.searchParams.set(k, v));
  const cache = path.join(cacheDir, crypto.createHash('sha256').update(url.href).digest('hex') + '.json');
  if (fs.existsSync(cache) && Date.now() - fs.statSync(cache).mtimeMs < 86400000) return JSON.parse(fs.readFileSync(cache));
  const headers = token.includes('.') ? { Authorization: `Bearer ${token}` } : {};
  if (!token.includes('.')) url.searchParams.set('api_key', token);
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(30000) });
      if (res.status === 429 || res.status >= 500) {
        await sleep(Math.max(1000 * 2 ** attempt, Number(res.headers.get('retry-after') || 0) * 1000));
        continue;
      }
      if (!res.ok) throw new Error(`TMDB ${endpoint}: HTTP ${res.status}`);
      const data = await res.json();
      fs.writeFileSync(cache, JSON.stringify(data));
      await sleep(100);
      return data;
    } catch (error) {
      if (attempt === 4 || /HTTP 40[134]/.test(error.message)) throw error;
      await sleep(1000 * 2 ** attempt);
    }
  }
  throw new Error(`TMDB ${endpoint}: tentatives épuisées`);
}

async function pool(items, fn, concurrency = 6) {
  let cursor = 0;
  const result = new Array(items.length);
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      result[index] = await fn(items[index], index);
    }
  }));
  return result;
}

async function select(type, target, existing, today) {
  const selected = new Map();
  const add = (items, origin) => {
    for (const item of items) {
      const date = item.release_date || item.first_air_date;
      if (selected.size >= target) break;
      if (item.adult || !item.poster_path || !item.overview || !date || date > today || existing.has(`${type}:${item.id}`)) continue;
      if (!selected.has(item.id)) selected.set(item.id, { ...item, selectionOrigin: origin });
    }
  };
  // Tendances, références durables et œuvres françaises, puis popularité globale.
  for (const [endpoint, pages, params, origin] of [
    [`/trending/${type}/week`, 10, {}, 'trending-week'],
    [`/${type}/top_rated`, 15, {}, 'top-rated'],
    [`/discover/${type}`, 10, { with_original_language: 'fr', sort_by: 'popularity.desc', 'vote_count.gte': 50 }, 'popular-fr'],
    [`/discover/${type}`, 150, { sort_by: 'popularity.desc', 'vote_count.gte': type === 'movie' ? 100 : 50 }, 'popular'],
  ]) {
    for (let page = 1; page <= pages && selected.size < target; page++) {
      const data = await request(endpoint, { ...params, page, include_adult: false });
      add(data.results || [], origin);
      if (page >= data.total_pages) break;
    }
  }
  if (selected.size < target) throw new Error(`${type}: seulement ${selected.size}/${target} titres admissibles`);
  return [...selected.values()];
}

async function convert(item, type, genres) {
  const prefix = `tmdb_${type}_${item.id}`;
  const result = {
    id: prefix, tmdbId: item.id, tmdbType: type,
    titre: item.title || item.name, synopsis: item.overview,
    miniature: image(item.poster_path), backdrop: image(item.backdrop_path, 'w1280'),
    affiche: false, carrousel: false,
    genres: (item.genre_ids || []).map(id => genres.get(id)).filter(Boolean),
    type: type === 'movie' ? 'film' : 'serie', date: item.release_date || item.first_air_date,
    note: item.vote_average, vote_average: item.vote_average, vote_count: item.vote_count,
    popularity: item.popularity, selectionOrigin: item.selectionOrigin,
    videoUrl: type === 'movie' ? `https://vidzy.org/movie/${item.id}/vf` : '',
    playbackVerified: false, saisons: [], isLocal: true, source: 'local',
  };
  if (type === 'tv') {
    const details = await request(`/tv/${item.id}`);
    const seasons = (details.seasons || []).filter(s => s.season_number > 0);
    // TMDB accepte jusqu'à vingt sous-requêtes par append_to_response.
    for (let offset = 0; offset < seasons.length; offset += 20) {
      const batch = seasons.slice(offset, offset + 20);
      const expanded = await request(`/tv/${item.id}`, { append_to_response: batch.map(s => `season/${s.season_number}`).join(',') });
      for (const season of batch) {
        const data = expanded[`season/${season.season_number}`];
        if (!Array.isArray(data?.episodes)) throw new Error(`Saison absente: ${item.id}/${season.season_number}`);
        result.saisons.push({
          id: `${prefix}_s${season.season_number}`, numero: season.season_number,
          tmdbSeasonNumber: season.season_number, poster: image(data.poster_path),
          episodes: data.episodes.map(e => ({
            id: `${prefix}_s${season.season_number}_e${e.episode_number}`, tmdbId: e.id,
            numero: e.episode_number, titre: e.name || `Épisode ${e.episode_number}`,
            synopsis: e.overview || '', miniature: image(e.still_path), date: e.air_date || '',
            videoUrl: `https://vidzy.org/serie/${item.id}/${season.season_number}/${e.episode_number}/vf`,
            sources: [],
          })),
        });
      }
    }
  }
  return result;
}

async function main() {
  fs.mkdirSync(cacheDir, { recursive: true });
  const file = path.join(root, 'data.json');
  const original = fs.readFileSync(file, 'utf8');
  const catalog = JSON.parse(original);
  if (!Array.isArray(catalog.series)) throw new Error('Catalogue source invalide');
  const today = new Date().toISOString().slice(0, 10);
  const existing = new Set(catalog.series.filter(x => x.tmdbId).map(key));
  const additions = [];
  for (const [type, count] of [['movie', 1400], ['tv', 800]]) {
    const genres = new Map((await request(`/genre/${type}/list`)).genres.map(g => [g.id, g.name]));
    const candidates = await select(type, count, existing, today);
    console.log(`${type}: ${candidates.length} titres sélectionnés`);
    let completed = 0;
    const converted = await pool(candidates, async item => {
      const result = await convert(item, type, genres);
      completed++;
      if (completed % 50 === 0) console.log(`${type}: ${completed}/${count} fiches complètes`);
      return result;
    });
    additions.push(...converted);
  }
  if (new Set(additions.map(key)).size !== 2200 || additions.some(x => existing.has(key(x)))) throw new Error('Doublons détectés');
  // Aucun remplacement partiel: publication uniquement après import complet.
  if (fs.readFileSync(file, 'utf8') !== original) throw new Error('data.json a changé pendant l’import; relancer pour préserver les modifications');
  const backup = path.join(cacheDir, `data-before-${Date.now()}.json`);
  fs.writeFileSync(backup, original);
  catalog.series.push(...additions);
  const temp = file + '.tmp';
  fs.writeFileSync(temp, serializeCatalog(catalog));
  fs.renameSync(temp, file);
  const report = {
    generatedAt: new Date().toISOString(), source: 'TMDB', language: 'fr-FR',
    previousCount: catalog.series.length - additions.length, addedCount: additions.length,
    total: catalog.series.length, films: catalog.series.filter(x => x.type === 'film').length,
    series: catalog.series.filter(x => x.type !== 'film').length,
    addedEpisodes: additions.reduce((n, x) => n + x.saisons.reduce((m, s) => m + s.episodes.length, 0), 0),
    selection: Object.fromEntries([...new Set(additions.map(x => x.selectionOrigin))].map(k => [k, additions.filter(x => x.selectionOrigin === k).length])),
    playbackVerified: false,
    added: additions.map(x => ({ id: x.id, tmdbId: x.tmdbId, type: x.type, titre: x.titre, selectionOrigin: x.selectionOrigin })),
  };
  fs.writeFileSync(path.join(root, 'docs/local-catalog-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ...report, added: undefined }));
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { key, image, select, convert };
