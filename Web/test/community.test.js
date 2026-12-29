const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { registerCommunity, episodes } = require('../services/community');
const { suggestions, collection, minutes } = require('../js/discovery');

const serie = { id:'series-1', titre:'Test', type:'serie', saisons:[{id:'s1',numero:1,episodes:[{id:'e1',numero:1},{id:'e2',numero:2}]}] };
async function fixture(t, rows = [], indexed = false) {
  const app = express(); app.use(express.json()); const calls=[];
  const db = { query: async (sql,args=[]) => {
    calls.push({sql,args});
    if (sql.startsWith('SELECT id FROM user_profiles')) return {rowCount: args[0] === 1 && args[1] === 7 ? 1 : 0, rows:[]};
    if (sql.startsWith('SELECT * FROM profile_library')) return {rows};
    return {rowCount:1,rows:[{id:1}]};
  }};
  const auth = (req,res,next) => { if (!req.headers.authorization) return res.status(401).json({erreur:'Authentification requise'}); req.user={userId:7}; next(); };
  registerCommunity(app,{db:()=>db,users:async()=>{},profiles:async()=>{},auth,admin:auth,catalog:async()=>({series:[indexed ? {...serie,saisons:undefined,catalogDetailKey:"catalog_detail:series-1"} : serie]}),hydrate:async item=>item.catalogDetailKey ? serie : item});
  const server=app.listen(0); await new Promise(r=>server.once('listening',r)); t.after(()=>server.close());
  return { calls, request:(path,method='GET',body,authorized=true)=>fetch(`http://127.0.0.1:${server.address().port}${path}`,{method,headers:{'Content-Type':'application/json',...(authorized?{Authorization:'test'}:{})},body:body?JSON.stringify(body):undefined}) };
}
test('durées inconnues exclues, limites exactes et trois suggestions distinctes',()=>{
  const items=[{id:1,type:'film',runtime:89,genres:['Comédie']},{id:2,type:'film',runtime:90,genres:['Horreur']},{id:3,type:'serie',runtime:40,nombreEpisodes:12,genres:['Drame']},{id:4,type:'serie',runtime:40,nombreEpisodes:13},{id:5,type:'film'}];
  assert.equal(minutes(items[4]),null);
  assert.deepEqual(collection(items,'short').map(s=>s.id),[1]);
  assert.deepEqual(collection(items,'weekend').map(s=>s.id),[3]);
  assert.deepEqual(suggestions(items,'fun',90).map(s=>s.id),[1]);
  assert.equal(suggestions(items,'all',100).length,3);
  assert.equal(suggestions(items,'all',20).length,0);
});
test('clés épisodes stables et alertes uniquement pour les épisodes ajoutés après suivi',async t=>{
  assert.deepEqual(episodes(serie).map(e=>e.key),['s1:e1','s1:e2']);
  const f=await fixture(t,[{content_id:'series-1',following:true,known:['s1:e1'],watched:[]}]);
  const result=await (await f.request('/api/library?profileId=1')).json();
  assert.deepEqual(result.notifications.map(n=>n.key),['s1:e2']);
});
test('isolation des profils et authentification avant les écritures',async t=>{
  const f=await fixture(t);
  assert.equal((await f.request('/api/library?profileId=2')).status,404);
  assert.equal((await f.request('/api/library?profileId=1','GET',null,false)).status,401);
  const r=await f.request('/api/library/series-1?profileId=2','PUT',{action:'saved',value:true});
  assert.equal(r.status,404); assert.ok(!f.calls.some(c=>c.sql.startsWith('INSERT INTO profile_library')));
});
test('validation des épisodes, marquage et retrait atomique sans écraser les autres épisodes',async t=>{
  const f=await fixture(t);
  assert.equal((await f.request('/api/library/series-1?profileId=1','PUT',{action:'watched',value:true,episodeIds:['foreign']})).status,400);
  assert.equal((await f.request('/api/library/series-1?profileId=1','PUT',{action:'watched',value:false,episodeIds:['s1:e1']})).status,200);
  const update=f.calls.find(c=>c.sql.startsWith('UPDATE profile_library SET watched'));
  assert.deepEqual(update.args,[1,'series-1','["s1:e1"]',false]);
  assert.match(update.sql,/jsonb_agg\(DISTINCT k\)/);
});
test('suivre initialise les épisodes connus sans réinitialiser un suivi déjà actif',async t=>{
  const f=await fixture(t);
  assert.equal((await f.request('/api/library/series-1?profileId=1','PUT',{action:'following',value:true})).status,200);
  const update=f.calls.find(c=>c.sql.startsWith('UPDATE profile_library SET following'));
  assert.match(update.sql,/WHEN following=false AND \$3=true/);
  assert.deepEqual(JSON.parse(update.args[3]),['s1:e1','s1:e2']);
});
test('signalements valident catégorie et épisode avant enregistrement',async t=>{
  const f=await fixture(t);
  assert.equal((await f.request('/api/playback-reports','POST',{contentId:'series-1',category:'bad'})).status,400);
  assert.equal((await f.request('/api/playback-reports','POST',{contentId:'series-1',category:'subtitles',episodeId:'foreign'})).status,404);
  assert.equal((await f.request('/api/playback-reports','POST',{contentId:'series-1',category:'subtitles',episodeId:'e1',message:'Décalage 5 secondes'})).status,201);
});


test('les séries stockées séparément permettent alertes, épisodes vus et signalements', async t => {
  const f = await fixture(t, [{content_id:'series-1',following:true,known:['s1:e1'],watched:[]}], true);
  const result = await (await f.request('/api/library?profileId=1')).json();
  assert.deepEqual(result.notifications.map(n=>n.key), ['s1:e2']);
  assert.equal((await f.request('/api/library/series-1?profileId=1','PUT',{action:'watched',value:true,episodeIds:['s1:e1']})).status,200);
  assert.equal((await f.request('/api/playback-reports','POST',{contentId:'series-1',category:'subtitles',episodeId:'e1'})).status,201);
});
