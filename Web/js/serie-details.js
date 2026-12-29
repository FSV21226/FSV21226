(function () {
  const liste = (valeurs) => Array.isArray(valeurs) && valeurs.length ? valeurs.join(", ") : "Non renseigné";

  function metaPill(texte, classe = "") {
    const pill = document.createElement("span");
    pill.className = `watch-meta-chip ${classe}`.trim();
    pill.textContent = texte;
    return pill;
  }

  function fact(label, valeur) {
    const item = document.createElement("div");
    item.className = "watch-fact";
    const titre = document.createElement("span");
    titre.textContent = label;
    const contenu = document.createElement("strong");
    contenu.textContent = valeur || "Non renseigné";
    item.append(titre, contenu);
    return item;
  }

  function castCard(personne) {
    const carte = document.createElement("article");
    carte.className = "watch-cast-card";
    if (personne.photo) {
      const image = document.createElement("img");
      image.src = personne.photo;
      image.alt = personne.name;
      image.loading = "lazy";
      image.decoding = "async";
      carte.appendChild(image);
    } else {
      const placeholder = document.createElement("span");
      placeholder.className = "watch-cast-placeholder";
      placeholder.textContent = personne.name?.charAt(0) || "?";
      carte.appendChild(placeholder);
    }
    const nom = document.createElement("strong");
    nom.textContent = personne.name;
    const role = document.createElement("span");
    role.textContent = personne.character || "Rôle non renseigné";
    carte.append(nom, role);
    return carte;
  }

  async function chargerDetailsSerie(serie, estFilm) {
    const id = Number(serie?.tmdbId);
    if (!Number.isInteger(id) || id <= 0) return;
    try {
      const response = await fetch(`/api/tmdb/details/${estFilm ? "movie" : "tv"}/${id}`);
      if (!response.ok) return;
      const details = await response.json();
      const backdrop = document.getElementById("cinema-detail-backdrop");
      if (backdrop && /^https?:\/\//i.test(details.backdrop || "")) {
        backdrop.onload = () => { backdrop.hidden = false; };
        backdrop.onerror = () => { backdrop.hidden = true; };
        backdrop.src = details.backdrop;
      }
      const discovery = document.getElementById("serie-details-discovery");
      const meta = document.getElementById("serie-details-meta");
      const facts = document.getElementById("serie-details-facts");
      if (!discovery || !meta || !facts) return;

      const annee = String(details.releaseDate || serie.date || "").slice(0, 4);
      const pills = [];
      if (annee) pills.push(metaPill(annee, "is-year"));
      if (details.runtime) pills.push(metaPill(`${details.runtime} min / épisode`));
      if (details.rating > 0) pills.push(metaPill(`★ ${details.rating.toFixed(1)}/10`, "is-rating"));
      if (details.certification) pills.push(metaPill(`${details.certification}${/^\d+$/.test(details.certification) ? "+" : ""}`, "is-certification"));
      if (details.seasons) pills.push(metaPill(`${details.seasons} saison${details.seasons > 1 ? "s" : ""}`));
      if (details.episodes) pills.push(metaPill(`${details.episodes} épisodes`));
      (details.genres || []).forEach((genre) => pills.push(metaPill(genre)));
      meta.replaceChildren(...pills);

      const statusFr = { Released: "Sortie", "Returning Series": "En cours", Ended: "Terminée", Canceled: "Annulée", Planned: "Prévue" }[details.status] || details.status;
      let date = "Non renseignée";
      if (details.releaseDate) {
        const parsed = new Date(details.releaseDate);
        if (!Number.isNaN(parsed.getTime())) date = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" }).format(parsed);
      }
      facts.replaceChildren(
        fact(estFilm ? "Réalisateur" : "Création", details.director),
        fact("Titre original", details.originalTitle || details.title),
        fact("Première diffusion", date),
        fact("Statut", statusFr),
        fact("Pays de production", liste(details.productionCountries)),
        fact("Langues", liste(details.spokenLanguages))
      );

      const tmdb = document.getElementById("serie-details-tmdb-link");
      if (tmdb) tmdb.href = details.tmdbUrl;

      const castSection = document.getElementById("serie-details-cast-section");
      const castTrack = document.getElementById("serie-details-cast-track");
      if (details.cast?.length && castSection && castTrack) {
        castTrack.replaceChildren(...details.cast.slice(0, 6).map(castCard));
        document.getElementById("serie-details-cast-count").textContent = `${details.cast.length} personnes`;
        castSection.hidden = false;
      }

      const mediaSection = document.getElementById("serie-details-media-section");
      const videos = document.getElementById("serie-details-videos");
      const gallery = document.getElementById("serie-details-gallery");
      if (details.videos?.length && videos) {
        videos.replaceChildren(...details.videos.slice(0, 1).map((video) => {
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
      if (details.images?.length && gallery) {
        gallery.replaceChildren(...details.images.slice(0, 3).map((url, index) => {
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
      console.warn("Informations enrichies indisponibles:", error);
    }
  }

  window.chargerDetailsSerie = chargerDetailsSerie;
})();
