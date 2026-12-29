(function (root) {
  function minutes(item) {
    const raw = item.runtime || item.duree || item.episode_run_time?.[0] || item.imdbData?.Runtime;
    const value = typeof raw === 'number' ? raw : /^\d+(\s*min)?$/.test(String(raw || '').trim()) ? parseInt(raw, 10) : 0;
    return value > 0 && Number.isFinite(value) ? value : null;
  }
  const moods = { fun: ['comédie', 'animation'], thrills: ['thriller', 'horreur', 'mystère'], adventure: ['action', 'aventure', 'science-fiction', 'fantastique'], emotion: ['drame', 'romance'] };
  function matches(item, mood) { return !moods[mood] || (item.genres || []).some(g => moods[mood].includes(g.toLowerCase())); }
  function suggestions(items, mood, budget, random = Math.random) {
    return items.filter(s => matches(s, mood) && minutes(s) && minutes(s) <= budget)
      .map(item => ({ item, score: random() })).sort((a, b) => a.score - b.score).slice(0, 3).map(x => x.item);
  }
  function collection(items, kind) {
    return items.filter(s => kind === 'short' ? s.type === 'film' && minutes(s) && minutes(s) < 90
      : kind === 'thrills' ? matches(s, 'thrills')
      : s.type !== 'film' && s.nombreEpisodes > 0 && minutes(s) && s.nombreEpisodes * minutes(s) <= 480);
  }
  const api = { minutes, matches, suggestions, collection };
  if (typeof module !== 'undefined') module.exports = api;
  else root.FirstDiscovery = api;
})(typeof window !== 'undefined' ? window : globalThis);
