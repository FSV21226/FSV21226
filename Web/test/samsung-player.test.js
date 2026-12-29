const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const puppeteer = require('puppeteer');

test('Samsung: profiles, intro, remote and episode lifecycle', async (t) => {
  const browser = await puppeteer.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1080 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const requests = [];
  const episode = (id, numero, extra = {}) => ({ id, numero, titre: 'Épisode ' + numero, videoUrl: 'https://example.test/shared', ...extra });
  const series = { id: 'test', titre: 'Série test', type: 'serie', saisons: [
    { id: 's1', numero: 1, episodes: [episode('e1', 1, { introStart: 15, introEnd: 75 }), episode('e2', 2)] },
    { id: 's2', numero: 2, episodes: [episode('e1', 1)] }
  ] };
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('fs_tv_auth_token', 'test-token');
    localStorage.setItem('fs_tv_auth_user', JSON.stringify({ id: 'user', email: 'test@example.test' }));
    window.__media = { currentTime: 0, duration: 1800, paused: false, ended: false, readyState: 4, seeking: false };
    Object.keys(window.__media).forEach(key => Object.defineProperty(HTMLMediaElement.prototype, key, {
      configurable: true, get() { return window.__media[key]; }, set(value) { window.__media[key] = value; }
    }));
    HTMLMediaElement.prototype.play = function () { window.__media.paused = false; this.dispatchEvent(new Event('play')); return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = function () { window.__media.paused = true; this.dispatchEvent(new Event('pause')); };
    HTMLMediaElement.prototype.load = function () { Object.assign(window.__media, { currentTime: 0, ended: false, paused: true }); };
    const interval = window.setInterval;
    window.setInterval = (fn, ms) => interval(fn, ms === 1000 ? 20 : ms);
  });
  await page.setRequestInterception(true);
  page.on('request', async req => {
    const url = new URL(req.url());
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return req.respond({ status: 204, headers });
    if (url.pathname.endsWith('/js/hls.min.js')) return req.respond({ status: 200, headers, contentType: 'text/javascript', body: `
      window.Hls = function () {
        window.__hls = this;
        const handlers = {}; let selected = -1;
        this.subtitleDisplay = true;
        this.subtitleTracks = [{ name: 'Français', lang: 'fr', default: true }];
        this.loadSource = function () {};
        this.on = function (event, fn) { (handlers[event] || (handlers[event] = [])).push(fn); };
        this.emit = function (event, data) { (handlers[event] || []).forEach(fn => fn(event, data)); };
        Object.defineProperty(this, 'subtitleTrack', {
          get: () => selected,
          set: value => { selected = value; if (this.track) this.track.mode = value < 0 ? 'disabled' : this.subtitleDisplay ? 'showing' : 'hidden'; }
        });
        this.destroy = function () { window.__destroyed = (window.__destroyed || 0) + 1; };
        this.attachMedia = function (video) {
          this.track = video.addTextTrack('subtitles', 'Français', 'fr');
          setTimeout(() => {
            this.emit(Hls.Events.MANIFEST_PARSED, {});
            this.emit(Hls.Events.SUBTITLE_TRACKS_UPDATED, { subtitleTracks: this.subtitleTracks });
            this.subtitleTrack = 0; // Actual HLS ordering: DEFAULT wins after the app's event callback.
            video.dispatchEvent(new Event('canplay'));
          }, 0);
        };
      };
      Hls.isSupported = function () { return true; };
      Hls.Events = { MANIFEST_PARSED:'manifest', SUBTITLE_TRACKS_UPDATED:'subtitles', SUBTITLE_TRACK_SWITCH:'subtitleSwitch' };
    ` });
    if (url.protocol === 'file:') return req.continue();
    requests.push({ path: url.pathname, search: url.search, body: req.postData() });
    let data = {};
    if (url.pathname === '/api/catalog') data = { series: [series] };
    else if (url.pathname === '/api/series/test') data = series;
    else if (url.pathname === '/api/account/profiles') data = [{ id: 1, name: 'Alice', avatar: 'A' }, { id: 2, name: 'Bob', avatar: 'B' }];
    else if (url.pathname.startsWith('/api/progress')) data = { lectures: [] };
    else if (url.pathname === '/api/hls-sources') data = { sources: [{ url: 'https://example.test/video.m3u8' }] };
    return req.respond({ status: 200, headers, contentType: 'application/json', body: JSON.stringify(data) });
  });
  await page.goto(pathToFileURL(path.resolve('../samsung-tv/index.html')).href);
  await page.waitForSelector('.profile-tile');
  await page.waitForFunction(() => !document.getElementById('splash'));
  const key = code => page.evaluate(code => document.dispatchEvent(new KeyboardEvent('keydown', { keyCode: code, bubbles: true })), code);
  const tick = values => page.evaluate(values => {
    Object.assign(window.__media, values);
    document.getElementById('hls-video').dispatchEvent(new Event('timeupdate'));
  }, values);

  await t.test('profile picker covers the screen and keeps focus; selection scopes progress', async () => {
    const box = await page.$eval('#profile-picker', el => ({ width: el.offsetWidth, height: el.offsetHeight }));
    assert.deepEqual(box, { width: 1920, height: 1080 });
    await page.focus('.profile-tile');
    await key(39);
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Bob');
    await key(13);
    await page.waitForSelector('#profile-picker.hidden');
    await page.waitForFunction(() => document.querySelector('#play-main') || document.querySelector('[data-id]'));
    assert.ok(requests.some(r => r.path === '/api/progress' && r.search === '?profileId=2'));
    assert.equal(await page.$$eval('[data-view="account"]', items => items.length), 1);
    assert.equal(await page.$$eval('.xp-launcher', items => items.length), 0);
  });
  await t.test('chosen profile persists through navigation for the open app session', async () => {
    await page.evaluate(() => document.querySelector('[data-view="account"]').click());
    assert.match(await page.$eval('#content', el => el.innerText), /Profil : Bob/);
    await page.evaluate(() => document.querySelector('[data-view="home"]').click());
    assert.equal(await page.$eval('#profile-picker', el => el.classList.contains('hidden')), true);
    await page.evaluate(() => document.querySelector('[data-view="account"]').click());
    assert.match(await page.$eval('#content', el => el.innerText), /Profil : Bob/);
    await page.evaluate(() => document.getElementById('change-profile').click());
    await page.waitForSelector('#profile-picker:not(.hidden) .profile-tile');
    await key(27);
    assert.equal(await page.$eval('#profile-picker', el => el.classList.contains('hidden')), true);
    await page.evaluate(() => document.querySelector('[data-view="account"]').click());
    assert.match(await page.$eval('#content', el => el.innerText), /Profil : Bob/);
    await page.evaluate(() => document.querySelector('[data-view="home"]').click());
  });
  // Use the real catalogue and detail click handlers.
  await page.evaluate(() => document.querySelector('[data-id="test"]').click());
  await page.waitForSelector('#play-main');
  await page.evaluate(() => document.querySelector('#play-main').click());
  await page.waitForSelector('#player.hls-active');

  await t.test('default French subtitles stay off, including late tracks, until explicitly enabled', async () => {
    await page.waitForFunction(() => window.__hls && window.__hls.track && window.__hls.subtitleTrack === -1);
    assert.deepEqual(await page.evaluate(() => ({ display: window.__hls.subtitleDisplay, mode: window.__hls.track.mode })), { display: false, mode: 'disabled' });
    await page.evaluate(() => {
      const video = document.getElementById('hls-video');
      window.__hls.track.mode = 'showing';
      video.textTracks.dispatchEvent(new Event('change'));
      const chapters = video.addTextTrack('chapters', 'Chapitres');
      chapters.mode = 'hidden';
      window.__chapters = chapters;
    });
    assert.equal(await page.evaluate(() => window.__hls.track.mode), 'disabled');
    assert.equal(await page.evaluate(() => window.__chapters.mode), 'hidden');
    await page.evaluate(() => document.getElementById('hls-tv-subs').click());
    assert.deepEqual(await page.evaluate(() => ({ display: window.__hls.subtitleDisplay, mode: window.__hls.track.mode })), { display: true, mode: 'showing' });
    // A manifest/track refresh must retain the user's explicit selection.
    await page.evaluate(() => window.__hls.emit(Hls.Events.SUBTITLE_TRACKS_UPDATED, { subtitleTracks: window.__hls.subtitleTracks }));
    assert.equal(await page.evaluate(() => window.__hls.track.mode), 'showing');
    await page.evaluate(() => document.getElementById('hls-tv-subs').click());
    assert.deepEqual(await page.evaluate(() => ({ display: window.__hls.subtitleDisplay, mode: window.__hls.track.mode })), { display: false, mode: 'disabled' });
  });

  await t.test('intro only appears within markers and seeks to the exact end', async () => {
    await tick({ currentTime: 10 });
    assert.equal(await page.$eval('#skip-intro', e => e.hidden), true);
    await tick({ currentTime: 20 });
    assert.equal(await page.$eval('#skip-intro', e => e.textContent), 'Passer l’intro');
    await page.focus('#skip-intro');
    await key(13);
    assert.equal(await page.evaluate(() => window.__media.currentTime), 75);
    assert.equal(await page.$eval('#skip-intro', e => e.hidden), true);
  });

  await t.test('next episode is reachable with the remote and tears down the old player', async () => {
    await page.evaluate(() => document.getElementById('hls-tv-subs').click());
    assert.equal(await page.evaluate(() => window.__hls.subtitleDisplay), true);
    await page.focus('#hls-tv-next');
    await key(13);
    await page.waitForFunction(() => document.getElementById('player-meta').textContent.includes('E2'));
    await page.waitForSelector('#player.hls-active');
    await page.waitForFunction(() => window.__hls.track && window.__hls.subtitleTrack === -1);
    assert.equal(await page.evaluate(() => window.__hls.subtitleDisplay), false);
    assert.ok(await page.evaluate(() => window.__destroyed >= 1));
    assert.ok(requests.some(r => r.path === '/api/hls-sources' && r.search.includes('episode=2')));
    await tick({ currentTime: 40 });
    assert.equal(await page.$eval('#skip-intro', e => e.hidden), true);
    await page.evaluate(() => document.getElementById('skip-intro').click());
    assert.equal(await page.evaluate(() => window.__media.currentTime), 40, 'No approximate skip when intro markers are missing');
  });

  await t.test('late preview waits for ended, rewind hides it, cancel prevents autoplay', async () => {
    await tick({ currentTime: 1780 });
    assert.equal(await page.$eval('#next-episode-prompt', e => e.classList.contains('is-open')), true);
    assert.equal(await page.$eval('#next-episode-status', e => e.textContent), 'Prêt pour la suite ?');
    await tick({ currentTime: 1000 });
    assert.equal(await page.$eval('#next-episode-prompt', e => e.classList.contains('is-open')), false);
    await tick({ currentTime: 1780 });
    await page.evaluate(() => document.getElementById('cancel-next').click());
    await tick({ currentTime: 1800, ended: true });
    assert.equal(await page.$eval('#next-episode-prompt', e => e.classList.contains('is-open')), false);
  });

  await t.test('natural end counts down once and crosses into the next season', async () => {
    // Reload episode 2 via the real previous/next controls to reset the dismissal.
    await page.evaluate(() => document.getElementById('previous-episode').click());
    await page.waitForFunction(() => document.getElementById('player-meta').textContent.includes('E1'));
    await page.evaluate(() => document.getElementById('hls-tv-next').click());
    await page.waitForFunction(() => document.getElementById('player-meta').textContent.includes('E2'));
    await page.waitForSelector('#player.hls-active');
    await page.evaluate(() => { window.__media.ended = true; document.getElementById('hls-video').dispatchEvent(new Event('ended')); });
    await page.waitForFunction(() => document.getElementById('player-meta').textContent.includes('S2'));
    assert.equal(await page.$eval('#hls-tv-next', e => e.hidden), true);
    assert.ok(requests.some(r => r.path === '/api/hls-sources' && r.search.includes('season=2') && r.search.includes('episode=1')));
    await tick({ currentTime: 1800, ended: true });
    assert.equal(await page.$eval('#next-episode-prompt', e => e.classList.contains('is-open')), false);
  });
  assert.deepEqual(errors, []);
});
