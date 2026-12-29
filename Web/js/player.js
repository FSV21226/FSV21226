
function appliquerLuminositeHls(video, value) {
  const parsed = Number(value);
  const percentage = Number.isFinite(parsed) ? Math.min(200, Math.max(100, parsed)) : 100;
  video.style.filter = `brightness(${percentage / 100})`;
  return percentage;
}

// Keep HLS buffered underneath the intro; reveal it only once a frame is ready.
function preparerIntroHls(shell, video) {
  const overlay = document.createElement("div");
  overlay.className = "fs-brand-intro";
  overlay.hidden = true;
  const intro = document.createElement("video");
  intro.src = "/assets/firstseries-intro-1080p.mp4";
  intro.preload = "auto";
  intro.playsInline = true;
  const resume = document.createElement("button");
  resume.type = "button";
  resume.textContent = "Lancer la lecture";
  resume.hidden = true;
  overlay.append(intro, resume);
  shell.append(overlay);
  let phase = "waiting";
  let disposed = false;
  let frameId;
  let stallTimer;
  const reveal = () => {
    if (disposed || phase !== "handoff") return;
    phase = "done";
    overlay.remove();
    shell.classList.remove("has-brand-intro");
  };
  const play = (media) => {
    resume.hidden = true;
    if (media === intro) {
      clearTimeout(stallTimer);
      stallTimer = setTimeout(handoff, 15000);
    }
    media.play().catch(() => {
      if (!disposed) {
        clearTimeout(stallTimer);
        resume.hidden = false;
      }
    });
  };
  const handoff = () => {
    if (disposed || phase === "handoff" || phase === "done") return;
    clearTimeout(stallTimer);
    intro.pause();
    phase = "handoff";
    if (video.requestVideoFrameCallback) frameId = video.requestVideoFrameCallback(reveal);
    play(video);
  };
  const start = () => {
    if (disposed || phase !== "waiting" || video.seeking || video.readyState < 3) return;
    phase = "intro";
    overlay.hidden = false;
    shell.classList.add("has-brand-intro");
    intro.volume = video.volume;
    intro.muted = video.muted;
    if (intro.error) handoff();
    else {
      play(intro);
    }
  };
  const playing = () => {
    if (!video.requestVideoFrameCallback) reveal();
  };
  resume.onclick = () => play(phase === "intro" ? intro : video);
  intro.addEventListener("ended", handoff);
  intro.addEventListener("error", () => { if (phase === "intro") handoff(); });
  video.addEventListener("canplay", start);
  video.addEventListener("playing", playing);
  return {
    pending: () => phase !== "done" && !disposed,
    activeVideo: () => phase === "intro" && !disposed ? intro : video,
    start,
    dispose() {
      disposed = true;
      clearTimeout(stallTimer);
      if (frameId !== undefined) video.cancelVideoFrameCallback?.(frameId);
      video.removeEventListener("canplay", start);
      video.removeEventListener("playing", playing);
      intro.pause();
      intro.removeAttribute("src");
      intro.load();
      overlay.remove();
      shell.classList.remove("has-brand-intro");
    },
  };
}

