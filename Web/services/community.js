// Profile-owned lists, episode tracking and catalogue notifications.
function episodes(series) {
  return (series.saisons || []).flatMap(s => (s.episodes || []).map(e => ({
    key: `${s.id}:${e.id}`, seasonId: String(s.id), episodeId: String(e.id),
    season: s.numero, episode: e.numero, title: e.titre,
  }))).sort((a, b) => a.season - b.season || a.episode - b.episode);
}

function registerCommunity(app, deps) {
  const { db, users, profiles, auth, admin, catalog, hydrate = item => item } = deps;
  let schema;
  async function ready() {
    if (!schema) schema = (async () => {
      await users(); await profiles();
      await db().query(`CREATE TABLE IF NOT EXISTS profile_library (
        profile_id INTEGER NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
        content_id TEXT NOT NULL, saved BOOLEAN NOT NULL DEFAULT false,
        following BOOLEAN NOT NULL DEFAULT false, known JSONB NOT NULL DEFAULT '[]',
        watched JSONB NOT NULL DEFAULT '[]', PRIMARY KEY(profile_id,content_id));
        CREATE TABLE IF NOT EXISTS playback_reports (
        id BIGSERIAL PRIMARY KEY, user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
        content_id TEXT NOT NULL, episode_id TEXT, category TEXT NOT NULL,
        message TEXT NOT NULL, resolved BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
        ALTER TABLE profile_library ENABLE ROW LEVEL SECURITY;
        ALTER TABLE playback_reports ENABLE ROW LEVEL SECURITY;
        DO $$ BEGIN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            REVOKE ALL ON TABLE profile_library, playback_reports FROM anon;
          END IF;
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
            REVOKE ALL ON TABLE profile_library, playback_reports FROM authenticated;
          END IF;
        END $$;`);
    })().catch(e => { schema = null; throw e; });
    return schema;
  }
  const route = fn => async (req, res) => {
    try { await ready(); res.set('Cache-Control', 'no-store'); await fn(req, res); }
    catch (e) { console.error('Community:', e.message); res.status(e.status || 500).json({ erreur: e.status ? e.message : 'Service indisponible. Réessaie dans un instant.' }); }
  };
  function invalid(message, status = 400) { const e = new Error(message); e.status = status; throw e; }
  async function profile(req) {
    const id = Number(req.query.profileId);
    if (!Number.isSafeInteger(id) || id < 1) invalid('Choisis un profil.');
    const r = await db().query('SELECT id FROM user_profiles WHERE id=$1 AND user_id=$2', [id, req.user.userId]);
    if (!r.rowCount) invalid('Profil introuvable.', 404);
    return id;
  }
  app.get('/api/library', auth, route(async (req, res) => {
    const id = await profile(req);
    const r = await db().query('SELECT * FROM profile_library WHERE profile_id=$1', [id]);
    const contents = (await catalog()).series || [];
    const notifications = [];
    for (const row of r.rows.filter(row => row.following)) {
      const item = contents.find(s => String(s.id) === row.content_id);
      if (item) notifications.push(...episodes(await hydrate(item)).filter(e => !row.known.includes(e.key)).map(e => ({ ...e, contentId: item.id, title: item.titre })));
    }
    res.json({ items: r.rows, notifications });
  }));
  app.put('/api/library/:id', auth, route(async (req, res) => {
    const id = await profile(req);
    const item = ((await catalog()).series || []).find(s => String(s.id) === req.params.id);
    if (!item) invalid('Contenu introuvable.', 404);
    const all = episodes(await hydrate(item));
    const { action, value, episodeIds } = req.body || {};
    if (!['saved', 'following', 'watched', 'read'].includes(action)) invalid('Action invalide.');
    if (action !== 'read' && typeof value !== 'boolean') invalid('Valeur invalide.');
    if (action === 'watched' && (!Array.isArray(episodeIds) || !episodeIds.length || episodeIds.length > 1000 || episodeIds.some(key => !all.some(e => e.key === key)))) invalid('Épisodes invalides.');
    await db().query('INSERT INTO profile_library(profile_id,content_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [id, item.id]);
    if (action === 'saved') await db().query('UPDATE profile_library SET saved=$3 WHERE profile_id=$1 AND content_id=$2', [id, item.id, value]);
    if (action === 'following') await db().query('UPDATE profile_library SET following=$3, known=CASE WHEN following=false AND $3=true THEN $4::jsonb ELSE known END WHERE profile_id=$1 AND content_id=$2', [id, item.id, value, JSON.stringify(all.map(e => e.key))]);
    if (action === 'read') await db().query('UPDATE profile_library SET known=$3::jsonb WHERE profile_id=$1 AND content_id=$2', [id, item.id, JSON.stringify(all.map(e => e.key))]);
    if (action === 'watched') await db().query(`UPDATE profile_library SET watched=(SELECT COALESCE(jsonb_agg(DISTINCT k), '[]'::jsonb) FROM (SELECT jsonb_array_elements_text(watched) k UNION SELECT jsonb_array_elements_text($3::jsonb) WHERE $4) keys WHERE $4 OR NOT (k IN (SELECT jsonb_array_elements_text($3::jsonb)))) WHERE profile_id=$1 AND content_id=$2`, [id, item.id, JSON.stringify(episodeIds), value]);
    res.json({ success: true });
  }));
  app.post('/api/playback-reports', auth, route(async (req, res) => {
    const { contentId, episodeId, category } = req.body || {};
    const message = String(req.body?.message || '').trim();
    if (!['unavailable', 'language', 'subtitles'].includes(category) || message.length > 1000) invalid('Signalement invalide.');
    const item = ((await catalog()).series || []).find(s => String(s.id) === contentId);
    if (!item || (episodeId && !episodes(await hydrate(item)).some(e => e.episodeId === episodeId))) invalid('Contenu introuvable.', 404);
    const r = await db().query(`INSERT INTO playback_reports(user_id,content_id,episode_id,category,message)
      SELECT $1,$2,$3,$4,$5 WHERE NOT EXISTS (SELECT 1 FROM playback_reports WHERE user_id=$1 AND created_at > NOW() - INTERVAL '1 minute') RETURNING id`, [req.user.userId, contentId, episodeId || null, category, message]);
    if (!r.rowCount) invalid('Attends une minute avant un autre signalement.', 429);
    res.status(201).json({ success: true });
  }));
  app.get('/api/admin/playback-reports', admin, route(async (req, res) => {
    const r = await db().query('SELECT * FROM playback_reports ORDER BY resolved, created_at DESC LIMIT 200');
    res.json({ reports: r.rows });
  }));
  app.put('/api/admin/playback-reports/:id', admin, route(async (req, res) => {
    if (!/^\d+$/.test(req.params.id) || typeof req.body?.resolved !== 'boolean') invalid('Signalement invalide.');
    const r = await db().query('UPDATE playback_reports SET resolved=$2 WHERE id=$1 RETURNING id', [req.params.id, req.body.resolved]);
    if (!r.rowCount) invalid('Signalement introuvable.', 404);
    res.json({ success: true });
  }));
}
module.exports = { registerCommunity, episodes };
