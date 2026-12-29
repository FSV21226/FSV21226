const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const path = require('node:path');
const puppeteer = require('puppeteer');

test('Web : liste, profils, suggestions, suivi des saisons et signalement', async t => {
  const app=express(); app.use(express.json());
  const serie={id:'show',slug:'serie-test',titre:'Série test',type:'serie',runtime:25,nombreEpisodes:2,nombreSaisons:1,genres:['Comédie'],date:'2020',saisons:[{id:'s1',numero:1,episodes:[{id:'e1',numero:1,titre:'Premier',videoUrl:''},{id:'e2',numero:2,titre:'Deuxième',videoUrl:''}]}]};
  const films=[1,2,3].map(id=>({id:`film${id}`,titre:`Film ${id}`,type:'film',runtime:80,genres:['Comédie','Horreur'],date:'2020',videoUrl:'',saisons:[]}));
  const contents=[serie,...films], state=new Map(), reports=[];
  app.get('/api/auth/me',(req,res)=>res.json({user:{id:7,email:'test@example.test'}}));
  app.get('/api/account/settings',(req,res)=>res.json({selected_profile_id:1}));
  app.get('/api/account/profiles',(req,res)=>res.json([{id:1,name:'Premier'},{id:2,name:'Second'}]));
  app.get('/api/progress',(req,res)=>res.json({lectures:[]}));
  app.get('/api/library',(req,res)=>res.json({items:state.get(req.query.profileId)||[],notifications:[]}));
  app.put('/api/library/:id',(req,res)=>{
    const items=state.get(req.query.profileId)||[]; let row=items.find(r=>r.content_id===req.params.id);
    if(!row){row={content_id:req.params.id,saved:false,following:false,watched:[]};items.push(row);}
    if(req.body.action==='watched') row.watched=req.body.value?[...new Set([...row.watched,...req.body.episodeIds])]:row.watched.filter(k=>!req.body.episodeIds.includes(k));
    else row[req.body.action]=req.body.value;
    state.set(req.query.profileId,items);res.json({success:true});
  });
  app.post('/api/playback-reports',(req,res)=>{reports.push(req.body);res.status(201).json({success:true});});
  app.get(['/api/catalog','/api/data'],(req,res)=>res.json({series:contents}));
  app.get('/api/series/:id',(req,res)=>res.json(serie));
  app.get('/api/tmdb/metadata',(req,res)=>res.json({results:{}}));
  app.get('/api/*',(req,res)=>res.json({results:[],series:[],sources:[]}));
  for(const dir of ['js','css','assets'])app.use(`/${dir}`,express.static(path.join(__dirname,'..',dir)));
  app.get('/:page',(req,res)=>['app.html','serie.html','video.html'].includes(req.params.page)?res.sendFile(path.join(__dirname,'..',req.params.page)):res.sendStatus(404));
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>server.close());
  const browser=await puppeteer.launch({headless:true});t.after(()=>browser.close());
  const page=await browser.newPage(); const errors=[]; page.on('pageerror',e=>errors.push(e.message));
  await page.setRequestInterception(true);page.on('request',r=>r.url().startsWith('http://127.0.0.1:')?r.continue():r.abort());
  await page.setViewport({width:1280,height:900});
  const base=`http://127.0.0.1:${server.address().port}`;
  await page.goto(`${base}/app.html`);
  await page.waitForSelector('.community-card');
  assert.equal(await page.$eval('#header-search', panel => panel.inert), true);
  await page.click('#header-search-toggle');
  assert.equal(await page.$eval('#site-search-input', input => document.activeElement === input), true);
  assert.equal(await page.$eval('#header-search-toggle', button => button.getAttribute('aria-expanded')), 'true');
  await page.keyboard.press('Escape');
  assert.equal(await page.$eval('#header-search', panel => panel.inert), true);
  await page.keyboard.down('Control'); await page.keyboard.press('k'); await page.keyboard.up('Control');
  assert.equal(await page.$eval('#site-search-input', input => document.activeElement === input), true);
  await page.click('#header-search-toggle');
  assert.equal(await page.$eval('#header-search', panel => panel.inert), true);
  await page.waitForFunction(()=>document.querySelector('[data-user-name]')?.textContent==='Premier');
  await page.waitForSelector('[data-save-content="film1"]:not(:disabled)');
  await page.click('[data-save-content="film1"]');
  await page.waitForFunction(()=>document.querySelector('#ma-liste [data-save-content="film1"]')?.getAttribute('aria-pressed')==='true');
  await page.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Trouver trois idées').click());
  await page.waitForFunction(()=>[...document.querySelectorAll('.community-panel')].find(p=>p.textContent.includes('Qu’est-ce')).querySelectorAll('.community-card').length===3);
  await page.setViewport({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true);
  await page.setViewport({width:1280,height:900});
  if (process.env.COMMUNITY_SCREENSHOT) {
    await page.evaluate(()=>document.getElementById('ma-liste').scrollIntoView());
    await page.screenshot({path:process.env.COMMUNITY_SCREENSHOT});
  }
  await page.evaluate(()=>{localStorage.setItem('firstseries-active-profile',JSON.stringify({userId:7,profileId:2}));window.dispatchEvent(new Event('firstseries-profile-ready'));});
  await page.waitForFunction(()=>!document.querySelector('#ma-liste .community-card'));
  assert.equal(state.get('1').find(r=>r.content_id==='film1').saved,true);
  await page.goto(`${base}/serie.html?id=show`);
  await page.waitForSelector('[data-watched-key="s1:e1"]:not(:disabled)');
  // A long season must expand its parent instead of being clipped at viewport height.
  await page.evaluate(() => {
    const list = document.getElementById('episodes-list');
    document.querySelector('.serie-inline-details').hidden = false;
    for (let i = 0; i < 18; i++) {
      const card = list.querySelector('.community-episode').cloneNode(true);
      card.dataset.layoutFixture = 'true';
      list.append(card);
    }
  });
  for (const width of [1797, 1280, 390]) {
    await page.setViewport({width,height:900});
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('.community-episode')].every(card => {
      const button = card.querySelector('[data-watched-key]').getBoundingClientRect();
      const bounds = card.getBoundingClientRect();
      const episode = card.querySelector('.episode-row').getBoundingClientRect();
      return button.height >= 44 && button.top >= episode.bottom - 1 && button.bottom <= bounds.bottom + 1 && button.right <= bounds.right + 1;
    })), true, `Episode actions must be fully visible at ${width}px`);
    assert.equal(await page.evaluate(() => {
      const section = document.getElementById('episodes-section');
      const last = section.querySelector('.community-episode:last-child');
      const bottom = last.getBoundingClientRect().bottom;
      const next = document.querySelector('.serie-inline-details');
      return bottom <= section.getBoundingClientRect().bottom && (!next || bottom <= next.getBoundingClientRect().top);
    }), true, `All episodes must fit before the next section at ${width}px`);
    await page.$eval('.community-episode:last-child [data-watched-key]', button => button.scrollIntoView({block:'center', behavior:'instant'}));
    assert.equal(await page.$eval('.community-episode:last-child [data-watched-key]', button => {
      const rect = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
    }), true, 'The last episode action must be reachable and unobscured');
  }
  await page.evaluate(() => document.querySelectorAll('[data-layout-fixture]').forEach(card => card.remove()));
  await page.setViewport({width:1280,height:900});
  await page.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Marquer la saison comme vue').click());
  await page.waitForFunction(()=>document.querySelector('[data-watched-key="s1:e2"]').getAttribute('aria-pressed')==='true');
  await page.click('[data-watched-key="s1:e1"]');
  await page.waitForFunction(()=>document.querySelector('[data-watched-key="s1:e1"]').getAttribute('aria-pressed')==='false');
  assert.deepEqual(state.get('1').find(r=>r.content_id==='show').watched,['s1:e2']);
  await page.setViewport({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true);
  await page.goto(`${base}/video.html?serie=show&saison=s1&episode=e1`);
  await page.waitForSelector('.video-infos [data-save-content]');
  await page.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Signaler un problème').click());
  await page.select('#report-kind','subtitles');await page.type('#report-message','Retard de 5 secondes');
  await page.click('dialog[open] button[type=submit]');
  await page.waitForFunction(()=>document.getElementById('community-status').textContent.includes('Signalement envoyé'));
  assert.equal(reports[0].episodeId,'e1');assert.equal(reports[0].category,'subtitles');
  assert.deepEqual(errors,[]);
});
