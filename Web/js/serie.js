
let saisonActiveId = null;
let serieActuelle = null;

function naviguerAvecPub(destination, idContenu) {
  void idContenu;
  window.location.href = destination;
}

function parserRouteSerie() {
  const pathname = window.location.pathname.replace(/\/+$/, "");
  if (!pathname.startsWith("/series/")) {
    return {};
  }

  const segments = pathname.slice("/series/".length).split("/").filter(Boolean);
  return {
    serieSlug: segments[0] || null,
  };
}

function formaterDateSerie(serie, estFilm = false) {
  const dateVal = serie?.date || serie?.release_date || serie?.first_air_date || "";
  if (!dateVal) return "";

  const dateText = String(dateVal).trim();
  if (!dateText) return "";

  const anneeMatch = dateText.match(/^\d{4}$/);
  if (anneeMatch) {
    return `${estFilm ? "Sortie" : "Diffusion"} ${anneeMatch[0]}`;
  }

  const date = new Date(dateText);
  if (Number.isNaN(date.getTime())) {
    return `${estFilm ? "Sortie" : "Diffusion"} ${dateText}`;
  }

  return `${estFilm ? "Sortie" : "Diffusion"} ${date.getFullYear()}`;
}

async function garantirDateTmdb(serie) {
  if (!serie || serie.date || serie.release_date || serie.first_air_date) return serie;
  const tmdbId = Number(serie.tmdbId);
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) return serie;

  try {
    const type = (serie.tmdbType || serie.type || 'serie').toLowerCase();
    const requestType = type === 'film' || type === 'movie' ? 'movie' : 'tv';
    const reponse = await fetch(`/api/tmdb/metadata?ids=${tmdbId}&types=${requestType}`);
    if (!reponse.ok) return serie;
    const body = await reponse.json();
    const meta = body.results?.[tmdbId];
    const dateValue = meta && (meta.date || meta.release_date || meta.first_air_date);
    if (dateValue) {
      serie.date = dateValue;
      if (serie.type === 'film') serie.release_date = dateValue;
      else serie.first_air_date = dateValue;
    }
  } catch (error) {
    console.warn('Impossible de récupérer la date TMDB pour la fiche:', error);
  }

  return serie;
}

async function chargerFicheSerie() {
  const params = new URLSearchParams(window.location.search);
  const serieId = params.get("id");
  const routeInfo = parserRouteSerie();

  const titreEl = document.getElementById("serie-titre");
  const synopsisEl = document.getElementById("serie-synopsis");
  const afficheEl = document.getElementById("serie-affiche");
  const typeBadgeEl = document.getElementById("serie-type-badge");
  const metaBadgeEl = document.getElementById("serie-meta-badge");
  const genresEl = document.getElementById("serie-genres");
  const statsEl = document.getElementById("serie-stats");
  const dateEl = document.getElementById("serie-date");
  const countEl = document.getElementById("detail-count");
  const detailHero = document.querySelector(".detail-hero");
  const episodesSection = document.getElementById("episodes-section");

  if (!serieId && !routeInfo.serieSlug) {
    titreEl.textContent = "Série introuvable";
    typeBadgeEl.textContent = "Contenu";
    metaBadgeEl.textContent = "Indisponible";
    return;
  }

  const identifier = routeInfo.serieSlug || serieId;
  let serie = null;
  try {
    serie = await chargerSerieCiblee(identifier);
  } catch (error) {
    console.warn("Chargement ciblé indisponible:", error);
  }

  if (!serie) {
    titreEl.textContent = "Série introuvable";
    typeBadgeEl.textContent = "Contenu";
    metaBadgeEl.textContent = "Indisponible";
    return;
  }

  await garantirDateTmdb(serie);
  serieActuelle = serie;
  const estFilm = (serie.type || "").toLowerCase() === "film"
    || ((!serie.saisons || serie.saisons.length === 0) && (serie.videoUrl || "").trim() !== "");
  if (window.chargerDetailsSerie) window.chargerDetailsSerie(serie, estFilm);

  const imageUrl = serie.miniature && serie.miniature.trim() !== ""
    ? serie.miniature
    : "/assets/og.png";
  const totalSaisons = Array.isArray(serie.saisons) ? serie.saisons.length : 0;
  const totalEpisodes = Array.isArray(serie.saisons)
    ? serie.saisons.reduce((total, saison) => total + (Array.isArray(saison.episodes) ? saison.episodes.length : 0), 0)
    : 0;

  titreEl.textContent = serie.titre;
  typeBadgeEl.textContent = estFilm ? "Film" : "Série";
  metaBadgeEl.textContent = estFilm ? "Disponible maintenant" : `${totalSaisons} saison${totalSaisons > 1 ? "s" : ""}`;
  genresEl.textContent = (serie.genres || []).join(" • ");
  statsEl.textContent = estFilm ? "Film • 1 vidéo" : `${totalEpisodes} épisode${totalEpisodes > 1 ? "s" : ""}`;
  const dateAffichee = formaterDateSerie(serie, estFilm);
  if (dateEl) {
    dateEl.textContent = dateAffichee || (estFilm ? "Sortie inconnue" : "Diffusion inconnue");
  }
  countEl.textContent = estFilm ? "Film disponible" : `${totalSaisons} saison${totalSaisons > 1 ? "s" : ""} • ${totalEpisodes} épisode${totalEpisodes > 1 ? "s" : ""}`;
  synopsisEl.textContent = serie.synopsis || "Aucun synopsis disponible pour le moment.";
  afficheEl.src = imageUrl;
  afficheEl.alt = serie.titre;
  detailHero?.classList.remove("is-loading");
  episodesSection?.classList.remove("is-loading");
  window.dispatchEvent(new CustomEvent("firstseries-content-ready", { detail: { serie } }));
  afficherOngletsSaisons(serie, estFilm);
  mettreAJourBoutonsSerie(serie, estFilm);
}

