const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../js/player.js'), 'utf8');
const visibility = source.slice(source.indexOf('        let hlsUiHideTimer'), source.indexOf('        const setLoading'));
const brightnessHelper = source.slice(
  source.indexOf('function appliquerLuminositeHls'),
  source.indexOf('// Keep HLS buffered', source.indexOf('function appliquerLuminositeHls')),
);

function setup({ keyboard = false, paused = false, settingsOpen = false } = {}) {
  const classes = new Set();
  let timeout;
  const context = vm.createContext({
    shell: { contains: () => true, classList: {
      add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name),
    } },
    document: { activeElement: {} }, video: { paused, addEventListener() {}, removeEventListener() {} }, settings: { hidden: !settingsOpen },
    window: { FirstSeriesTV: { active: false } },
    clearTimeout() {}, setTimeout(callback) { timeout = callback; return 1; },
  });
  vm.runInContext(visibility + `\nhlsKeyboardNavigation = ${keyboard}; showHlsUi();`, context);
  timeout();
  return classes.has('controls-hidden');
}
test('un bouton ayant le focus après un clic ne bloque pas le masquage', () => {
  assert.equal(setup(), true);
});
test('la navigation clavier garde le contrôle focalisé visible', () => {
  assert.equal(setup({ keyboard: true }), false);
});
test('pause et réglages ouverts gardent les commandes visibles', () => {
  assert.equal(setup({ paused: true }), false);
  assert.equal(setup({ settingsOpen: true }), false);
});

test('la lecture HLS qui démarre après le premier délai masque les commandes TV', () => {
  const classes = new Set();
  const focus = { inside: true };
  let timeout;
  let onPlaying;
  const context = vm.createContext({
    shell: {
      contains: () => focus.inside,
      classList: {
        add: name => classes.add(name),
        remove: name => classes.delete(name),
        contains: name => classes.has(name),
      },
    },
    document: { activeElement: { blur: () => { focus.inside = false; } } },
    video: {
      paused: true,
      addEventListener: (name, callback) => { if (name === 'playing') onPlaying = callback; },
      removeEventListener() {},
    },
    settings: { hidden: true },
    window: { FirstSeriesTV: { active: true } },
    clearTimeout() {},
    setTimeout(callback) { timeout = callback; return 1; },
  });

  vm.runInContext(visibility + '\nhlsKeyboardNavigation = true; showHlsUi();', context);
  timeout();
  assert.equal(classes.has('controls-hidden'), false);

  context.video.paused = false;
  onPlaying();
  timeout();

  assert.equal(focus.inside, false);
  assert.equal(classes.has('controls-hidden'), true);
});

test('la luminosité HLS peut dépasser la valeur de base sans dépasser 200%', () => {
  const context = vm.createContext({});
  vm.runInContext(brightnessHelper, context);
  const video = { style: {} };

  assert.equal(context.appliquerLuminositeHls(video, 100), 100);
  assert.equal(video.style.filter, 'brightness(1)');
  assert.equal(context.appliquerLuminositeHls(video, 150), 150);
  assert.equal(video.style.filter, 'brightness(1.5)');
  assert.equal(context.appliquerLuminositeHls(video, 250), 200);
  assert.equal(video.style.filter, 'brightness(2)');
  assert.equal(context.appliquerLuminositeHls(video, 'invalid'), 100);
});
