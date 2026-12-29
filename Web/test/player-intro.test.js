const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../js/player.js'), 'utf8');

function setup() {
  class Element extends EventTarget {
    constructor() { super(); this.children = []; this.classList = { add() {}, remove() {} }; this.readyState = 0; this.plays = 0; }
    append(...children) { this.children.push(...children); }
    play() { this.plays++; return this.reject ? Promise.reject(new Error('blocked')) : Promise.resolve(); }
    pause() { this.paused = true; }
    remove() { this.removed = true; }
    removeAttribute() {}
    load() {}
    fire(name) { this.dispatchEvent(new Event(name)); }
  }
  const shell = new Element();
  const video = new Element();
  video.requestVideoFrameCallback = callback => { video.frame = callback; return 1; };
  video.cancelVideoFrameCallback = () => { video.frame = null; };
  const context = vm.createContext({ document: { createElement: () => new Element() }, setTimeout: () => 1, clearTimeout() {} });
  vm.runInContext(source.slice(0, source.indexOf('function parserUrlLecture')), context);
  const controller = context.preparerIntroHls(shell, video);
  const overlay = shell.children[0];
  const [intro, resume] = overlay.children;
  return { video, intro, overlay, resume, controller };
}

test('intro attend le buffer HLS et conserve sa dernière image jusqu’à la première frame HLS', () => {
  const { video, intro, overlay, controller } = setup();
  video.fire('canplay');
  assert.equal(intro.plays, 0);
  video.readyState = 3;
  video.fire('canplay');
  video.fire('canplay');
  assert.equal(intro.plays, 1);
  assert.equal(video.plays, 0);
  intro.fire('ended');
  assert.equal(video.plays, 1);
  assert.ok(!overlay.removed);
  video.frame();
  assert.equal(overlay.removed, true);
  assert.equal(controller.pending(), false);
});

test('une erreur intro passe au HLS et le nettoyage annule les callbacks', () => {
  const { video, intro, controller } = setup();
  video.readyState = 3;
  video.fire('canplay');
  intro.fire('error');
  assert.equal(video.plays, 1);
  controller.dispose();
  assert.equal(video.frame, null);
  intro.fire('ended');
  video.fire('canplay');
  assert.equal(video.plays, 1);
  assert.equal(intro.plays, 1);
});

test('un blocage autoplay propose un clic pour lancer l’intro', async () => {
  const { video, intro, resume } = setup();
  intro.reject = true;
  video.readyState = 3;
  video.fire('canplay');
  await Promise.resolve();
  assert.equal(resume.hidden, false);
  assert.equal(video.plays, 0);
  intro.reject = false;
  resume.onclick();
  assert.equal(intro.plays, 2);
});
