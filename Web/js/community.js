/* Shared profile features. Each request captures its profile to avoid cross-profile races. */
(() => {
  let state = { items: [], notifications: [] }, catalog = [], context = null, generation = 0;
  let loadedScope = null, panel, bell, listArea, notices, detail, timer;
  const collectionDraws = [];
  let durationLoading = false;
  const el = (tag, text, cls) => { const node = document.createElement(tag); if (text) node.textContent = text; if (cls) node.className = cls; return node; };
  function scope() { try { const p = JSON.parse(localStorage.getItem('firstseries-active-profile')); return p?.profileId && p.profileId !== 'default' ? p : null; } catch { return null; } }
  const scopeKey = () => JSON.stringify(scope());
  function toast(message) { const node = document.getElementById('community-status'); if (!node) return; node.textContent = message; clearTimeout(timer); timer = setTimeout(() => { node.textContent = ''; }, 7000); }
  async function api(path, options = {}) {
    const response = await fetch(path, { credentials: 'same-origin', signal: AbortSignal.timeout(15000), ...options, headers: { 'Content-Type': 'application/json', ...options.headers } });
    const result = await response.json();
    if (!response.ok) throw new Error(result.erreur || 'Impossible de terminer cette action.');
    return result;
  }
  function button(text, action) {
    const b = el('button', text, 'community-button'); b.type = 'button';
    b.addEventListener('click', async () => { b.disabled = true; try { await action(); } catch (e) { toast(e.message); } finally { b.disabled = false; } }); return b;
  }
  function profileButton(text, action) {
    const b = button(text, action); b.dataset.profileAction = 'true';
    b.disabled = Boolean(scope()) && loadedScope !== scopeKey(); return b;
  }
  function row(id) { return state.items.find(r => r.content_id === String(id)) || { watched: [], saved: false, following: false }; }
  async function refresh() {
    const seq = ++generation, key = scopeKey(), p = scope();
    if (loadedScope !== key) { state = { items: [], notifications: [] }; loadedScope = null; render(); }
    if (!p) return;
    try {
      const data = await api(`/api/library?profileId=${encodeURIComponent(p.profileId)}`);
      if (seq !== generation || key !== scopeKey()) return;
      state = data; loadedScope = key; render();
    } catch (e) { if (seq === generation) toast(e.message); }
  }
  async function change(id, action, value, episodeIds) {
    const p = scope(), key = scopeKey();
    if (!p) { document.querySelector('[data-auth-open]')?.click(); throw new Error('Connecte-toi et choisis un profil pour enregistrer tes choix.'); }
    if (loadedScope !== key) throw new Error('Ton profil est en cours de chargement. Réessaie dans un instant.');
    await api(`/api/library/${encodeURIComponent(id)}?profileId=${encodeURIComponent(p.profileId)}`, { method: 'PUT', body: JSON.stringify({ action, value, episodeIds }) });
    if (key === scopeKey()) await refresh();
  }
  function saveButton(item) { const saved = row(item.id).saved; const b = profileButton(saved ? '✓ Dans ma liste' : '+ Ma liste', () => change(item.id, 'saved', !row(item.id).saved)); b.dataset.saveContent = item.id; b.setAttribute('aria-pressed', String(saved)); return b; }
  async function enrichDurations(note) {
    durationLoading = true;
    let cache = {};
    try { cache = JSON.parse(sessionStorage.getItem('firstseries-durations') || '{}'); } catch { /* storage unavailable */ }
    catalog.forEach(s => { const entry = cache[`${s.type}:${s.tmdbId}`]; if (entry && Date.now()-entry.time < 86400000) s.runtime = entry.runtime; });
    collectionDraws.forEach(draw => draw());
    // Separate types because TMDB movie and TV IDs can overlap.
    for (const type of ['film', 'serie']) {
      const pending = catalog.filter(s => (s.type === 'film' ? 'film' : 'serie') === type && !FirstDiscovery.minutes(s) && Number(s.tmdbId) > 0);
      for (let i = 0; i < pending.length; i += 10) {
        const batch = pending.slice(i, i+10);
        note.textContent = 'Chargement des durées pour affiner les sélections…';
        try {
          const data = await api(`/api/tmdb/metadata?ids=${batch.map(s => s.tmdbId).join(',')}&types=${type === 'film' ? 'movie' : 'tv'}`);
          batch.forEach(s => { const runtime = data.results?.[s.tmdbId]?.runtime; if (runtime > 0) { s.runtime = runtime; cache[`${s.type}:${s.tmdbId}`] = { runtime, time: Date.now() }; } });
          collectionDraws.forEach(draw => draw());
        } catch { break; }
      }
    }
    try { sessionStorage.setItem('firstseries-durations', JSON.stringify(cache)); } catch { /* storage unavailable */ }
    durationLoading = false;
    collectionDraws.forEach(draw => draw());
    note.textContent = 'Les sélections par durée incluent uniquement les titres dont la durée est connue.';
  }
  function card(item) {
    const node = el('article', '', 'community-card'), link = el('a'); link.href = urlSerie(item);
    const img = el('img'); img.src = /^(https?:\/\/|\/)/.test(item.miniature || '') ? item.miniature : '/assets/og.png'; img.alt = ''; img.loading = 'lazy';
    link.append(img, el('h3', item.titre)); node.append(link);
    const duration = FirstDiscovery.minutes(item);
    node.append(el('p', `${item.type === 'film' ? 'Film' : 'Série'}${duration ? ` · ${duration} min${item.type === 'film' ? '' : ' / épisode'}` : ''}`), saveButton(item)); return node;
  }
  function cards(target, items, empty) { target.replaceChildren(); target.classList.toggle('is-empty', !items.length); if (!items.length) target.append(el('p', empty, 'community-note')); else items.forEach(s => target.append(card(s))); }
  function render() {
    if (bell) {
      const count = state.notifications.length;
      bell.setAttribute('aria-label', `Nouveaux épisodes${count ? ` : ${count}` : ' : aucun'}`);
      bell.title = `Nouveaux épisodes${count ? ` (${count})` : ''}`;
      const badge = bell.querySelector('.community-nav-badge');
      badge.textContent = count > 99 ? '99+' : String(count);
      badge.hidden = !count;
    }
    if (listArea) cards(listArea, state.items.filter(r => r.saved).map(r => catalog.find(s => String(s.id) === r.content_id)).filter(Boolean), scope() ? 'Ajoute un titre depuis sa fiche ou les sélections ci-dessous.' : 'Connecte-toi pour retrouver ta liste personnelle.');
    if (notices) {
      notices.replaceChildren();
      if (!state.notifications.length) notices.append(el('p', 'Aucun nouvel épisode. Utilise « Suivre la série » sur une fiche pour recevoir les prochains ajouts.'));
      const groups = new Map();
      state.notifications.forEach(n => { if (!groups.has(n.contentId)) groups.set(n.contentId, []); groups.get(n.contentId).push(n); });
      groups.forEach((items, id) => {
        const s = catalog.find(s => String(s.id) === String(id));
        const a = el('a', `${items[0].title} — ${items.length} nouvel(aux) épisode(s)`, 'community-notification'); a.href = s ? urlSerie(s) : `/serie.html?id=${encodeURIComponent(id)}`;
        notices.append(a, button('Marquer comme lu', () => change(id, 'read')));
      });
    }
    renderDetail();
    collectionDraws.forEach(draw => draw());
    document.querySelectorAll('[data-save-content]').forEach(b => { const saved = row(b.dataset.saveContent).saved; b.textContent = saved ? '✓ Dans ma liste' : '+ Ma liste'; b.setAttribute('aria-pressed', String(saved)); });
    document.querySelectorAll('[data-profile-action]').forEach(b => { b.disabled = Boolean(scope()) && loadedScope !== scopeKey(); });
  }
  function renderDetail() {
    if (!context || !detail) return;
    const { serie, saison, episode } = context, current = row(serie.id);
    detail.replaceChildren(saveButton(serie));
    if (serie.type !== 'film') {
      const follow = profileButton(current.following ? '✓ Série suivie' : '🔔 Suivre la série', () => change(serie.id, 'following', !current.following)); follow.setAttribute('aria-pressed', String(current.following)); detail.append(follow);
      const all = (serie.saisons || []).slice().sort((a,b) => a.numero-b.numero).flatMap(s => (s.episodes || []).slice().sort((a,b) => a.numero-b.numero).map(e => ({ s, e, key: `${s.id}:${e.id}` })));
      const next = all.find(x => !current.watched.includes(x.key));
      if (next) { const a = el('a', `Prochain non vu : S${next.s.numero} · E${next.e.numero}`, 'community-button'); a.href = urlEpisode(serie, next.s, next.e); detail.append(a); }
      else if (all.length) detail.append(el('span', 'Tous les épisodes disponibles sont vus.'));
      if (episode && saison) {
        const key = `${saison.id}:${episode.id}`, seen = current.watched.includes(key);
        const b = profileButton(seen ? '✓ Épisode vu' : 'Marquer cet épisode comme vu', () => change(serie.id, 'watched', !seen, [key])); b.setAttribute('aria-pressed', String(seen)); detail.append(b);
      }
      document.querySelectorAll('[data-watched-key]').forEach(b => { const seen = current.watched.includes(b.dataset.watchedKey); b.textContent = seen ? '✓ Vu' : 'Marquer comme vu'; b.setAttribute('aria-pressed', String(seen)); });
    }
  }
  function attachContext(data) {
    context = data;
    if (!detail) { detail = el('div', '', 'community-actions'); (document.querySelector('.video-infos') || document.querySelector('.detail-content'))?.append(detail); }
    renderDetail();
  }
  function attachSeason({ serie, saison }) {
    const container = document.getElementById('episodes-list'); if (!container || !saison) return;
    const keys = (saison.episodes || []).map(e => `${saison.id}:${e.id}`);
    if (keys.length) {
      const actions = el('div', '', 'community-actions community-season-actions'); actions.append(profileButton('Marquer la saison comme vue', () => change(serie.id, 'watched', true, keys)), profileButton('Réinitialiser la saison', () => change(serie.id, 'watched', false, keys))); container.prepend(actions);
    }
    container.querySelectorAll('.episode-row').forEach((node, index) => {
      const e = saison.episodes[index], key = `${saison.id}:${e.id}`;
      const wrapper = el('div', '', 'community-episode'); node.replaceWith(wrapper); wrapper.append(node);
      const b = profileButton('Marquer comme vu', () => change(serie.id, 'watched', !row(serie.id).watched.includes(key), [key])); b.dataset.watchedKey = key; wrapper.append(b);
    }); renderDetail();
  }
  function reportDialog() {
    const dialog = el('dialog', '', 'community-dialog'), form = el('form', '', 'community-panel');
    form.innerHTML = '<h2>Signaler un problème</h2><label for="report-kind">Quel problème rencontres-tu ?</label><select id="report-kind"><option value="unavailable">Vidéo indisponible</option><option value="language">Mauvaise langue</option><option value="subtitles">Sous-titres décalés</option></select><label for="report-message">Précisions (facultatif)</label><textarea id="report-message" maxlength="1000" rows="4" placeholder="Ex. : les sous-titres ont 5 secondes de retard"></textarea>';
    const actions = el('div', '', 'community-actions'), submit = el('button', 'Envoyer le signalement', 'community-button'); submit.type = 'submit';
    const status = el('p'); status.setAttribute('role', 'status'); actions.append(submit, button('Fermer', () => dialog.close())); form.append(actions, status); dialog.append(form); document.body.append(dialog);
    form.addEventListener('submit', async e => { e.preventDefault(); if (!context) return; submit.disabled = true; try {
      await api('/api/playback-reports', { method: 'POST', body: JSON.stringify({ contentId: String(context.serie.id), episodeId: context.episode ? String(context.episode.id) : null, category: form.querySelector('select').value, message: form.querySelector('textarea').value }) });
      dialog.close(); form.reset(); toast('Signalement envoyé. Merci !');
    } catch (error) { status.textContent = error.message; } finally { submit.disabled = false; } });
    document.querySelector('.watch-toolbar')?.append(button('Signaler un problème', () => { status.textContent = ''; dialog.showModal(); }));
  }
  async function init() {
    const status = el('div', '', 'community-status'); status.id = 'community-status'; status.setAttribute('role', 'status'); document.body.append(status);
    const zone = document.querySelector('.header-right');
    const dialog = el('dialog', '', 'community-dialog'); dialog.append(el('h2', 'Nouveaux épisodes')); notices = el('div'); dialog.append(notices, button('Fermer', () => dialog.close())); document.body.append(dialog);
    bell = button('', async () => { dialog.showModal(); await refresh(); });
    bell.className = 'community-nav community-nav-bell';
    bell.setAttribute('aria-label', 'Nouveaux épisodes'); bell.title = 'Nouveaux épisodes';
    bell.setAttribute('aria-haspopup', 'dialog');
    bell.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg><span class="community-nav-badge" hidden></span>';
    zone?.prepend(bell);
    const listLink = el('a', '', 'community-nav community-nav-list'); listLink.href = '/app.html#ma-liste';
    listLink.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 3h12v18l-6-4-6 4z"/></svg><span>Ma liste</span>';
    zone?.prepend(listLink);
    let headerSearch = document.getElementById('header-search');
    if (!headerSearch && zone) {
      headerSearch = el('div', '', 'header-search-collapsible'); headerSearch.id = 'header-search'; headerSearch.inert = true;
      const existingSearch = document.querySelector('.site-header .search-box');
      if (existingSearch) headerSearch.append(existingSearch);
      else headerSearch.innerHTML = '<form action="/search" method="get" class="header-search-form"><label class="sr-only" for="header-search-query">Rechercher un titre</label><input id="header-search-query" type="search" name="q" placeholder="Rechercher un titre…" required><button type="submit">Rechercher</button></form>';
      zone.closest('.site-header').append(headerSearch);
      const setOpen = (open, focusBack = false) => {
        headerSearch.classList.toggle('is-open', open); headerSearch.inert = !open;
        const toggle = document.getElementById('header-search-toggle');
        toggle?.setAttribute('aria-expanded', String(open));
        toggle?.setAttribute('aria-label', open ? 'Fermer la recherche' : 'Ouvrir la recherche');
        if (open) headerSearch.querySelector('input')?.focus();
        else if (focusBack) toggle?.focus();
      };
      document.addEventListener('click', event => {
        if (event.target.closest('#header-search-toggle')) setOpen(!headerSearch.classList.contains('is-open'));
        else if (!event.target.closest('#header-search')) setOpen(false);
      });
      document.addEventListener('keydown', event => {
        if (event.key === 'Escape') setOpen(false, headerSearch.classList.contains('is-open'));
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setOpen(true); }
      });
    }
    document.querySelectorAll('.site-header .cinema-navigation a[href="/search"]').forEach(link => link.remove());
    if (headerSearch) {
      const searchToggle = el('button', '', 'community-nav community-nav-search');
      searchToggle.type = 'button'; searchToggle.id = 'header-search-toggle';
      searchToggle.setAttribute('aria-label', 'Ouvrir la recherche');
      searchToggle.setAttribute('aria-expanded', 'false'); searchToggle.setAttribute('aria-controls', 'header-search');
      searchToggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>';
      zone?.prepend(searchToggle);
    }
    if (document.getElementById('catalogue')) {
      panel = el('section', '', 'community-panel'); panel.id = 'ma-liste'; panel.append(el('h2', 'Ma liste')); listArea = el('div', '', 'community-grid'); panel.append(listArea); document.getElementById('catalogue').before(panel);
      const evening = el('section', '', 'community-panel'); evening.innerHTML = '<h2>Qu’est-ce qu’on regarde ce soir ?</h2><p class="community-note">Trois idées selon ton humeur. Pour une série, le temps correspond à un épisode.</p><div class="community-actions"><label>Mon humeur <select id="evening-mood"><option value="all">Surprends-moi</option><option value="fun">Envie de rire</option><option value="thrills">Frissons</option><option value="adventure">Évasion</option><option value="emotion">Émotion</option></select></label><label>Mon temps <select id="evening-time"><option value="30">30 minutes</option><option value="60">1 heure</option><option value="90" selected>1 h 30</option><option value="120">2 heures</option><option value="180">3 heures</option></select></label></div>';
      evening.classList.add('community-evening');
      const results = el('div', '', 'community-grid'); results.setAttribute('aria-live', 'polite');
      evening.querySelector('.community-actions').append(button('Trouver trois idées', () => { cards(results, FirstDiscovery.suggestions(catalog, evening.querySelector('#evening-mood').value, Number(evening.querySelector('#evening-time').value)), 'Aucun titre avec une durée connue ne correspond. Essaie une autre humeur ou plus de temps.'); })); evening.append(results); panel.after(evening);
      try { catalog = (await chargerCatalogueLeger()).series || []; } catch (e) { toast(e.message); }
      const collections = el('section', '', 'community-panel community-collections'); collections.append(el('h2', 'À chaque envie sa collection'));
      for (const [kind, title, note] of [['short','Films de moins de 90 minutes',''],['thrills','Soirée frissons',''],['weekend','Séries à finir ce week-end','Épisodes disponibles : 8 heures maximum, selon la durée connue par épisode.']]) {
        const collection = el('section', '', 'community-collection');
        const heading = el('div', '', 'community-collection-heading'); heading.append(el('h3', title)); collection.append(heading);
        if (note) collection.append(el('p', note, 'community-note'));
        const grid = el('div', '', 'community-grid'); let count = 8;
        const more = button('Voir davantage', () => { count += 8; draw(); });
        const draw = () => { const items = FirstDiscovery.collection(catalog, kind); cards(grid, items.slice(0,count), durationLoading ? 'Recherche des titres et de leurs durées…' : 'Aucun titre correspondant pour le moment.'); more.hidden = items.length <= count; };
        collectionDraws.push(draw); draw(); heading.append(more); collection.append(grid); collections.append(collection);
      } evening.after(collections);
      const note = el('p', '', 'community-note'); evening.append(note);
      enrichDurations(note).catch(e => toast(e.message));
    }
    if (document.getElementById('player-container')) reportDialog();
    if (window.firstseriesProgressReady) await window.firstseriesProgressReady;
    await refresh();
    setInterval(() => { if (!document.hidden) refresh(); }, 60000);
  }
  window.addEventListener('firstseries-profile-ready', refresh);
  window.addEventListener('firstseries-auth-changed', refresh);
  window.addEventListener('storage', e => { if (e.key === 'firstseries-active-profile') refresh(); });
  window.addEventListener('firstseries-content-ready', e => attachContext(e.detail));
  window.addEventListener('firstseries-season-ready', e => attachSeason(e.detail));
  window.firstseriesMarkEnded = async data => {
    if (scope() && loadedScope === scopeKey()) await change(data.serie.id, 'watched', true, [`${data.saison.id}:${data.episode.id}`]).catch(error => toast(error.message));
  };
  document.addEventListener('DOMContentLoaded', () => init().catch(e => toast(e.message)));
})();
