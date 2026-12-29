const axios = require("axios");

// Protocole identifié dans MovixOpenSource, routes/purstream.js.
// Implémentation FirstSeries : cache mémoire, requêtes bornées, aucun appel Movix.
function createPurstreamClient({ env = process.env } = {}) {
  let base = "https://api.purstream.id/api/v1";
  let checkedAt = 0;
  let discovery;
  const mappings = new Map();
  const pending = new Map();
  const headers = { Accept: "application/json" };

  async function apiBase() {
    if (env.PURSTREAM_API_URL) return env.PURSTREAM_API_URL.replace(/\/+$/, "");
    if (Date.now() - checkedAt < 300000) return base;
    if (!discovery) discovery = (async () => {
      try {
        const { data } = await axios.get("https://purstream.wiki/api/status", { headers, timeout: 5000 });
        const host = String(data?.domain || "").replace(/^https?:\/\//i, "").replace(/\/+$/, "");
        if (!/^(?:api\.)?purstream\.[a-z]{2,}$/i.test(host)) throw new Error("Domaine PurStream invalide");
        base = `https://${host.startsWith("api.") ? host : `api.${host}`}/api/v1`;
      } catch {
        // Conserver la dernière adresse connue si le service de statut tombe.
      } finally { checkedAt = Date.now(); }
      return base;
    })().finally(() => { discovery = null; });
    return discovery;
  }

  async function request(path) {
    const { data } = await axios.get(`${await apiBase()}${path}`, { headers, timeout: 10000 });
    if (data?.type !== "success" || !data.data?.items) throw new Error("Réponse PurStream invalide");
    return data.data.items;
  }

  async function tmdb(path, params = {}) {
    const token = String(env.TMDB_API_TOKEN || env.TMDB_READ_ACCESS_TOKEN || env.TMDB_API_KEY || "").trim();
    if (!token) throw new Error("TMDB non configuré");
    const options = { headers: { ...headers }, params, timeout: 10000 };
    if (/^[a-f0-9]{32}$/i.test(token)) options.params = { ...params, api_key: token };
    else options.headers.Authorization = `Bearer ${token}`;
    return (await axios.get(`https://api.themoviedb.org/3${path}`, options)).data;
  }

  function poster(value) {
    return typeof value === "string" ? value.split(/[?#]/)[0].split("/").pop() : "";
  }

  async function resolveId(tmdbId, type) {
    const key = `${type}:${tmdbId}`;
    const cached = mappings.get(key);
    if (cached?.expires > Date.now()) return cached.id;
    const details = await tmdb(`/${type}/${tmdbId}`, { language: "fr-FR" });
    const images = await tmdb(`/${type}/${tmdbId}/images`);
    const posters = new Set([details.poster_path, details.backdrop_path,
      ...(images.posters || []).map(x => x.file_path), ...(images.backdrops || []).map(x => x.file_path)]
      .map(poster).filter(Boolean));
    const titles = [...new Set([details.title || details.name, details.original_title || details.original_name].filter(Boolean))];
    let failure;
    for (const title of titles) {
      let items;
      try {
        items = (await request(`/search-bar/search/${encodeURIComponent(title)}`)).movies?.items;
        if (!Array.isArray(items)) throw new Error("Résultats PurStream invalides");
      } catch (error) { failure = error; continue; }
      const match = items.find(item => item.type === type && Number.isSafeInteger(item.id) && item.id > 0 &&
        [item.large_poster_path, item.small_poster_path, item.wallpaper_poster_path].some(p => posters.has(poster(p))));
      if (match) {
        if (mappings.size >= 1000) mappings.delete(mappings.keys().next().value);
        mappings.set(key, { id: match.id, expires: Date.now() + 3600000 });
        return match.id;
      }
    }
    if (failure) throw failure;
    return null;
  }

  async function findSources({ tmdbId, season, episode }) {
    if (!Number.isSafeInteger(tmdbId) || tmdbId <= 0) throw new Error("Identifiant TMDB requis");
    const isTv = Number.isInteger(season) && Number.isInteger(episode);
    const key = `${isTv ? "tv" : "movie"}:${tmdbId}:${season}:${episode}`;
    if (pending.has(key)) return pending.get(key);
    const work = (async () => {
      const id = await resolveId(tmdbId, isTv ? "tv" : "movie");
      if (!id) return [];
      const suffix = isTv ? `/episode?season=${season}&episode=${episode}` : "";
      const result = await request(`/stream/${id}${suffix}`);
      if (!Array.isArray(result.sources)) throw new Error("Sources PurStream invalides");
      return result.sources.filter(source => typeof source.stream_url === "string" &&
        /^https?:\/\/.+\.m3u8(?:[?#]|$)/i.test(source.stream_url)).map(source => ({
        url: source.stream_url, name: String(source.source_name || "PurStream"),
      }));
    })();
    pending.set(key, work);
    try { return await work; } finally { pending.delete(key); }
  }
  return { findSources };
}

module.exports = { createPurstreamClient };