function mettreAJourBoutonsSerie(serie, estFilm = false) {
  const btnPlay = document.getElementById("btn-play-premier-episode");
  const btnShare = document.getElementById("btn-share-serie");

  if (!btnPlay || !btnShare) return;

  btnPlay.textContent = estFilm ? "Lire le film" : "Lire le premier épisode";
  if (estFilm) {
    if (!serie.videoUrl || serie.videoUrl.trim() === "") {
      btnPlay.disabled = true;
    } else {
      btnPlay.disabled = false;
      btnPlay.addEventListener("click", () => {
        naviguerAvecPub(urlSerie(serie), serie.id);
      });
    }
  } else {
    const premier = obtenirPremierEpisode(serie);
    btnPlay.disabled = !premier;
    if (premier) {
      btnPlay.addEventListener("click", () => {
        naviguerAvecPub(urlEpisode(serie, premier.saison, premier.episode), premier.episode.id);
      });
    }
  }

  btnShare.disabled = false;
  btnShare.addEventListener("click", async () => {
    const url = `${window.location.origin}${urlSerie(serie)}`;
    const title = `Regarde ${serie.titre} sur FirstSeries Streaming`;
    const text = `Découvre ${(serie.type || "").toLowerCase() === "film" ? "le film" : "la série"} ${serie.titre} sur FirstSeries Streaming.`;

    if (navigator.share) {
      navigator.share({ title, text, url }).catch(() => {});
      return;
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(url);
        alert("Lien copié dans le presse-papiers.");
        return;
      } catch (error) {
      }
    }

    prompt("Copie ce lien pour partager le contenu :", url);
  });
}

function obtenirPremierEpisode(serie) {
  if (!serie || !Array.isArray(serie.saisons) || serie.saisons.length === 0) {
    return null;
  }

  const premiereSaison = [...serie.saisons].sort((a, b) => a.numero - b.numero)[0];
  if (!premiereSaison || !Array.isArray(premiereSaison.episodes) || premiereSaison.episodes.length === 0) {
    return null;
  }

  const premierEpisode = [...premiereSaison.episodes].sort((a, b) => a.numero - b.numero)[0];
  return { saison: premiereSaison, episode: premierEpisode };
}

function buildVideoUrl(serieId, saisonId, episodeId, type) {
  return "/app.html";
}

