const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mergeCatalogs } = require('../scripts/publish-catalog-postgres');

test('merge le catalogue local dans une base vide et conserve les détails des séries', () => {
  const series = {
    id: 'serie-locale',
    type: 'serie',
    tmdbId: 42,
    titre: 'Série locale',
    saisons: [{ id: 's1', episodes: [{ id: 'e1' }] }],
  };
  const result = mergeCatalogs(
    { series: [series], commentaires: [] },
    { series: [], commentaires: [] },
  );

  assert.equal(result.additions.length, 1);
  assert.equal(result.catalog.series[0].catalogDetailKey, 'catalog_detail:serie-locale');
  assert.deepEqual(result.catalog.series[0].saisons[0].episodes, []);
});

test('évite les titres déjà présents et conserve les commentaires distants', () => {
  const local = {
    series: [
      { id: 'same-id', type: 'film', titre: 'Déjà présent par ID' },
      { id: 'same-tmdb', type: 'film', tmdbId: 7, titre: 'Déjà présent par TMDB' },
      { id: 'nouveau', type: 'film', tmdbId: 8, titre: 'Nouveau' },
    ],
    commentaires: [],
  };
  const remote = {
    series: [
      { id: 'same-id', type: 'film', titre: 'En ligne' },
      { id: 'remote-id', type: 'film', tmdbId: 7, titre: 'Autre ID' },
    ],
    commentaires: ['à conserver'],
  };

  const result = mergeCatalogs(local, remote);

  assert.deepEqual(result.additions.map(item => item.id), ['nouveau']);
  assert.deepEqual(result.catalog.commentaires, ['à conserver']);
});
