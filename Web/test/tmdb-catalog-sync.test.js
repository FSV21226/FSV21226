const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  actualiserSerie,
  fusionnerNouveauxEpisodes,
} = require("../services/tmdb-catalog-sync");

test("TMDB refresh ajoute les épisodes manquants et les nouvelles saisons sans dupliquer", async () => {
  const serie = {
    id: "series-1",
    tmdbId: 42,
    type: "serie",
    saisons: [
      {
        id: "season-1",
        numero: 1,
        episodes: [{ id: "episode-1", tmdbId: 101, numero: 1, titre: "Avant" }],
      },
    ],
  };
  const calls = [];
  const tmdbFetch = async endpoint => {
    calls.push(endpoint);
    if (endpoint === "/tv/42") {
      return {
        seasons: [
          { season_number: 1, episode_count: 2 },
          { season_number: 2, episode_count: 1 },
        ],
      };
    }
    if (endpoint === "/tv/42/season/1") {
      return {
        episodes: [
          { id: 101, episode_number: 1, name: "Titre TMDB" },
          { id: 102, episode_number: 2, name: "Nouveau" },
        ],
      };
    }
    if (endpoint === "/tv/42/season/2") {
      return {
        poster_path: "/season.jpg",
        episodes: [{ id: 201, episode_number: 1, name: "Saison deux" }],
      };
    }
    throw new Error(`Requête inattendue: ${endpoint}`);
  };

  const result = await actualiserSerie(serie, tmdbFetch, prefix => `${prefix}-new`);
  assert.equal(result.saisonsAjoutees, 1);
  assert.equal(result.episodesAjoutes, 2);
  assert.deepEqual(calls, ["/tv/42", "/tv/42/season/1", "/tv/42/season/2"]);
  assert.equal(result.serie.saisons[0].episodes[0].titre, "Avant");
  assert.equal(result.serie.saisons[0].episodes[1].tmdbId, 102);
  assert.equal(result.serie.saisons[1].poster, "https://image.tmdb.org/t/p/w500/season.jpg");

  const fusion = fusionnerNouveauxEpisodes(serie, result.serie);
  assert.equal(fusion.saisons.length, 2);
  assert.equal(fusion.saisons[0].episodes.length, 2);
  assert.equal(fusion.saisons[0].episodes[0].titre, "Avant");
});

test("TMDB refresh ne fait rien pour un catalogue sans identifiant de série TMDB", async () => {
  let called = false;
  const result = await actualiserSerie(
    { id: "manual", type: "serie", saisons: [] },
    async () => { called = true; },
  );
  assert.equal(result.serie, null);
  assert.equal(called, false);
});