function afficherOngletsSaisons(serie, estFilm = false) {
  const tabsEl = document.getElementById("saisons-tabs");
  tabsEl.innerHTML = "";

  if (estFilm) {
    document.getElementById("episodes-list").innerHTML = "<p>Film disponible.</p>";
    return;
  }

  if (!serie.saisons || serie.saisons.length === 0) {
    document.getElementById("episodes-list").innerHTML = "<p>Aucun épisode pour le moment.</p>";
    return;
  }

  serie.saisons.forEach((saison, index) => {
    const onglet = document.createElement("button");
    onglet.className = "saison-tab";
    onglet.textContent = `Saison ${saison.numero}`;
    onglet.dataset.saisonId = saison.id;
    onglet.setAttribute("role", "tab");
    onglet.setAttribute("aria-controls", "episodes-list");

    onglet.addEventListener("click", () => {
      saisonActiveId = saison.id;
      mettreAJourOngletsActifs();
      afficherEpisodes(saison);
    });

    tabsEl.appendChild(onglet);

    if (index === 0) {
      saisonActiveId = saison.id;
    }
  });

  mettreAJourOngletsActifs();
  const premiereSaison = serie.saisons.find((s) => s.id === saisonActiveId);
  afficherEpisodes(premiereSaison);
}

function mettreAJourOngletsActifs() {
  document.querySelectorAll(".saison-tab").forEach((tab) => {
    const actif = tab.dataset.saisonId === saisonActiveId;
    tab.classList.toggle("active", actif);
    tab.setAttribute("aria-selected", String(actif));
    tab.tabIndex = actif ? 0 : -1;
  });
}

function afficherEpisodes(saison) {
  const listeEl = document.getElementById("episodes-list");
  listeEl.innerHTML = "";
  listeEl.setAttribute("aria-busy", "false");

  if (!saison || saison.episodes.length === 0) {
    listeEl.innerHTML = "<p>Aucun épisode dans cette saison.</p>";
    return;
  }

  const lectures = typeof lireLecturesEnCours === "function" ? lireLecturesEnCours() : [];

  saison.episodes.forEach((episode) => {
    const ligne = document.createElement("button");
    ligne.type = "button";
    ligne.className = "episode-row";
    ligne.addEventListener("click", () => {
      naviguerAvecPub(urlEpisode(serieActuelle, saison, episode), episode.id);
    });

    const visuel = document.createElement("span");
    visuel.className = "episode-visual";

    const image = document.createElement("img");
    image.className = "episode-thumbnail";
    image.src = episode.miniature || serieActuelle.miniature || serieActuelle.affiche || "/assets/og.png";
    image.alt = "";
    image.loading = "lazy";

    const play = document.createElement("span");
    play.className = "episode-play";
    play.setAttribute("aria-hidden", "true");
    play.textContent = "▶";
    visuel.append(image, play);

    const contenu = document.createElement("span");
    contenu.className = "episode-content";

    const meta = document.createElement("span");
    meta.className = "episode-meta";
    const numero = document.createElement("span");
    numero.className = "episode-numero";
    numero.textContent = `Épisode ${episode.numero}`;
    meta.appendChild(numero);

    const titre = document.createElement("span");
    titre.className = "episode-titre";
    titre.textContent = episode.titre || `Épisode ${episode.numero}`;

    const synopsis = document.createElement("span");
    synopsis.className = "episode-synopsis";
    synopsis.textContent = episode.synopsis || "Découvre la suite de la série dans cet épisode.";

    const lecture = lectures.find((item) => String(item.episodeId) === String(episode.id));
    if (lecture) {
      const progression = document.createElement("span");
      progression.className = "episode-progress";
      const barre = document.createElement("span");
      const pourcentage = Number(lecture.duration) > 0
        ? Number(lecture.currentTime || 0) / Number(lecture.duration) * 100
        : 0;
      barre.style.width = `${Math.max(0, Math.min(100, pourcentage))}%`;
      progression.appendChild(barre);
      visuel.appendChild(progression);
      ligne.classList.add("has-progress");
    }

    const action = document.createElement("span");
    action.className = "episode-action";
    action.textContent = lecture ? "Reprendre" : "Regarder";

    contenu.append(meta, titre, synopsis);
    ligne.append(visuel, contenu, action);

    listeEl.appendChild(ligne);
  });
  window.dispatchEvent(new CustomEvent("firstseries-season-ready", { detail: { serie: serieActuelle, saison } }));
}

document.addEventListener("DOMContentLoaded", chargerFicheSerie);
