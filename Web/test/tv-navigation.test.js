const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const puppeteer = require('puppeteer');

test('télécommande : directions, OK, champs, modale et focus après remplacement', async t => {
  const browser = await puppeteer.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(`<style>main{display:grid;grid-template-columns:180px 180px;gap:30px}button,input,select{height:60px}#dialog{position:fixed;inset:100px;background:white}</style>
    <main><button id="a">A</button><button id="b">B</button><input id="c"><select id="d"><option>VF</option><option>VO</option></select><button id="hidden" hidden>Hidden</button></main>
    <div id="dialog" role="dialog" hidden><button id="close" aria-label="Fermer">Fermer</button></div>`);
  await page.addScriptTag({ path: path.join(__dirname, '../js/tv-navigation.js') });
  await page.evaluate(() => {
    document.querySelector('#b').onclick = () => document.querySelector('#dialog').hidden = false;
    document.querySelector('#close').onclick = () => document.querySelector('#dialog').hidden = true;
  });
  const focused = () => page.evaluate(() => document.activeElement.id);
  await page.keyboard.press('ArrowDown'); assert.equal(await focused(), 'a');
  await page.keyboard.press('ArrowRight'); assert.equal(await focused(), 'b');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement.id === 'close');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#dialog').hidden);
  await page.focus('#c'); await page.type('#c', 'test');
  await page.keyboard.press('ArrowLeft'); assert.equal(await focused(), 'c');
  await page.keyboard.press('ArrowUp'); assert.equal(await focused(), 'a');
  await page.focus('#d'); await page.keyboard.press('ArrowLeft'); assert.equal(await focused(), 'c');
  await page.evaluate(() => document.querySelector('#c').remove());
  await page.waitForFunction(() => document.activeElement.id === 'a');
});

const player = fs.readFileSync(path.join(__dirname, '../js/player.js'), 'utf8');

test('Android TV : injection tardive, pas de double activation et touches multimédias', async t => {
  const browser = await puppeteer.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setUserAgent((await browser.userAgent()) + ' FirstSeriesAndroidTV/1.0');
  await page.setContent('<button id="filter-all">Accueil</button><button id="play">Lire</button><div id="player-container"><video></video></div>');
  const script = path.join(__dirname, '../js/tv-navigation.js');
  await page.addScriptTag({ path: script });
  assert.equal(await page.evaluate(() => document.activeElement.id), 'filter-all');
  await page.addScriptTag({ path: script });
  await page.evaluate(() => {
    window.clicks = 0;
    document.querySelector('#play').onclick = () => window.clicks++;
    const video = document.querySelector('video');
    video.play = () => { window.played = true; return Promise.resolve(); };
    video.pause = () => { window.paused = true; };
  });
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => window.clicks), 1);
  for (const key of ['MediaPlay', 'MediaPause']) await page.evaluate(key => document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })), key);
  assert.equal(await page.evaluate(() => window.played && window.paused), true);
});
test('Android TV : la barre HLS se navigue avec les flèches gauche/droite', async t => {
  const browser = await puppeteer.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setUserAgent((await browser.userAgent()) + ' FirstSeriesAndroidTV/1.0');
  await page.setContent('<html class="tv-app"><body class="watch-page"><div id="player-container"><div class="fs-hls-player"><video></video><input class="fs-hls-progress" type="range" min="0" max="1000" value="500"></div></div></body></html>');
  await page.addScriptTag({ path: path.join(__dirname, '../js/tv-navigation.js') });
  await page.evaluate(() => {
    const video = document.querySelector('video');
    Object.defineProperty(video, 'duration', { configurable: true, value: 3600 });
    video.currentTime = 1800;
  });
  await page.focus('.fs-hls-progress');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => document.querySelector('video').currentTime), 1810);
  assert.equal(await page.evaluate(() => document.querySelector('.fs-hls-progress').value), '503');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.evaluate(() => document.querySelector('video').currentTime), 1800);
});
test('HLS et Vidzy restent affichés ensemble et annoncent le choix actif', () => {
  const buttons = ['hls', 'vidzy'].map(name => ({ dataset: { player: name }, classList: { toggle() {} }, setAttribute(key, value) { this[key] = value; } }));
  const context = { playerSwitchEl: { querySelectorAll: () => buttons } };
  vm.runInNewContext(player.slice(player.indexOf('      function mettreAJourBoutonsLecteur'), player.indexOf('      function nettoyerLecteurHls')) + '\nmettreAJourBoutonsLecteur({hls:"h",vidzy:"v"},"vidzy");', context);
  assert.equal(context.playerSwitchEl.hidden, false);
  assert.ok(buttons.every(b => !b.hidden && !b.disabled));
  assert.equal(buttons[1]['aria-pressed'], 'true');
});

test('une recherche HLS terminée après un choix Vidzy ne remplace pas la lecture', async () => {
  let resolveSources, started = false;
  const context = vm.createContext({
    window: { findPremiumHlsSources: () => new Promise(resolve => { resolveSources = resolve; }) },
    playerChoiceVersion: 0, preferredPlayer: 'hls', serie: { titre: 'Test', tmdbId: 1 }, episode: null, estFilm: true,
    playerOptions: { vidzy: 'v' }, premiumHlsSources: [], hlsSourceEl: null, playerSwitchEl: null,
    mettreAJourBoutonsLecteur() {}, afficherLecteurHls() { started = true; },
  });
  vm.runInContext(player.slice(player.indexOf('      async function chargerSourcesHlsPremium'), player.indexOf('      async function demarrerLecturePrioritaireHls')), context);
  const pending = vm.runInContext('chargerSourcesHlsPremium(true)', context);
  context.playerChoiceVersion = 1; context.preferredPlayer = 'vidzy';
  resolveSources([{ url: '/test.m3u8' }]);
  assert.equal(await pending, true); assert.equal(started, false);
});
