const test = require("node:test");
const assert = require("node:assert/strict");
const axios = require("axios");
const { createPurstreamClient } = require("../services/purstream");

function setup(t, { fail = false, match = true } = {}) {
  const calls = [];
  let failing = fail;
  t.mock.method(axios, "get", async url => {
    calls.push(url);
    if (url.includes("themoviedb.org")) return { data: { title: "Film", original_title: "Original", poster_path: "/right.jpg" } };
    if (url.includes("search-bar")) {
      if (failing) return { data: "<html>Unavailable</html>" };
      return { data: { type: "success", data: { items: { movies: { items: [
        { id: 1, type: "tv", large_poster_path: "/right.jpg" },
        { id: 2, type: "movie", large_poster_path: "/wrong.jpg" },
        ...(match ? [{ id: 3, type: "movie", large_poster_path: "/right.jpg" }] : []),
      ] } } } } };
    }
    return { data: { type: "success", data: { items: { sources: [{ stream_url: "https://cdn.example/movie.m3u8", source_name: "Film" }] } } } };
  });
  const client = createPurstreamClient({ env: { TMDB_API_TOKEN: "test", PURSTREAM_API_URL: "https://api.purstream.id/api/v1" } });
  return { client, calls, recover: () => { failing = false; } };
}

test("film : sélection stricte par type et affiche, requêtes simultanées mutualisées", async t => {
  const { client, calls } = setup(t);
  const [a, b] = await Promise.all([client.findSources({ tmdbId: 42 }), client.findSources({ tmdbId: 42 })]);
  assert.deepEqual(a, b);
  assert.equal(a.length, 1);
  assert.equal(calls.filter(url => url.endsWith("/stream/3")).length, 1);
  assert.ok(!calls.some(url => /\/stream\/[12]$/.test(url)));
});

test("une page HTML ne devient pas une absence en cache et le prochain appel récupère", async t => {
  const { client, recover } = setup(t, { fail: true });
  await assert.rejects(client.findSources({ tmdbId: 42 }), /Réponse PurStream invalide/);
  recover();
  assert.equal((await client.findSources({ tmdbId: 42 })).length, 1);
});

test("aucun titre correspondant : aucune récupération du mauvais film", async t => {
  const { client, calls } = setup(t, { match: false });
  assert.deepEqual(await client.findSources({ tmdbId: 42 }), []);
  assert.ok(!calls.some(url => url.includes("/stream/")));
});