function construireUrlCineSrc(tmdbId, type, saisonNumero, episodeNumero) {
  const id = Number(tmdbId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const params = new URLSearchParams({ quality: "1080", autonext: "false" });
  if (type === "film") return `https://cinesrc.st/embed/movie/${id}?${params}`;
  const season = Number(saisonNumero);
  const episode = Number(episodeNumero);
  if (type !== "serie" || saisonNumero == null || saisonNumero === "" ||
      !Number.isSafeInteger(season) || season < 0 || !Number.isSafeInteger(episode) || episode <= 0) return null;
  params.set("s", String(season));
  params.set("e", String(episode));
  return `https://cinesrc.st/embed/tv/${id}?${params}`;
}

function construireUrlMoStream(tmdbId, type, saisonNumero, episodeNumero) {
  const id = Number(tmdbId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const params = new URLSearchParams({ tmdb: String(id) });
  if (type === "film") return `https://mostream.us/embed.php?${params}`;
  const season = Number(saisonNumero);
  const episode = Number(episodeNumero);
  if (type !== "serie" || saisonNumero == null || saisonNumero === "" ||
      !Number.isSafeInteger(season) || season < 0 || !Number.isSafeInteger(episode) || episode <= 0) return null;
  params.set("s", String(season));
  params.set("e", String(episode));
  return `https://mostream.us/embed.php?${params}`;
}

function construireUrlFrembed(tmdbId, type, saisonNumero, episodeNumero) {
  const id = Number(tmdbId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const params = new URLSearchParams({ id: String(id), version: "VF" });
  if (type === "film") return `https://frembed.surf/films?${params}`;
  const season = Number(saisonNumero);
  const episode = Number(episodeNumero);
  if (type !== "serie" || saisonNumero == null || saisonNumero === "" ||
      !Number.isSafeInteger(season) || season < 0 || !Number.isSafeInteger(episode) || episode <= 0) return null;
  params.set("sa", String(season));
  params.set("epi", String(episode));
  return `https://frembed.surf/series?${params}`;
}

function parserUrlLecture() {
  const pathname = window.location.pathname.replace(/\/+$/, "");
  if (pathname.startsWith("/movies/")) {
    return {
      isMovieRoute: true,
      serieSlug: pathname.slice("/movies/".length).split("/")[0],
    };
  }

  if (pathname.startsWith("/series/")) {
    const segments = pathname.slice("/series/".length).split("/").filter(Boolean);
    if (segments.length >= 3 && /^s\d+$/i.test(segments[1]) && /^ep\d+$/i.test(segments[2])) {
      return {
        serieSlug: segments[0],
        saisonNumero: segments[1].slice(1),
        episodeNumero: segments[2].slice(2),
      };
    }
    return {
      serieSlug: segments[0] || null,
    };
  }

  return {};
}

function texteListe(valeurs, fallback = "Non renseigné") {
  return Array.isArray(valeurs) && valeurs.length ? valeurs.join(", ") : fallback;
}

function ajouterPuceMeta(conteneur, texte, classe = "") {
  if (!texte) return;
  const puce = document.createElement("span");
  puce.className = `watch-meta-chip ${classe}`.trim();
  puce.textContent = texte;
  conteneur.appendChild(puce);
}

async function chargerInformationsEnrichies(serie, estFilm) {
  const tmdbId = Number(serie?.tmdbId);
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) return;
  try {
    const response = await fetch(`/api/tmdb/details/${estFilm ? "movie" : "tv"}/${tmdbId}`);
    if (!response.ok) return;
    const details = await response.json();
    const discovery = document.getElementById("watch-discovery");
    const metaStrip = document.getElementById("watch-meta-strip");
    const genres = document.getElementById("watch-genres");
    const tagline = document.getElementById("watch-tagline");
    const facts = document.getElementById("watch-facts");
    if (!discovery || !metaStrip || !genres || !facts) return;

    if (details.backdrop) document.body.style.setProperty("--watch-backdrop-image", `url("${details.backdrop.replace(/\"/g, "%22")}")`);
    if (details.tagline && tagline) { tagline.textContent = `« ${details.tagline} »`; tagline.hidden = false; }

    metaStrip.replaceChildren();
    const annee = String(details.releaseDate || serie.date || "").slice(0, 4);
    ajouterPuceMeta(metaStrip, annee, "is-year");
    ajouterPuceMeta(metaStrip, details.runtime ? `${details.runtime} min` : "");
    ajouterPuceMeta(metaStrip, details.rating > 0 ? `★ ${details.rating.toFixed(1)}/10` : "", "is-rating");
    ajouterPuceMeta(metaStrip, details.certification ? `${details.certification}${/^\d+$/.test(details.certification) ? "+" : ""}` : "", "is-certification");
    if (!estFilm) ajouterPuceMeta(metaStrip, `${details.seasons || serie.saisons?.length || 0} saison${(details.seasons || serie.saisons?.length || 0) > 1 ? "s" : ""}`);
    if (!estFilm && details.episodes) ajouterPuceMeta(metaStrip, `${details.episodes} épisodes`);

    genres.replaceChildren(...(details.genres || serie.genres || []).map((nom) => {
      const element = document.createElement("span");
      element.textContent = nom;
      return element;
    }));

    const statusFr = { Released: "Sorti", "Returning Series": "En cours", Ended: "Terminée", "Post Production": "Postproduction", Planned: "Prévu", Canceled: "Annulé" }[details.status] || details.status;
    const dateSortie = details.releaseDate ? new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" }).format(new Date(details.releaseDate)) : "Non renseignée";
    const lignes = [
      [estFilm ? "Réalisateur" : "Création", details.director || "Non renseigné"],
      ["Titre original", details.originalTitle || details.title || serie.titre],
      ["Date de sortie", dateSortie],
      ["Statut", statusFr || "Non renseigné"],
      ["Pays de production", texteListe(details.productionCountries)],
      ["Sociétés de production", texteListe(details.productionCompanies)],
      ["Langues", texteListe(details.spokenLanguages)],
      ["Mots-clés", texteListe(details.keywords)],
    ];
    facts.replaceChildren(...lignes.map(([label, value]) => {
      const item = document.createElement("div");
      item.className = "watch-fact";
      const titre = document.createElement("span");
      titre.textContent = label;
      const contenu = document.createElement("strong");
      contenu.textContent = value;
      item.append(titre, contenu);
      return item;
    }));

    const tmdbLink = document.getElementById("watch-tmdb-link");
    if (tmdbLink) tmdbLink.href = details.tmdbUrl || `https://www.themoviedb.org/${estFilm ? "movie" : "tv"}/${tmdbId}`;

    const castSection = document.getElementById("watch-cast-section");
    const castTrack = document.getElementById("watch-cast-track");
    if (castSection && castTrack && details.cast?.length) {
      castTrack.replaceChildren(...details.cast.map((personne) => {
        const carte = document.createElement("article");
        carte.className = "watch-cast-card";
        if (personne.photo) {
          const photo = document.createElement("img");
          photo.src = personne.photo;
          photo.alt = personne.name;
          photo.loading = "lazy";
          photo.decoding = "async";
          carte.appendChild(photo);
        } else {
          const initiale = document.createElement("span");
          initiale.className = "watch-cast-placeholder";
          initiale.textContent = personne.name?.charAt(0) || "?";
          carte.appendChild(initiale);
        }
        const nom = document.createElement("strong");
        nom.textContent = personne.name;
        const role = document.createElement("span");
        role.textContent = personne.character || "Rôle non renseigné";
        carte.append(nom, role);
        return carte;
      }));
      const count = document.getElementById("watch-cast-count");
      if (count) count.textContent = `${details.cast.length} personnes`;
      castSection.hidden = false;
    }

    const videos = document.getElementById("watch-videos");
    const gallery = document.getElementById("watch-gallery");
    const mediaSection = document.getElementById("watch-media-section");
    if (videos && details.videos?.length) {
      videos.replaceChildren(...details.videos.slice(0, 3).map((video) => {
        const lien = document.createElement("a");
        lien.className = "watch-video-card";
        lien.href = `https://www.youtube.com/watch?v=${encodeURIComponent(video.key)}`;
        lien.target = "_blank";
        lien.rel = "noopener";
        const image = document.createElement("img");
        image.src = `https://i.ytimg.com/vi/${encodeURIComponent(video.key)}/hqdefault.jpg`;
        image.alt = "";
        image.loading = "lazy";
        const play = document.createElement("span");
        play.textContent = "▶";
        const titre = document.createElement("strong");
        titre.textContent = video.name || "Bande-annonce";
        lien.append(image, play, titre);
        return lien;
      }));
    }
    if (gallery && details.images?.length) {
      gallery.replaceChildren(...details.images.slice(0, 6).map((url, index) => {
        const image = document.createElement("img");
        image.src = url;
        image.alt = `Image ${index + 1} de ${details.title || serie.titre}`;
        image.loading = "lazy";
        image.decoding = "async";
        return image;
      }));
    }
    if (mediaSection && (details.videos?.length || details.images?.length)) mediaSection.hidden = false;
    discovery.hidden = false;
  } catch (error) {
    console.warn("Informations TMDB indisponibles:", error);
  }
}

async function chargerLecteur() {
  const params = new URLSearchParams(window.location.search);
  const serieId = params.get("serie");
  const saisonId = params.get("saison");
  const episodeId = params.get("episode");
  const type = params.get("type");
  const routeInfo = parserUrlLecture();

  const container = document.getElementById("player-container");
  const episodeTitreEl = document.getElementById("episode-titre");
  const synopsisEl = document.getElementById("serie-synopsis-player");
  const retourEl = document.getElementById("retour-serie");
  const prevButton = document.getElementById("btn-prev-episode");
  const nextButton = document.getElementById("btn-next-episode");
  const langSwitchEl = document.getElementById("lang-switch");
  const playerSwitchEl = document.getElementById("player-switch");
  const hlsQualityEl = document.getElementById("hls-quality");
  const hlsSourceEl = document.getElementById("hls-source");

  if (!serieId && !routeInfo.serieSlug) {
    episodeTitreEl.textContent = "Contenu introuvable";
    return;
  }

  const identifier = routeInfo.serieSlug || serieId;
  let serie = null;
  let donnees = { series: [] };
  try {
    serie = await chargerSerieCiblee(identifier);
    donnees.series = [serie];
  } catch (error) {
    console.warn("Chargement ciblé indisponible:", error);
  }
  if (!serie) {
    episodeTitreEl.textContent = "Contenu introuvable";
    return;
  }

  const estFilm = routeInfo.isMovieRoute || type === "film" || (serie.type || "").toLowerCase() === "film";
  chargerInformationsEnrichies(serie, estFilm);
  let episode = null;
  let saison = null;
  let saisonEpisodes = [];
  let currentIndex = -1;

  if (!estFilm) {
    if ((!saisonId || !episodeId) && !(routeInfo.saisonNumero && routeInfo.episodeNumero)) {
      episodeTitreEl.textContent = "Épisode introuvable";
      return;
    }

    saison = routeInfo.saisonNumero ? trouverSaisonParNumero(serie, routeInfo.saisonNumero) : null;
    if (!saison) {
      saison = saisonId ? trouverSaison(serie, saisonId) : null;
    }
    if (!saison) {
      episodeTitreEl.textContent = "Saison introuvable";
      return;
    }

    episode = routeInfo.episodeNumero ? trouverEpisodeParNumero(saison, routeInfo.episodeNumero) : null;
    if (!episode) {
      episode = episodeId ? trouverEpisode(saison, episodeId) : null;
    }
    if (!episode) {
      episodeTitreEl.textContent = "Épisode introuvable";
      return;
    }

    saisonEpisodes = serie.saisons
      .slice()
      .sort((a, b) => a.numero - b.numero)
      .flatMap((s) => {
        return (s.episodes || [])
          .slice()
          .sort((a, b) => a.numero - b.numero)
          .map((ep) => ({
            serieId: serie.id,
            saisonId: s.id,
            episodeId: ep.id,
            saisonNumero: s.numero,
            episodeNumero: ep.numero,
            titre: ep.titre,
            estFilm: false,
          }));
      });

    currentIndex = saisonEpisodes.findIndex((item) => item.saisonId === saison.id && item.episodeId === episode.id);
  }

  window.dispatchEvent(new CustomEvent("firstseries-content-ready", { detail: { serie, saison, episode } }));

  (async function continuerLecture() {
      if (window.firstseriesProgressReady) await window.firstseriesProgressReady;
      let derniereSauvegardeProgression = 0;
      let hlsInstance = null;
      let disposeHlsUi = null;
      let preferredPlayer = "hls";
      try { preferredPlayer = localStorage.getItem("fs_player_preference") || "hls"; } catch (_) {}
      let playerChoiceVersion = 0;
      const rememberPlayer = (name) => {
        playerChoiceVersion += 1;
        preferredPlayer = name;
        try { localStorage.setItem("fs_player_preference", name); } catch (_) {}
      };
      let hlsIntro = null;
      let hlsStartupTimer = null;
      let hlsNetworkFailures = 0;
      let premiumHlsSources = [];
      let hlsSourceIndex = 0;
      let failedHlsSourceUrls = new Set();
      let hlsPlaybackAttempt = 0;
      let playerOptions = { vidzy: null, vidrock: null, cinesrc: null, frembed: null, mostream: null, hls: null };

      function basculerVersVidzy() {
        const fallbackUrl = playerOptions.vidzy || playerOptions.vidrock;
        if (!fallbackUrl) {
          container.innerHTML = "<p>Aucune source vidéo disponible.</p>";
          return;
        }
        nettoyerLecteurHls();
        mettreAJourBoutonsLecteur(playerOptions, playerOptions.vidzy ? "vidzy" : "vidrock");
        afficherLecteurVideo(fallbackUrl);
      }

      if (estFilm) {
        episodeTitreEl.textContent = `${serie.titre}`;
        synopsisEl.textContent = serie.synopsis;
        retourEl.href = "/app.html";
        retourEl.textContent = "← Retour au catalogue";
        if (prevButton) prevButton.style.display = "none";
        if (nextButton) nextButton.style.display = "none";
        const videoUrl = (serie.videoUrl || "").trim();
        if (serie.tmdbId) {
          playerOptions.vidzy = construireUrlVidzy(serie.tmdbId, "film");
          playerOptions.vidrock = construireUrlVidrock(serie.tmdbId, "film");
          playerOptions.frembed = construireUrlFrembed(serie.tmdbId, "film");
          playerOptions.cinesrc = construireUrlCineSrc(serie.tmdbId, "film");
          playerOptions.mostream = construireUrlMoStream(serie.tmdbId, "film");
          playerSwitchEl?.querySelectorAll('.player-btn:not([data-player="hls"])')
            .forEach((button) => {
              button.onclick = () => {
                const selected = button.dataset.player;
                rememberPlayer(selected);
                mettreAJourBoutonsLecteur(playerOptions, selected);
                afficherLecteurVideo(playerOptions[selected]);
              };
            });
        }
        enregistrerLectureEnCours({
          serieId: serie.id,
          type: "film",
          serieTitle: serie.titre,
          titre: serie.titre,
          imageUrl: serie.miniature || serie.affiche || "/assets/og.png",
        });
        demarrerLecturePrioritaireHls(videoUrl);
        return;
      }

      episodeTitreEl.textContent = `${serie.titre} — S${saison.numero}E${episode.numero} — ${episode.titre}`;
      synopsisEl.textContent = serie.synopsis;
      retourEl.href = urlSerie(serie);

      if (prevButton) {
        const previous = currentIndex > 0 ? saisonEpisodes[currentIndex - 1] : null;
        prevButton.disabled = !previous;
        prevButton.addEventListener("click", () => {
          if (!previous) return;
          supprimerLectureEnCours(serie.id, saison.id, episode.id, "serie");
          window.location.href = buildEpisodeUrl(previous);
        });
      }

      if (nextButton) {
        const next = currentIndex >= 0 && currentIndex < saisonEpisodes.length - 1 ? saisonEpisodes[currentIndex + 1] : null;
        nextButton.disabled = !next;
        nextButton.addEventListener("click", () => {
          if (!next) return;
          supprimerLectureEnCours(serie.id, saison.id, episode.id, "serie");
          window.location.href = buildEpisodeUrl(next);
        });
      }

      enregistrerLectureEnCours({
        serieId: serie.id,
        saisonId: saison.id,
        episodeId: episode.id,
        type: "serie",
        serieTitle: serie.titre,
        titre: episode.titre,
        saisonNumero: saison.numero,
        episodeNumero: episode.numero,
        imageUrl: serie.miniature || serie.affiche || "/assets/og.png",
      });

      const videoUrl = (episode.videoUrl || "").trim();

      const embedCode = (episode.embedCode || "").trim();
      const vromovId = (episode.vromovId || "").trim();

      function buildEpisodeUrl(item) {
        if (!item) return "#";
        const serieItem = trouverSerie(donnees, item.serieId);
        if (!serieItem) return "#";
        if (item.type === "film" || item.estFilm) {
          return urlSerie(serieItem);
        }
        const saisonItem = trouverSaison(serieItem, item.saisonId);
        const episodeItem = saisonItem ? trouverEpisode(saisonItem, item.episodeId) : null;
        return episodeItem ? urlEpisode(serieItem, saisonItem, episodeItem) : urlSerie(serieItem);
      }

      function enregistrerLectureEnCours(watched) {
        const lectures = lireLecturesEnCours();
        const dejaPresentIndex = lectures.findIndex((item) =>
          item.serieId === watched.serieId &&
          item.saisonId === watched.saisonId &&
          item.episodeId === watched.episodeId &&
          item.type === watched.type
        );
        const lecture = {
          ...(dejaPresentIndex !== -1 ? lectures[dejaPresentIndex] : {}),
          ...watched,
          timestamp: Date.now(),
        };
        // Le serveur conserve une seule lecture par titre, pas par épisode.
        for (let index = lectures.length - 1; index >= 0; index -= 1) {
          if (lectures[index].serieId === watched.serieId) lectures.splice(index, 1);
        }
        lectures.unshift(lecture);
        sauvegarderLecturesEnCours(lectures.slice(0, 12));
      }

      function sauvegarderProgressionLecture(position, duration, force = false) {
        if (!Number.isFinite(position) || !Number.isFinite(duration) || duration <= 0) return;
        const maintenant = Date.now();
        if (!force && maintenant - derniereSauvegardeProgression < 10000) return;
        derniereSauvegardeProgression = maintenant;
        const lectures = lireLecturesEnCours();
        const index = lectures.findIndex((item) =>
          item.serieId === serie.id &&
          (item.saisonId || "") === (saison?.id || "") &&
          (item.episodeId || "") === (episode?.id || "") &&
          item.type === (estFilm ? "film" : "serie")
        );
        if (index === -1) return;
        lectures[index] = { ...lectures[index], currentTime: position, duration, timestamp: maintenant };
        sauvegarderLecturesEnCours(lectures);
      }

      function bloquerOuverturePage(event) {
        const cible = event.target;
        if (!cible) return;

        const elementClic = cible.closest("a, button, [onclick]");
        if (!elementClic) return;

        event.preventDefault();
        event.stopPropagation();
      }

      function detecterUrlsLangue(url) {
        const match = (url || "").match(/^(https:\/\/vidzy\.org\/(?:movie|serie)\/.+)\/(vf|vostfr)(?:[?#].*)?$/i);
        if (!match) return null;
        const base = match[1];
        return {
          vf: `${base}/vf`,
          vostfr: `${base}/vostfr`,
        };
      }

      function ajouterOptionsVidzy(url) {
        if (!/^https:\/\/vidzy\.org\//i.test(url)) return url;
        try {
          const parsedUrl = new URL(url);
          parsedUrl.searchParams.set("autoplay", "1");
          parsedUrl.searchParams.set("color", "2b7fff");
          if (/^\/serie\//i.test(parsedUrl.pathname)) {
            parsedUrl.searchParams.set("autonext", "1");
          }
          return parsedUrl.href;
        } catch (error) {
          return url;
        }
      }

      function estUrlVidrock(url) {
        return /^https:\/\/vidrock\.ru\//i.test((url || "").trim());
      }

      function construireUrlVidzy(tmdbId, type, saisonNumero, episodeNumero) {
        if (!tmdbId) return null;
        const id = Number(tmdbId);
        if (!Number.isFinite(id) || id <= 0) return null;
        if (type === "film") {
          return `https://vidzy.org/movie/${encodeURIComponent(id)}/vf?autoplay=1&color=2b7fff`;
        }
        if (type === "serie" && Number.isFinite(Number(saisonNumero)) && Number.isFinite(Number(episodeNumero))) {
          return `https://vidzy.org/serie/${encodeURIComponent(id)}/${encodeURIComponent(saisonNumero)}/${encodeURIComponent(episodeNumero)}/vf?autoplay=1&autonext=1&color=2b7fff`;
        }
        return null;
      }

      function construireUrlVidrock(tmdbId, type, saisonNumero, episodeNumero) {
        if (!tmdbId) return null;
        const id = Number(tmdbId);
        if (!Number.isFinite(id) || id <= 0) return null;
        if (type === "film") {
          return `https://vidrock.ru/movie/${encodeURIComponent(id)}`;
        }
        if (type === "serie" && Number.isFinite(Number(saisonNumero)) && Number.isFinite(Number(episodeNumero))) {
          return `https://vidrock.ru/tv/${encodeURIComponent(id)}/${encodeURIComponent(saisonNumero)}/${encodeURIComponent(episodeNumero)}`;
        }
        return null;
      }

      function afficherSwitchLangue(urls, langueActuelle) {
        if (!langSwitchEl) return;
        langSwitchEl.hidden = false;
        langSwitchEl.querySelectorAll(".lang-btn").forEach((btn) => {
          const langue = btn.dataset.lang;
          btn.classList.toggle("active", langue === langueActuelle);
          btn.onclick = () => {
            if (langue === langueActuelle) return;
            afficherLecteurVideo(urls[langue]);
          };
        });
      }

      function masquerSwitchLangue() {
        if (langSwitchEl) langSwitchEl.hidden = true;
      }

      function mettreAJourBoutonsLecteur(options, activePlayer) {
        if (!playerSwitchEl) return;
        playerSwitchEl.hidden = false;

        playerSwitchEl.querySelectorAll(".player-btn").forEach((btn) => {
          const playerName = btn.dataset.player;
          const available = Boolean(options[playerName]);
          btn.hidden = false;
          btn.disabled = !available;
          btn.title = available ? "" : "Source indisponible pour ce contenu";
          const active = playerName === activePlayer;
          btn.classList.toggle("active", active);
          btn.setAttribute("aria-pressed", String(active));
        });
      }

      function nettoyerLecteurHls() {
        disposeHlsUi?.();
        disposeHlsUi = null;
        container.querySelector("video")?.pause();
        hlsIntro?.dispose();
        hlsIntro = null;
        hlsPlaybackAttempt += 1;
        if (hlsStartupTimer) {
          clearTimeout(hlsStartupTimer);
          hlsStartupTimer = null;
        }
        if (hlsInstance) {
          try { hlsInstance.destroy(); } catch (_) {}
          hlsInstance = null;
        }
        if (hlsQualityEl) hlsQualityEl.hidden = true;
      }

      function essayerSourceHlsSuivante(source) {
        failedHlsSourceUrls.add(source?.url);
        const nextIndex = premiumHlsSources.findIndex((candidate) => !failedHlsSourceUrls.has(candidate.url));
        if (nextIndex < 0) return false;
        hlsSourceIndex = nextIndex;
        const nextSource = premiumHlsSources[nextIndex];
        playerOptions.hls = nextSource.url;
        if (hlsSourceEl) hlsSourceEl.value = String(nextIndex);
        afficherLecteurHls(nextSource);
        return true;
      }

      function afficherLecteurHls(source) {
        nettoyerLecteurHls();
        const playbackAttempt = hlsPlaybackAttempt;
        const shell = document.createElement("div");
        shell.className = "fs-hls-player is-loading";
        const icons = {
          play: '<path d="m8 5 11 7-11 7Z"/>', pause: '<path d="M8 5v14M16 5v14"/>',
          back: '<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6"/>',
          forward: '<path d="M21 10a9 9 0 1 0-2 8M21 4v6h-6"/>',
          volume: '<path d="m11 5-6 4H2v6h3l6 4ZM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
          mute: '<path d="m11 5-6 4H2v6h3l6 4Zm6 4 5 6m0-6-5 6"/>',
          settings: '<path d="M4 7h9m4 0h3M4 17h3m4 0h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
          captions: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 10h3m4 0h3M7 14h2m3 0h5"/>',
          fullscreen: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
          next: '<path d="m5 5 11 7-11 7Zm14 0v14"/>',
        };
        const setIcon = (button, name) => {
          button.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
        };
        const video = document.createElement("video");
        video.controls = false;
        video.autoplay = false;
        video.playsInline = true;
        video.preload = "auto";
        video.className = "video-player";

        const loader = document.createElement("div");
        loader.className = "fs-hls-loader";
        loader.innerHTML = '<span class="fs-hls-spinner" aria-hidden="true"></span><strong>Chargement de votre titre…</strong>';

        const errorPanel = document.createElement("div");
        errorPanel.className = "fs-hls-error";
        errorPanel.hidden = true;
        const errorText = document.createElement("p");
        const retryButton = document.createElement("button");
        retryButton.type = "button";
        retryButton.textContent = "Réessayer";
        errorPanel.append(errorText, retryButton);

        const centerPlay = document.createElement("button");
        centerPlay.type = "button";
        centerPlay.className = "fs-hls-center-play";
        centerPlay.setAttribute("aria-label", "Lire la vidéo");
        setIcon(centerPlay, "play");

        const controls = document.createElement("div");
        controls.className = "fs-hls-controls";
        const heading = document.createElement("div");
        heading.className = "fs-hls-heading";
        const title = document.createElement("strong");
        title.textContent = serie.titre;
        const detail = document.createElement("span");
        detail.textContent = estFilm ? "FIRSTSERIES" : `Saison ${saison.numero} · Épisode ${episode.numero}`;
        const brand = document.createElement("span");
        brand.className = "fs-hls-brand";
        brand.textContent = "FIRSTSERIES";
        heading.append(brand, title, detail);
        const progress = document.createElement("input");
        progress.type = "range";
        progress.className = "fs-hls-progress";
        progress.min = "0";
        progress.max = "1000";
        progress.value = "0";
        progress.setAttribute("aria-label", "Position de lecture");
        const controlsRow = document.createElement("div");
        controlsRow.className = "fs-hls-controls-row";
        const playButton = document.createElement("button");
        playButton.type = "button";
        playButton.className = "fs-hls-control-btn";
        playButton.setAttribute("aria-label", "Lecture ou pause");
        setIcon(playButton, "play");
        const skipIntroButton = document.createElement("button");
        skipIntroButton.type = "button";
        skipIntroButton.className = "fs-hls-control-btn fs-hls-skip-btn fs-hls-intro-btn";
        skipIntroButton.setAttribute("aria-label", "Zapper l'intro");
        skipIntroButton.hidden = estFilm;
        skipIntroButton.textContent = "Intro";
        const rewindButton = document.createElement("button");
        rewindButton.type = "button";
        rewindButton.className = "fs-hls-control-btn fs-hls-skip-btn";
        rewindButton.setAttribute("aria-label", "Reculer de 10 secondes");
        setIcon(rewindButton, "back");
        rewindButton.title = "Reculer de 10 secondes";
        const forwardButton = document.createElement("button");
        forwardButton.type = "button";
        forwardButton.className = "fs-hls-control-btn fs-hls-skip-btn";
        forwardButton.setAttribute("aria-label", "Avancer de 10 secondes");
        setIcon(forwardButton, "forward");
        forwardButton.title = "Avancer de 10 secondes";
        const time = document.createElement("span");
        time.className = "fs-hls-time";
        time.textContent = "0:00 / 0:00";
        const volume = document.createElement("input");
        volume.type = "range";
        volume.className = "fs-hls-volume";
        volume.min = "0";
        volume.max = "1";
        volume.step = "0.05";
        volume.value = "1";
        volume.setAttribute("aria-label", "Volume");
        const quality = document.createElement("select");
        quality.className = "fs-hls-quality-select";
        quality.setAttribute("aria-label", "Qualité vidéo");
        quality.appendChild(new Option("Auto", "-1"));
        const brightnessControl = document.createElement("label");
        brightnessControl.className = "fs-hls-brightness";
        const brightnessLabel = document.createElement("span");
        brightnessLabel.textContent = "Luminosité";
        const brightnessValue = document.createElement("output");
        const brightness = document.createElement("input");
        brightness.type = "range";
        brightness.min = "100";
        brightness.max = "200";
        brightness.step = "5";
        brightness.setAttribute("aria-label", "Luminosité");
        const initialBrightness = appliquerLuminositeHls(
          video,
          localStorage.getItem("fs_hls_brightness") || "100",
        );
        brightness.value = String(initialBrightness);
        brightnessValue.textContent = `${initialBrightness}%`;
        brightnessControl.append(brightnessLabel, brightnessValue, brightness);
        const audioTrack = document.createElement("select");
        audioTrack.className = "fs-hls-track-select";
        audioTrack.setAttribute("aria-label", "Langue audio");
        audioTrack.hidden = true;
        const subtitleTrack = document.createElement("select");
        subtitleTrack.className = "fs-hls-track-select";
        subtitleTrack.setAttribute("aria-label", "Sous-titres");
        subtitleTrack.hidden = true;
        const fullscreenButton = document.createElement("button");
        fullscreenButton.type = "button";
        fullscreenButton.className = "fs-hls-control-btn";
        fullscreenButton.setAttribute("aria-label", "Plein écran");
        setIcon(fullscreenButton, "fullscreen");
        const castButton = document.createElement("button");
        castButton.type = "button";
        castButton.className = "fs-hls-control-btn fs-hls-cast-btn";
        castButton.setAttribute("aria-label", "Caster la vidéo");
        castButton.title = "Caster la vidéo";
        castButton.textContent = "⏏";
        castButton.hidden = true;
        const settingsButton = document.createElement("button");
        settingsButton.type = "button";
        settingsButton.className = "fs-hls-control-btn fs-hls-settings-btn";
        setIcon(settingsButton, "settings");
        settingsButton.setAttribute("aria-label", "Réglages audio, sous-titres et qualité");
        settingsButton.setAttribute("aria-expanded", "false");
        const settings = document.createElement("div");
        settings.className = "fs-hls-settings";
        settings.id = `hls-settings-${playbackAttempt}`;
        settingsButton.setAttribute("aria-controls", settings.id);
        settings.hidden = true;
        settings.setAttribute("role", "group");
        settings.setAttribute("aria-label", "Réglages de lecture");
        settings.append(audioTrack, subtitleTrack, quality, brightnessControl);
        const closeSettings = () => {
          settings.hidden = true;
          settingsButton.setAttribute("aria-expanded", "false");
        };
        settingsButton.onclick = () => {
          settings.hidden = !settings.hidden;
          settingsButton.setAttribute("aria-expanded", String(!settings.hidden));
          showHlsUi();
        };
        settings.addEventListener("keydown", (event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            closeSettings();
            settingsButton.focus();
          }
        });
        const muteButton = document.createElement("button");
        muteButton.type = "button";
        muteButton.className = "fs-hls-control-btn fs-hls-mute-btn";
        setIcon(muteButton, "volume");
        muteButton.setAttribute("aria-label", "Couper le son");
        muteButton.onclick = () => { video.muted = !video.muted; };
        video.addEventListener("volumechange", () => {
          setIcon(muteButton, video.muted ? "mute" : "volume");
          muteButton.setAttribute("aria-label", video.muted ? "Rétablir le son" : "Couper le son");
          muteButton.setAttribute("aria-pressed", String(video.muted));
          volume.value = String(video.volume);
        });
        const remaining = document.createElement("span");
        remaining.className = "fs-hls-remaining";
        remaining.textContent = "−0:00";
        const captionsButton = document.createElement("button");
        captionsButton.type = "button";
        captionsButton.className = "fs-hls-control-btn fs-hls-captions-btn";
        captionsButton.setAttribute("aria-label", "Audio et sous-titres");
        captionsButton.setAttribute("aria-controls", settings.id);
        setIcon(captionsButton, "captions");
        captionsButton.onclick = () => {
          settings.hidden = false;
          settingsButton.setAttribute("aria-expanded", "true");
          (subtitleTrack.hidden ? (audioTrack.hidden ? quality : audioTrack) : subtitleTrack).focus();
          showHlsUi();
        };
        const topRow = document.createElement("div");
        topRow.className = "fs-hls-timeline-heading";
        topRow.append(time);
        const next = !estFilm && currentIndex >= 0 ? saisonEpisodes[currentIndex + 1] : null;
        let nextEpisodeButton = null;
        if (next) {
          const nextButton = document.createElement("button");
          nextEpisodeButton = nextButton;
          nextButton.hidden = true;
          nextButton.type = "button";
          nextButton.className = "fs-hls-next";
          setIcon(nextButton, "next");
          nextButton.prepend(document.createTextNode("Épisode suivant "));
          nextButton.onclick = () => {
            sauvegarderProgressionLecture(video.currentTime, video.duration, true);
            window.location.href = buildEpisodeUrl(next);
          };
          topRow.append(nextButton);
        }
        settings.prepend(skipIntroButton, volume);
        const centralControls = document.createElement("div");
        centralControls.className = "fs-hls-central-controls";
        centralControls.append(rewindButton, centerPlay, forwardButton);
        const controlsGroup = [playButton, muteButton, remaining, captionsButton, settingsButton, castButton, fullscreenButton];
        controlsRow.append(...controlsGroup);
        controls.append(settings, topRow, progress, controlsRow);
        shell.append(video, heading, loader, errorPanel, centralControls, controls);
        container.replaceChildren(shell);
        const brandIntro = preparerIntroHls(shell, video);
        hlsIntro = brandIntro;
        container.setAttribute("aria-busy", "false");

        const formatTime = (seconds) => {
          if (!Number.isFinite(seconds)) return "0:00";
          const value = Math.max(0, Math.floor(seconds));
          const hours = Math.floor(value / 3600);
          const minutes = Math.floor((value % 3600) / 60);
          const remaining = String(value % 60).padStart(2, "0");
          return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${remaining}` : `${minutes}:${remaining}`;
        };
        let hlsUiHideTimer = null;
        let hlsKeyboardNavigation = false;
        const garderFocusVisible = () => hlsKeyboardNavigation && shell.contains(document.activeElement);
        const showHlsUi = () => {
          shell.classList.remove("controls-hidden");
          clearTimeout(hlsUiHideTimer);
          hlsUiHideTimer = setTimeout(() => {
            if (!video.paused && settings.hidden && !garderFocusVisible() && !shell.classList.contains("is-loading")) {
              shell.classList.add("controls-hidden");
            }
          }, 1800);
        };
        const hideHlsUi = () => {
          if (video.paused || !settings.hidden || garderFocusVisible() || shell.classList.contains("is-loading")) return;
          clearTimeout(hlsUiHideTimer);
          shell.classList.add("controls-hidden");
        };
        const hideTvUiOnPlayback = () => {
          if (window.FirstSeriesTV?.active) {
            hlsKeyboardNavigation = false;
            if (shell.contains(document.activeElement)) document.activeElement.blur();
          }
          showHlsUi();
        };
        video.addEventListener("playing", hideTvUiOnPlayback);
        const setLoading = (loading) => shell.classList.toggle("is-loading", loading);
        const showError = (message) => {
          brandIntro.dispose();
          setLoading(false);
          errorText.textContent = message;
          errorPanel.hidden = false;
          shell.classList.add("has-error");
        };
        const clearError = () => {
          errorPanel.hidden = true;
          shell.classList.remove("has-error");
        };
        const togglePlayback = () => {
          if (brandIntro.pending()) { brandIntro.start(); return; }
          if (video.paused) video.play().catch(() => {});
          else video.pause();
        };
        const handleKeyboardNavigation = (event) => {
          if (event.defaultPrevented || window.FirstSeriesTV?.active || !document.body.contains(shell) || !video) return;
          if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName || "")) return;
          if (event.target instanceof HTMLElement && ["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(event.target.tagName)) return;
          if (brandIntro.pending() && event.key.toLowerCase() !== "f") return;

          if (event.code === "Space" || event.key === " ") {
            event.preventDefault();
            togglePlayback();
          } else if (event.key === "ArrowLeft") {
            event.preventDefault();
            video.currentTime = Math.max(0, video.currentTime - 10);
          } else if (event.key === "ArrowRight") {
            event.preventDefault();
            video.currentTime = Math.min(video.duration || video.currentTime, video.currentTime + 10);
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            video.volume = Math.min(1, Number((video.volume || 0).toFixed(2)) + 0.1);
            volume.value = String(video.volume);
          } else if (event.key === "ArrowDown") {
            event.preventDefault();
            video.volume = Math.max(0, Number((video.volume || 1).toFixed(2)) - 0.1);
            volume.value = String(video.volume);
          } else if (event.key.toLowerCase() === "f") {
            event.preventDefault();
            fullscreenButton.click();
          }
        };
        const beginStartupTimer = () => {
          clearTimeout(hlsStartupTimer);
          hlsStartupTimer = setTimeout(() => {
            if (playbackAttempt !== hlsPlaybackAttempt) return;
            if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
              if (!essayerSourceHlsSuivante(source)) basculerVersVidzy();
            }
          }, 25000);
        };
        const markReady = () => {
          clearTimeout(hlsStartupTimer);
          hlsStartupTimer = null;
          setLoading(false);
          clearError();
        };

        centerPlay.onclick = togglePlayback;
        playButton.onclick = togglePlayback;
        skipIntroButton.onclick = () => {
          if (estFilm || !Number.isFinite(video.duration)) return;
          const introTarget = Math.min(video.duration - 5, Math.max(90, 150));
          if (video.currentTime < introTarget) {
            video.currentTime = introTarget;
          }
        };
        rewindButton.onclick = () => { video.currentTime = Math.max(0, video.currentTime - 10); };
        forwardButton.onclick = () => {
          const target = video.currentTime + 10;
          video.currentTime = Number.isFinite(video.duration) ? Math.min(video.duration, target) : target;
        };
        shell.addEventListener("pointermove", showHlsUi, { passive: true });
        shell.addEventListener("pointerdown", () => {
          hlsKeyboardNavigation = false;
          showHlsUi();
        }, { passive: true });
        shell.addEventListener("pointerleave", hideHlsUi, { passive: true });
        shell.addEventListener("touchstart", showHlsUi, { passive: true });
        shell.addEventListener("focusin", (event) => {
          if (event.target.matches?.(":focus-visible")) hlsKeyboardNavigation = true;
          showHlsUi();
        });
        shell.addEventListener("keydown", () => {
          hlsKeyboardNavigation = true;
          showHlsUi();
        });
        shell.addEventListener("focusout", showHlsUi);
        shell.addEventListener("fullscreenchange", showHlsUi);
        video.onclick = togglePlayback;
        retryButton.onclick = () => afficherLecteurHls(source);
        document.addEventListener("keydown", handleKeyboardNavigation, { passive: false });
        disposeHlsUi = () => {
          clearTimeout(hlsUiHideTimer);
          video.removeEventListener("playing", hideTvUiOnPlayback);
          document.removeEventListener("keydown", handleKeyboardNavigation);
        };
        showHlsUi();
        volume.oninput = () => { video.muted = false; video.volume = Number(volume.value); };
        brightness.oninput = () => {
          const value = appliquerLuminositeHls(video, brightness.value);
          brightnessValue.textContent = `${value}%`;
          localStorage.setItem("fs_hls_brightness", String(value));
          showHlsUi();
        };
        progress.oninput = () => {
          if (Number.isFinite(video.duration) && video.duration > 0) {
            video.currentTime = (Number(progress.value) / 1000) * video.duration;
          }
        };
        fullscreenButton.onclick = async () => {
          try {
            if (document.fullscreenElement) await document.exitFullscreen?.();
            else if (shell.requestFullscreen) await shell.requestFullscreen();
            else brandIntro.activeVideo().webkitEnterFullscreen?.();
            if (!hlsKeyboardNavigation) fullscreenButton.blur();
            showHlsUi();
          } catch (error) {
            console.warn("Plein écran indisponible", error);
          }
        };
        const remotePlayback = video.remote;
        const airPlayAvailable = typeof video.webkitShowPlaybackTargetPicker === "function";
        const updateCastButton = () => {
          const connected = remotePlayback?.state === "connected";
          castButton.hidden = !remotePlayback && !airPlayAvailable;
          castButton.classList.toggle("is-connected", connected);
          castButton.setAttribute("aria-label", connected ? "Arrêter le cast" : "Caster la vidéo");
          castButton.title = connected ? "Arrêter le cast" : "Caster la vidéo";
          castButton.textContent = connected ? "■" : "⏏";
        };
        if (remotePlayback) {
          remotePlayback.watchAvailability?.((available) => {
            castButton.hidden = !available;
          }).catch(() => { castButton.hidden = !airPlayAvailable; });
          ["connecting", "connected", "disconnected"].forEach((state) => {
            remotePlayback.addEventListener(state, updateCastButton);
          });
          castButton.onclick = () => {
            remotePlayback.prompt().catch(() => {});
          };
        } else if (airPlayAvailable) {
          castButton.hidden = false;
          castButton.onclick = () => video.webkitShowPlaybackTargetPicker();
        }
        updateCastButton();
        video.addEventListener("play", () => {
          shell.classList.add("is-playing");
          setIcon(playButton, "pause");
          setIcon(centerPlay, "pause");
          centerPlay.setAttribute("aria-label", "Pause");
          playButton.setAttribute("aria-label", "Pause");
        });
        video.addEventListener("pause", () => {
          shell.classList.remove("is-playing");
          setIcon(playButton, "play");
          setIcon(centerPlay, "play");
          centerPlay.setAttribute("aria-label", "Lire la vidéo");
          playButton.setAttribute("aria-label", "Lire la vidéo");
        });
        ["loadeddata", "playing"].forEach((eventName) => video.addEventListener(eventName, markReady));
        video.addEventListener("waiting", () => { if (video.readyState < 3) setLoading(true); });
        video.addEventListener("timeupdate", () => {
          time.textContent = `${formatTime(video.currentTime)} / ${formatTime(video.duration)}`;
          remaining.textContent = `−${formatTime(video.duration - video.currentTime)}`;
          if (Number.isFinite(video.duration) && video.duration > 0) {
            progress.value = String(Math.round((video.currentTime / video.duration) * 1000));
            sauvegarderProgressionLecture(video.currentTime, video.duration);
          }

          if (nextEpisodeButton) {
            nextEpisodeButton.hidden = !(Number.isFinite(video.duration) && video.duration > 0 && video.currentTime >= video.duration - 25);
          }
        });
        video.addEventListener("ended", async () => {
          if (playbackAttempt !== hlsPlaybackAttempt) return;
          if (episode && saison && window.firstseriesMarkEnded) await window.firstseriesMarkEnded({ serie, saison, episode });
          if (!next || playbackAttempt !== hlsPlaybackAttempt) return;
          sauvegarderProgressionLecture(video.currentTime, video.duration, true);
          document.removeEventListener("keydown", handleKeyboardNavigation);
          window.location.href = buildEpisodeUrl(next);
        });
        video.addEventListener("pause", () => {
          sauvegarderProgressionLecture(video.currentTime, video.duration, true);
        });
        video.addEventListener("error", () => {
          if (playbackAttempt !== hlsPlaybackAttempt) return;
          if (!essayerSourceHlsSuivante(source)) {
            if (playerOptions.vidzy || playerOptions.vidrock) basculerVersVidzy();
            else showError("Cette source vidéo ne peut pas être décodée.");
          }
        });
        video.addEventListener("loadedmetadata", () => {
          const saved = lireLecturesEnCours().find((item) =>
            item.serieId === serie.id &&
            (item.saisonId || "") === (saison?.id || "") &&
            (item.episodeId || "") === (episode?.id || "") &&
            item.type === (estFilm ? "film" : "serie")
          );
          if (Number(saved?.currentTime) > 0 && Number.isFinite(video.duration)) {
            video.currentTime = Math.min(Number(saved.currentTime), Math.max(0, video.duration - 1));
          }
          Array.from(video.textTracks || []).forEach((track) => {
            track.mode = "disabled";
          });
          if (hlsInstance) hlsInstance.subtitleTrack = -1;
        }, { once: true });
        const sauvegarderAvantDepart = () => {
          if (playbackAttempt === hlsPlaybackAttempt) {
            sauvegarderProgressionLecture(video.currentTime, video.duration, true);
          }
        };
        window.addEventListener("pagehide", sauvegarderAvantDepart);
        document.addEventListener("visibilitychange", () => {
          if (document.hidden) sauvegarderAvantDepart();
        });
        beginStartupTimer();

        const langueFrancaise = (track) => /^(fr|fra|fre)(-|$)/i.test(track?.lang || track?.language || "")
          || /fran[cç]ais|french|\bfr\b/i.test(track?.name || track?.label || "");
        const labelPiste = (track, index, prefix) => track?.name || track?.label || track?.lang || track?.language || `${prefix} ${index + 1}`;
        const remplirAudios = (tracks) => {
          if (!tracks?.length) { audioTrack.hidden = true; return; }
          audioTrack.replaceChildren(...tracks.map((track, index) => new Option(`Audio · ${labelPiste(track, index, "Piste")}`, String(index))));
          audioTrack.hidden = tracks.length < 2;
          const frenchIndex = tracks.findIndex(langueFrancaise);
          const selectedIndex = frenchIndex >= 0 ? frenchIndex : 0;
          audioTrack.value = String(selectedIndex);
          if (hlsInstance) hlsInstance.audioTrack = selectedIndex;
          else if (video.audioTracks) {
            Array.from(video.audioTracks).forEach((track, index) => { track.enabled = index === selectedIndex; });
          }
        };
        const remplirSousTitres = (tracks) => {
          subtitleTrack.replaceChildren(new Option("Sous-titres · Désactivés", "-1"));
          (tracks || []).forEach((track, index) => subtitleTrack.appendChild(new Option(`Sous-titres · ${labelPiste(track, index, "Piste")}`, String(index))));
          subtitleTrack.hidden = !tracks?.length;
          subtitleTrack.value = "-1";
        };
        audioTrack.onchange = () => {
          const index = Number(audioTrack.value);
          if (hlsInstance) hlsInstance.audioTrack = index;
          else if (video.audioTracks) Array.from(video.audioTracks).forEach((track, i) => { track.enabled = i === index; });
        };
        subtitleTrack.onchange = () => {
          const index = Number(subtitleTrack.value);
          if (hlsInstance) hlsInstance.subtitleTrack = index;
          else Array.from(video.textTracks || []).forEach((track, i) => { track.mode = i === index ? "showing" : "disabled"; });
        };

        if (window.Hls && window.Hls.isSupported()) {
          hlsInstance = new window.Hls({
            enableWorker: true,
            lowLatencyMode: false,
            capLevelToPlayerSize: false,
            startLevel: -1,
            maxBufferLength: 30,
            backBufferLength: 60,
            manifestLoadPolicy: { default: { maxTimeToFirstByteMs: 12000, maxLoadTimeMs: 20000, timeoutRetry: { maxNumRetry: 2, retryDelayMs: 1000, maxRetryDelayMs: 4000 }, errorRetry: { maxNumRetry: 2, retryDelayMs: 1000, maxRetryDelayMs: 4000 } } },
            fragLoadPolicy: { default: { maxTimeToFirstByteMs: 12000, maxLoadTimeMs: 30000, timeoutRetry: { maxNumRetry: 3, retryDelayMs: 1000, maxRetryDelayMs: 8000 }, errorRetry: { maxNumRetry: 3, retryDelayMs: 1000, maxRetryDelayMs: 8000 } } },
          });
          hlsInstance.attachMedia(video);
          hlsInstance.on(window.Hls.Events.MEDIA_ATTACHED, () => {
            const separator = source.url.includes("?") ? "&" : "?";
            hlsInstance?.loadSource(`${source.url}${separator}fresh=${Date.now()}`);
          });
          hlsInstance.on(window.Hls.Events.MANIFEST_PARSED, (_event, data) => {
            hlsNetworkFailures = 0;
            const levels = Array.isArray(data.levels) ? data.levels : [];
            const availableLevels = levels
              .map((level, index) => ({ level, index }))
              .filter((entry, index, all) => all.findIndex((candidate) => (
                candidate.level.height === entry.level.height
                && candidate.level.bitrate === entry.level.bitrate
              )) === index)
              .sort((a, b) => (b.level.height || 0) - (a.level.height || 0) || (b.level.bitrate || 0) - (a.level.bitrate || 0));
            quality.replaceChildren(new Option("Qualité · Auto", "-1"));
            availableLevels.forEach(({ level, index }) => {
              const bitrate = level.bitrate ? `${(level.bitrate / 1_000_000).toFixed(1)} Mb/s` : "";
              const resolution = level.height ? (level.height >= 2160 ? `4K (${level.height}p)` : `${level.height}p`) : `Niveau ${index + 1}`;
              quality.appendChild(new Option(`Qualité · ${resolution}${bitrate ? ` · ${bitrate}` : ""}`, String(index)));
            });
            quality.hidden = availableLevels.length === 0;
            const savedQuality = localStorage.getItem("fs_hls_quality") || "auto";
            const savedEntry = availableLevels.find(({ level }) => String(level.height || level.bitrate) === savedQuality);
            if (savedEntry) {
              quality.value = String(savedEntry.index);
              hlsInstance.currentLevel = savedEntry.index;
              hlsInstance.loadLevel = savedEntry.index;
            } else {
              quality.value = "-1";
              hlsInstance.currentLevel = -1;
            }
            quality.onchange = () => {
              if (!hlsInstance) return;
              const selectedIndex = Number(quality.value);
              hlsInstance.currentLevel = selectedIndex;
              hlsInstance.loadLevel = selectedIndex;
              hlsInstance.nextLevel = selectedIndex;
              const selectedLevel = levels[selectedIndex];
              localStorage.setItem("fs_hls_quality", selectedIndex < 0 ? "auto" : String(selectedLevel?.height || selectedLevel?.bitrate || "auto"));
            };
            brandIntro.start();
          });
          hlsInstance.on(window.Hls.Events.AUDIO_TRACKS_UPDATED, (_event, data) => {
            remplirAudios(data?.audioTracks || hlsInstance?.audioTracks || []);
          });
          hlsInstance.on(window.Hls.Events.SUBTITLE_TRACKS_UPDATED, (_event, data) => {
            remplirSousTitres(data?.subtitleTracks || hlsInstance?.subtitleTracks || []);
            if (hlsInstance) hlsInstance.subtitleTrack = -1;
            subtitleTrack.value = "-1";
            Array.from(video.textTracks || []).forEach((track) => {
              track.mode = "disabled";
            });
          });
          hlsInstance.on(window.Hls.Events.FRAG_LOADED, () => {
            hlsNetworkFailures = 0;
          });
          hlsInstance.on(window.Hls.Events.ERROR, (_event, data) => {
            if (playbackAttempt !== hlsPlaybackAttempt) return;
            const diagnostic = {
              type: data?.type,
              details: data?.details,
              fatal: data?.fatal,
              status: data?.response?.code,
              url: data?.response?.url || data?.frag?.url || data?.url,
            };
            fetch("/api/hls-client-error", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(diagnostic),
              keepalive: true,
            }).catch(() => {});
            if (!data?.fatal || !hlsInstance) return;
            if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR) {
              hlsNetworkFailures += 1;
              if (hlsNetworkFailures <= 2) {
                setLoading(true);
                const retryDelay = hlsNetworkFailures * 1500;
                setTimeout(() => hlsInstance?.startLoad(), retryDelay);
              } else {
                const failedPlayer = hlsInstance;
                hlsInstance = null;
                failedPlayer.destroy();
                const httpCode = data?.response?.code ? `HTTP ${data.response.code}` : "sans réponse HTTP";
                const detail = data?.details || "networkError";
                const status = data?.response?.code === 429 ? "Le serveur vidéo limite temporairement les connexions." : "La source HLS ne répond pas.";
                if (essayerSourceHlsSuivante(source)) {
                  return;
                }
                if (playerOptions.vidzy || playerOptions.vidrock) {
                  basculerVersVidzy();
                } else {
                  showError(`${status} (${detail}, ${httpCode}) Réessaie dans quelques instants ou utilise un autre lecteur.`);
                }
              }
              return;
            }
            if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
              hlsInstance.recoverMediaError();
              return;
            }
            if (!essayerSourceHlsSuivante(source)) {
              showError("Le lecteur HLS a rencontré une erreur irrécupérable.");
            }
          });
        } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
          const separator = source.url.includes("?") ? "&" : "?";
          video.src = `${source.url}${separator}fresh=${Date.now()}`;
          video.addEventListener("loadedmetadata", () => {
            remplirAudios(Array.from(video.audioTracks || []));
            remplirSousTitres(Array.from(video.textTracks || []));
          }, { once: true });
          brandIntro.start();
        } else {
          container.innerHTML = '<p role="alert">La lecture HLS n’est pas prise en charge par ce navigateur.</p>';
        }
      }

      async function chargerSourcesHlsPremium(lectureAutomatique = false) {
        if (!window.findPremiumHlsSources) return false;
        const choiceVersion = playerChoiceVersion;
        const sources = await window.findPremiumHlsSources({
          title: serie.titre,
          tmdbId: serie.tmdbId || episode?.tmdbId,
          season: estFilm ? undefined : saison?.numero,
          episode: estFilm ? undefined : episode?.numero,
          candidates: [playerOptions.vidzy, playerOptions.vidrock].filter(Boolean),
        });
        if (!sources.length) return false;
        premiumHlsSources = sources;
        playerOptions.hls = premiumHlsSources[0].url;
        if (hlsSourceEl) {
          hlsSourceEl.replaceChildren(...premiumHlsSources.map((source, index) => (
            new Option(source.label || `Source HLS ${index + 1}`, String(index))
          )));
          hlsSourceEl.hidden = premiumHlsSources.length < 2;
          hlsSourceEl.onchange = () => {
            hlsSourceIndex = Number(hlsSourceEl.value) || 0;
            failedHlsSourceUrls = new Set();
            const selected = premiumHlsSources[hlsSourceIndex] || premiumHlsSources[0];
            playerOptions.hls = selected.url;
            mettreAJourBoutonsLecteur(playerOptions, "hls");
            afficherLecteurHls(selected);
          };
        }
        const button = playerSwitchEl?.querySelector('[data-player="hls"]');
        if (button) {
          button.hidden = false;
          button.textContent = premiumHlsSources.length > 1
            ? `HLS Premium (${premiumHlsSources.length})`
            : "HLS Premium";
          button.onclick = () => {
            rememberPlayer("hls");
            mettreAJourBoutonsLecteur(playerOptions, "hls");
            hlsSourceIndex = Number(hlsSourceEl?.value || 0) || 0;
            failedHlsSourceUrls = new Set();
            const selected = premiumHlsSources[hlsSourceIndex] || premiumHlsSources[0];
            afficherLecteurHls(selected);
          };
        }
        if (lectureAutomatique && choiceVersion === playerChoiceVersion && preferredPlayer !== "vidzy") {
          hlsSourceIndex = 0;
          failedHlsSourceUrls = new Set();
          mettreAJourBoutonsLecteur(playerOptions, "hls");
          afficherLecteurHls(premiumHlsSources[0]);
          return true;
        }
        const activePlayer = playerSwitchEl?.querySelector(".player-btn.active")?.dataset.player || "vidzy";
        mettreAJourBoutonsLecteur(playerOptions, activePlayer);
        return true;
      }

      async function demarrerLecturePrioritaireHls(fallbackPersonnalise) {
        mettreAJourBoutonsLecteur(playerOptions, preferredPlayer);
        masquerSwitchLangue();
        if (preferredPlayer !== "hls" && playerOptions[preferredPlayer]) {
          afficherLecteurVideo(playerOptions[preferredPlayer]);
          chargerSourcesHlsPremium(false).catch(console.warn);
          return;
        }
        const initialChoiceVersion = playerChoiceVersion;

        const afficherRecherche = (tentative) => {
          container.setAttribute("aria-busy", "true");
          container.innerHTML = `
            <div class="fs-hls-player is-loading" role="status" aria-live="polite">
              <div class="fs-hls-loader">
                <span class="fs-hls-spinner" aria-hidden="true"></span>
                <strong>Recherche de votre titre…</strong>
                <small>Connexion à la source vidéo${tentative > 1 ? ` · tentative ${tentative}` : ""}</small>
              </div>
            </div>`;
        };

        const maximumTentatives = 3;
        for (let tentative = 1; tentative <= maximumTentatives; tentative += 1) {
          if (initialChoiceVersion !== playerChoiceVersion) return;
          afficherRecherche(tentative);
          try {
            if (await chargerSourcesHlsPremium(true)) return;
          } catch (error) {
            console.warn("Recherche HLS à relancer", error);
          }
          if (tentative < maximumTentatives) {
            await new Promise((resolve) => setTimeout(resolve, 3000));
          }
        }

        if (initialChoiceVersion !== playerChoiceVersion) return;
        const fallbackUrl = playerOptions.vidzy || fallbackPersonnalise || playerOptions.vidrock;
        if (fallbackUrl) {
          mettreAJourBoutonsLecteur(playerOptions, playerOptions.vidzy ? "vidzy" : "vidrock");
          afficherLecteurVideo(fallbackUrl);
          return;
        }

        container.innerHTML = '<p role="alert">Aucun lecteur vidéo n’est disponible pour ce contenu.</p>';
        container.setAttribute("aria-busy", "false");
      }

      async function afficherLecteurVideo(videoUrl) {
        if (!videoUrl) {
          container.innerHTML = "<p>Aucune URL vidéo disponible.</p>";
          masquerSwitchLangue();
          return;
        }

        nettoyerLecteurHls();

        if (/^https:\/\/frembed\.surf\/(?:films|series)\?/i.test(videoUrl)) {
          masquerSwitchLangue();
          const choiceVersion = playerChoiceVersion;
          container.textContent = "Vérification de la version française…";
          container.setAttribute("aria-busy", "true");
          try {
            const url = new URL(videoUrl);
            const params = new URLSearchParams({ tmdbId: url.searchParams.get("id") });
            if (url.pathname === "/series") {
              params.set("season", url.searchParams.get("sa"));
              params.set("episode", url.searchParams.get("epi"));
            }
            const response = await fetch(`/api/frembed-source?${params}`, { signal: AbortSignal.timeout(12000) });
            const result = await response.json();
            if (choiceVersion !== playerChoiceVersion) return;
            if (!response.ok) throw new Error("Fournisseur indisponible");
            if (result.source) afficherIframeSecurisee(videoUrl);
            else {
              container.textContent = "Aucune version française disponible chez Frembed pour ce titre.";
              container.setAttribute("aria-busy", "false");
            }
          } catch (_) {
            if (choiceVersion !== playerChoiceVersion) return;
            container.textContent = "La vérification VF de Frembed est indisponible. Réessaie ou choisis un autre lecteur.";
            container.setAttribute("aria-busy", "false");
          }
          return;
        }

        if (estUrlVidrock(videoUrl) || /^https:\/\/cinesrc\.st\/embed\//i.test(videoUrl) ||
            /^https:\/\/mostream\.us\/embed\.php\?/i.test(videoUrl)) {
          masquerSwitchLangue();
          afficherIframeSecurisee(videoUrl);
          return;
        }

        if (/\.m3u8(?:[?#]|$)/i.test(videoUrl)) {
          afficherLecteurHls({ url: videoUrl, label: "HLS" });
          return;
        }

        const isDirectVideo = /\.(mp4|webm|ogg|m3u8)(\?.*)?$/i.test(videoUrl);
        if (isDirectVideo) {
          masquerSwitchLangue();
          let urlDirecte;
          try { urlDirecte = new URL(videoUrl, window.location.origin); } catch (_) { urlDirecte = null; }
          if (!urlDirecte || !["https:", "http:"].includes(urlDirecte.protocol)) {
            container.innerHTML = '<p role="alert">Adresse vidéo invalide.</p>';
            container.setAttribute("aria-busy", "false");
            return;
          }
          const lecteurCree = document.createElement("video");
          lecteurCree.controls = true;
          lecteurCree.autoplay = true;
          lecteurCree.playsInline = true;
          lecteurCree.preload = "metadata";
          lecteurCree.className = "video-player";
          const source = document.createElement("source");
          source.src = urlDirecte.href;
          lecteurCree.appendChild(source);
          container.replaceChildren(lecteurCree);
          container.setAttribute("aria-busy", "false");
          const lecteur = container.querySelector(".video-player");
          if (lecteur) {
            lecteur.addEventListener("click", bloquerOuverturePage);
            lecteur.addEventListener("mousedown", bloquerOuverturePage);
          }
          return;
        }

        const urlsLangue = detecterUrlsLangue(videoUrl);
        if (urlsLangue) {
          const langueActuelle = /\/vostfr(?:[?#]|$)/i.test(videoUrl) ? "vostfr" : "vf";
          afficherSwitchLangue(urlsLangue, langueActuelle);
        } else {
          masquerSwitchLangue();
        }

        const lecteurUrl = ajouterOptionsVidzy(videoUrl);
        afficherIframeSecurisee(lecteurUrl);
      }

      function afficherIframeSecurisee(url) {
        let cible;
        try { cible = new URL(url, window.location.origin); } catch (_) { cible = null; }
        const hotesAutorises = ["vidzy.org", "www.vidzy.org", "vidrock.ru", "www.vidrock.ru", "vromov.com", "www.vromov.com", "frembed.surf", "cinesrc.st", "mostream.us"];
        if (!cible || cible.protocol !== "https:" || !hotesAutorises.includes(cible.hostname.toLowerCase())) {
          container.innerHTML = '<p role="alert">Ce lecteur externe n’est pas autorisé.</p>';
          container.setAttribute("aria-busy", "false");
          return false;
        }
        const iframe = document.createElement("iframe");
        iframe.src = cible.href;
        iframe.allow = "autoplay; fullscreen; picture-in-picture";
        iframe.allowFullscreen = true;
        iframe.className = "embed-iframe";
        iframe.title = "Lecteur vidéo";
        iframe.referrerPolicy = "strict-origin-when-cross-origin";
        iframe.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-presentation");
        container.replaceChildren(iframe);
        container.setAttribute("aria-busy", "false");
        return true;
      }

      const tmdbIdForPlayer = (serie && serie.tmdbId) || (episode && episode.tmdbId) || null;

      if (tmdbIdForPlayer) {
        playerOptions.vidzy = estFilm
          ? construireUrlVidzy(tmdbIdForPlayer, "film")
          : construireUrlVidzy(tmdbIdForPlayer, "serie", saison && saison.numero, episode && episode.numero);
        playerOptions.vidrock = estFilm
          ? construireUrlVidrock(tmdbIdForPlayer, "film")
          : construireUrlVidrock(tmdbIdForPlayer, "serie", saison && saison.numero, episode && episode.numero);
        playerOptions.frembed = construireUrlFrembed(tmdbIdForPlayer, estFilm ? "film" : "serie", saison?.numero, episode?.numero);
        playerOptions.cinesrc = construireUrlCineSrc(tmdbIdForPlayer, estFilm ? "film" : "serie", saison?.numero, episode?.numero);
        playerOptions.mostream = construireUrlMoStream(tmdbIdForPlayer, estFilm ? "film" : "serie", saison?.numero, episode?.numero);
      }

      if (playerOptions.vidzy || playerOptions.vidrock) {
        const togglePlayer = (selected) => {
          rememberPlayer(selected);
          const chosenUrl = playerOptions[selected] || playerOptions.vidzy || playerOptions.vidrock;
          if (!chosenUrl) return;
          mettreAJourBoutonsLecteur(playerOptions, selected);
          afficherLecteurVideo(chosenUrl);
        };

        playerSwitchEl?.querySelectorAll(".player-btn").forEach((btn) => {
          btn.onclick = () => togglePlayer(btn.dataset.player);
        });

        demarrerLecturePrioritaireHls(videoUrl);
        return;
      }

      if (videoUrl) {
        afficherLecteurVideo(videoUrl);
        return;
      }

      if (embedCode) {
        const documentTemporaire = new DOMParser().parseFromString(embedCode, "text/html");
        const iframeExterne = documentTemporaire.querySelector("iframe[src]");
        if (!iframeExterne || !afficherIframeSecurisee(iframeExterne.getAttribute("src"))) {
          container.innerHTML = '<p role="alert">Ce lecteur externe n’est pas autorisé.</p>';
          container.setAttribute("aria-busy", "false");
        }
        return;
      }

      if (vromovId) {
        const embedUrl = `https://vromov.com/embed/${encodeURIComponent(vromovId)}`;
        afficherIframeSecurisee(embedUrl);
        const iframe = container.querySelector(".embed-iframe");
        if (iframe) {
          iframe.addEventListener("load", () => {
            try {
              const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document;
              if (iframeDoc) {
                iframeDoc.querySelectorAll("a, button").forEach((element) => {
                  element.addEventListener("click", bloquerOuverturePage);
                });
              }
            } catch (error) {
              console.warn("Impossible d'intercepter les clics dans l'iframe", error);
            }
          });
        }
        return;
      }

      try {
        const tmdbIdRaw = (serie && serie.tmdbId) || (episode && episode.tmdbId) || null;
        if (tmdbIdRaw) {
          const vidrockUrl = estFilm
            ? construireUrlVidrock(tmdbIdRaw, 'film')
            : construireUrlVidrock(tmdbIdRaw, 'serie', saison && saison.numero, episode && episode.numero);
          if (vidrockUrl) {
            afficherLecteurVideo(vidrockUrl);
            return;
          }
        }
      } catch (e) {
        console.warn('Erreur lors de la tentative de lecture via Vidrock', e);
      }

      try {
        const vidzyImdbRaw = (episode && episode.imdbId) || (serie && serie.imdbId) || null;
        if (vidzyImdbRaw) {
          const vidzyImdb = (vidzyImdbRaw || '').replace(/^tt/, '');
          if (vidzyImdb) {
            const vidzyUrl = `https://vidzy.org/movie/${encodeURIComponent(vidzyImdb)}/vf`;
            afficherLecteurVideo(vidzyUrl);
            return;
          }
        }
      } catch (e) {
        console.warn('Erreur lors de la tentative de lecture via Vidzy', e);
      }

      try {
        const searchQuery = `${serie.titre} S${saison.numero}E${episode.numero} ${episode.titre || ''}`.trim();
        if (window.searchAndExtract) {
          const found = await window.searchAndExtract(searchQuery);
          if (found) {
            afficherLecteurVideo(found);
            return;
          }
        }

        if (window.extractFromPageUrl && episode.watchUrl) {
          const found2 = await window.extractFromPageUrl(episode.watchUrl);
          if (found2) {
            afficherLecteurVideo(found2);
            return;
          }
        }
      } catch (e) {
        console.warn('automatic extraction failed', e);
      }

      container.innerHTML = "<p>Aucune URL vidéo disponible pour cet épisode.</p>";
  })();
}

document.addEventListener("DOMContentLoaded", chargerLecteur);
