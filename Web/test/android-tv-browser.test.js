const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const puppeteer = require('puppeteer');
const fs = require('node:fs');

test('Android TV : lecteur seul, focus sans contour cyan et Retour depuis iframe', async t => {
  const browser = await puppeteer.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  await page.setUserAgent((await browser.userAgent()) + ' FirstSeriesAndroidTV/1.0');
  let html = fs.readFileSync(path.join(__dirname, '../video.html'), 'utf8');
  html = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<link\b[^>]*>/gi, '');
  await page.setContent(html);
  for (const name of ['style.css', 'cinema-site.css', 'tv-navigation.css']) await page.addStyleTag({ path: path.join(__dirname, '../css', name) });
  await page.evaluate(() => {
    document.documentElement.classList.add('tv-app');
    document.querySelector('#player-container').innerHTML = '<div class="fs-hls-player"><video></video><div class="fs-hls-controls"><button id="tv-play">Lecture</button></div></div>';
  });
  await page.addScriptTag({ path: path.join(__dirname, '../js/tv-navigation.js') });
  assert.deepEqual(await page.$eval('.fs-hls-player', el => {
    const style = getComputedStyle(el);
    return [style.backgroundColor, style.backgroundImage];
  }), ['rgb(0, 0, 0)', 'none']);
  await page.evaluate(() => document.documentElement.classList.remove('tv-app'));
  assert.deepEqual(await page.$eval('.fs-hls-player', el => {
    const style = getComputedStyle(el);
    return [style.backgroundColor, style.backgroundImage];
  }), ['rgb(0, 0, 0)', 'none']);
  await page.evaluate(() => document.documentElement.classList.add('tv-app'));
  assert.deepEqual(await page.$eval('#player-container', el => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }), [0, 0, 1280, 720]);
  for (const selector of ['.site-header', '.video-infos', '.watch-toolbar', '.watch-topbar', '.site-footer']) assert.equal(await page.$eval(selector, el => el.getBoundingClientRect().height), 0);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'tv-play');
  assert.equal(await page.$eval('#tv-play', el => getComputedStyle(el).outlineStyle), 'none');
  await page.evaluate(() => {
    const video = document.querySelector('video');
    Object.defineProperty(video, 'duration', { value: 600 });
    Object.defineProperty(video, 'currentTime', { value: 100, writable: true });
    Object.defineProperty(video, 'paused', { value: false });
    video.pause = () => { window.tvPaused = true; };
    document.querySelector('.fs-hls-player').classList.add('controls-hidden');
  });
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.$eval('video', video => video.currentTime), 110);
  await page.evaluate(() => document.querySelector('.fs-hls-player').classList.add('controls-hidden'));
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => window.tvPaused), true);
  await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'MediaRewind', bubbles: true })));
  assert.equal(await page.$eval('video', video => video.currentTime), 100);
  // Playback must hide controls even when OK left a keyboard focus behind.
  await page.evaluate(() => {
    document.querySelector('.fs-hls-player').classList.remove('controls-hidden');
    document.querySelector('#tv-play').focus();
    document.querySelector('video').dispatchEvent(new Event('playing'));
  });
  await page.waitForFunction(() => document.querySelector('.fs-hls-player').classList.contains('controls-hidden'));
  assert.notEqual(await page.evaluate(() => document.activeElement.id), 'tv-play');
  assert.equal(await page.$eval('.fs-hls-controls', el => getComputedStyle(el).visibility), 'hidden');
  await page.evaluate(() => {
    const loader = document.createElement('span'); loader.className = 'fs-hls-spinner'; document.querySelector('.fs-hls-player').append(loader);
  });
  assert.equal(await page.$eval('.fs-hls-spinner', el => getComputedStyle(el).animationName), 'fs-hls-spin');
  await page.evaluate(() => { document.querySelector('#player-container').innerHTML = '<iframe src="about:blank"></iframe>'; document.querySelector('iframe').focus(); });
  assert.equal(await page.evaluate(() => window.FirstSeriesTV.back()), false);
});

test('TV 720p : accueil du projet, filtres et recherche uniquement à la télécommande', async t => {
  const app = express();
  const show = { id: 'tv-test', titre: 'Breaking Bad', synopsis: 'Un professeur de chimie bouleverse sa vie et celle de sa famille.', type: 'serie', carrousel: true, miniature: '/assets/og.png', genres: ['Drame'], saisons: [], nombreSaisons: 5, nombreEpisodes: 62 };
  app.get(['/api/catalog', '/api/data'], (req, res) => res.json({ series: [show] }));
  app.get('/api/auth/me', (req, res) => res.status(401).json({}));
  app.get('/api/*', (req, res) => res.json({ results: {}, series: [], lectures: [], items: [], notifications: [] }));
  for (const dir of ['js', 'css', 'assets']) app.use(`/${dir}`, express.static(path.join(__dirname, '..', dir)));
  app.get('/app.html', (req, res) => res.sendFile(path.join(__dirname, '../app.html')));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());
  const browser = await puppeteer.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  await page.setUserAgent((await browser.userAgent()) + ' FirstSeriesAndroidTV/1.0');
  await page.setRequestInterception(true);
  page.on('request', r => r.url().startsWith('http://127.0.0.1:') ? r.continue() : r.abort());
  await page.goto(`http://127.0.0.1:${server.address().port}/app.html?tv=1`);
  await page.evaluate(() => document.documentElement.classList.add('tv-app'));
  await page.waitForFunction(() => document.querySelector('.hero-info h2')?.textContent === 'Breaking Bad');
  await page.waitForFunction(() => document.activeElement.id === 'filter-all');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'filter-series');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'filter-films');
  // Verify all visible header actions fit within the TV safe area.
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('.site-header button,.site-header a')].filter(e => e.offsetWidth && !e.closest('[hidden],[inert]')).every(e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })), true);
  await page.keyboard.press('ArrowRight'); // Sagas
  await page.keyboard.press('ArrowRight'); // Search
  assert.equal(await page.evaluate(() => document.activeElement.id), 'header-search-toggle');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'site-search-input');
  await page.keyboard.type('Breaking');
  await page.keyboard.press('Escape');
  assert.equal(await page.$eval('#header-search', el => el.inert), true);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight; }), true);
  if (process.env.TV_SCREENSHOT) await page.screenshot({ path: process.env.TV_SCREENSHOT });
  // The selected catalogue card may be recreated after an asynchronous API response.
  await page.evaluate(() => { document.activeElement.id = 'late-card'; });
  await page.reload();
  await page.evaluate(() => { const button = document.createElement('button'); button.id = 'late-card'; button.textContent = 'Carte restaurée'; document.body.append(button); });
  await page.waitForFunction(() => document.activeElement.id === 'late-card');
});
