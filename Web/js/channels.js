document.addEventListener("DOMContentLoaded", () => {
  const grid = document.getElementById("channels-grid");
  const search = document.getElementById("channel-search");
  const empty = document.getElementById("channels-empty");
  const filters = document.getElementById("channel-filters");
  const player = document.getElementById("channel-player");
  const video = document.getElementById("channel-video");
  const playerTitle = document.getElementById("channel-player-title");
  const playerStatus = document.getElementById("channel-player-status");
  const closePlayer = document.getElementById("channel-player-close");
  const centerPlay = document.getElementById("channel-center-play");
  const playButton = document.getElementById("channel-play");
  const liveEdge = document.getElementById("channel-live-edge");
  const fullscreenButton = document.getElementById("channel-fullscreen");
  const quality = document.getElementById("channel-quality");
  const liveControls = player?.querySelector(".channel-live-controls");
  if (!grid || !search || !empty || !filters) return;

  let activeCategory = "Toutes";
  let channels = [];
  let hls = null;

  const stopPlayer = () => {
    hls?.destroy();
    hls = null;
    video?.pause();
    player?.classList.remove("is-playing");
    if (video) {
      video.removeAttribute("src");
      video.load();
    }
  };

  const openPlayer = (channel) => {
    if (channel.requiresSubscription) {
      window.open(channel.officialUrl, "_blank", "noopener");
      return;
    }
    if (!player || !video || !playerTitle || !playerStatus) return;
    stopPlayer();
    player.hidden = false;
    video.controls = false;
    player.classList.remove("is-playing");
    liveControls?.classList.remove("is-hidden");
    playerTitle.textContent = channel.name;
    playerStatus.hidden = false;
    playerStatus.textContent = "Chargement du direct…";

    if (window.Hls && Hls.isSupported()) {
      hls = new Hls({
        enableWorker: false,
        lowLatencyMode: true,
        liveSyncDurationCount: 2,
        liveMaxLatencyDurationCount: 5,
        backBufferLength: 10,
        maxBufferLength: 30,
        maxMaxBufferLength: 60,
        fragLoadingMaxRetry: 8,
        fragLoadingRetryDelay: 500,
        manifestLoadingMaxRetry: 8,
        manifestLoadingRetryDelay: 500,
        startPosition: -1,
      });
      hls.attachMedia(video);
      hls.on(Hls.Events.MEDIA_ATTACHED, () => {
        const separator = channel.stream.includes("?") ? "&" : "?";
        hls.loadSource(`${channel.stream}${separator}fresh=${Date.now()}`);
      });
      hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
        playerStatus.hidden = true;
        if (quality) {
          quality.replaceChildren(new Option("Qualité auto", "-1"));
          (data.levels || []).forEach((level, index) => {
            if (!level.height) return;
            quality.appendChild(new Option(`${level.height}p`, String(index)));
          });
        }
        hls.startLoad(-1);
        video.play().catch(() => {});
        player.classList.toggle("is-playing", !video.paused);
      });
      hls.on(Hls.Events.LEVEL_LOADED, () => {
        if (video.readyState >= 2) playerStatus.hidden = true;
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            hls.startLoad();
            return;
          }
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
            return;
          }
          hls.destroy();
          hls = null;
          playerStatus.hidden = false;
          playerStatus.textContent = "Flux indisponible pour le moment.";
        }
      });
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = channel.stream;
      video.addEventListener("loadedmetadata", () => {
        playerStatus.hidden = true;
        video.play().catch(() => {});
      }, { once: true });
    } else {
      playerStatus.textContent = "Ce navigateur ne prend pas en charge la lecture HLS.";
    }
  };

  closePlayer?.addEventListener("click", () => {
    stopPlayer();
    if (player) player.hidden = true;
  });
  const syncPlayingUi = () => {
    player?.classList.toggle("is-playing", !video?.paused);
    if (playButton) playButton.textContent = video?.paused ? "▶" : "Ⅱ";
  };
  video?.addEventListener("play", syncPlayingUi);
  video?.addEventListener("pause", syncPlayingUi);
  centerPlay?.addEventListener("click", () => video?.play().catch(() => {}));
  playButton?.addEventListener("click", () => {
    if (!video) return;
    if (video.paused) video.play().catch(() => {});
    else video.pause();
  });
  liveEdge?.addEventListener("click", () => {
    if (hls) hls.startLoad(-1);
    const seekable = video?.seekable;
    if (seekable?.length) video.currentTime = seekable.end(seekable.length - 1);
  });
  fullscreenButton?.addEventListener("click", () => {
    const target = player;
    if (document.fullscreenElement) {
      document.exitFullscreen?.();
      return;
    }
    const request = target?.requestFullscreen || target?.webkitRequestFullscreen;
    if (request) {
      request.call(target);
    } else if (video?.webkitEnterFullscreen) {
      video.webkitEnterFullscreen();
    }
  });
  quality?.addEventListener("change", () => {
    if (!hls) return;
    const level = Number(quality.value);
    hls.currentLevel = level;
  });
  let controlsTimer;
  const showLiveControls = () => {
    liveControls?.classList.remove("is-hidden");
    clearTimeout(controlsTimer);
    controlsTimer = setTimeout(() => {
      if (!video?.paused) liveControls?.classList.add("is-hidden");
    }, 3500);
  };
  player?.addEventListener("mousemove", showLiveControls);
  player?.addEventListener("touchstart", showLiveControls, { passive: true });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && player && !player.hidden) closePlayer?.click();
  });

  const render = () => {
    const term = search.value.trim().toLowerCase();
    const visible = channels.filter((channel) =>
      (activeCategory === "Toutes" || channel.category === activeCategory) &&
      (!term || `${channel.name} ${channel.category}`.toLowerCase().includes(term))
    );

    grid.replaceChildren();
    visible.forEach((channel) => {
      const card = document.createElement("button");
      card.className = "channel-card";
      card.type = "button";
      card.style.setProperty("--channel-color", "#36d6eb");
      card.setAttribute("aria-label", `Voir ${channel.name} en direct`);
      card.innerHTML = `
        <div class="channel-card-head">
          <span class="channel-logo">${channel.short}</span>
          <span class="channel-live">${channel.requiresSubscription ? "Abonnement" : "Direct"}</span>
        </div>
        <h2>${channel.name}</h2>
        <span class="channel-category">${channel.category}</span>
        <span class="channel-arrow" aria-hidden="true">↗</span>
      `;
      card.addEventListener("click", () => openPlayer(channel));
      grid.appendChild(card);
    });
    empty.hidden = visible.length > 0;
  };

  search.addEventListener("input", render);
  filters.addEventListener("click", (event) => {
    const button = event.target.closest(".channel-filter");
    if (!button) return;
    activeCategory = button.dataset.category || "Toutes";
    filters.querySelectorAll(".channel-filter").forEach((item) => {
      const active = item === button;
      item.classList.toggle("active", active);
      item.setAttribute("aria-pressed", String(active));
    });
    render();
  });

  fetch("/api/channels")
    .then((response) => {
      if (!response.ok) throw new Error(`API error ${response.status}`);
      return response.json();
    })
    .then((payload) => {
      channels = Array.isArray(payload.channels) ? payload.channels : [];
      render();
    })
    .catch((error) => {
      console.error("Chargement des chaînes impossible:", error);
      empty.textContent = "Les chaînes sont temporairement indisponibles.";
      empty.hidden = false;
    });
});
