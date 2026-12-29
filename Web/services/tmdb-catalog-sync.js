const crypto = require("node:crypto");

function creerEpisode(serie, saison, episode, createId) {
  return {
    id: createId("episode"),
    tmdbId: episode.id,
    numero: Number(episode.episode_number),
    titre: episode.name || `Épisode ${episode.episode_number}`,
    synopsis: episode.overview || "",
    miniature: episode.still_path
      ? `https://image.tmdb.org/t/p/w500${episode.still_path}`
      : "",
    date: episode.air_date || "",
    videoUrl: `https://vidzy.org/serie/${encodeURIComponent(serie.tmdbId)}/${encodeURIComponent(saison)}/${encodeURIComponent(episode.episode_number)}/vf`,
    sources: [],
  };
}

function memeEpisode(a, b) {
  const tmdbIdA = a.tmdbId;
  const tmdbIdB = b.tmdbId ?? b.id;
  const numeroA = a.numero ?? a.episode_number;
  const numeroB = b.numero ?? b.episode_number;
  return (
    (tmdbIdA && tmdbIdB && String(tmdbIdA) === String(tmdbIdB)) ||
    Number(numeroA) === Number(numeroB)
  );
}

async function actualiserSerie(serie, tmdbFetch, createId = prefix => `${prefix}_${crypto.randomUUID()}`) {
  const tmdbId = Number(serie?.tmdbId);
  if (
    serie?.type !== "serie" ||
    !Number.isSafeInteger(tmdbId) ||
    tmdbId <= 0
  ) {
    return { serie: null, saisonsAjoutees: 0, episodesAjoutes: 0 };
  }

  const details = await tmdbFetch(`/tv/${tmdbId}`, { language: "fr-FR" });
  const saisons = Array.isArray(serie.saisons) ? serie.saisons : [];
  let serieActualisee = serie;
  let saisonsAjoutees = 0;
  let episodesAjoutes = 0;

  for (const saisonTmdb of details.seasons || []) {
    const numero = Number(saisonTmdb.season_number);
    if (!Number.isSafeInteger(numero) || numero <= 0) continue;

    const saisonExistante = saisons.find(
      saison => Number(saison.tmdbSeasonNumber ?? saison.numero) === numero,
    );
    const episodesExistants = saisonExistante?.episodes || [];
    const nombreAttendu = Number(saisonTmdb.episode_count);
    if (
      saisonExistante &&
      Number.isFinite(nombreAttendu) &&
      episodesExistants.length >= nombreAttendu
    ) {
      continue;
    }

    const donneesSaison = await tmdbFetch(
      `/tv/${tmdbId}/season/${numero}`,
      { language: "fr-FR" },
    );
    if (!Array.isArray(donneesSaison.episodes)) {
      throw new Error(`Saison TMDB invalide: ${tmdbId}/${numero}`);
    }
    const episodesAjoutesSaison = donneesSaison.episodes
      .filter(
        episode =>
          Number.isSafeInteger(Number(episode.episode_number)) &&
          !episodesExistants.some(existing => memeEpisode(existing, episode)),
      )
      .map(episode => creerEpisode(serie, numero, episode, createId));
    if (!episodesAjoutesSaison.length && saisonExistante) continue;

    const nouvelleSaison = {
      ...(saisonExistante || {}),
      id: saisonExistante?.id || createId("saison"),
      numero,
      tmdbSeasonNumber: numero,
      poster: saisonExistante?.poster || (donneesSaison.poster_path
        ? `https://image.tmdb.org/t/p/w500${donneesSaison.poster_path}`
        : ""),
      episodes: [...episodesExistants, ...episodesAjoutesSaison],
    };
    const saisonsActualisees = saisonExistante
      ? saisons.map(saison =>
          saison.id === saisonExistante.id ? nouvelleSaison : saison,
        )
      : [...(serieActualisee.saisons || []), nouvelleSaison];
    serieActualisee = {
      ...serieActualisee,
      saisons: saisonsActualisees.sort((a, b) => a.numero - b.numero),
    };
    if (!saisonExistante) saisonsAjoutees++;
    episodesAjoutes += episodesAjoutesSaison.length;
  }

  return {
    serie: serieActualisee === serie ? null : serieActualisee,
    saisonsAjoutees,
    episodesAjoutes,
  };
}

function fusionnerNouveauxEpisodes(serieActuelle, serieActualisee) {
  const saisonsActuelles = Array.isArray(serieActuelle.saisons)
    ? serieActuelle.saisons
    : [];
  const saisonsFusionnees = [...saisonsActuelles];

  for (const saisonActualisee of serieActualisee.saisons || []) {
    const saisonActuelle = saisonsFusionnees.find(
      saison =>
        Number(saison.tmdbSeasonNumber ?? saison.numero) ===
        Number(saisonActualisee.tmdbSeasonNumber ?? saisonActualisee.numero),
    );
    if (!saisonActuelle) {
      saisonsFusionnees.push(saisonActualisee);
      continue;
    }
    const episodes = Array.isArray(saisonActuelle.episodes)
      ? [...saisonActuelle.episodes]
      : [];
    const additions = (saisonActualisee.episodes || []).filter(
      episode => !episodes.some(existing => memeEpisode(existing, episode)),
    );
    if (!additions.length) continue;
    const position = saisonsFusionnees.indexOf(saisonActuelle);
    saisonsFusionnees[position] = { ...saisonActuelle, episodes: [...episodes, ...additions] };
  }

  return { ...serieActuelle, saisons: saisonsFusionnees.sort((a, b) => a.numero - b.numero) };
}

module.exports = { actualiserSerie, fusionnerNouveauxEpisodes };
