const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const path = require('node:path');
const puppeteer = require('puppeteer');

test('Frembed : film, épisode exact, préférence persistante et concurrence HLS', async t => {
  const app = express();
  let frenchAvailable = true;
  app.get('/api/frembed-source', (req, res) => setTimeout(() => res.json({ success: true,
    source: frenchAvailable ? { language: 'fr', quality: 'HD' } : null }), 100));
  const movie = { id: 'movie', titre: 'Film test', type: 'film', tmdbId: 550, saisons: [] };
  const show = { id: 'show', titre: 'Série test', type: 'serie', tmdbId: 1396,
    saisons: [{ id: 's2', numero: 2, episodes: [{ id: 'e3', numero: 3, titre: 'Test' }] }] };
  app.get('/api/series/:id', (req, res) => res.json(req.params.id === 'movie' ? movie : show));
  app.get('/api/hls-sources', (req, res) => setTimeout(() => res.json({ sources: [
    { type: 'hls', url: 'https://cdn.example/test.m3u8', label: 'Test HLS' },
  ] }), 300));
  app.get('/api/*', (req, res) => res.json({ series: [], results: [], lectures: [] }));
  app.use(express.static(path.join(__dirname, '..')));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());
  const browser = await puppeteer.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setRequestInterception(true);
  page.on('request', request => {
    if (request.url().startsWith('http://127.0.0.1:')) return request.continue();
    if (request.resourceType() !== 'document') return request.abort();
    return request.respond({ status: 200, contentType: 'text/html', body: '<p>Lecteur de test</p>' });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  await page.goto(`${base}/video.html?serie=movie&type=film`);
  await page.waitForSelector('[data-player="frembed"]:not(:disabled)');
  await page.click('[data-player="frembed"]');
  await page.waitForSelector('iframe[src^="https://frembed.blog/films?id=550"]');
  assert.deepEqual(await page.$$eval('#player-switch .player-btn', buttons => buttons.map(button => button.dataset.player)),
    ['hls', 'vidzy', 'frembed', 'cinesrc', 'mostream']);
  await page.waitForFunction(() => document.querySelector('[data-player="hls"]').textContent.includes('Premium'));
  assert.equal(await page.$eval('[data-player="frembed"]', button => button.getAttribute('aria-pressed')), 'true');
  assert.equal(await page.$eval('iframe', frame => new URL(frame.src).searchParams.get('version')), 'VF');
  await page.reload();
  await page.waitForSelector('iframe[src^="https://frembed.blog/films?id=550"]');
  await page.goto(`${base}/video.html?serie=show&saison=s2&episode=e3`);
  await page.waitForSelector('iframe[src^="https://frembed.blog/series?id=1396"]');
  const episodeUrl = new URL(await page.$eval('iframe', frame => frame.src));
  assert.equal(episodeUrl.searchParams.get('sa'), '2');
  assert.equal(episodeUrl.searchParams.get('epi'), '3');
  assert.equal(episodeUrl.searchParams.get('version'), 'VF');
  await page.click('[data-player="cinesrc"]');
  await page.waitForSelector('iframe[src^="https://cinesrc.st/embed/tv/1396"]');
  await page.click('[data-player="mostream"]');
  await page.waitForSelector('iframe[src^="https://mostream.us/embed.php?tmdb=1396"]');
  const moUrl = new URL(await page.$eval('iframe', frame => frame.src));
  assert.equal(moUrl.searchParams.get('s'), '2');
  assert.equal(moUrl.searchParams.get('e'), '3');
  await page.reload();
  await page.waitForSelector('iframe[src^="https://mostream.us/embed.php?tmdb=1396"]');
  await page.click('[data-player="cinesrc"]');
  await page.waitForSelector('iframe[src^="https://cinesrc.st/embed/tv/1396"]');
  assert.equal(await page.$eval('iframe', frame => new URL(frame.src).searchParams.get('quality')), '1080');
  await page.reload();
  await page.waitForSelector('iframe[src^="https://cinesrc.st/embed/tv/1396"]');
  frenchAvailable = false;
  await page.click('[data-player="frembed"]');
  await page.waitForFunction(() => document.body.textContent.includes('Aucune version française disponible chez Frembed'));
  assert.equal(await page.$('iframe[src*="frembed.blog"]'), null);
  frenchAvailable = true;
  await page.click('[data-player="frembed"]');
  await page.click('[data-player="vidzy"]');
  await page.waitForSelector('iframe[src*="vidzy.org"]');
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(await page.$('iframe[src*="frembed.blog"]'), null, 'Une réponse VF tardive ne remplace pas le lecteur choisi');
  assert.equal(await page.$eval('[data-player="frembed"]', button => button.getAttribute('aria-pressed')), 'false');
  assert.equal(await page.evaluate(() => construireUrlFrembed('bad', 'film')), null);
  assert.equal(await page.evaluate(() => construireUrlFrembed(1396, 'serie', 1, undefined)), null);
  assert.deepEqual(errors, []);
});
