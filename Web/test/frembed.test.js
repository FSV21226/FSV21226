const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createFrembedClient } = require('../services/frembed');

test('Frembed : refuse VO/VOSTFR, mauvais titre ou épisode et accepte VF exacte', async () => {
  let items = [
    { tmdb: '1396', sa: 2, epi: 3, version: 'VOSTFR' },
    { tmdb: '1396', sa: 2, epi: 4, version: 'VF' },
    { tmdb: '550', sa: 2, epi: 3, version: 'VF' },
  ];
  const get = async () => ({ data: { status: 200, result: { items } } });
  const input = { tmdbId: 1396, season: 2, episode: 3 };
  assert.equal(await createFrembedClient({ get }).findSource(input), null);
  items.push({ tmdb: '1396', sa: 2, epi: 3, version: 'VF', quality: 'HD' });
  assert.deepEqual(await createFrembedClient({ get }).findSource(input), { provider: 'Frembed', language: 'fr', quality: 'HD' });
  items = [{ tmdb: '550', version: 'TrueFrench', quality: 'HD' }];
  assert.equal((await createFrembedClient({ get }).findSource({ tmdbId: 550 })).language, 'fr');
});

test('Frembed : mutualise les appels, conserve les réponses valides et retente les erreurs', async () => {
  let calls = 0;
  let fail = true;
  const client = createFrembedClient({ get: async () => {
    calls++;
    return { data: fail ? '<html>Error</html>' : { status: 200, result: { items: [] } } };
  } });
  await assert.rejects(client.findSource({ tmdbId: 550 }));
  fail = false;
  await Promise.all([client.findSource({ tmdbId: 550 }), client.findSource({ tmdbId: 550 })]);
  await client.findSource({ tmdbId: 550 });
  assert.equal(calls, 2);
  await assert.rejects(client.findSource({ tmdbId: 550, season: 1 }), TypeError);
  await assert.rejects(client.findSource({ tmdbId: -1 }), TypeError);
});
