const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(require('node:path').join(__dirname, '../js/player.js'), 'utf8');
const functions = source.slice(source.indexOf('      function enregistrerLectureEnCours('), source.indexOf('      function bloquerOuverturePage('));
function player(initial, film = false) {
  let saved = initial;
  const context = vm.createContext({
    lireLecturesEnCours: () => saved.map(item => ({ ...item })),
    sauvegarderLecturesEnCours: items => { saved = items; },
    serie: { id: 'title' }, saison: film ? null : { id: 'season' },
    episode: film ? null : { id: 'episode' }, estFilm: film,
  });
  const init = source.match(/let derniereSauvegardeProgression = 0;/)[0];
  assert.ok(source.indexOf(init) < source.indexOf('      if (estFilm) {'));
  vm.runInContext(init + functions, context);
  return { context, saved: () => saved };
}
test('rouvrir un film conserve sa position et permet de la mettre à jour', () => {
  const p = player([{ serieId: 'title', type: 'film', currentTime: 120, duration: 600 }], true);
  vm.runInContext("enregistrerLectureEnCours({serieId:'title',type:'film'});", p.context);
  assert.equal(p.saved()[0].currentTime, 120);
  vm.runInContext('sauvegarderProgressionLecture(180, 600, true);', p.context);
  assert.equal(p.saved()[0].currentTime, 180);
});
test('changer d’épisode remplace la lecture précédente sans réutiliser sa position', () => {
  const p = player([{ serieId: 'title', saisonId: 'season', episodeId: 'old', type: 'serie', currentTime: 120, duration: 600 }]);
  vm.runInContext("enregistrerLectureEnCours({serieId:'title',saisonId:'season',episodeId:'episode',type:'serie'});", p.context);
  assert.equal(p.saved().length, 1);
  assert.equal(p.saved()[0].currentTime, undefined);
  vm.runInContext('sauvegarderProgressionLecture(60, 600, true);', p.context);
  assert.equal(p.saved()[0].currentTime, 60);
});
