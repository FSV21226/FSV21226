(function () {
  const PROXY_API = (window.PROXIES_EMBED_API && window.PROXIES_EMBED_API) || 'http://localhost:25569';
  let lastPremiumHlsDiagnostic = null;

  async function tryExtension(type, url) {
    try {
      if (window.movixExtractM3u8 && typeof window.movixExtractM3u8 === 'function') {
        const res = await window.movixExtractM3u8(type, url);
        return res && (res.m3u8Url || res.videoLink) ? res.m3u8Url || res.videoLink : null;
      }
    } catch (e) {
      console.warn('movixExtractM3u8 failed', e);
    }
    return null;
  }

  async function callProxyGeneric(targetUrl) {
    try {
      const url = `${PROXY_API}/api/extract-generic?url=${encodeURIComponent(targetUrl)}`;
      const resp = await fetch(url, { method: 'GET' });
      if (!resp.ok) return null;
      const j = await resp.json();
      if (j && j.success && j.m3u8Url) return j.m3u8Url;
      return null;
    } catch (e) {
      console.warn('proxy extract failed', e);
      return null;
    }
  }

  async function extractFromPageUrl(pageUrl) {
    if (!pageUrl) return null;
    const ext = await tryExtension(null, pageUrl);
    if (ext) return ext;
    const proxy = await callProxyGeneric(pageUrl);
    if (proxy) return proxy;
    return null;
  }

  async function searchAndExtract(query) {
    if (!query) return null;
    try {
      const resp = await fetch('/api/get-video-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query }),
      });
      if (!resp.ok) return null;
      const j = await resp.json();
      if (j && j.success && j.videoLink) return j.videoLink;
      return null;
    } catch (e) {
      console.warn('searchAndExtract failed', e);
      return null;
    }
  }

  function detectExtractorType(url) {
    const value = String(url || '').toLowerCase();
    if (value.includes('vidzy')) return 'vidzy';
    if (value.includes('vidmoly') || value.includes('ansembed')) return 'vidmoly';
    if (value.includes('fsvid')) return 'fsvid';
    if (value.includes('uqload')) return 'uqload';
    if (value.includes('voe')) return 'voe';
    if (value.includes('dood')) return 'doodstream';
    return null;
  }

  async function findPremiumHlsSources({ title, tmdbId, season, episode, candidates = [] }) {
    if (!title) return [];
    try {
      const params = new URLSearchParams({ title });
      if (Number.isFinite(Number(tmdbId))) params.set('tmdbId', String(tmdbId));
      if (Number.isFinite(Number(season))) params.set('season', String(season));
      if (Number.isFinite(Number(episode))) params.set('episode', String(episode));
      const response = await fetch(`/api/hls-sources?${params.toString()}`, {
        credentials: 'same-origin',
      });
      const payload = await response.json();
      lastPremiumHlsDiagnostic = payload?.diagnostic || (response.status === 429 ? 'rate_limited' : null);
      if (!response.ok) return [];
      const directSources = Array.isArray(payload.sources) ? payload.sources.filter((source) => (
        source && source.type === 'hls' && typeof source.url === 'string'
      )) : [];
      const embedded = Array.isArray(payload.candidates) ? payload.candidates : [];
      // Ne pas retarder un HLS disponible en attendant les extensions locales.
      if (directSources.length) return directSources.slice(0, 3);
      const urlsToResolve = [...candidates, ...embedded.map((source) => source.url)]
        .filter((url, index, all) => typeof url === 'string' && all.indexOf(url) === index);
      const locallyResolved = await Promise.all(urlsToResolve.map(async (url, index) => {
        const resolvedUrl = await tryExtension(detectExtractorType(url), url);
        return resolvedUrl ? {
          id: `local-${index}`,
          label: `Nexus HLS ${index + 1}`,
          url: resolvedUrl,
          type: 'hls',
        } : null;
      }));
      const allSources = [...directSources, ...locallyResolved.filter(Boolean)];
      return allSources.filter((source, index) => (
        allSources.findIndex((candidate) => candidate.url === source.url) === index
      )).slice(0, 3);
    } catch (error) {
      lastPremiumHlsDiagnostic = 'network_error';
      console.warn('Premium HLS discovery failed', error);
      return [];
    }
  }

  window.extractFromPageUrl = extractFromPageUrl;
  window.searchAndExtract = searchAndExtract;
  window.findPremiumHlsSources = findPremiumHlsSources;
  window.getPremiumHlsDiagnostic = () => lastPremiumHlsDiagnostic;
})();
