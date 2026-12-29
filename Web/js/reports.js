(() => {
  const status = document.getElementById('reports-status'), list = document.getElementById('reports-list');
  let token = sessionStorage.getItem('fistunia-admin-token') || '';
  async function request(path, options = {}) {
    const r = await fetch(path, { ...options, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } });
    const data = await r.json(); if (!r.ok) throw new Error(data.erreur || 'Accès refusé.'); return data;
  }
  async function load() {
    list.replaceChildren();
    try {
      const { reports } = await request('/api/admin/playback-reports');
      const data = await (await fetch('/api/catalog')).json();
      document.getElementById('reports-login').hidden = true;
      status.textContent = `${reports.length} signalement(s), les 200 plus récents au maximum.`;
      for (const report of reports) {
        const item = data.series.find(s => String(s.id) === report.content_id);
        const article = document.createElement('article'); article.className = 'community-panel';
        const title = document.createElement('h2'); title.textContent = item?.titre || report.content_id;
        const text = document.createElement('p'); text.textContent = `${new Date(report.created_at).toLocaleString('fr-FR')} · ${{ unavailable:'Vidéo indisponible', language:'Mauvaise langue', subtitles:'Sous-titres décalés' }[report.category]}${report.episode_id ? ` · Épisode ${report.episode_id}` : ''}`;
        const message = document.createElement('p'); message.textContent = report.message;
        const b = document.createElement('button'); b.className = 'community-button'; b.textContent = report.resolved ? 'Résolu — rouvrir' : 'Marquer comme résolu';
        b.onclick = async () => { b.disabled = true; try { await request(`/api/admin/playback-reports/${report.id}`, { method:'PUT', body:JSON.stringify({ resolved: !report.resolved }) }); await load(); } catch(e) { status.textContent=e.message; } finally { b.disabled=false; } };
        article.append(title,text,message,b); list.append(article);
      }
    } catch(e) { status.textContent=e.message; document.getElementById('reports-login').hidden=false; }
  }
  document.getElementById('reports-login').onsubmit = async e => { e.preventDefault(); try { const data=await request('/api/admin/login',{method:'POST',body:JSON.stringify({motDePasse:document.getElementById('reports-password').value})}); token=data.token; sessionStorage.setItem('fistunia-admin-token',token); e.target.reset(); await load(); } catch(e) { status.textContent=e.message; } };
  document.getElementById('reports-refresh').onclick=load;
  document.getElementById('reports-logout').onclick=() => { token='';sessionStorage.removeItem('fistunia-admin-token');list.replaceChildren();document.getElementById('reports-login').hidden=false;status.textContent='Déconnecté.'; };
  if(token) load();
})();
