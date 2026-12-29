require("dotenv").config();
if (!process.env.DATABASE_URL && process.env.SUPABASE_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.SUPABASE_DATABASE_URL;
}
const express = require("express");
const compression = require("compression");
const helmet = require("helmet");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const dns = require("dns");
const { Pool } = require("pg");
const fs = require("fs");
const path = require("path");
const QRCode = require("qrcode");
const { createPurstreamClient } = require("./services/purstream");
const { createWebshareProxyPool } = require("./services/webshare-proxy-pool");
const purstreamClient = createPurstreamClient();
const { installFrembedRoute } = require("./services/frembed");
const webshareProxyPool = createWebshareProxyPool();
const app = express();
const PORT = process.env.PORT || 3000;
const WEBV2_DIST = path.resolve(__dirname, "../WebV2/dist");
dns.setDefaultResultOrder("ipv4first");
app.disable("x-powered-by");
app.set("trust proxy", 1);
const tmdbSearchCache = new Map();
const TMDB_SEARCH_TTL_MS = 10 * 60 * 1000;
const tmdbRankingsCache = new Map();
const TMDB_RANKINGS_TTL_MS = 15 * 60 * 1000;
const TMDB_RANKINGS_FAILURE_TTL_MS = 60 * 1000;
const tmdbDetailsCache = new Map();
const TMDB_DETAILS_TTL_MS = 60 * 60 * 1000;
let importTmdbEnCours = false;
let synchronisationCatalogueTmdbEnCours = false;
let synchronisationCatalogueTmdbEtat = null;
const sessionsTv = new Map();
const sessionsAuthTv = new Map();
const TV_SESSION_TTL_MS = 2 * 60 * 60 * 1000;
const TV_AUTH_TTL_MS = 10 * 60 * 1000;

app.use(
  helmet({
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        objectSrc: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'self'"],
        imgSrc: ["'self'", "data:", "blob:", "https:"],
        mediaSrc: ["'self'", "blob:", "https:"],
        frameSrc: ["'self'", "https:"],
        fontSrc: ["'self'", "https://fonts.gstatic.com"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        scriptSrc: [
          "'self'",
          "'unsafe-inline'",
          "https://cloud.umami.is",
          "https://www.googletagmanager.com",
          "https://www.gstatic.com",
        ],
        connectSrc: ["'self'", "https:"],
        upgradeInsecureRequests:
          process.env.NODE_ENV === "production" ? [] : null,
      },
    },
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    permissionsPolicy: {
      features: { camera: [], microphone: [], geolocation: [] },
    },
  }),
);
app.use(compression());
app.use(express.json({ limit: "100kb" }));
const tentatives = new Map();
function limiter({ fenetreMs, maximum }) {
  return (req, res, next) => {
    const maintenant = Date.now();
    const cle = `${req.ip}:${req.path}`;
    const entree = tentatives.get(cle);
    if (!entree || entree.expireA <= maintenant) {
      tentatives.set(cle, { compteur: 1, expireA: maintenant + fenetreMs });
      return next();
    }
    entree.compteur += 1;
    if (entree.compteur > maximum) {
      res.set(
        "Retry-After",
        String(Math.ceil((entree.expireA - maintenant) / 1000)),
      );
      return res.status(429).json({
        erreur: "Trop de tentatives. Réessaie dans quelques minutes.",
      });
    }
    next();
  };
}
setInterval(
  () => {
    const maintenant = Date.now();
    for (const [cle, entree] of tentatives)
      if (entree.expireA <= maintenant) tentatives.delete(cle);
  },
  10 * 60 * 1000,
).unref();
const limiterAuthentification = limiter({
  fenetreMs: 15 * 60 * 1000,
  maximum: 10,
});
// La page peut lancer plusieurs résolutions (catalogue, HLS, changement
// d'épisode) dans la même fenêtre. Le cache protège l'amont ; cette limite
// évite de masquer les sources après seulement trois lectures normales.
const limiterExtraction = limiter({ fenetreMs: 5 * 60 * 1000, maximum: 120 });
const STATIC_CACHE_OPTS = { dotfiles: "deny", maxAge: "7d", immutable: true };
app.use(
  express.static(WEBV2_DIST, { ...STATIC_CACHE_OPTS, index: false }),
);

app.get("/api/channels", (_req, res) => {
  const channels = [
    { id: "tf1", name: "TF1", short: "TF1", category: "Généraliste", stream: "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/tf1/live.livx/playlist.m3u8" },
    { id: "france-2", name: "France 2", short: "F2", category: "Généraliste", stream: "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/france_2/live.livx/playlist.m3u8" },
    { id: "france-3", name: "France 3", short: "F3", category: "Généraliste", stream: "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/france_3/live.livx/playlist.m3u8" },
    { id: "france-4", name: "France 4", short: "F4", category: "Jeunesse", stream: "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/france_4/live.livx/playlist.m3u8" },
    { id: "france-5", name: "France 5", short: "F5", category: "Généraliste", stream: "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/france_5/live.livx/playlist.m3u8" },
    { id: "m6", name: "M6", short: "M6", category: "Généraliste", stream: "https://n-5-2.eu.cdn-redge.media/livehls/oeu/mt/live/m6_fr/live.livx/playlist.m3u8" },
    { id: "w9", name: "W9", short: "W9", category: "Généraliste", stream: "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/w9_fr/live.livx/playlist.m3u8" },
    { id: "tmc", name: "TMC", short: "TMC", category: "Généraliste", stream: "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/tmc_fr/live.livx/playlist.m3u8" },
    { id: "tfx", name: "TFX", short: "TFX", category: "Généraliste", stream: "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/tfx/live.livx/playlist.m3u8" },
    { id: "tf1-series-films", name: "TF1 Séries Films", short: "TSF", category: "Cinéma", stream: "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/tf1_series_films/live.livx/playlist.m3u8" },
    { id: "6ter", name: "6ter", short: "6ter", category: "Généraliste", stream: "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/6ter_fr/live.livx/playlist.m3u8" },
    { id: "cstar", name: "CStar", short: "C*", category: "Divertissement", stream: "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/cstar/live.livx/playlist.m3u8" },
    { id: "cnews", name: "CNEWS", short: "CNEWS", category: "Actualité", stream: "https://raw.githubusercontent.com/Paradise-91/ParaTV/main/streams/canalplus/cnews-dm.m3u8" },
    { id: "cnews-prime", name: "CNEWS Prime", short: "CNP", category: "Actualité", stream: "https://raw.githubusercontent.com/Paradise-91/ParaTV/main/streams/canalplus/cnews-prime-dm.m3u8" },
    { id: "lci", name: "LCI", short: "LCI", category: "Actualité", stream: "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/lci/live.livx/playlist.m3u8" },
    { id: "lcp", name: "LCP", short: "LCP", category: "Actualité", stream: "https://n-5-2.eu.cdn-redge.media/livehls/oeu/mt/live/lcp/live.livx/playlist.m3u8" },
    { id: "tv5monde", name: "TV5MONDE", short: "TV5", category: "International", stream: "https://n-5-2.eu.cdn-redge.media/livehls/oeu/mt/live/tv5_monde_fbs/live.livx/playlist.m3u8" },
    { id: "m6-music", name: "M6 Music", short: "M6M", category: "Musique", stream: "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/m6_music_hits/live.livx/playlist.m3u8" },
    { id: "rmc-decouverte", name: "RMC Découverte", short: "RMCD", category: "Culture", stream: "https://d16zzycxcd0m0r.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-hixvx5kymecr9/RMC_Decouverte_FR.m3u8" },
    { id: "rmc-story", name: "RMC Story", short: "RMC", category: "Divertissement", stream: "https://d15aro46bnpfm8.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-fqkqiax1078up/RMC_Story_FR.m3u8" },
    { id: "rmc-life", name: "RMC Life", short: "RMCL", category: "Généraliste", stream: "https://d3dcdjv6dx07iz.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-eaaww2dyp3iih/RMC_Life_FR.m3u8" },
    { id: "bfm-tv", name: "BFM TV", short: "BFM", category: "Actualité", stream: "https://n-5-2.eu.cdn-redge.media/livehls/oeu/mt/live/bfm_tv/live.livx/playlist.m3u8" },
    { id: "bfm2", name: "BFM2", short: "BFM2", category: "Actualité", stream: "https://d1ib1gsg71oarf.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-scp7wda722jph/BFM2_FR.m3u8" },
    { id: "euronews-fr", name: "Euronews Français", short: "EUR", category: "International", stream: "https://2f6c5bf4.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/UmxheHhUVi1ldV9FdXJvbmV3c0ZyYW5jYWlzX0hMUw/playlist.m3u8" },
    { id: "adn-tv", name: "ADN TV+", short: "ADN", category: "Animation", stream: "https://d3b73b34o7cvkq.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-gz2sgqzp076kf/adn.m3u8" },
    { id: "dbm-tv", name: "DBM TV", short: "DBM", category: "Musique", stream: "https://dbmtv.vedge.infomaniak.com/livecast/dbmtv/playlist.m3u8" },
    { id: "africa24", name: "Africa 24", short: "A24", category: "International", stream: "https://africa24.vedge.infomaniak.com/livecast/ik:africa24/manifest.m3u8" },
    { id: "ab1", name: "AB1", short: "AB1", category: "Divertissement", stream: "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/ab1/live.livx/playlist.m3u8" },
    { id: "action", name: "Action", short: "ACT", category: "Cinéma", stream: "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/action/live.livx/playlist.m3u8" },
    { id: "animaux", name: "Animaux", short: "ANI", category: "Culture", stream: "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/animaux/live.livx/playlist.m3u8" },
    { id: "automoto", name: "Automoto la chaîne", short: "AUTO", category: "Sport", stream: "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/automoto/live.livx/playlist.m3u8" },
    { id: "eurosport1", name: "Eurosport 1", short: "EURO", category: "Sport", stream: "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/eurosport_1/live.livx/playlist.m3u8" },
    { id: "canal-plus", name: "Canal+", short: "C+", category: "Canal+", requiresSubscription: true, officialUrl: "https://www.canalplus.com/chaines" },
    { id: "canal-plus-cinema", name: "Canal+ Cinéma(s)", short: "C+C", category: "Canal+", requiresSubscription: true, officialUrl: "https://www.canalplus.com/chaines" },
    { id: "canal-plus-sport", name: "Canal+ Sport", short: "C+S", category: "Canal+", requiresSubscription: true, officialUrl: "https://www.canalplus.com/chaines" },
    { id: "canal-plus-series", name: "Canal+ Séries", short: "C+SÉ", category: "Canal+", requiresSubscription: true, officialUrl: "https://www.canalplus.com/chaines" },
    { id: "canal-plus-docs", name: "Canal+ Docs", short: "C+D", category: "Canal+", requiresSubscription: true, officialUrl: "https://www.canalplus.com/chaines" },
    { id: "canal-plus-kids", name: "Canal+ Kids", short: "C+K", category: "Canal+", requiresSubscription: true, officialUrl: "https://www.canalplus.com/chaines" },
    { id: "canal-plus-foot", name: "Canal+ Foot", short: "C+F", category: "Canal+", requiresSubscription: true, officialUrl: "https://www.canalplus.com/chaines" },
    { id: "canal-plus-grand-ecran", name: "Canal+ Grand Écran", short: "C+G", category: "Canal+", requiresSubscription: true, officialUrl: "https://www.canalplus.com/chaines" },
    { id: "canal-plus-box-office", name: "Canal+ Box Office", short: "C+BO", category: "Canal+", requiresSubscription: true, officialUrl: "https://www.canalplus.com/chaines" },
    { id: "canal-plus-360", name: "Canal+ 360", short: "360", category: "Canal+", requiresSubscription: true, officialUrl: "https://www.canalplus.com/chaines" },
    { id: "canal-plus-sport-360", name: "Canal+ Sport 360", short: "C360", category: "Canal+", requiresSubscription: true, officialUrl: "https://www.canalplus.com/chaines" },
  ];
  res.set("Cache-Control", "public, max-age=300");
  res.json({
    channels: channels.map((channel) => ({
      ...channel,
      stream: proxyHlsSource(channel.stream),
    })),
  });
});

app.post("/api/tv/sessions", (req, res) => {
  let code;
  do {
    code = String(crypto.randomInt(100000, 1000000));
  } while (sessionsTv.has(code));
  sessionsTv.set(code, {
    createdAt: Date.now(),
    media: null,
    command: null,
    commandSeq: 0,
  });
  res.status(201).json({ code, expiresIn: TV_SESSION_TTL_MS });
});
app.get("/api/tv/sessions/:code", (req, res) => {
  const code = String(req.params.code || "");
  const session = sessionsTv.get(code);
  if (!session || Date.now() - session.createdAt > TV_SESSION_TTL_MS) {
    sessionsTv.delete(code);
    return res.status(404).json({ erreur: "Session TV expirée." });
  }
  res.json({ media: session.media, command: session.command });
});
app.get("/api/tv/sessions/:code/qr", async (req, res) => {
  const code = String(req.params.code || "");
  const session = sessionsTv.get(code);
  if (!session || Date.now() - session.createdAt > TV_SESSION_TTL_MS)
    return res.status(404).end();
  try {
    const png = await QRCode.toBuffer(`firstseries://tv?code=${code}`, {
      width: 420,
      margin: 2,
      color: { dark: "#06060A", light: "#FFFFFF" },
    });
    res
      .set({
        "Access-Control-Allow-Origin": "*",
        "Cross-Origin-Resource-Policy": "cross-origin",
      })
      .type("png")
      .send(png);
  } catch {
    res.status(500).end();
  }
});
app.post("/api/tv/sessions/:code/play", (req, res) => {
  const code = String(req.params.code || "");
  const session = sessionsTv.get(code);
  if (!session || Date.now() - session.createdAt > TV_SESSION_TTL_MS)
    return res.status(404).json({ erreur: "Code TV invalide ou expiré." });
  let parsed;
  try {
    parsed = new URL(String(req.body?.url || ""));
  } catch {
    return res.status(400).json({ erreur: "Lecteur invalide." });
  }
  if (
    parsed.protocol !== "https:" ||
    !["vidzy.org", "www.vidzy.org"].includes(parsed.hostname)
  )
    return res.status(400).json({ erreur: "Source vidéo non autorisée." });
  // Le wrapper Vidzy n'envoie ses commandes de lecture au lecteur interne que
  // lorsque l'autoplay est présent. Sans lui, ses couches publicitaires
  // transparentes absorbent les premiers clics, même si leurs popups sont bloqués.
  parsed.searchParams.set("autoplay", "1");
  parsed.searchParams.set("color", "2b7fff");
  if (parsed.pathname.startsWith("/serie/"))
    parsed.searchParams.set("autonext", "1");
  session.media = {
    url: parsed.toString(),
    title: String(req.body?.title || "FirstSeries").slice(0, 150),
    updatedAt: Date.now(),
  };
  res.json({ ok: true });
});
app.post("/api/tv/sessions/:code/control", (req, res) => {
  const session = sessionsTv.get(String(req.params.code || ""));
  if (!session || Date.now() - session.createdAt > TV_SESSION_TTL_MS)
    return res.status(404).json({ erreur: "Session TV expirée." });
  const action = String(req.body?.action || "");
  if (
    ![
      "toggle",
      "play",
      "pause",
      "seek-back",
      "seek-forward",
      "restart",
      "fullscreen",
      "stop",
    ].includes(action)
  )
    return res.status(400).json({ erreur: "Commande inconnue." });
  session.command = {
    action,
    seq: ++session.commandSeq,
    createdAt: Date.now(),
  };
  res.json({ ok: true });
});
app.get("/tv", (req, res) =>
  res.type("html")
    .send(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><title>FirstSeries TV</title><style>*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#000;color:#fff;font-family:Arial,sans-serif}#pair{position:fixed;inset:0;display:grid;place-items:center;text-align:center;background:radial-gradient(circle at 50% 35%,#0b3140,#06060a 55%);z-index:2}h1{font-size:5vw;margin:0}.cyan{color:#16b9f4}.code{font-size:12vw;font-weight:900;letter-spacing:2vw;margin:3vw}.hint{font-size:2.2vw;color:#adb5c2}.qr{width:min(24vw,300px);height:min(24vw,300px);background:#fff;border-radius:18px;padding:10px;margin:1.5vw auto}#player{display:none;position:fixed;inset:0;z-index:1;border:0;width:100vw;height:100vh;background:#000}</style></head><body><main id="pair"><div><h1>First<span class="cyan">Series</span> TV</h1><div class="code" id="code">••••••</div><img class="qr" id="qr" alt="QR code de connexion"><div class="hint">Scanne le QR code ou entre ce code dans l’application FirstSeries</div></div></main><iframe id="player" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen sandbox="allow-scripts allow-same-origin allow-forms allow-presentation" referrerpolicy="strict-origin-when-cross-origin"></iframe><script>
let code,last=0,lastCommand=0,currentUrl='',playing=true;
const pair=document.querySelector('#pair'),player=document.querySelector('#player');
async function start(){const r=await fetch('/api/tv/sessions',{method:'POST'});const j=await r.json();code=j.code;document.querySelector('#code').textContent=code;document.querySelector('#qr').src='/api/tv/sessions/'+code+'/qr';setInterval(poll,900)}
function requestTvFullscreen(){
  const target=document.documentElement;
  const request=target.requestFullscreen||target.webkitRequestFullscreen||target.webkitRequestFullScreen||target.msRequestFullscreen;
  if(request)try{const result=request.call(target);if(result&&result.catch)result.catch(()=>{})}catch(e){}
  player.style.position='fixed';player.style.inset='0';player.style.width='100vw';player.style.height='100vh';
}
function postToPlayer(messages){const targets=[player.contentWindow];try{targets.push(player.contentWindow.frames[0])}catch(e){}for(const target of targets)for(const message of messages)try{target.postMessage(message,'*')}catch(e){}}
function loadPlayer(url,restart){
  currentUrl=url;pair.style.display='none';player.style.display='block';
  let source=url;if(restart){try{const parsed=new URL(url);parsed.searchParams.set('fs_restart',Date.now());source=parsed.toString()}catch(e){}player.src='about:blank'}
  const load=()=>{player.src=source;requestTvFullscreen()};restart?setTimeout(load,80):load();
}
function command(c){
  if(!c||c.seq===lastCommand)return;lastCommand=c.seq;
  if(c.action==='stop'){player.src='about:blank';player.style.display='none';pair.style.display='grid';currentUrl='';return}
  if(c.action==='restart'){if(currentUrl)loadPlayer(currentUrl,true);return}
  if(c.action==='fullscreen'){requestTvFullscreen();postToPlayer([{action:'fullscreen'},'fullscreen']);return}
  let action=c.action;if(action==='toggle'){playing=!playing;action=playing?'play':'pause'}
  const offset=action==='seek-forward'?10:action==='seek-back'?-10:0;
  const messages=offset?[{action:'seekBy',value:offset},{action:'seek',offset},{action},action]:[{action},action];postToPlayer(messages)
}
async function poll(){if(!code)return;const r=await fetch('/api/tv/sessions/'+code);if(!r.ok)return;const j=await r.json();if(j.media&&j.media.updatedAt!==last){last=j.media.updatedAt;document.title=j.media.title+' — FirstSeries';loadPlayer(j.media.url,false)}command(j.command)}
document.addEventListener('click',requestTvFullscreen,{once:true});start();
</script></body></html>`),
);
app.get("/api/tv-player", async (req, res) => {
  let source;
  try {
    source = new URL(String(req.query.url || ""));
  } catch {
    return res.status(400).send("Lecteur invalide");
  }
  if (
    source.protocol !== "https:" ||
    !["vidzy.org", "www.vidzy.org"].includes(source.hostname)
  )
    return res.status(400).send("Source refusée");
  source.searchParams.set("autoplay", "1");
  source.searchParams.set("color", "2b7fff");
  if (source.pathname.startsWith("/serie/"))
    source.searchParams.set("autonext", "1");
  try {
    const response = await axios.get(source.toString(), {
      timeout: 15000,
      responseType: "text",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (SMART-TV; Linux; Tizen 10.0) AppleWebKit/537.36",
      },
    });
    res.removeHeader("X-Frame-Options");
    res.removeHeader("Cross-Origin-Opener-Policy");
    res.removeHeader("Origin-Agent-Cluster");
    res.set({
      "Access-Control-Allow-Origin": "*",
      "Cross-Origin-Resource-Policy": "cross-origin",
      "Content-Security-Policy":
        "default-src 'self' https: data: blob:; script-src 'self' 'unsafe-inline' https:; style-src 'self' 'unsafe-inline' https:; frame-src https://vidzy.cc https://*.vidzy.cc; media-src https: blob:; frame-ancestors *",
      "Cache-Control": "private, no-store",
    });
    res.type("html").send(response.data);
  } catch (e) {
    res
      .status(502)
      .type("html")
      .send(
        "<!doctype html><html><body style='background:#000;color:#fff;font-family:Arial;display:grid;place-items:center;height:100vh'>Lecteur temporairement indisponible.</body></html>",
      );
  }
});
app.get("/api/tv-player-url", async (req, res) => {
  res.set({
    "Access-Control-Allow-Origin": "*",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "Cache-Control": "private, no-store",
  });
  let source;
  try {
    source = new URL(String(req.query.url || ""));
  } catch {
    return res.status(400).json({ erreur: "Lecteur invalide" });
  }
  if (
    source.protocol !== "https:" ||
    !["vidzy.org", "www.vidzy.org"].includes(source.hostname)
  )
    return res.status(400).json({ erreur: "Source refusée" });
  source.searchParams.set("autoplay", "1");
  source.searchParams.set("color", "2b7fff");
  if (source.pathname.startsWith("/serie/"))
    source.searchParams.set("autonext", "1");
  try {
    const response = await axios.get(source.toString(), {
      timeout: 15000,
      responseType: "text",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (SMART-TV; Linux; Tizen 10.0) AppleWebKit/537.36",
      },
    });
    const match = String(response.data).match(
      /<iframe[^>]+src=["'](https:\/\/(?:[^/]+\.)?vidzy\.cc\/[^"']+)["']/i,
    );
    if (!match)
      return res.status(502).json({ erreur: "Lecteur Vidzy introuvable" });
    const playerUrl = new URL(match[1].replace(/&amp;/g, "&"));
    playerUrl.searchParams.set("fsscolor", "2b7fff");
    res.json({ url: playerUrl.toString() });
  } catch (error) {
    res.status(502).json({ erreur: "Lecteur temporairement indisponible" });
  }
});
setInterval(
  () => {
    const now = Date.now();
    for (const [code, s] of sessionsTv)
      if (now - s.createdAt > TV_SESSION_TTL_MS) sessionsTv.delete(code);
    for (const [id, s] of sessionsAuthTv)
      if (now - s.createdAt > TV_AUTH_TTL_MS) sessionsAuthTv.delete(id);
  },
  15 * 60 * 1000,
).unref();

const htmlCache = new Map();

function envoyerWebV2(res, transformer) {
  let html = htmlCache.get("webv2:index");
  if (!html || process.env.NODE_ENV !== "production") {
    html = fs.readFileSync(path.join(WEBV2_DIST, "index.html"), "utf8");
    htmlCache.set("webv2:index", html);
  }
  res.set("Cache-Control", "no-cache");
  res.type("html").send(transformer ? transformer(html) : html);
}

const SITE_ORIGIN = String(
  process.env.PUBLIC_SITE_URL || "https://firstseries.org",
).replace(/\/$/, "");
function echapperHtml(valeur) {
  return String(valeur || "").replace(
    /[&<>\"']/g,
    (caractere) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        caractere
      ],
  );
}
function injecterSeo(html, meta) {
  const title = echapperHtml(meta.title);
  const description = echapperHtml(meta.description);
  const canonical = echapperHtml(meta.canonical);
  const image = meta.image ? echapperHtml(meta.image) : "";
  const socialImage = image
    ? `<meta property="og:image" content="${image}"><meta name="twitter:image" content="${image}">`
    : "";
  const jsonLd = JSON.stringify(meta.structuredData || {}).replace(
    /</g,
    "\\u003c",
  );
  return html
    .replace(
      /\s*<meta\s+(?:name="description"|property="og:[^"]+"|name="twitter:[^"]+")[^>]*>/gi,
      "",
    )
    .replace(/\s*<link\s+rel="canonical"[^>]*>/gi, "")
    .replace(/<title>[^<]*<\/title>/i, `<title>${title}</title>`)
    .replace(
      "</head>",
      `<meta name="description" content="${description}"><link rel="canonical" href="${canonical}"><meta property="og:type" content="${meta.type === "film" ? "video.movie" : "video.tv_show"}"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:url" content="${canonical}">${socialImage}<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${description}"><script type="application/ld+json">${jsonLd}</script></head>`,
    );
}

app.get("/favicon.ico", (req, res) => {
  res.sendFile(path.join(WEBV2_DIST, "icon.svg"));
});
app.get("/movies", (_req, res) => {
  envoyerWebV2(res);
});
app.get("/series", (_req, res) => {
  envoyerWebV2(res);
});
app.get("/movies/:slug", async (req, res) => {
  await envoyerFicheSeo(req, res, "film");
});
app.get("/series/:slug/s:saison/ep:episode", async (req, res) => {
  await envoyerFicheSeo(req, res, "serie");
});
app.get("/series/:slug", async (req, res) => {
  await envoyerFicheSeo(req, res, "serie");
});
app.get("/platforms/:slug", (req, res) => {
  envoyerWebV2(res);
});
const PAGES_PUBLIQUES = new Set([
  "app.html",
  "serie.html",
  "video.html",
  "sagas.html",
  "chaines-tv.html",
  "admin.html",
  "reports.html",
  "search.html",
  "account.html",
]);
app.get("/healthz", (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.set("X-Catalog-Loading", "on-demand");
  res.status(200).json({ status: "ok" });
});
app.get("/", (_req, res) => envoyerWebV2(res));
app.get("/chaines-tv", (_req, res) => {
  envoyerWebV2(res);
});
app.get("/:page", (req, res, next) => {
  if (!PAGES_PUBLIQUES.has(req.params.page)) return next();
  res.redirect(302, "/");
});
app.get("/search", (req, res) => {
  res.redirect(302, "/");
});
let db;
let pgPool = null;
function initialiserPostgres() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL manquant");
  }
  if (!pgPool) {
    const requiresSSL =
      process.env.DATABASE_URL.includes("supabase") ||
      process.env.FORCE_DB_SSL === "1";

    pgPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: requiresSSL ? { rejectUnauthorized: false } : false,
      max: Number(process.env.DB_POOL_MAX || 10),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      maxUses: 7_500,
    });
  }
  return pgPool;
}
async function garantirSchemaPostgres() {
  if (!process.env.DATABASE_URL) return;
  const pool = initialiserPostgres();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_data (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL
    );
  `);
}
const USER_JWT_SECRET = process.env.USER_JWT_SECRET;
function scryptAsync(motDePasse, sel) {
  return new Promise((resolve, reject) =>
    crypto.scrypt(motDePasse, sel, 64, (erreur, resultat) =>
      erreur ? reject(erreur) : resolve(resultat),
    ),
  );
}
async function genererHashMotDePasse(motDePasse) {
  const sel = crypto.randomBytes(16);
  const hash = await scryptAsync(motDePasse, sel);
  return { hash: hash.toString("hex"), sel: sel.toString("hex") };
}
async function verifierMotDePasseUtilisateur(motDePasse, hashHex, selHex) {
  try {
    const attendu = Buffer.from(hashHex, "hex");
    const calcule = await scryptAsync(motDePasse, Buffer.from(selHex, "hex"));
    return (
      attendu.length === calcule.length &&
      crypto.timingSafeEqual(attendu, calcule)
    );
  } catch (_) {
    return false;
  }
}
const COOKIE_SESSION = "firstseries_session";
function lireCookies(req) {
  return String(req.headers.cookie || "")
    .split(";")
    .reduce((cookies, morceau) => {
      const index = morceau.indexOf("=");
      if (index > 0)
        cookies[morceau.slice(0, index).trim()] = decodeURIComponent(
          morceau.slice(index + 1).trim(),
        );
      return cookies;
    }, {});
}
function creerJetonUtilisateur(user) {
  return jwt.sign(
    {
      userId: String(user.id),
      email: user.email,
      sessionVersion: user.session_version,
    },
    USER_JWT_SECRET,
    { expiresIn: "7d" },
  );
}
function definirSession(res, user) {
  const token = creerJetonUtilisateur(user);
  res.cookie(COOKIE_SESSION, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: "/",
  });
}
function effacerSession(res) {
  res.clearCookie(COOKIE_SESSION, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}
let schemaUtilisateursPromise = null;
async function garantirSchemaUtilisateurs() {
  if (schemaUtilisateursPromise) return schemaUtilisateursPromise;
  schemaUtilisateursPromise = (async () => {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL manquant");
    const pool = initialiserPostgres();
    await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      session_version INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS user_progress (
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      profile_id TEXT NOT NULL DEFAULT 'default',
      lectures JSONB NOT NULL DEFAULT '[]'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, profile_id)
    );
    CREATE TABLE IF NOT EXISTS user_progress_items (
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      profile_id TEXT NOT NULL DEFAULT 'default',
      content_id TEXT NOT NULL,
      lecture JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, profile_id, content_id)
    );
    CREATE INDEX IF NOT EXISTS user_progress_items_recent_idx
      ON user_progress_items(user_id, profile_id, updated_at DESC);
    CREATE TABLE IF NOT EXISTS user_settings (
      user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      selected_profile_id INTEGER,
      notifications BOOLEAN NOT NULL DEFAULT TRUE,
      privacy_mode TEXT NOT NULL DEFAULT 'standard',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
    await pool.query(
      "ALTER TABLE user_progress ADD COLUMN IF NOT EXISTS profile_id TEXT NOT NULL DEFAULT 'default'",
    );
    await pool.query(
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0",
    );
    await pool.query(
      "ALTER TABLE user_progress DROP CONSTRAINT IF EXISTS user_progress_pkey",
    );
    await pool.query(
      "ALTER TABLE user_progress ADD PRIMARY KEY (user_id, profile_id)",
    );
    await pool.query(`
      INSERT INTO user_progress_items(user_id, profile_id, content_id, lecture, updated_at)
      SELECT legacy.user_id, legacy.profile_id, legacy.content_id, legacy.lecture,
        CASE
          WHEN legacy.lecture->>'timestamp' ~ '^[0-9]+$'
          THEN to_timestamp((legacy.lecture->>'timestamp')::numeric / 1000)
          ELSE legacy.row_updated_at
        END
      FROM (
        SELECT DISTINCT ON (up.user_id, up.profile_id, COALESCE(entry->>'serieId', entry->>'id'))
          up.user_id,
          up.profile_id,
          COALESCE(entry->>'serieId', entry->>'id') AS content_id,
          entry AS lecture,
          up.updated_at AS row_updated_at
        FROM user_progress up
        CROSS JOIN LATERAL jsonb_array_elements(up.lectures) entry
        WHERE COALESCE(entry->>'serieId', entry->>'id', '') <> ''
        ORDER BY up.user_id, up.profile_id,
          COALESCE(entry->>'serieId', entry->>'id'),
          CASE WHEN entry->>'timestamp' ~ '^[0-9]+$' THEN (entry->>'timestamp')::numeric ELSE 0 END DESC
      ) legacy
      ON CONFLICT (user_id, profile_id, content_id) DO NOTHING
    `);
    await pool.query(`
      ALTER TABLE users ENABLE ROW LEVEL SECURITY;
      ALTER TABLE user_progress ENABLE ROW LEVEL SECURITY;
      ALTER TABLE user_settings ENABLE ROW LEVEL SECURITY;
      ALTER TABLE user_progress_items ENABLE ROW LEVEL SECURITY;
    `);
    await pool.query(`DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON TABLE users, user_progress, user_settings, user_progress_items FROM anon;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON TABLE users, user_progress, user_settings, user_progress_items FROM authenticated;
      END IF;
    END $$`);
    await pool.query(
      "SELECT setval(pg_get_serial_sequence('users', 'id'), COALESCE((SELECT MAX(id) FROM users), 1), true)",
    );
  })().catch((erreur) => {
    schemaUtilisateursPromise = null;
    throw erreur;
  });
  return schemaUtilisateursPromise;
}
function verifierUtilisateur(req, res, next) {
  const entete = req.headers.authorization || "";
  const token = entete.startsWith("Bearer ")
    ? entete.slice(7)
    : lireCookies(req)[COOKIE_SESSION];
  if (!token || !USER_JWT_SECRET)
    return res.status(401).json({ erreur: "Connexion requise" });
  try {
    req.user = jwt.verify(token, USER_JWT_SECRET);
    if (!req.user?.userId) throw new Error("Token invalide");
    initialiserPostgres()
      .query("SELECT session_version FROM users WHERE id = $1", [
        req.user.userId,
      ])
      .then((result) => {
        const version = result.rows[0]?.session_version;
        if (
          version === undefined ||
          Number(req.user.sessionVersion) !== Number(version)
        ) {
          return res
            .status(401)
            .json({ erreur: "Session invalide ou expirée" });
        }
        next();
      })
      .catch(() =>
        res.status(401).json({ erreur: "Session invalide ou expirée" }),
      );
  } catch (_) {
    return res.status(401).json({ erreur: "Session invalide ou expirée" });
  }
}
app.post("/api/auth/register", limiterAuthentification, async (req, res) => {
  try {
    if (!USER_JWT_SECRET)
      return res
        .status(500)
        .json({ erreur: "USER_JWT_SECRET manquant sur Render" });
    await garantirSchemaUtilisateurs();
    const email = String(req.body?.email || "")
      .trim()
      .toLowerCase();
    const motDePasse = String(req.body?.motDePasse || "");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return res.status(400).json({ erreur: "Adresse email invalide." });
    if (motDePasse.length < 10)
      return res.status(400).json({
        erreur: "Le mot de passe doit contenir au moins 10 caractères.",
      });
    const existe = await initialiserPostgres().query(
      "SELECT id FROM users WHERE email = $1",
      [email],
    );
    if (existe.rows.length)
      return res
        .status(409)
        .json({ erreur: "Un compte existe déjà avec cet email." });
    const { hash, sel } = await genererHashMotDePasse(motDePasse);
    const result = await initialiserPostgres().query(
      "INSERT INTO users (email,password_hash,password_salt) VALUES ($1,$2,$3) RETURNING id,email,session_version",
      [email, hash, sel],
    );
    const user = result.rows[0];
    await initialiserPostgres().query(
      "INSERT INTO user_progress (user_id, profile_id, lectures) VALUES ($1,'default','[]'::jsonb) ON CONFLICT (user_id, profile_id) DO NOTHING",
      [user.id],
    );
    definirSession(res, user);
    res.status(201).json({ user: { id: String(user.id), email: user.email } });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erreur: "Impossible de créer le compte." });
  }
});
app.post("/api/auth/login", limiterAuthentification, async (req, res) => {
  try {
    if (!USER_JWT_SECRET)
      return res
        .status(500)
        .json({ erreur: "USER_JWT_SECRET manquant sur Render" });
    await garantirSchemaUtilisateurs();
    const email = String(req.body?.email || "")
      .trim()
      .toLowerCase();
    const motDePasse = String(req.body?.motDePasse || "");
    const result = await initialiserPostgres().query(
      "SELECT id,email,password_hash,password_salt,session_version FROM users WHERE email = $1",
      [email],
    );
    const user = result.rows[0];
    if (
      !user ||
      !(await verifierMotDePasseUtilisateur(
        motDePasse,
        user.password_hash,
        user.password_salt,
      ))
    )
      return res
        .status(401)
        .json({ erreur: "Email ou mot de passe incorrect." });
    definirSession(res, user);
    res.json({ user: { id: String(user.id), email: user.email } });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erreur: "Impossible de se connecter." });
  }
});

app.use("/api/tv-auth", (req, res, next) => {
  res.set({
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Cross-Origin-Resource-Policy": "cross-origin",
  });
  if (req.method === "OPTIONS") return res.status(204).end();
  next();
});
app.post("/api/tv-auth/sessions", (req, res) => {
  let code;
  do {
    code = String(crypto.randomInt(100000, 1000000));
  } while ([...sessionsAuthTv.values()].some((s) => s.code === code));
  const id = crypto.randomBytes(24).toString("hex");
  sessionsAuthTv.set(id, {
    code,
    createdAt: Date.now(),
    token: null,
    user: null,
  });
  res.status(201).json({ id, code, expiresIn: TV_AUTH_TTL_MS });
});
app.get("/api/tv-auth/sessions/:id", (req, res) => {
  const id = String(req.params.id || "");
  const session = sessionsAuthTv.get(id);
  if (!session || Date.now() - session.createdAt > TV_AUTH_TTL_MS) {
    sessionsAuthTv.delete(id);
    return res.status(404).json({ erreur: "Connexion expirée." });
  }
  if (!session.token) return res.json({ status: "pending" });
  const payload = {
    status: "approved",
    token: session.token,
    user: session.user,
  };
  sessionsAuthTv.delete(id);
  res.json(payload);
});
app.get("/api/tv-auth/sessions/:id/qr", async (req, res) => {
  const session = sessionsAuthTv.get(String(req.params.id || ""));
  if (!session || Date.now() - session.createdAt > TV_AUTH_TTL_MS)
    return res.status(404).end();
  try {
    const png = await QRCode.toBuffer(
      `${SITE_ORIGIN}/tv-login?code=${session.code}`,
      { width: 420, margin: 2, color: { dark: "#06121B", light: "#FFFFFF" } },
    );
    res.type("png").send(png);
  } catch {
    res.status(500).end();
  }
});
app.post("/api/tv-auth/login", limiterAuthentification, async (req, res) => {
  try {
    if (!USER_JWT_SECRET)
      return res
        .status(500)
        .json({ erreur: "Service de connexion indisponible." });
    await garantirSchemaUtilisateurs();
    const email = String(req.body?.email || "")
        .trim()
        .toLowerCase(),
      motDePasse = String(req.body?.motDePasse || "");
    const result = await initialiserPostgres().query(
      "SELECT id,email,password_hash,password_salt,session_version FROM users WHERE email = $1",
      [email],
    );
    const user = result.rows[0];
    if (
      !user ||
      !(await verifierMotDePasseUtilisateur(
        motDePasse,
        user.password_hash,
        user.password_salt,
      ))
    )
      return res
        .status(401)
        .json({ erreur: "Email ou mot de passe incorrect." });
    res.json({
      token: creerJetonUtilisateur(user),
      user: { id: String(user.id), email: user.email },
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erreur: "Impossible de se connecter." });
  }
});
app.post("/api/tv-auth/approve", verifierUtilisateur, (req, res) => {
  const code = String(req.body?.code || "")
    .replace(/\D/g, "")
    .slice(0, 6);
  const entry = [...sessionsAuthTv.entries()].find(
    ([, session]) =>
      session.code === code && Date.now() - session.createdAt <= TV_AUTH_TTL_MS,
  );
  if (!entry)
    return res.status(404).json({ erreur: "Code TV invalide ou expiré." });
  entry[1].token = creerJetonUtilisateur({
    id: req.user.userId,
    email: req.user.email,
    session_version: req.user.sessionVersion,
  });
  entry[1].user = { id: String(req.user.userId), email: req.user.email || "" };
  res.json({ ok: true });
});
app.get("/tv-login", (req, res) => {
  const code = String(req.query.code || "")
    .replace(/\D/g, "")
    .slice(0, 6);
  res
    .type("html")
    .send(
      `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connecter FirstSeries TV</title><style>body{margin:0;background:#04070b;color:#fff;font-family:Arial;display:grid;min-height:100vh;place-items:center}.box{width:min(92vw,430px);background:#081721;padding:28px;border-radius:24px}.logo{font-size:30px;font-weight:900}.logo span{color:#16b9f4}input,button{box-sizing:border-box;width:100%;padding:15px;margin-top:12px;border-radius:12px;border:1px solid #294454;font-size:16px}input{background:#06121b;color:#fff}button{background:#16b9f4;color:#001018;border:0;font-weight:800}.code{text-align:center;font-size:38px;letter-spacing:8px;margin:18px}#msg{color:#aeb9c6;margin-top:14px}</style></head><body><main class="box"><div class="logo">First<span>Series</span></div><p>Connecte ton compte à la TV</p><div class="code">${code || "------"}</div><input id="email" type="email" placeholder="Adresse email"><input id="password" type="password" placeholder="Mot de passe"><button id="go">Se connecter et autoriser</button><div id="msg"></div></main><script>const code=${JSON.stringify(code)};document.querySelector('#go').onclick=async()=>{const msg=document.querySelector('#msg');msg.textContent='Connexion…';try{let r=await fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:document.querySelector('#email').value,motDePasse:document.querySelector('#password').value})});let j=await r.json();if(!r.ok)throw Error(j.erreur||'Connexion impossible');r=await fetch('/api/tv-auth/approve',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code})});j=await r.json();if(!r.ok)throw Error(j.erreur||'Autorisation impossible');msg.textContent='TV connectée. Tu peux fermer cette page.';document.querySelector('#go').disabled=true}catch(e){msg.textContent=e.message}}</script></body></html>`,
    );
});
app.put("/api/auth/password", verifierUtilisateur, async (req, res) => {
  try {
    await garantirSchemaUtilisateurs();
    const ancienMotDePasse = String(req.body?.ancienMotDePasse || "");
    const nouveauMotDePasse = String(req.body?.nouveauMotDePasse || "");
    if (nouveauMotDePasse.length < 10)
      return res.status(400).json({
        erreur: "Le nouveau mot de passe doit contenir au moins 10 caractères.",
      });
    const result = await initialiserPostgres().query(
      "SELECT password_hash,password_salt FROM users WHERE id = $1",
      [req.user.userId],
    );
    const user = result.rows[0];
    if (
      !user ||
      !(await verifierMotDePasseUtilisateur(
        ancienMotDePasse,
        user.password_hash,
        user.password_salt,
      ))
    ) {
      return res.status(401).json({ erreur: "Ancien mot de passe incorrect." });
    }
    const { hash, sel } = await genererHashMotDePasse(nouveauMotDePasse);
    await initialiserPostgres().query(
      "UPDATE users SET password_hash = $1, password_salt = $2, updated_at = NOW() WHERE id = $3",
      [hash, sel, req.user.userId],
    );
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erreur: "Impossible de changer le mot de passe." });
  }
});
app.get("/api/auth/me", verifierUtilisateur, async (req, res) =>
  res.json({
    user: { id: String(req.user.userId), email: req.user.email || "" },
  }),
);
app.post("/api/auth/logout", (req, res) => {
  effacerSession(res);
  res.status(204).end();
});
app.post("/api/auth/logout-all", verifierUtilisateur, async (req, res) => {
  try {
    await garantirSchemaUtilisateurs();
    await initialiserPostgres().query(
      "UPDATE users SET session_version = session_version + 1, updated_at = NOW() WHERE id = $1",
      [req.user.userId],
    );
    effacerSession(res);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res
      .status(500)
      .json({ erreur: "Impossible de déconnecter les appareils." });
  }
});
app.get("/api/account/settings", verifierUtilisateur, async (req, res) => {
  try {
    await garantirSchemaUtilisateurs();
    const result = await initialiserPostgres().query(
      "SELECT selected_profile_id, notifications, privacy_mode FROM user_settings WHERE user_id = $1",
      [req.user.userId],
    );
    res.json(
      result.rows[0] || {
        selected_profile_id: null,
        notifications: true,
        privacy_mode: "standard",
      },
    );
  } catch (e) {
    console.error(e);
    res.status(500).json({ erreur: "Impossible de récupérer les paramètres." });
  }
});
app.put("/api/account/settings", verifierUtilisateur, async (req, res) => {
  try {
    await garantirSchemaUtilisateurs();
    const profileId =
      req.body?.selectedProfileId == null
        ? null
        : Number.parseInt(req.body.selectedProfileId, 10);
    if (profileId !== null) {
      const profile = await initialiserPostgres().query(
        "SELECT id FROM user_profiles WHERE id = $1 AND user_id = $2",
        [profileId, req.user.userId],
      );
      if (!profile.rowCount)
        return res.status(400).json({ erreur: "Profil invalide." });
    }
    const notifications = req.body?.notifications !== false;
    const privacyMode =
      req.body?.privacyMode === "minimal" ? "minimal" : "standard";
    const result = await initialiserPostgres().query(
      `INSERT INTO user_settings (user_id, selected_profile_id, notifications, privacy_mode, updated_at)
      VALUES ($1,$2,$3,$4,NOW()) ON CONFLICT (user_id) DO UPDATE SET selected_profile_id=EXCLUDED.selected_profile_id, notifications=EXCLUDED.notifications, privacy_mode=EXCLUDED.privacy_mode, updated_at=NOW()
      RETURNING selected_profile_id, notifications, privacy_mode`,
      [req.user.userId, profileId, notifications, privacyMode],
    );
    res.json(result.rows[0]);
  } catch (e) {
    console.error(e);
    res
      .status(500)
      .json({ erreur: "Impossible d'enregistrer les paramètres." });
  }
});
async function resoudreProfileProgression(userId, valeur) {
  const explicite = String(valeur || "").trim().slice(0, 80);
  if (explicite && explicite !== "default") return explicite;
  const r = await initialiserPostgres().query(
    "SELECT selected_profile_id FROM user_settings WHERE user_id = $1",
    [userId],
  );
  return r.rows[0]?.selected_profile_id != null
    ? String(r.rows[0].selected_profile_id)
    : "default";
}
function identifiantProgression(lecture) {
  return String(lecture?.serieId || lecture?.id || "").trim().slice(0, 160);
}
async function lireProgressionEnLigne(userId, profileId, client = initialiserPostgres()) {
  const r = await client.query(
    "SELECT lecture FROM user_progress_items WHERE user_id=$1 AND profile_id=$2 ORDER BY updated_at DESC LIMIT 12",
    [userId, profileId],
  );
  return r.rows.map((row) => row.lecture);
}
async function enregistrerProgressionEnLigne(client, userId, profileId, lecture) {
  const contentId = identifiantProgression(lecture);
  if (!contentId) throw new Error("Progression invalide");
  const propre = { ...lecture, serieId: contentId, timestamp: Date.now() };
  await client.query(
    `INSERT INTO user_progress_items(user_id,profile_id,content_id,lecture,updated_at)
     VALUES($1,$2,$3,$4,NOW())
     ON CONFLICT(user_id,profile_id,content_id)
     DO UPDATE SET lecture=EXCLUDED.lecture, updated_at=NOW()`,
    [userId, profileId, contentId, JSON.stringify(propre)],
  );
}
app.get("/api/progress", verifierUtilisateur, async (req, res) => {
  try {
    await garantirSchemaUtilisateurs();
    const profileId = await resoudreProfileProgression(
      req.user.userId,
      req.query?.profileId,
    );
    res.set("Cache-Control", "no-store");
    res.json({ lectures: await lireProgressionEnLigne(req.user.userId, profileId) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erreur: "Impossible de récupérer la progression." });
  }
});
app.put("/api/progress", verifierUtilisateur, async (req, res) => {
  const client = await initialiserPostgres().connect();
  try {
    await garantirSchemaUtilisateurs();
    const lectures = Array.isArray(req.body?.lectures)
      ? req.body.lectures.slice(0, 12)
      : [];
    const profileId = await resoudreProfileProgression(
      req.user.userId,
      req.body?.profileId,
    );
    await client.query("BEGIN");
    for (const lecture of lectures)
      await enregistrerProgressionEnLigne(
        client,
        req.user.userId,
        profileId,
        lecture,
      );
    const resultat = await lireProgressionEnLigne(
      req.user.userId,
      profileId,
      client,
    );
    await client.query("COMMIT");
    res.json({ ok: true, lectures: resultat });
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    console.error(e);
    res
      .status(500)
      .json({ erreur: "Impossible d'enregistrer la progression." });
  } finally {
    client.release();
  }
});
app.put("/api/progress/item", verifierUtilisateur, async (req, res) => {
  try {
    await garantirSchemaUtilisateurs();
    const profileId = await resoudreProfileProgression(
      req.user.userId,
      req.body?.profileId,
    );
    await enregistrerProgressionEnLigne(
      initialiserPostgres(),
      req.user.userId,
      profileId,
      req.body?.lecture,
    );
    res.json({
      ok: true,
      lectures: await lireProgressionEnLigne(req.user.userId, profileId),
    });
  } catch (e) {
    console.error(e);
    res.status(400).json({ erreur: "Impossible d'enregistrer la progression." });
  }
});
app.delete("/api/progress/:contentId", verifierUtilisateur, async (req, res) => {
  try {
    await garantirSchemaUtilisateurs();
    const profileId = await resoudreProfileProgression(
      req.user.userId,
      req.query?.profileId,
    );
    await initialiserPostgres().query(
      "DELETE FROM user_progress_items WHERE user_id=$1 AND profile_id=$2 AND content_id=$3",
      [req.user.userId, profileId, String(req.params.contentId).slice(0, 160)],
    );
    res.json({
      ok: true,
      lectures: await lireProgressionEnLigne(req.user.userId, profileId),
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erreur: "Impossible de retirer cette progression." });
  }
});

const ADMIN_JWT_SECRET = process.env.ADMIN_JWT_SECRET;
function motDePasseValide(motDePasse, hashHex, selHex) {
  const sel = Buffer.from(selHex, "hex");
  const hashAttendu = Buffer.from(hashHex, "hex");
  const hashCalcule = crypto.scryptSync(motDePasse, sel, 64);
  return (
    hashCalcule.length === hashAttendu.length &&
    crypto.timingSafeEqual(hashCalcule, hashAttendu)
  );
}
app.post("/api/admin/login", async (req, res) => {
  if (!ADMIN_JWT_SECRET) {
    console.error("ADMIN_JWT_SECRET manquant.");
    return res
      .status(500)
      .json({ erreur: "Authentification admin non configurée" });
  }
  try {
    const { motDePasse } = req.body;
    if (!motDePasse) {
      return res.status(400).json({ erreur: "Mot de passe requis" });
    }
    if (!process.env.DATABASE_URL) {
      return res.status(500).json({ erreur: "Base de données non configurée" });
    }
    await garantirSchemaPostgres();
    const pool = initialiserPostgres();
    const result = await pool.query(
      "SELECT hash, sel FROM app_admin WHERE id = $1",
      ["admin"],
    );
    if (!result.rows || !result.rows[0]) {
      return res.status(500).json({
        erreur:
          "Aucun mot de passe admin défini. Exécutez set-admin-password.js.",
      });
    }
    const { hash, sel } = result.rows[0];
    if (!motDePasseValide(motDePasse, hash, sel)) {
      return res.status(401).json({ erreur: "Mot de passe incorrect" });
    }
    const token = jwt.sign({ role: "admin" }, ADMIN_JWT_SECRET, {
      expiresIn: "12h",
    });
    res.json({ token });
  } catch (erreur) {
    console.error(erreur);
    res
      .status(500)
      .json({ erreur: "Erreur lors de la vérification du mot de passe" });
  }
});
function verifierAdmin(req, res, next) {
  const entete = req.headers.authorization || "";
  const token = entete.startsWith("Bearer ") ? entete.slice(7) : null;
  if (!token || !ADMIN_JWT_SECRET) {
    return res.status(401).json({ erreur: "Authentification requise" });
  }
  try {
    jwt.verify(token, ADMIN_JWT_SECRET);
    next();
  } catch (erreur) {
    return res
      .status(401)
      .json({ erreur: "Session admin invalide ou expir�e" });
  }
}
function normaliserSerie(serie) {
  return {
    id: serie.id,
    tmdbId: serie.tmdbId || null,
    tmdbType: serie.tmdbType || null,
    plateformes: Array.isArray(serie.plateformes) ? serie.plateformes : [],
    titre: serie.titre || "",
    synopsis: serie.synopsis || "",
    miniature: serie.miniature || "",
    genres: Array.isArray(serie.genres) ? serie.genres : [],
    affiche: Boolean(serie.affiche),
    carrousel: Boolean(serie.carrousel),
    type: serie.type === "film" ? "film" : "serie",
    date: serie.date || serie.release_date || serie.first_air_date || "",
    videoUrl: serie.videoUrl || "",
    saisons: Array.isArray(serie.saisons) ? serie.saisons : [],
  };
}
const DONNEES_FALLBACK = {
  series: [],
  commentaires: [],
};
const FALLBACK_DATA_PATH = path.join(__dirname, "data.json");
const CATALOG_STORAGE = process.env.CATALOG_STORAGE || (process.env.DATABASE_URL ? "postgres" : "local");
if (!["local", "postgres"].includes(CATALOG_STORAGE)) {
  throw new Error("CATALOG_STORAGE doit être local ou postgres");
}
const localCatalog = require("./services/local-catalog").createLocalCatalog(
  process.env.CATALOG_DATA_PATH
    ? path.resolve(__dirname, process.env.CATALOG_DATA_PATH)
    : FALLBACK_DATA_PATH,
);
const CATALOG_CACHE_TTL_MS = 30 * 1000;
let catalogCache = null;
let catalogCacheTime = 0;
let catalogLoadPromise = null;
let catalogEtag = null;
async function lireDonneesDepuisPostgres() {
  if (!process.env.DATABASE_URL) return null;
  try {
    const pool = initialiserPostgres();
    const result = await pool.query(
      "SELECT value FROM app_data WHERE key = $1",
      ["catalog"],
    );
    if (!result.rows || result.rows.length === 0) {
      return { series: [], commentaires: [] };
    }
    const payload = result.rows[0].value || { series: [], commentaires: [] };
    return {
      series: Array.isArray(payload.series) ? payload.series : [],
      commentaires: Array.isArray(payload.commentaires)
        ? payload.commentaires
        : [],
    };
  } catch (erreur) {
    console.warn(
      "Lecture PostgreSQL impossible, fallback local activ�:",
      erreur.message || erreur,
    );
    throw erreur;
  }
}
async function ecrireDonneesVersPostgres(donnees) {
  if (!process.env.DATABASE_URL) return false;
  try {
    await garantirSchemaPostgres();
    const pool = initialiserPostgres();
    const payload = {
      series: Array.isArray(donnees?.series) ? donnees.series : [],
      commentaires: Array.isArray(donnees?.commentaires)
        ? donnees.commentaires
        : [],
    };
    await require("./services/postgres-catalog").saveCatalog(pool, payload);
    return true;
  } catch (erreur) {
    console.warn(
      "�criture PostgreSQL impossible, fallback local activ�:",
      erreur.message || erreur,
    );
    return false;
  }
}
function lireDonneesFallback() {
  try {
    if (!fs.existsSync(FALLBACK_DATA_PATH)) {
      fs.writeFileSync(
        FALLBACK_DATA_PATH,
        JSON.stringify(DONNEES_FALLBACK, null, 2),
        "utf8",
      );
      return { ...DONNEES_FALLBACK };
    }
    const raw = fs.readFileSync(FALLBACK_DATA_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return {
      series: Array.isArray(parsed?.series) ? parsed.series : [],
      commentaires: Array.isArray(parsed?.commentaires)
        ? parsed.commentaires
        : [],
    };
  } catch (erreur) {
    console.warn(
      "Impossible de lire le fallback local :",
      erreur.message || erreur,
    );
    return { ...DONNEES_FALLBACK };
  }
}
function ecrireDonneesFallback(donnees) {
  try {
    const serialisable = {
      series: Array.isArray(donnees?.series) ? donnees.series : [],
      commentaires: Array.isArray(donnees?.commentaires)
        ? donnees.commentaires
        : [],
    };
    fs.writeFileSync(
      FALLBACK_DATA_PATH,
      JSON.stringify(serialisable, null, 2),
      "utf8",
    );
    return true;
  } catch (erreur) {
    console.warn(
      "Impossible d'�crire le fallback local :",
      erreur.message || erreur,
    );
    return false;
  }
}
async function lireDonnees() {
  if (catalogCache && Date.now() - catalogCacheTime < CATALOG_CACHE_TTL_MS) {
    return { ...catalogCache, series: [...catalogCache.series] };
  }

  if (!catalogLoadPromise) {
    catalogLoadPromise = (async () => {
      if (CATALOG_STORAGE === "local") return localCatalog.read();
      if (process.env.DATABASE_URL) {
        const depuisPostgres = await lireDonneesDepuisPostgres();
        if (depuisPostgres) return depuisPostgres;
      }
      return lireDonneesFallback();
    })()
      .catch((error) => { if (catalogCache) return catalogCache; throw error; })
      .then((donnees) => {
        catalogCache = donnees;
        catalogCacheTime = Date.now();
        catalogEtag = `"${crypto.createHash("sha1").update(JSON.stringify(donnees)).digest("hex")}"`;
        return donnees;
      })
      .finally(() => {
        catalogLoadPromise = null;
      });
  }

  const loaded = await catalogLoadPromise;
  return { ...loaded, series: [...loaded.series] };
}
async function ecrireDonnees(donnees) {
  if (CATALOG_STORAGE === "local") {
    localCatalog.write(donnees);
    catalogCache = donnees;
    catalogCacheTime = Date.now();
    catalogEtag = `"${crypto.createHash("sha1").update(JSON.stringify(donnees)).digest("hex")}"`;
    return;
  }
  if (process.env.DATABASE_URL) {
    const ok = await ecrireDonneesVersPostgres(donnees);
    if (ok) {
      donnees = { ...donnees, series: donnees.series.map(require("./services/postgres-catalog").indexItem) };
      catalogCache = donnees;
      catalogCacheTime = Date.now();
      catalogEtag = `"${crypto.createHash("sha1").update(JSON.stringify(donnees)).digest("hex")}"`;
      return;
    }
  }

  ecrireDonneesFallback(donnees);
  catalogCache = donnees;
  catalogCacheTime = Date.now();
  catalogEtag = `"${crypto.createHash("sha1").update(JSON.stringify(donnees)).digest("hex")}"`;
}
function genererId(prefixe) {
  return `${prefixe}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
}
function parseGenres(genres) {
  if (!Array.isArray(genres)) return [];
  return genres.map((genre) => (genre || "").toString().trim()).filter(Boolean);
}
async function trouverSerie(donnees, serieId) {
  const position = donnees.series.findIndex((s) => s.id === serieId);
  if (position < 0) return undefined;
  const item = donnees.series[position];
  if (!item.catalogDetailKey) return item;
  const detail = await require("./services/postgres-catalog").hydrateSeries(initialiserPostgres(), item);
  donnees.series[position] = detail;
  return detail;
}
function trouverSaison(serie, saisonId) {
  return serie.saisons.find((s) => s.id === saisonId);
}
function trouverEpisode(saison, episodeId) {
  return saison.episodes.find((e) => e.id === episodeId);
}
function getTmdbToken() {
  return (
    process.env.TMDB_API_TOKEN ||
    process.env.TMDB_READ_ACCESS_TOKEN ||
    process.env.TMDB_API_KEY ||
    ""
  ).trim();
}
async function tmdbFetch(path, params = {}) {
  const token = getTmdbToken();
  if (!token) {
    const error = new Error(
      "TMDB non configur�. Ajoute TMDB_API_TOKEN dans les variables d'environnement.",
    );
    error.statusCode = 503;
    throw error;
  }
  const url = new URL(`https://api.themoviedb.org/3${path}`);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "")
      url.searchParams.set(key, value);
  });
  const headers = {
    accept: "application/json",
    Authorization: `Bearer ${token}`,
  };
  const response = await fetch(url, { headers });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    const error = new Error(
      `TMDB a r�pondu ${response.status}${body ? `: ${body.slice(0, 300)}` : ""}`,
    );
    error.statusCode = response.status === 401 ? 502 : response.status;
    throw error;
  }
  return response.json();
}

const FANART_BACKDROP_TTL_MS = 24 * 60 * 60 * 1000;
const fanartBackdropCache = new Map();
function getFanartApiKey() {
  return (
    process.env.FANART_API_KEY ||
    process.env.FANART_PROJECT_KEY ||
    ""
  ).trim();
}
function choisirFondFanart(images = []) {
  const candidates = images
    .filter(
      (image) =>
        typeof image?.url === "string" &&
        /^https?:\/\//i.test(image.url) &&
        Number(image.width) > 0 &&
        Number(image.height) > 0,
    )
    .map((image) => ({
      ...image,
      width: Number(image.width),
      height: Number(image.height),
      ratio: Number(image.width) / Number(image.height),
    }))
    .filter(
      (image) =>
        image.width >= 1280 &&
        Math.abs(image.ratio - 16 / 9) < 0.01,
    )
    .sort(
      (a, b) =>
        b.width * b.height - a.width * a.height ||
        Number(b.likes || 0) - Number(a.likes || 0),
    );
  return candidates[0] || null;
}
async function fanartFetch(mediaType, externalId) {
  const apiKey = getFanartApiKey();
  if (!apiKey) {
    const error = new Error("FANART_API_KEY non configurée");
    error.statusCode = 503;
    throw error;
  }
  const category = mediaType === "movie" ? "movies" : "tv";
  const url = new URL(
    `https://webservice.fanart.tv/v3/${category}/${externalId}`,
  );
  url.searchParams.set("api_key", apiKey);
  const response = await fetch(url);
  if (!response.ok) {
    const error = new Error(`Fanart.tv a répondu ${response.status}`);
    error.statusCode = response.status === 404 ? 404 : 502;
    throw error;
  }
  return response.json();
}
function tmdbImage(path, size = "original") {
  return path ? `https://image.tmdb.org/t/p/${size}${path}` : "";
}
function tmdbPosterPreferred(details = {}, fallbackSize = "w1280") {
  if (!details || typeof details !== "object") return "";
  return (
    tmdbImage(details.poster_path, "w780") ||
    tmdbImage(details.backdrop_path, fallbackSize) ||
    ""
  );
}
async function omdbFetchByImdbId(imdbId) {
  const key = process.env.OMDB_API_KEY || process.env.OMDB_KEY;
  if (!key) {
    const error = new Error("OMDb API key not configured (OMDB_API_KEY)");
    error.statusCode = 503;
    throw error;
  }
  const url = `http://www.omdbapi.com/?i=${encodeURIComponent(imdbId)}&apikey=${encodeURIComponent(key)}&plot=full&r=json`;
  const response = await fetch(url);
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    const error = new Error(
      `OMDb responded ${response.status}${body ? `: ${body.slice(0, 300)}` : ""}`,
    );
    error.statusCode = response.status;
    throw error;
  }
  const data = await response.json();
  if (data.Response === "False") {
    const error = new Error(data.Error || "OMDb returned false");
    error.statusCode = 404;
    throw error;
  }
  return data;
}
function genresDepuisTmdb(items = []) {
  return items.map((genre) => genre?.name).filter(Boolean);
}
function normaliserTmdbResult(item) {
  const isMovie = item.media_type === "movie" || item.title !== undefined;
  return {
    id: item.id,
    type: isMovie ? "film" : "serie",
    titre: isMovie
      ? item.title || item.original_title || ""
      : item.name || item.original_name || "",
    date: isMovie ? item.release_date || "" : item.first_air_date || "",
    synopsis: item.overview || "",
    poster: tmdbImage(item.poster_path, "w500"),
    backdrop: tmdbImage(item.backdrop_path, "w1280"),
    note: Number.isFinite(Number(item.vote_average))
      ? Number(item.vote_average)
      : null,
  };
}

const PLATEFORMES_STREAMING = {
  netflix: { label: "Netflix", providerId: 8 },
  "prime-video": { label: "Prime Video", providerId: 119 },
  "paramount-plus": { label: "Paramount+", providerId: 531 },
  "disney-plus": { label: "Disney+", providerId: 337 },
  "apple-tv": { label: "Apple TV", providerId: 350 },
  marvel: { label: "Marvel", keyword: "Marvel" },
  "warner-bros": { label: "Warner Bros", keyword: "Warner Bros" },
  dc: { label: "DC", keyword: "DC" },
};

async function importerTmdbDansCatalogue(tmdbId, type) {
  const safeType = (type || "").toString().toLowerCase();
  if (
    !Number.isInteger(Number(tmdbId)) ||
    Number(tmdbId) <= 0 ||
    !["film", "serie"].includes(safeType)
  ) {
    throw new Error("tmdbId et type valides requis.");
  }

  const donnees = await lireDonnees();
  const existant = (donnees.series || []).find(
    (serie) =>
      Number(serie.tmdbId) === Number(tmdbId) &&
      (serie.type || "").toLowerCase() === safeType,
  );
  if (existant) {
    return {
      inserted: false,
      item: { ...existant, isLocal: true, source: "local" },
    };
  }

  const details =
    safeType === "film"
      ? await tmdbFetch(`/movie/${tmdbId}`, { language: "fr-FR" })
      : await tmdbFetch(`/tv/${tmdbId}`, { language: "fr-FR" });

  const nouveau = {
    id: genererId("serie"),
    tmdbId: Number(tmdbId),
    tmdbType: safeType === "film" ? "movie" : "tv",
    titre:
      safeType === "film"
        ? details.title || details.original_title || ""
        : details.name || details.original_name || "",
    synopsis: details.overview || "",
    miniature: tmdbPosterPreferred(details),
    affiche: tmdbImage(details.poster_path, "w500"),
    genres: genresDepuisTmdb(details.genres),
    type: safeType,
    date: details.release_date || details.first_air_date || "",
    videoUrl:
      safeType === "film"
        ? `https://vidzy.org/movie/${encodeURIComponent(tmdbId)}/vf`
        : "",
    saisons: [],
    isLocal: true,
    source: "local",
  };

  if (safeType === "serie") {
    const saisons = [];
    for (const saison of (details.seasons || []).filter(
      (s) => Number(s.season_number) > 0,
    )) {
      try {
        const seasonDetails = await tmdbFetch(
          `/tv/${tmdbId}/season/${saison.season_number}`,
          { language: "fr-FR" },
        );
        saisons.push({
          id: genererId("saison"),
          numero: Number(saison.season_number),
          tmdbSeasonNumber: Number(saison.season_number),
          poster: tmdbImage(seasonDetails.poster_path, "w500"),
          episodes: (seasonDetails.episodes || []).map((episode) => ({
            id: genererId("episode"),
            tmdbId: episode.id,
            numero: Number(episode.episode_number),
            titre: episode.name || `Épisode ${episode.episode_number}`,
            synopsis: episode.overview || "",
            miniature: tmdbImage(episode.still_path, "w500"),
            videoUrl: `https://vidzy.org/serie/${encodeURIComponent(tmdbId)}/${encodeURIComponent(saison.season_number)}/${encodeURIComponent(episode.episode_number)}/vf`,
            sources: [],
          })),
        });
      } catch (seasonError) {
        console.warn(
          `TMDB saison ${saison.season_number} ignorée:`,
          seasonError.message,
        );
      }
    }
    nouveau.saisons = saisons.sort((a, b) => a.numero - b.numero);
  }

  donnees.series.push(nouveau);
  await ecrireDonnees(donnees);
  return { inserted: true, item: nouveau };
}

function normaliserSagaTmdb(collection) {
  if (!collection || !collection.id || !collection.name) return null;
  return {
    tmdbId: Number(collection.id),
    titre: collection.name,
    miniature: tmdbImage(collection.poster_path, "w500"),
    backdrop: tmdbImage(collection.backdrop_path, "w1280"),
  };
}

app.post("/api/admin/sync-series", verifierAdmin, (req, res) => {
  if (!getTmdbToken()) {
    return res
      .status(503)
      .json({ erreur: "Synchronisation TMDB non configurée." });
  }
  if (synchronisationCatalogueTmdbEnCours) {
    return res.status(409).json({
      erreur: "Une synchronisation est déjà en cours.",
      etat: { ...synchronisationCatalogueTmdbEtat },
    });
  }
  synchroniserCatalogueSeriesTmdb().catch(erreur =>
    console.error("Synchronisation TMDB du catalogue impossible:", erreur),
  );
  return res.status(202).json({
    etat: { ...synchronisationCatalogueTmdbEtat },
  });
});

app.get("/api/admin/sync-series", verifierAdmin, (req, res) => {
  res.json(
    synchronisationCatalogueTmdbEtat || {
      running: false,
      totalSeries: 0,
      seriesVerifiees: 0,
      saisonsAjoutees: 0,
      episodesAjoutes: 0,
      erreurs: 0,
      erreur: null,
    },
  );
});

app.post("/api/admin/sync-sagas", verifierAdmin, async (req, res) => {
  if (importTmdbEnCours)
    return res
      .status(409)
      .json({ erreur: "Un import TMDB est déjà en cours." });
  importTmdbEnCours = true;
  try {
    const donnees = await lireDonnees();
    const films = (donnees.series || []).filter(
      (item) =>
        item &&
        (item.type || "").toLowerCase() === "film" &&
        Number.isInteger(Number(item.tmdbId)) &&
        Number(item.tmdbId) > 0,
    );
    const collections = new Map();
    let analysed = 0;
    let imported = 0;
    let updated = 0;
    const errors = [];

    for (const film of films) {
      try {
        const details = await tmdbFetch(`/movie/${film.tmdbId}`, {
          language: "fr-FR",
        });
        const saga = normaliserSagaTmdb(details.belongs_to_collection);
        analysed++;
        if (!saga) continue;
        film.saga = saga;
        collections.set(saga.tmdbId, saga);
        updated++;
      } catch (error) {
        errors.push({
          tmdbId: film.tmdbId,
          message: error.message || String(error),
        });
      }
    }

    for (const saga of collections.values()) {
      try {
        const details = await tmdbFetch(`/collection/${saga.tmdbId}`, {
          language: "fr-FR",
        });
        for (const part of details.parts || []) {
          if (!part?.id) continue;
          let film = (donnees.series || []).find(
            (item) =>
              Number(item.tmdbId) === Number(part.id) &&
              (item.type || "").toLowerCase() === "film",
          );
          if (!film) {
            const result = await importerTmdbDansCatalogue(part.id, "film");
            film = result.item;
            if (result.inserted) {
              donnees.series.push(film);
              imported++;
            }
          }
          if (film) film.saga = saga;
        }
      } catch (error) {
        errors.push({
          saga: saga.titre,
          message: error.message || String(error),
        });
      }
    }

    await ecrireDonnees(donnees);
    res.json({ analysed, sagas: collections.size, imported, updated, errors });
  } catch (error) {
    console.error("/api/admin/sync-sagas:", error);
    res.status(error.statusCode || 500).json({
      erreur: error.message || "Synchronisation des sagas impossible",
    });
  } finally {
    importTmdbEnCours = false;
  }
});

async function rechercheTmdbCachee(query, type = "multi") {
  const normalizedQuery = String(query || "")
    .trim()
    .toLowerCase();
  const key = `${type}:${normalizedQuery}`;
  const now = Date.now();
  const cached = tmdbSearchCache.get(key);

  if (cached && now - cached.time < TMDB_SEARCH_TTL_MS) {
    return cached.value;
  }

  const endpoint =
    type === "film"
      ? "/search/movie"
      : type === "serie"
        ? "/search/tv"
        : "/search/multi";

  const data = await tmdbFetch(endpoint, {
    query: normalizedQuery,
    language: "fr-FR",
    include_adult: "false",
    page: 1,
  });

  tmdbSearchCache.set(key, { time: now, value: data });
  return data;
}
app.get("/api/tmdb/search", verifierAdmin, async (req, res) => {
  try {
    const query = (req.query.q || "").toString().trim();
    const type = (req.query.type || "multi").toString().toLowerCase();
    if (query.length < 2) {
      return res.status(400).json({ erreur: "Saisis au moins 2 caract�res." });
    }
    const data = await rechercheTmdbCachee(query, type);
    const results = (data.results || [])
      .filter((item) =>
        type === "multi" ? ["movie", "tv"].includes(item.media_type) : true,
      )
      .slice(0, 10)
      .map((item) =>
        normaliserTmdbResult({
          ...item,
          media_type: item.media_type || (type === "film" ? "movie" : "tv"),
        }),
      );
    res.json({ results });
  } catch (erreur) {
    console.error("/api/tmdb/search:", erreur);
    res
      .status(erreur.statusCode || 500)
      .json({ erreur: erreur.message || "Recherche TMDB impossible" });
  }
});

app.get("/api/search-public", async (req, res) => {
  try {
    const query = (req.query.q || "").toString().trim().toLowerCase();
    if (query.length < 2) {
      return res.status(400).json({ erreur: "Saisis au moins 2 caractères." });
    }

    const donnees = await lireDonnees();
    const localResultsBruts = (donnees.series || [])
      .filter((serie) => (serie.titre || "").toLowerCase().includes(query))
      .map((serie) => ({ ...serie, isLocal: true, source: "local" }));

    // Sécurité anti-doublon : si deux fiches locales partagent le même titre
    // (ex. ajoutée deux fois par erreur dans l'admin), on ne garde que la première.
    const titresVus = new Set();
    const localResults = [];
    for (const serie of localResultsBruts) {
      const titreNorm = (serie.titre || "").trim().toLowerCase();
      if (titresVus.has(titreNorm)) continue;
      titresVus.add(titreNorm);
      localResults.push(serie);
      if (localResults.length >= 30) break;
    }

    const results = [...localResults];
    const localTitles = new Set(
      (donnees.series || []).map((serie) =>
        (serie.titre || "").trim().toLowerCase(),
      ),
    );

    if (getTmdbToken()) {
      try {
        const tmdbData = await rechercheTmdbCachee(query, "multi");

        const tmdbItems = (tmdbData.results || [])
          .filter((item) => ["movie", "tv"].includes(item.media_type))
          .slice(0, 20);

        for (const item of tmdbItems) {
          const title = (item.title || item.name || "").trim().toLowerCase();
          if (!title || localTitles.has(title)) continue;

          const normalized = normaliserTmdbResult({
            ...item,
            media_type: item.media_type || "movie",
          });
          results.push({
            ...normalized,
            tmdbId: item.id,
            type: normalized.type,
            isLocal: false,
            source: "tmdb",
          });
        }
      } catch (tmdbError) {
        console.warn("Recherche TMDB échouée:", tmdbError.message);
      }
    }

    res.json({ results: results.slice(0, 50) });
  } catch (erreur) {
    console.error("/api/search-public:", erreur);
    res
      .status(erreur.statusCode || 500)
      .json({ erreur: erreur.message || "Recherche impossible" });
  }
});

app.get("/api/tmdb/rankings", async (req, res) => {
  let cacheKey;
  try {
    const requestedMediaType = (req.query.mediaType || "movie")
      .toString()
      .toLowerCase();
    const mediaType = ["tv", "serie", "series"].includes(requestedMediaType)
      ? "tv"
      : "movie";
    const requestedTypes = (req.query.types || "popular,top-rated,upcoming")
      .toString()
      .split(",")
      .map((type) => type.trim().toLowerCase())
      .filter((type) =>
        ["trending", "popular", "top-rated", "upcoming"].includes(type),
      );
    const types = [...new Set(requestedTypes)];
    if (!types.length)
      return res.status(400).json({ erreur: "Classement TMDB invalide" });

    cacheKey = `${mediaType}:${types.join(",")}`;
    const cached = tmdbRankingsCache.get(cacheKey);
    if (cached && Date.now() - cached.time < TMDB_RANKINGS_TTL_MS) {
      return res.json({ rankings: cached.value });
    }
    if (
      cached?.failed &&
      Date.now() - cached.time < TMDB_RANKINGS_FAILURE_TTL_MS
    ) {
      return res.json({ rankings: {}, unavailable: true });
    }

    const endpoints =
      mediaType === "tv"
        ? {
            trending: "/trending/tv/week",
            popular: "/tv/popular",
            "top-rated": "/tv/top_rated",
            upcoming: "/tv/on_the_air",
          }
        : {
            trending: "/trending/movie/week",
            popular: "/movie/popular",
            "top-rated": "/movie/top_rated",
            upcoming: "/movie/upcoming",
          };
    const rankings = {};
    for (const type of types) {
      const data = await tmdbFetch(endpoints[type], {
        language: "fr-FR",
        region: "FR",
        page: 1,
      });

      rankings[type] = (data.results || [])
        .filter((item) => item && item.id && item.poster_path)
        .slice(0, 20)
        .map((item) => ({
          ...normaliserTmdbResult({
            ...item,
            media_type: mediaType === "tv" ? "tv" : "movie",
          }),
          tmdbId: item.id,
        }));
    }

    tmdbRankingsCache.set(cacheKey, { time: Date.now(), value: rankings });
    res.json({ rankings });
  } catch (erreur) {
    tmdbRankingsCache.set(cacheKey, {
      time: Date.now(),
      value: {},
      failed: true,
    });

    console.warn(
      "Classements TMDB temporairement indisponibles:",
      erreur.message || erreur,
    );
    res.json({ rankings: {}, unavailable: true });
  }
});

app.get("/api/tmdb/backdrop/:type/:id", async (req, res) => {
  const mediaType = req.params.type === "movie" ? "movie" : "tv";
  const tmdbId = Number(req.params.id);
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) {
    return res.status(400).json({ erreur: "Identifiant TMDB invalide" });
  }

  const cacheKey = `${mediaType}:${tmdbId}`;
  const cached = fanartBackdropCache.get(cacheKey);
  if (cached && Date.now() - cached.time < FANART_BACKDROP_TTL_MS) {
    return res.json(cached.value);
  }

  try {
    let externalId = tmdbId;
    if (mediaType === "tv") {
      const externalIds = await tmdbFetch(`/tv/${tmdbId}/external_ids`);
      externalId = Number(externalIds.tvdb_id);
      if (!Number.isInteger(externalId) || externalId <= 0) {
        return res.status(404).json({
          erreur: "Identifiant TVDB introuvable pour cette série",
        });
      }
    }

    const data = await fanartFetch(mediaType, externalId);
    const selected = choisirFondFanart(
      mediaType === "movie" ? data.moviebackground : data.showbackground,
    );
    if (!selected) {
      return res.status(404).json({
        erreur: "Aucun fond 16/9 disponible sur Fanart.tv",
      });
    }

    const payload = {
      backdrop: selected.url,
      width: selected.width,
      height: selected.height,
      source: "fanart.tv",
    };
    fanartBackdropCache.set(cacheKey, { time: Date.now(), value: payload });
    res.set("Cache-Control", "public, max-age=86400");
    return res.json(payload);
  } catch (error) {
    const statusCode = error.statusCode || 502;
    return res.status(statusCode).json({
      erreur: error.message || "Fond Fanart.tv indisponible",
    });
  }
});

app.post("/api/admin/import-popular-films", verifierAdmin, async (req, res) => {
  if (importTmdbEnCours)
    return res
      .status(409)
      .json({ erreur: "Un import TMDB est déjà en cours." });
  importTmdbEnCours = true;
  try {
    const data = await tmdbFetch("/movie/popular", {
      language: "fr-FR",
      region: "FR",
      page: 1,
    });
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const limit = Math.min(5, Math.max(1, Number(req.query.limit) || 5));
    const films = (data.results || [])
      .filter((item) => item && item.id && item.poster_path)
      .slice(offset, offset + limit);
    const imported = [];
    const existing = [];
    const errors = [];

    for (const film of films) {
      try {
        const result = await importerTmdbDansCatalogue(film.id, "film");
        if (result.inserted) imported.push(result.item);
        else existing.push(result.item);
        await new Promise((resolve) => setTimeout(resolve, 350));
      } catch (error) {
        errors.push({
          tmdbId: film.id,
          titre: film.title || film.original_title || "Sans titre",
          message: error.message || String(error),
        });
      }
    }

    res.json({
      requested: films.length,
      imported: imported.length,
      existing: existing.length,
      errors,
      items: [...imported, ...existing],
    });
  } catch (error) {
    console.error("/api/admin/import-popular-films:", error);
    res.status(error.statusCode || 502).json({
      erreur: error.message || "Import des films populaires impossible",
    });
  } finally {
    importTmdbEnCours = false;
  }
});

app.post(
  "/api/admin/import-popular-series",
  verifierAdmin,
  async (req, res) => {
    if (importTmdbEnCours)
      return res
        .status(409)
        .json({ erreur: "Un import TMDB est déjà en cours." });
    importTmdbEnCours = true;
    try {
      const data = await tmdbFetch("/tv/popular", {
        language: "fr-FR",
        page: 1,
      });
      const offset = Math.max(0, Number(req.query.offset) || 0);
      const limit = Math.min(5, Math.max(1, Number(req.query.limit) || 5));
      const series = (data.results || [])
        .filter((item) => item && item.id && item.poster_path)
        .slice(offset, offset + limit);
      const imported = [];
      const existing = [];
      const errors = [];

      for (const serie of series) {
        try {
          const result = await importerTmdbDansCatalogue(serie.id, "serie");
          if (result.inserted) imported.push(result.item);
          else existing.push(result.item);
          await new Promise((resolve) => setTimeout(resolve, 350));
        } catch (error) {
          errors.push({
            tmdbId: serie.id,
            titre: serie.name || serie.original_name || "Sans titre",
            message: error.message || String(error),
          });
        }
      }

      res.json({
        requested: series.length,
        imported: imported.length,
        existing: existing.length,
        errors,
        items: [...imported, ...existing],
      });
    } catch (error) {
      console.error("/api/admin/import-popular-series:", error);
      res.status(error.statusCode || 502).json({
        erreur: error.message || "Import des séries populaires impossible",
      });
    } finally {
      importTmdbEnCours = false;
    }
  },
);

app.post("/api/search-public/import", async (req, res) => {
  try {
    const tmdbId = Number(req.body?.tmdbId);
    const type = (req.body?.type || "").toString().toLowerCase();

    if (
      !Number.isInteger(tmdbId) ||
      tmdbId <= 0 ||
      !["film", "serie"].includes(type)
    ) {
      return res.status(400).json({ erreur: "tmdbId et type valides requis." });
    }

    const result = await importerTmdbDansCatalogue(tmdbId, type);
    return res.status(result.inserted ? 201 : 200).json(result);
  } catch (erreur) {
    console.error("/api/search-public/import:", erreur);
    res
      .status(erreur.statusCode || 500)
      .json({ erreur: erreur.message || "Import du contenu impossible" });
  }
});

app.get("/api/platforms/:slug", async (req, res) => {
  try {
    const slug = (req.params.slug || "").toString().trim().toLowerCase();
    const config = PLATEFORMES_STREAMING[slug];
    if (!config) {
      return res.status(404).json({ erreur: "Plateforme inconnue" });
    }

    const donnees = await lireDonnees();
    const localSeries = Array.isArray(donnees.series) ? donnees.series : [];
    let items = localSeries
      .filter(
        (serie) =>
          Array.isArray(serie.plateformes) &&
          serie.plateformes.some((platform) => platform.slug === slug),
      )
      .map((serie) => ({ ...serie, isLocal: true, source: "local" }));
    let donneesModifiees = false;

    try {
      const results = [];
      if (config.providerId) {
        for (const mediaPath of ["/discover/movie", "/discover/tv"]) {
          for (const page of [1, 2]) {
            const data = await tmdbFetch(mediaPath, {
              language: "fr-FR",
              with_watch_providers: config.providerId,
              watch_region: "FR",
              sort_by: "popularity.desc",
              page,
            });
            results.push(...(data.results || []));
          }
        }
      } else if (config.keyword) {
        const searchData = await tmdbFetch("/search/multi", {
          query: config.keyword,
          language: "fr-FR",
          include_adult: "false",
          page: 1,
        });
        results.push(...(searchData.results || []));
      }

      const dedupe = new Map();
      for (const item of results) {
        if (!item || !item.id) continue;
        const type = (
          item.media_type || (item.title !== undefined ? "movie" : "tv")
        ).toLowerCase();
        const key = `${type}:${item.id}`;
        if (!dedupe.has(key)) dedupe.set(key, item);
      }

      for (const item of Array.from(dedupe.values()).slice(0, 48)) {
        const mediaType = (
          item.media_type || (item.title !== undefined ? "movie" : "tv")
        ).toLowerCase();
        const type = mediaType === "movie" ? "film" : "serie";
        const existing = localSeries.find(
          (serie) =>
            Number(serie.tmdbId) === Number(item.id) &&
            (serie.type || "").toLowerCase() === type,
        );
        if (existing) {
          const plateformes = Array.isArray(existing.plateformes)
            ? existing.plateformes
            : [];
          if (!plateformes.some((platform) => platform.slug === slug)) {
            existing.plateformes = [
              ...plateformes,
              { slug, label: config.label },
            ];
            donneesModifiees = true;
          }
          items.push({ ...existing, isLocal: true, source: "local" });
          continue;
        }

        const inserted = await importerTmdbDansCatalogue(item.id, type);
        inserted.item.plateformes = [{ slug, label: config.label }];
        const donneesApresImport = await lireDonnees();
        const serieImportee = donneesApresImport.series.find(
          (serie) => serie.id === inserted.item.id,
        );
        if (serieImportee) {
          serieImportee.plateformes = inserted.item.plateformes;
          await ecrireDonnees(donneesApresImport);
        }
        items.push({ ...inserted.item, isLocal: true, source: "local" });
      }
    } catch (tmdbError) {
      console.warn(
        `TMDB indisponible pour ${slug}:`,
        tmdbError.message || tmdbError,
      );
    }

    if (donneesModifiees) {
      const donneesAjour = await lireDonnees();
      for (const serieLocale of localSeries) {
        const serieAjour = donneesAjour.series.find(
          (serie) => serie.id === serieLocale.id,
        );
        if (serieAjour) serieAjour.plateformes = serieLocale.plateformes;
      }
      await ecrireDonnees(donneesAjour);
    }

    const uniques = new Map();
    for (const item of items) {
      const key = `${item.type || "serie"}:${item.tmdbId || item.id}`;
      if (!uniques.has(key)) uniques.set(key, item);
    }
    items = Array.from(uniques.values());

    if (!items.length) {
      items = [];
    }

    res.json({
      slug,
      label: config.label,
      items: items.slice(0, 48),
      source: items.length ? "tmdb-or-local" : "local-fallback",
    });
  } catch (erreur) {
    console.error("/api/platforms/:slug:", erreur);
    res.status(erreur.statusCode || 500).json({
      erreur: erreur.message || "Chargement de la plateforme impossible",
    });
  }
});
app.post("/api/tmdb/import", verifierAdmin, async (req, res) => {
  const tmdbId = Number(req.body.tmdbId);
  const type = (req.body.type || "").toString().toLowerCase();
  if (
    !Number.isInteger(tmdbId) ||
    tmdbId <= 0 ||
    !["film", "serie"].includes(type)
  ) {
    return res.status(400).json({ erreur: "tmdbId et type valides requis." });
  }
  try {
    const details =
      type === "film"
        ? await tmdbFetch(`/movie/${tmdbId}`, { language: "fr-FR" })
        : await tmdbFetch(`/tv/${tmdbId}`, { language: "fr-FR" });
    const nouvelleSerie = {
      id: genererId("serie"),
      tmdbId,
      tmdbType: type === "film" ? "movie" : "tv",
      titre:
        type === "film"
          ? details.title || details.original_title || ""
          : details.name || details.original_name || "",
      synopsis: details.overview || "",
      miniature: tmdbPosterPreferred(details),
      genres: genresDepuisTmdb(details.genres),
      affiche: false,
      type,
      date: details.release_date || details.first_air_date || "",
      videoUrl: "",
      saisons: [],
    };
    try {
      if (type === "film" && Number.isInteger(Number(tmdbId)) && tmdbId > 0) {
        nouvelleSerie.videoUrl = `https://vidzy.org/movie/${encodeURIComponent(tmdbId)}/vf`;
      }
    } catch (e) {}
    if (type === "serie") {
      const seasonNumbers = (details.seasons || [])
        .map((season) => Number(season.season_number))
        .filter((number) => Number.isInteger(number) && number > 0);
      for (const seasonNumber of seasonNumbers) {
        try {
          const seasonDetails = await tmdbFetch(
            `/tv/${tmdbId}/season/${seasonNumber}`,
            { language: "fr-FR" },
          );
          nouvelleSerie.saisons.push({
            id: genererId("saison"),
            numero: seasonNumber,
            tmdbSeasonNumber: seasonNumber,
            poster: tmdbImage(seasonDetails.poster_path, "w500"),
            episodes: (seasonDetails.episodes || []).map((episode) => ({
              id: genererId("episode"),
              tmdbId: episode.id,
              numero: Number(episode.episode_number),
              titre: episode.name || `Épisode ${episode.episode_number}`,
              synopsis: episode.overview || "",
              miniature: tmdbImage(episode.still_path, "w500"),
              videoUrl: `https://vidzy.org/serie/${encodeURIComponent(tmdbId)}/${encodeURIComponent(seasonNumber)}/${encodeURIComponent(episode.episode_number)}/vf`,
              sources: [],
            })),
          });
        } catch (seasonError) {
          console.warn(
            `TMDB saison ${seasonNumber} ignor�e:`,
            seasonError.message,
          );
        }
      }
      nouvelleSerie.saisons.sort((a, b) => a.numero - b.numero);
    }
    const donnees = await lireDonnees();
    donnees.series.push(nouvelleSerie);
    await ecrireDonnees(donnees);
    res.status(201).json(nouvelleSerie);
  } catch (erreur) {
    console.error("/api/tmdb/import:", erreur);
    res
      .status(erreur.statusCode || 500)
      .json({ erreur: erreur.message || "Import TMDB impossible" });
  }
});
const tmdbMetadataCache = new Map();
const TMDB_METADATA_TTL_MS = 24 * 60 * 60 * 1000;
app.get("/api/tmdb/metadata", async (req, res) => {
  try {
    const idsParam = (req.query.ids || "").toString().trim();
    if (!idsParam)
      return res.status(400).json({ erreur: "Param�tre ids requis" });
    const ids = idsParam
      .split(",")
      .map((s) => Number(s.trim()))
      .filter(Number.isInteger);
    if (!ids.length)
      return res.status(400).json({ erreur: "Aucun id valide fourni" });
    if (ids.length > 50)
      return res.status(400).json({ erreur: "Maximum 50 ids par requ�te" });
    const typeParam = (req.query.types || "").toString().trim();
    const typeList = typeParam
      ? typeParam.split(",").map((entry) => entry.trim().toLowerCase())
      : [];
    const resultTypes = new Map();
    ids.forEach((id, index) => {
      const candidate = typeList[index] || typeList[0] || "movie";
      resultTypes.set(
        id,
        candidate === "serie" || candidate === "tv" ? "tv" : "movie",
      );
    });
    const entries = await Promise.all(
      ids.map(async (id) => {
        const type = resultTypes.get(id) || "movie";
        const cacheKey = `${type}:${id}`;
        const cached = tmdbMetadataCache.get(cacheKey);
        if (cached && Date.now() - cached.time < TMDB_METADATA_TTL_MS)
          return [id, cached.value];
        try {
          const details = await tmdbFetch(
            type === "tv" ? `/tv/${id}` : `/movie/${id}`,
            { language: "fr-FR" },
          );
          const value = {
            release_date: details.release_date || null,
            first_air_date: details.first_air_date || null,
            date: details.release_date || details.first_air_date || null,
            title:
              details.title ||
              details.original_title ||
              details.name ||
              details.original_name ||
              null,
            belongs_to_collection: details.belongs_to_collection || null,
            runtime: details.runtime || details.episode_run_time?.[0] || details.last_episode_to_air?.runtime || null,
            rating: Number(details.vote_average || 0),
            poster: tmdbImage(details.poster_path, "w500"),
            backdrop: tmdbImage(details.backdrop_path, "w780"),
            type: type === "tv" ? "serie" : "movie",
          };
          tmdbMetadataCache.set(cacheKey, { time: Date.now(), value });
          return [id, value];
        } catch (e) {
          return [id, { error: e.message || "not found" }];
        }
      }),
    );
    const results = Object.fromEntries(entries);
    res.set(
      "Cache-Control",
      "public, max-age=3600, stale-while-revalidate=86400",
    );
    res.json({ results });
  } catch (erreur) {
    console.error("/api/data error:", erreur);
    res.status(500).json({ erreur: "Impossible de charger les donn\u00e9es" });
  }
});

app.get("/api/tmdb/details/:type/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const type = ["tv", "serie", "series"].includes(
      String(req.params.type || "").toLowerCase(),
    )
      ? "tv"
      : "movie";
    if (!Number.isInteger(id) || id <= 0)
      return res.status(400).json({ erreur: "Identifiant TMDB invalide" });
    const cacheKey = `${type}:${id}`;
    const cached = tmdbDetailsCache.get(cacheKey);
    if (cached && Date.now() - cached.time < TMDB_DETAILS_TTL_MS)
      return res.json(cached.value);

    const append =
      type === "movie"
        ? "credits,videos,images,release_dates,external_ids,keywords"
        : "credits,videos,images,content_ratings,external_ids,keywords";
    const details = await tmdbFetch(`/${type}/${id}`, {
      language: "fr-FR",
      append_to_response: append,
      include_image_language: "fr,en,null",
    });
    const certifications =
      type === "movie"
        ? details.release_dates?.results
        : details.content_ratings?.results;
    const certificationSource =
      (certifications || []).find((item) => item.iso_3166_1 === "FR") ||
      (certifications || []).find((item) => item.iso_3166_1 === "US");
    const certification =
      type === "movie"
        ? certificationSource?.release_dates?.find((item) => item.certification)
            ?.certification
        : certificationSource?.rating;
    const director =
      type === "movie"
        ? details.credits?.crew?.find((person) => person.job === "Director")
            ?.name
        : (details.created_by || []).map((person) => person.name).join(", ");
    const videos = (details.videos?.results || [])
      .filter((video) => video.site === "YouTube")
      .sort((a, b) => Number(b.official) - Number(a.official))
      .slice(0, 8)
      .map((video) => ({
        key: video.key,
        name: video.name,
        type: video.type,
        official: Boolean(video.official),
      }));
    const value = {
      id,
      type: type === "movie" ? "film" : "serie",
      title: details.title || details.name || "",
      originalTitle: details.original_title || details.original_name || "",
      tagline: details.tagline || "",
      overview: details.overview || "",
      releaseDate: details.release_date || details.first_air_date || "",
      lastAirDate: details.last_air_date || "",
      runtime: details.runtime || details.episode_run_time?.[0] || null,
      rating: Number(details.vote_average || 0),
      voteCount: Number(details.vote_count || 0),
      popularity: Number(details.popularity || 0),
      certification: certification || "",
      status: details.status || "",
      originalLanguage: details.original_language || "",
      genres: (details.genres || []).map((genre) => genre.name).filter(Boolean),
      director: director || "",
      cast: (details.credits?.cast || []).slice(0, 14).map((person) => ({
        id: person.id,
        name: person.name,
        character: person.character || "",
        photo: tmdbImage(person.profile_path, "w185"),
      })),
      productionCompanies: (details.production_companies || [])
        .map((company) => company.name)
        .filter(Boolean),
      productionCountries: (details.production_countries || [])
        .map((country) => country.name)
        .filter(Boolean),
      spokenLanguages: (details.spoken_languages || [])
        .map((language) => language.name)
        .filter(Boolean),
      seasons: Number(details.number_of_seasons || 0),
      episodes: Number(details.number_of_episodes || 0),
      backdrop: tmdbImage(details.backdrop_path, "w1280"),
      poster: tmdbImage(details.poster_path, "w500"),
      images: (details.images?.backdrops || [])
        .slice(0, 8)
        .map((image) => tmdbImage(image.file_path, "w780")),
      videos,
      keywords: (details.keywords?.keywords || details.keywords?.results || [])
        .slice(0, 10)
        .map((keyword) => keyword.name)
        .filter(Boolean),
      imdbId: details.external_ids?.imdb_id || details.imdb_id || "",
      tmdbUrl: `https://www.themoviedb.org/${type}/${id}`,
    };
    tmdbDetailsCache.set(cacheKey, { time: Date.now(), value });
    res.set(
      "Cache-Control",
      "public, max-age=3600, stale-while-revalidate=86400",
    );
    res.json(value);
  } catch (erreur) {
    console.error("/api/tmdb/details:", erreur);
    res
      .status(erreur.statusCode || 500)
      .json({ erreur: erreur.message || "Détails TMDB indisponibles" });
  }
});

app.post("/api/admin/cleanup-content", verifierAdmin, async (req, res) => {
  try {
    const donnees = await lireDonnees();
    const series = Array.isArray(donnees.series) ? donnees.series : [];
    const normalize = (s) =>
      (s || "")
        .toString()
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .replace(/[^a-zA-Z0-9]/g, "")
        .toLowerCase();
    const seenByKey = new Map();
    const toRemoveIds = new Set();
    let removedDuplicates = 0;
    let removedFilmsNoLink = 0;
    let removedEpisodesNoLink = 0;
    let removedSeriesNoLink = 0;
    for (const s of series) {
      const key = s.tmdbId ? `tmdb:${s.tmdbId}` : `title:${normalize(s.titre)}`;
      if (!seenByKey.has(key)) {
        seenByKey.set(key, s);
        continue;
      }
      const keep = seenByKey.get(key);
      const score = (x) =>
        (x.videoUrl && x.videoUrl.trim() ? 10 : 0) +
        (Array.isArray(x.saisons) ? x.saisons.length : 0) * 2 +
        (x.tmdbId ? 1 : 0);
      if (score(s) > score(keep)) {
        toRemoveIds.add(keep.id);
        seenByKey.set(key, s);
      } else {
        toRemoveIds.add(s.id);
      }
    }
    for (const s of series) {
      if (toRemoveIds.has(s.id) || s.catalogDetailKey) continue;
      if (s.type === "film") {
        if (!s.videoUrl || !s.videoUrl.toString().trim()) {
          toRemoveIds.add(s.id);
          removedFilmsNoLink++;
        }
      } else if (s.type === "serie") {
        if (Array.isArray(s.saisons)) {
          for (const saison of s.saisons) {
            if (!Array.isArray(saison.episodes)) continue;
            const keepEpisodes = saison.episodes.filter(
              (ep) => ep.videoUrl && ep.videoUrl.toString().trim(),
            );
            removedEpisodesNoLink +=
              saison.episodes.length - keepEpisodes.length;
            saison.episodes = keepEpisodes;
          }
          s.saisons = s.saisons.filter(
            (se) => Array.isArray(se.episodes) && se.episodes.length > 0,
          );
        }
        const hasVideo = s.videoUrl && s.videoUrl.toString().trim();
        const hasEpisodes =
          Array.isArray(s.saisons) &&
          s.saisons.some(
            (se) => Array.isArray(se.episodes) && se.episodes.length > 0,
          );
        if (!hasVideo && !hasEpisodes) {
          toRemoveIds.add(s.id);
          removedSeriesNoLink++;
        }
      }
    }
    if (toRemoveIds.size > 0) {
      const before = donnees.series.length;
      donnees.series = donnees.series.filter((s) => !toRemoveIds.has(s.id));
      removedDuplicates =
        before -
        donnees.series.length -
        removedFilmsNoLink -
        removedSeriesNoLink -
        removedEpisodesNoLink;
      if (removedDuplicates < 0) removedDuplicates = 0;
      await ecrireDonnees(donnees);
    }
    res.json({
      removedDuplicates,
      removedFilmsNoLink,
      removedEpisodesNoLink,
      removedSeriesNoLink,
    });
  } catch (err) {
    console.error("/api/admin/cleanup-content error", err);
    res
      .status(err.statusCode || 500)
      .json({ erreur: err.message || "Erreur cleanup" });
  }
});

app.post("/api/admin/clear-catalog", verifierAdmin, async (req, res) => {
  try {
    const donnees = await lireDonnees();
    donnees.series = [];
    donnees.commentaires = [];
    await ecrireDonnees(donnees);
    res.json({ message: "Catalogue vidé avec succès" });
  } catch (err) {
    console.error("/api/admin/clear-catalog error", err);
    res
      .status(err.statusCode || 500)
      .json({ erreur: err.message || "Erreur lors du vidage du catalogue" });
  }
});

app.post("/api/tmdb/update-posters", verifierAdmin, async (req, res) => {
  try {
    const donnees = await lireDonnees();
    let updated = 0;
    const errors = [];
    for (const serie of donnees.series) {
      if (!serie || !serie.tmdbId) continue;
      try {
        const details =
          serie.tmdbType === "movie"
            ? await tmdbFetch(`/movie/${serie.tmdbId}`, { language: "fr-FR" })
            : await tmdbFetch(`/tv/${serie.tmdbId}`, { language: "fr-FR" });
        const newMini = tmdbPosterPreferred(details);
        if (newMini && newMini !== serie.miniature) {
          serie.miniature = newMini;
          updated++;
        }
        if (serie.type === "serie" && Array.isArray(serie.saisons)) {
          for (const s of serie.saisons) {
            try {
              const seasonNumber = s.tmdbSeasonNumber || s.numero;
              if (!Number.isInteger(Number(seasonNumber))) continue;
              const seasonDetails = await tmdbFetch(
                `/tv/${serie.tmdbId}/season/${seasonNumber}`,
                { language: "fr-FR" },
              );
              s.poster =
                tmdbImage(seasonDetails.poster_path, "w500") || s.poster || "";
              if (
                Array.isArray(seasonDetails.episodes) &&
                Array.isArray(s.episodes)
              ) {
                for (const ep of s.episodes) {
                  const epDetail = seasonDetails.episodes.find(
                    (e) =>
                      Number(e.episode_number) === Number(ep.numero) ||
                      e.id === ep.tmdbId,
                  );
                  if (epDetail) {
                    ep.miniature =
                      tmdbImage(epDetail.still_path, "w500") ||
                      ep.miniature ||
                      "";
                  }
                }
              }
            } catch (seasonErr) {}
          }
        }
      } catch (err) {
        errors.push({
          id: serie.id,
          tmdbId: serie.tmdbId,
          message: err.message || String(err),
        });
      }
    }
    await ecrireDonnees(donnees);
    res.json({ updated, errors });
  } catch (err) {
    console.error("/api/tmdb/update-posters:", err);
    res.status(err.statusCode || 500).json({
      erreur: err.message || "Erreur lors de la mise � jour des miniatures",
    });
  }
});
app.post("/api/tmdb/add-imdb-ids", verifierAdmin, async (req, res) => {
  try {
    const donnees = await lireDonnees();
    let updated = 0;
    const errors = [];
    for (const serie of donnees.series) {
      if (!serie || !serie.tmdbId) continue;
      try {
        const external =
          serie.tmdbType === "movie"
            ? await tmdbFetch(`/movie/${serie.tmdbId}/external_ids`)
            : await tmdbFetch(`/tv/${serie.tmdbId}/external_ids`);
        const imdbId = external?.imdb_id || null;
        if (imdbId && serie.imdbId !== imdbId) {
          serie.imdbId = imdbId;
          updated++;
        }
        if (serie.tmdbType === "tv" && Array.isArray(serie.saisons)) {
          for (const saison of serie.saisons) {
            const seasonNum = saison.tmdbSeasonNumber || saison.numero;
            if (!Number.isInteger(Number(seasonNum))) continue;
            if (Array.isArray(saison.episodes)) {
              for (const ep of saison.episodes) {
                try {
                  const epExt = await tmdbFetch(
                    `/tv/${serie.tmdbId}/season/${seasonNum}/episode/${ep.numero}/external_ids`,
                  );
                  const epImdb = epExt?.imdb_id || null;
                  if (epImdb && ep.imdbId !== epImdb) {
                    ep.imdbId = epImdb;
                    updated++;
                  }
                } catch (e) {
                  errors.push({
                    serieId: serie.id,
                    season: seasonNum,
                    episode: ep.numero,
                    message: e.message || String(e),
                  });
                }
              }
            }
          }
        }
      } catch (err) {
        errors.push({
          id: serie.id,
          tmdbId: serie.tmdbId,
          message: err.message || String(err),
        });
      }
    }
    await ecrireDonnees(donnees);
    res.json({ updated, errors });
  } catch (err) {
    console.error("/api/tmdb/add-imdb-ids:", err);
    res
      .status(err.statusCode || 500)
      .json({ erreur: err.message || "Erreur lors de l'ajout des imdb ids" });
  }
});

const PLATEFORMES_TMDB = [
  { slug: "netflix", label: "Netflix", ids: [8] },
  { slug: "prime-video", label: "Prime Video", ids: [119] },
  { slug: "paramount-plus", label: "Paramount+", ids: [531] },
  { slug: "disney-plus", label: "Disney+", ids: [337] },
  { slug: "apple-tv", label: "Apple TV", ids: [350] },
];

function extrairePlateformesTmdb(providerData = {}) {
  const region =
    providerData.FR ||
    providerData.US ||
    Object.values(providerData).find(Boolean) ||
    {};
  const providers = region.flatrate || [];
  const providerIds = new Set(
    providers.map((provider) => Number(provider.provider_id)),
  );
  return PLATEFORMES_TMDB.filter((platform) =>
    platform.ids.some((id) => providerIds.has(id)),
  ).map(({ slug, label }) => ({ slug, label }));
}

app.post("/api/admin/assign-platforms", verifierAdmin, async (req, res) => {
  try {
    const donnees = await lireDonnees();
    let updated = 0;
    let skipped = 0;
    const errors = [];

    for (const serie of donnees.series || []) {
      if (!serie?.tmdbId) {
        skipped++;
        continue;
      }

      try {
        const endpoint =
          serie.tmdbType === "movie" || serie.type === "film"
            ? `/movie/${serie.tmdbId}/watch/providers`
            : `/tv/${serie.tmdbId}/watch/providers`;
        const providerData = await tmdbFetch(endpoint);
        const plateformes = extrairePlateformesTmdb(providerData.results);
        if (!plateformes.length) {
          skipped++;
          continue;
        }

        const ancienneValeur = JSON.stringify(serie.plateformes || []);
        if (ancienneValeur !== JSON.stringify(plateformes)) {
          serie.plateformes = plateformes;
          updated++;
        }
      } catch (error) {
        errors.push({
          id: serie.id,
          tmdbId: serie.tmdbId,
          message: error.message || String(error),
        });
      }
    }

    await ecrireDonnees(donnees);
    res.json({ updated, skipped, errors });
  } catch (error) {
    console.error("/api/admin/assign-platforms:", error);
    res.status(error.statusCode || 500).json({
      erreur: error.message || "Attribution des plateformes impossible",
    });
  }
});
app.post("/api/tmdb/search-assign", verifierAdmin, async (req, res) => {
  try {
    const donnees = await lireDonnees();
    let updated = 0;
    const errors = [];
    for (const serie of donnees.series) {
      try {
        if (!serie || serie.tmdbId) continue;
        const titre = (serie.titre || serie.titre || "").toString().trim();
        if (!titre) {
          errors.push({ id: serie.id, message: "no title" });
          continue;
        }
        const search = await tmdbFetch("/search/multi", {
          query: titre,
          language: "fr-FR",
          include_adult: "false",
          page: 1,
        });
        const results = (search.results || []).filter((r) =>
          ["movie", "tv"].includes(r.media_type),
        );
        if (!results.length) {
          errors.push({ id: serie.id, titre, message: "no tmdb match" });
          continue;
        }
        const best =
          results.find((r) => {
            const name = (r.title || r.name || "").toString().toLowerCase();
            return name === titre.toLowerCase();
          }) || results[0];
        const norm = normaliserTmdbResult({
          ...best,
          media_type: best.media_type,
        });
        if (!norm || !norm.id) {
          errors.push({ id: serie.id, titre, message: "normalisation failed" });
          continue;
        }
        if (!serie._oldMiniature) serie._oldMiniature = serie.miniature || "";
        serie.tmdbId = norm.id;
        serie.tmdbType = norm.type === "film" ? "movie" : "tv";
        serie.miniature = norm.poster || norm.backdrop || serie.miniature || "";
        try {
          if (
            norm.type === "film" &&
            Number.isInteger(Number(norm.id)) &&
            norm.id > 0
          ) {
            serie.videoUrl = `https://vidzy.org/movie/${encodeURIComponent(norm.id)}/vf`;
          }
        } catch (e) {}
        updated++;
      } catch (errInner) {
        errors.push({
          id: serie.id,
          message: errInner.message || String(errInner),
        });
      }
    }
    await ecrireDonnees(donnees);
    res.json({ updated, errors });
  } catch (err) {
    console.error("/api/tmdb/search-assign:", err);
    res
      .status(err.statusCode || 500)
      .json({ erreur: err.message || "Search & assign failed" });
  }
});
app.post("/api/admin/regenerate-vidzy", verifierAdmin, async (req, res) => {
  try {
    const force = Boolean(req.body?.force || req.query?.force === "true");
    const donnees = await lireDonnees();
    let updated = 0;
    const errors = [];
    for (const serie of donnees.series) {
      try {
        if (!serie || !serie.tmdbId) continue;
        const tmdbId = serie.tmdbId;
        if (serie.type === "film") {
          if (!force && serie.videoUrlManual) continue;
          const newUrl = `https://vidzy.org/movie/${encodeURIComponent(tmdbId)}/vf`;
          if ((serie.videoUrl || "") !== newUrl) {
            serie.videoUrl = newUrl;
            serie.videoUrlManual = false;
            updated++;
          }
        } else if (serie.type === "serie" && Array.isArray(serie.saisons)) {
          for (const saison of serie.saisons) {
            const seasonNumber = saison.tmdbSeasonNumber || saison.numero;
            if (!Number.isInteger(Number(seasonNumber))) continue;
            if (!Array.isArray(saison.episodes)) continue;
            for (const ep of saison.episodes) {
              try {
                const epNum = ep.numero;
                const newUrl = `https://vidzy.org/serie/${encodeURIComponent(tmdbId)}/${encodeURIComponent(seasonNumber)}/${encodeURIComponent(epNum)}/vf`;
                if (!force && ep.videoUrlManual) continue;
                if ((ep.videoUrl || "") !== newUrl) {
                  ep.videoUrl = newUrl;
                  ep.videoUrlManual = false;
                  updated++;
                }
              } catch (e) {
                errors.push({
                  serieId: serie.id,
                  season: seasonNumber,
                  episode: ep.id,
                  message: String(e),
                });
              }
            }
          }
        }
      } catch (err) {
        errors.push({ id: serie.id, message: String(err) });
      }
    }
    await ecrireDonnees(donnees);
    res.json({ updated, errors });
  } catch (err) {
    console.error("/api/admin/regenerate-vidzy error:", err);
    res.status(err.statusCode || 500).json({
      erreur: err.message || "Erreur lors de la r�g�n�ration des liens Vidzy",
    });
  }
});
app.post("/api/admin/import-titles", verifierAdmin, async (req, res) => {
  try {
    const titles = Array.isArray(req.body?.titles)
      ? req.body.titles.map((t) => (t || "").toString().trim()).filter(Boolean)
      : [];
    if (!titles.length)
      return res.status(400).json({ erreur: "Aucun titre fourni" });

    const normalizeText = (value = "") =>
      (value || "")
        .toString()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9]/g, "")
        .toLowerCase();

    const donnees = await lireDonnees();
    const existingTitles = new Set(
      (donnees.series || []).map((s) => normalizeText(s.titre)),
    );
    const added = [];
    const skipped = [];
    const errors = [];

    for (const title of titles) {
      try {
        const normalizedTitle = normalizeText(title);
        if (existingTitles.has(normalizedTitle)) {
          skipped.push(title);
          continue;
        }

        let tmdbMatch = null;
        try {
          const search = await tmdbFetch("/search/multi", {
            query: title,
            language: "fr-FR",
            include_adult: "false",
            page: 1,
          });
          const results = Array.isArray(search.results)
            ? search.results.filter(
                (item) =>
                  item &&
                  (item.media_type === "movie" ||
                    item.media_type === "tv" ||
                    item.title ||
                    item.name),
              )
            : [];

          const exact = results.find((item) => {
            const name = (
              item.title ||
              item.name ||
              item.original_title ||
              item.original_name ||
              ""
            )
              .toString()
              .trim();
            return normalizeText(name) === normalizedTitle;
          });

          if (exact) {
            tmdbMatch = exact;
          } else {
            const best =
              results.find(
                (item) =>
                  normalizeText(
                    item.title ||
                      item.name ||
                      item.original_title ||
                      item.original_name ||
                      "",
                  ) === normalizedTitle,
              ) ||
              results.find((item) =>
                normalizeText(
                  item.title ||
                    item.name ||
                    item.original_title ||
                    item.original_name ||
                    "",
                ).includes(normalizedTitle),
              ) ||
              results[0];
            if (best) tmdbMatch = best;
          }
        } catch (e) {}

        if (tmdbMatch && tmdbMatch.id) {
          try {
            const isSerie =
              tmdbMatch.media_type === "tv" ||
              tmdbMatch.first_air_date ||
              (!tmdbMatch.title && !!tmdbMatch.name);
            const details = isSerie
              ? await tmdbFetch(`/tv/${tmdbMatch.id}`, { language: "fr-FR" })
              : await tmdbFetch(`/movie/${tmdbMatch.id}`, {
                  language: "fr-FR",
                });

            const nouvelleSerie = {
              id: genererId("serie"),
              tmdbId: Number(tmdbMatch.id),
              tmdbType: isSerie ? "tv" : "movie",
              titre: isSerie
                ? details.name || details.original_name || title
                : details.title || details.original_title || title,
              synopsis: details.overview || "",
              miniature: tmdbPosterPreferred(details),
              genres: genresDepuisTmdb(details.genres),
              affiche: false,
              type: isSerie ? "serie" : "film",
              date: details.release_date || details.first_air_date || "",
              videoUrl: isSerie
                ? `https://vidzy.org/serie/${encodeURIComponent(tmdbMatch.id)}/1/1/vf`
                : `https://vidzy.org/movie/${encodeURIComponent(tmdbMatch.id)}/vf`,
              saisons: [],
            };

            if (isSerie) {
              const seasonNumbers = (details.seasons || [])
                .map((season) => Number(season.season_number))
                .filter((number) => Number.isInteger(number) && number > 0);

              for (const seasonNumber of seasonNumbers) {
                try {
                  const seasonDetails = await tmdbFetch(
                    `/tv/${tmdbMatch.id}/season/${seasonNumber}`,
                    { language: "fr-FR" },
                  );
                  nouvelleSerie.saisons.push({
                    id: genererId("saison"),
                    numero: seasonNumber,
                    tmdbSeasonNumber: seasonNumber,
                    poster: tmdbImage(seasonDetails.poster_path, "w500"),
                    episodes: (seasonDetails.episodes || []).map((episode) => ({
                      id: genererId("episode"),
                      tmdbId: episode.id,
                      numero: Number(episode.episode_number),
                      titre:
                        episode.name || `Episode ${episode.episode_number}`,
                      synopsis: episode.overview || "",
                      miniature: tmdbImage(episode.still_path, "w500"),
                      videoUrl: `https://vidzy.org/serie/${encodeURIComponent(tmdbMatch.id)}/${encodeURIComponent(seasonNumber)}/${encodeURIComponent(episode.episode_number)}/vf`,
                      sources: [],
                    })),
                  });
                } catch (seasonError) {
                  console.warn(
                    `TMDB saison ${seasonNumber} ignorée pour import CSV:`,
                    seasonError.message,
                  );
                }
              }
              nouvelleSerie.saisons.sort((a, b) => a.numero - b.numero);
            }

            donnees.series.push(nouvelleSerie);
            existingTitles.add(normalizeText(nouvelleSerie.titre));
            added.push(nouvelleSerie.titre);
          } catch (e) {
            errors.push({ title, message: e.message || String(e) });
          }
        } else {
          try {
            const minimal = {
              id: genererId("serie"),
              titre: title,
              synopsis: "",
              miniature: "",
              genres: [],
              affiche: false,
              type: "film",
              videoUrl: "",
              saisons: [],
            };
            donnees.series.push(minimal);
            existingTitles.add(normalizeText(title));
            added.push(minimal.titre);
          } catch (e) {
            errors.push({ title, message: e.message || String(e) });
          }
        }
      } catch (e) {
        errors.push({ title, message: e.message || String(e) });
      }
    }

    await ecrireDonnees(donnees);
    res.json({
      added: added.length,
      skipped: skipped.length,
      errors,
      addedTitles: added.slice(0, 50),
    });
  } catch (err) {
    console.error("/api/admin/import-titles error:", err);
    res
      .status(err.statusCode || 500)
      .json({ erreur: err.message || "Erreur lors de l import des titres" });
  }
});
app.get("/api/omdb/serie/:serieId", async (req, res) => {
  try {
    const serieId = req.params.serieId;
    const donnees = await lireDonnees();
    const serie = await trouverSerie(donnees, serieId);
    if (!serie) return res.status(404).json({ erreur: "S�rie introuvable" });
    if (serie.imdbData)
      return res.json({
        imdbData: serie.imdbData,
        imdbId: serie.imdbId || null,
      });
    let imdbId = serie.imdbId || null;
    if (!imdbId && serie.tmdbId) {
      try {
        const external =
          serie.tmdbType === "movie"
            ? await tmdbFetch(`/movie/${serie.tmdbId}/external_ids`)
            : await tmdbFetch(`/tv/${serie.tmdbId}/external_ids`);
        imdbId = external?.imdb_id || null;
      } catch (e) {}
    }
    if (!imdbId)
      return res
        .status(404)
        .json({ erreur: "Aucun imdbId trouv� pour ce contenu" });
    const imdbData = await omdbFetchByImdbId(imdbId);
    serie.imdbId = imdbId;
    serie.imdbData = imdbData;
    await ecrireDonnees(donnees);
    res.json({ imdbData, imdbId });
  } catch (err) {
    console.error("/api/omdb/serie error:", err);
    res
      .status(err.statusCode || 500)
      .json({ erreur: err.message || "Erreur OMDb" });
  }
});
app.get("/api/data", async (req, res) => {
  try {
    const donnees = await lireDonnees();
    const etag =
      catalogEtag ||
      `"${crypto.createHash("sha1").update(JSON.stringify(donnees)).digest("hex")}"`;
    res.set({
      "Cache-Control": "public, max-age=30, stale-while-revalidate=120",
      ETag: etag,
    });
    if (req.headers["if-none-match"] === etag) {
      return res.status(304).end();
    }
    return res.json(donnees);
  } catch (erreur) {
    console.error("/api/data error:", erreur);
    res.status(500).json({ erreur: "Impossible de charger les donn�es" });
  }
});

let cataloguePublicCache = { etag: "", json: "" };
app.get("/api/catalog", async (req, res) => {
  try {
    res.set({
      "Access-Control-Allow-Origin": "*",
      "Cross-Origin-Resource-Policy": "cross-origin",
    });
    const donnees = await lireDonnees();
    const etagSource =
      catalogEtag ||
      `"${crypto.createHash("sha1").update(JSON.stringify(donnees)).digest("hex")}"`;
    if (cataloguePublicCache.etag !== etagSource) {
      const series = (donnees.series || []).map((serie) => {
        const saisons = Array.isArray(serie.saisons) ? serie.saisons : [];
        const nombreEpisodes = saisons.reduce(
          (total, saison) =>
            total +
            (Array.isArray(saison.episodes) ? saison.episodes.length : 0),
          0,
        );
        const copie = {
          ...serie,
          nombreSaisons: serie.nombreSaisons ?? saisons.length,
          nombreEpisodes: serie.nombreEpisodes ?? nombreEpisodes,
        };
        delete copie.saisons;
        delete copie.catalogDetailKey;
        delete copie.imdbData;
        delete copie.commentaires;
        return copie;
      });
      cataloguePublicCache = {
        etag: etagSource,
        json: JSON.stringify({ ...donnees, series }),
      };
    }
    res.set({
      "Cache-Control": "public, max-age=300, stale-while-revalidate=3600",
      ETag: cataloguePublicCache.etag,
    });
    if (req.headers["if-none-match"] === cataloguePublicCache.etag)
      return res.status(304).end();
    return res.type("json").send(cataloguePublicCache.json);
  } catch (erreur) {
    console.error("/api/catalog error:", erreur);
    return res
      .status(500)
      .json({ erreur: "Impossible de charger le catalogue" });
  }
});

function slugifierContenu(texte) {
  return String(texte || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .toLowerCase();
}

async function envoyerFicheSeo(req, res, typeAttendu) {
  try {
    const identifiant = decodeURIComponent(req.params.slug || "");
    const donnees = await lireDonnees();
    const contenu = (donnees.series || []).find(
      (item) =>
        item.id === identifiant ||
        slugifierContenu(item.titre) === identifiant ||
        `${slugifierContenu(item.titre)}-${String(item.id || "").slice(-6)}` ===
          identifiant,
    );
    if (!contenu) return envoyerWebV2(res);
    const estFilm = contenu.type === "film" || typeAttendu === "film";
    const titre = `${contenu.titre} — FirstSeries`;
    const description = String(
      contenu.synopsis || `Regarde ${contenu.titre} sur FirstSeries.`,
    ).slice(0, 160);
    const canonical = `${SITE_ORIGIN}${req.path}`;
    const image = /^https?:\/\//i.test(contenu.miniature || "")
      ? contenu.miniature
      : `${SITE_ORIGIN}/icon.svg`;
    const structuredData = {
      "@context": "https://schema.org",
      "@type": estFilm ? "Movie" : "TVSeries",
      name: contenu.titre,
      description,
      url: canonical,
      image,
      genre: Array.isArray(contenu.genres) ? contenu.genres : [],
      datePublished: contenu.date || undefined,
    };
    envoyerWebV2(res, (html) =>
      injecterSeo(html, {
        title: titre,
        description,
        canonical,
        image,
        type: estFilm ? "film" : "serie",
        structuredData,
      }),
    );
  } catch (erreur) {
    console.warn("SEO dynamique indisponible:", erreur.message || erreur);
    envoyerWebV2(res);
  }
}

app.get("/api/series/:identifier", async (req, res) => {
  try {
    res.set({
      "Access-Control-Allow-Origin": "*",
      "Cross-Origin-Resource-Policy": "cross-origin",
    });
    const identifier = decodeURIComponent(req.params.identifier || "");
    const donnees = await lireDonnees();
    const serie = (donnees.series || []).find(
      (item) =>
        item.id === identifier ||
        slugifierContenu(item.titre) === identifier ||
        `${slugifierContenu(item.titre)}-${String(item.id || "").slice(-6)}` ===
          identifier,
    );
    if (!serie) return res.status(404).json({ erreur: "Série introuvable" });
    res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
    return res.json(await trouverSerie(donnees, serie.id));
  } catch (erreur) {
    console.error("/api/series/:identifier error:", erreur);
    return res.status(500).json({ erreur: "Impossible de charger la série" });
  }
});

app.post("/api/series", verifierAdmin, async (req, res) => {
  try {
    const {
      titre,
      synopsis,
      miniature,
      genres,
      affiche,
      carrousel,
      type,
      videoUrl,
    } = req.body;
    if (!titre || !(titre || "").toString().trim()) {
      return res.status(400).json({ erreur: "Titre requis" });
    }
    const donnees = await lireDonnees();
    const nouvelleSerie = normaliserSerie({
      id: genererId("serie"),
      titre: (titre || "").toString().trim(),
      synopsis: (synopsis || "").toString().trim(),
      miniature: (miniature || "").toString().trim(),
      genres: parseGenres(genres),
      affiche: Boolean(affiche),
      carrousel: Boolean(carrousel),
      type: type === "film" ? "film" : "serie",
      videoUrl: (videoUrl || "").toString().trim(),
      saisons: [],
    });
    donnees.series = donnees.series || [];
    donnees.series.push(nouvelleSerie);
    await ecrireDonnees(donnees);
    res.status(201).json(nouvelleSerie);
  } catch (erreur) {
    console.error("/api/series (POST) error:", erreur);
    res.status(500).json({ erreur: "Impossible d'ajouter la s�rie" });
  }
});

app.put("/api/series/:serieId", verifierAdmin, async (req, res) => {
  try {
    const {
      titre,
      synopsis,
      miniature,
      genres,
      affiche,
      carrousel,
      type,
      videoUrl,
    } = req.body;
    if (!titre || !(titre || "").toString().trim()) {
      return res.status(400).json({ erreur: "Titre requis" });
    }
    const donnees = await lireDonnees();
    const serie = await trouverSerie(donnees, req.params.serieId);
    if (!serie) return res.status(404).json({ erreur: "S�rie introuvable" });
    serie.titre = (titre || "").toString().trim();
    serie.synopsis = (synopsis || "").toString().trim();
    serie.miniature = (miniature || "").toString().trim();
    serie.genres = parseGenres(genres);
    serie.affiche = Boolean(affiche);
    serie.carrousel = Boolean(carrousel);
    serie.type = type === "film" ? "film" : "serie";
    serie.videoUrl = (videoUrl || "").toString().trim();
    await ecrireDonnees(donnees);
    res.json(normaliserSerie(serie));
  } catch (erreur) {
    console.error("/api/series/:serieId (PUT) error:", erreur);
    res.status(500).json({ erreur: "Impossible de modifier la s�rie" });
  }
});

app.post(
  "/api/series/:serieId/video-manual",
  verifierAdmin,
  async (req, res) => {
    try {
      const manual = req.body?.manual;
      if (manual === undefined)
        return res
          .status(400)
          .json({ erreur: "Param�tre `manual` requis (true|false)" });
      const donnees = await lireDonnees();
      const serie = await trouverSerie(donnees, req.params.serieId);
      if (!serie) return res.status(404).json({ erreur: "S�rie introuvable" });
      serie.videoUrlManual = Boolean(manual);
      await ecrireDonnees(donnees);
      res.json({ id: serie.id, videoUrlManual: serie.videoUrlManual });
    } catch (err) {
      console.error("/api/series/:serieId/video-manual error:", err);
      res
        .status(err.statusCode || 500)
        .json({ erreur: err.message || "Erreur serveur" });
    }
  },
);
app.post(
  "/api/series/:serieId/saisons/:saisonId/episodes/:episodeId/video-manual",
  verifierAdmin,
  async (req, res) => {
    try {
      const manual = req.body?.manual;
      if (manual === undefined)
        return res
          .status(400)
          .json({ erreur: "Param�tre `manual` requis (true|false)" });
      const donnees = await lireDonnees();
      const serie = await trouverSerie(donnees, req.params.serieId);
      if (!serie) return res.status(404).json({ erreur: "S�rie introuvable" });
      const saison = trouverSaison(serie, req.params.saisonId);
      if (!saison)
        return res.status(404).json({ erreur: "Saison introuvable" });
      const episode = trouverEpisode(saison, req.params.episodeId);
      if (!episode)
        return res.status(404).json({ erreur: "�pisode introuvable" });
      episode.videoUrlManual = Boolean(manual);
      await ecrireDonnees(donnees);
      res.json({ id: episode.id, videoUrlManual: episode.videoUrlManual });
    } catch (err) {
      console.error("/api/.../video-manual error:", err);
      res
        .status(err.statusCode || 500)
        .json({ erreur: err.message || "Erreur serveur" });
    }
  },
);
app.post(
  "/api/series/:serieId/saisons/:saisonId/episodes",
  verifierAdmin,
  async (req, res) => {
    try {
      const donnees = await lireDonnees();
      const serie = await trouverSerie(donnees, req.params.serieId);
      if (!serie) return res.status(404).json({ erreur: "S�rie introuvable" });
      const saison = trouverSaison(serie, req.params.saisonId);
      if (!saison)
        return res.status(404).json({ erreur: "Saison introuvable" });
      const { numero, titre, videoUrl, embedCode, vromovId } = req.body;
      const urlVideo = (videoUrl ?? embedCode ?? vromovId ?? "")
        .toString()
        .trim();
      const nouvelEpisode = {
        id: genererId("episode"),
        numero: Number(numero),
        titre: (titre || "").trim(),
        videoUrl: urlVideo,
        videoUrlManual: Boolean(urlVideo),
      };
      saison.episodes.push(nouvelEpisode);
      saison.episodes.sort((a, b) => a.numero - b.numero);
      await ecrireDonnees(donnees);
      res.status(201).json(nouvelEpisode);
    } catch (erreur) {
      console.error(erreur);
      res.status(500).json({ erreur: "Impossible d'ajouter l'�pisode" });
    }
  },
);
app.put(
  "/api/series/:serieId/saisons/:saisonId/episodes/:episodeId",
  verifierAdmin,
  async (req, res) => {
    const { numero, titre, videoUrl } = req.body;
    if (!titre || videoUrl === undefined) {
      return res.status(400).json({ erreur: "Titre et URL vid�o requis" });
    }
    try {
      const donnees = await lireDonnees();
      const serie = await trouverSerie(donnees, req.params.serieId);
      if (!serie) return res.status(404).json({ erreur: "S�rie introuvable" });
      const saison = trouverSaison(serie, req.params.saisonId);
      if (!saison)
        return res.status(404).json({ erreur: "Saison introuvable" });
      const episode = trouverEpisode(saison, req.params.episodeId);
      if (!episode)
        return res.status(404).json({ erreur: "�pisode introuvable" });
      episode.numero = Number(numero);
      episode.titre = (titre || "").trim();
      episode.videoUrl = (videoUrl || "").trim();
      episode.videoUrlManual = Boolean((videoUrl || "").toString().trim());
      saison.episodes.sort((a, b) => a.numero - b.numero);
      await ecrireDonnees(donnees);
      res.json(episode);
    } catch (erreur) {
      console.error(erreur);
      res.status(500).json({ erreur: "Impossible de modifier l'�pisode" });
    }
  },
);
app.delete(
  "/api/series/:serieId/saisons/:saisonId/episodes/:episodeId",
  verifierAdmin,
  async (req, res) => {
    try {
      const donnees = await lireDonnees();
      const serie = await trouverSerie(donnees, req.params.serieId);
      if (!serie) return res.status(404).json({ erreur: "S�rie introuvable" });
      const saison = trouverSaison(serie, req.params.saisonId);
      if (!saison)
        return res.status(404).json({ erreur: "Saison introuvable" });
      saison.episodes = saison.episodes.filter(
        (e) => e.id !== req.params.episodeId,
      );
      await ecrireDonnees(donnees);
      res.status(204).end();
    } catch (erreur) {
      console.error(erreur);
      res.status(500).json({ erreur: "Impossible de supprimer l'�pisode" });
    }
  },
);
app.delete(
  "/api/series/:serieId/saisons/:saisonId",
  verifierAdmin,
  async (req, res) => {
    try {
      const donnees = await lireDonnees();
      const serie = await trouverSerie(donnees, req.params.serieId);
      if (!serie) return res.status(404).json({ erreur: "S�rie introuvable" });
      serie.saisons = Array.isArray(serie.saisons)
        ? serie.saisons.filter((s) => s.id !== req.params.saisonId)
        : [];
      await ecrireDonnees(donnees);
      res.status(204).end();
    } catch (erreur) {
      console.error(erreur);
      res.status(500).json({ erreur: "Impossible de supprimer la saison" });
    }
  },
);

app.delete("/api/series/:serieId", verifierAdmin, async (req, res) => {
  try {
    const donnees = await lireDonnees();
    const before = Array.isArray(donnees.series) ? donnees.series.length : 0;
    donnees.series = (donnees.series || []).filter(
      (s) => s.id !== req.params.serieId,
    );
    if ((donnees.series || []).length === before)
      return res.status(404).json({ erreur: "S�rie introuvable" });
    await ecrireDonnees(donnees);
    res.status(204).end();
  } catch (erreur) {
    console.error(erreur);
    res.status(500).json({ erreur: "Impossible de supprimer la s�rie" });
  }
});
const PSEUDO_MAX = 30;
const TEXTE_MAX = 1000;
app.get("/api/episodes/:episodeId/commentaires", async (req, res) => {
  try {
    const donnees = await lireDonnees();
    const liste = (donnees.commentaires || [])
      .filter((c) => c.episodeId === req.params.episodeId)
      .sort((a, b) => new Date(b.date) - new Date(a.date));
    res.json(liste);
  } catch (erreur) {
    console.error(erreur);
    res.status(500).json({ erreur: "Impossible de charger les commentaires" });
  }
});
app.post("/api/episodes/:episodeId/commentaires", async (req, res) => {
  const { pseudo, texte } = req.body;
  if (!texte || !texte.trim()) {
    return res
      .status(400)
      .json({ erreur: "Le commentaire ne peut pas �tre vide" });
  }
  try {
    const donnees = await lireDonnees();
    const nouveauCommentaire = {
      id: genererId("com"),
      episodeId: req.params.episodeId,
      pseudo: (pseudo || "").trim().slice(0, PSEUDO_MAX) || "Anonyme",
      texte: texte.trim().slice(0, TEXTE_MAX),
      date: new Date().toISOString(),
    };
    donnees.commentaires.push(nouveauCommentaire);
    await ecrireDonnees(donnees);
    res.status(201).json(nouveauCommentaire);
  } catch (erreur) {
    console.error(erreur);
    res.status(500).json({ erreur: "Impossible d'ajouter le commentaire" });
  }
});
app.delete(
  "/api/commentaires/:commentaireId",
  verifierAdmin,
  async (req, res) => {
    try {
      const donnees = await lireDonnees();
      donnees.commentaires = donnees.commentaires.filter(
        (c) => c.id !== req.params.commentaireId,
      );
      await ecrireDonnees(donnees);
      res.status(204).end();
    } catch (erreur) {
      console.error(erreur);
      res
        .status(500)
        .json({ erreur: "Impossible de supprimer le commentaire" });
    }
  },
);
function demarrerServeur(port) {
  const serveur = app.listen(port, () => {
    console.log(`FirstSeries.org lancé sur http://localhost:${port}`);
    require('./services/server-control').enableStop(serveur);
    if (getTmdbToken()) {
      const synchroniser = () =>
        synchroniserCatalogueSeriesTmdb().catch(erreur =>
          console.error("Synchronisation TMDB du catalogue impossible:", erreur),
        );
      setImmediate(synchroniser);
      setInterval(synchroniser, 24 * 60 * 60 * 1000).unref();
    }
  });
  serveur.on("error", (erreur) => {
    if (erreur.code === "EADDRINUSE") {
      console.warn(
        `Le port ${port} est d�j� utilis�, tentative sur ${port + 1}...`,
      );
      demarrerServeur(port + 1);
      serveur.close();
      return;
    }
    console.error(erreur);
    process.exit(1);
  });
}

async function synchroniserCatalogueSeriesTmdb() {
  if (synchronisationCatalogueTmdbEnCours) return;
  synchronisationCatalogueTmdbEnCours = true;
  const etat = {
    running: true,
    totalSeries: 0,
    seriesVerifiees: 0,
    saisonsAjoutees: 0,
    episodesAjoutes: 0,
    erreurs: 0,
    erreur: null,
  };
  synchronisationCatalogueTmdbEtat = etat;
  try {
    const catalogue = await lireDonnees();
    const catalogueComplet =
      CATALOG_STORAGE === "postgres"
        ? await require("./services/postgres-catalog").hydrateCatalog(
            initialiserPostgres(),
            catalogue,
          )
        : catalogue;
    const series = (catalogueComplet.series || []).filter(
      serie =>
        serie?.type === "serie" &&
        Number.isSafeInteger(Number(serie.tmdbId)) &&
        Number(serie.tmdbId) > 0,
    );
    const actualisations = [];
    const { actualiserSerie } = require("./services/tmdb-catalog-sync");
    etat.totalSeries = series.length;

    for (const serie of series) {
      try {
        const resultat = await actualiserSerie(serie, tmdbFetch);
        if (resultat.serie) {
          actualisations.push(resultat);
          etat.saisonsAjoutees += resultat.saisonsAjoutees;
          etat.episodesAjoutes += resultat.episodesAjoutes;
        }
      } catch (erreur) {
        etat.erreurs++;
        console.warn(
          `Actualisation TMDB échouée pour ${serie.titre} (${serie.tmdbId}):`,
          erreur.message || erreur,
        );
      }
      etat.seriesVerifiees++;
      await new Promise(resolve => setTimeout(resolve, 250));
    }

    if (actualisations.length) {
      const catalogueActuel = await lireDonnees();
      const catalogueActuelComplet =
        CATALOG_STORAGE === "postgres"
          ? await require("./services/postgres-catalog").hydrateCatalog(
              initialiserPostgres(),
              catalogueActuel,
            )
          : catalogueActuel;
      const { fusionnerNouveauxEpisodes } = require("./services/tmdb-catalog-sync");
      for (const resultat of actualisations) {
        const index = catalogueActuelComplet.series.findIndex(
          serie => serie.id === resultat.serie.id,
        );
        if (index < 0) continue;
        catalogueActuelComplet.series[index] = fusionnerNouveauxEpisodes(
          catalogueActuelComplet.series[index],
          resultat.serie,
        );
        delete catalogueActuelComplet.series[index].catalogDetailKey;
      }
      await ecrireDonnees(catalogueActuelComplet);
    }
    console.log(
      `Synchronisation TMDB terminée: ${etat.seriesVerifiees} séries vérifiées, ${etat.saisonsAjoutees} saisons et ${etat.episodesAjoutes} épisodes ajoutés, ${etat.erreurs} erreur(s).`,
    );
  } catch (erreur) {
    etat.erreur = erreur.message || "Synchronisation TMDB impossible";
    throw erreur;
  } finally {
    etat.running = false;
    synchronisationCatalogueTmdbEnCours = false;
  }
}
const axios = require("axios");
const cheerio = require("cheerio");
let puppeteerCharge = null;
const cacheSourcesHls = new Map();
const HLS_SOURCES_TTL_MS = 15 * 60 * 1000;
const MAX_HLS_SOURCES = 3;
const hlsProxyTargets = new Map();
const HLS_PROXY_TTL_MS = 4 * 60 * 60 * 1000;
const hlsManifestCache = new Map();
const hlsProxyErrorLog = new Map();
const HLS_PROXY_SIGNING_SECRET = process.env.HLS_PROXY_SECRET || process.env.USER_JWT_SECRET || process.env.ADMIN_JWT_SECRET;

function registerHlsProxyTarget(targetUrl) {
  const payload = Buffer.from(targetUrl, "utf8").toString("base64url");
  const signature = crypto.createHmac("sha256", HLS_PROXY_SIGNING_SECRET).update(payload).digest("base64url").slice(0, 32);
  const token = `${payload}.${signature}`;
  return `/api/hls-proxy/${token}`;
}

function proxyHlsSource(targetUrl) {
  if (typeof targetUrl !== "string" || !/\.m3u8(?:[?#]|$)/i.test(targetUrl)) {
    return targetUrl;
  }
  return registerHlsProxyTarget(targetUrl);
}

function resolveHlsProxyTarget(token) {
  const legacy = hlsProxyTargets.get(token);
  if (legacy && legacy.expiresAt > Date.now()) return legacy.targetUrl;
  const [payload, signature] = String(token || "").split(".");
  if (!payload || !signature) return null;
  const expected = crypto.createHmac("sha256", HLS_PROXY_SIGNING_SECRET).update(payload).digest("base64url").slice(0, 32);
  const providedBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (providedBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(providedBuffer, expectedBuffer)) return null;
  try {
    const targetUrl = Buffer.from(payload, "base64url").toString("utf8");
    const parsed = new URL(targetUrl);
    return parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

function rewriteHlsManifest(content, manifestUrl) {
  const proxyUrl = (value) => {
    try {
      return registerHlsProxyTarget(new URL(value, manifestUrl).href);
    } catch {
      return value;
    }
  };
  return String(content)
    .split(/\r?\n/)
    .map((line) => {
      if (!line) return line;
      // Certains catalogues placent un VTT brut dans EXT-X-MEDIA alors que
      // HLS.js attend une playlist WebVTT. Le relais expose donc une petite
      // playlist HLS intermédiaire au lieu d'envoyer directement le VTT.
      if (/^#EXT-X-MEDIA:TYPE=SUBTITLES/i.test(line) && /URI="[^"]+\.vtt(?:[?#][^"]*)?"/i.test(line)) {
        return line.replace(/URI="([^"]+)"/i, (_match, uri) => {
          const proxied = proxyUrl(uri);
          return `URI="${proxied.replace("/api/hls-proxy/", "/api/hls-subtitle/")}"`;
        });
      }
      let rewritten = line.replace(/URI="([^"]+)"/g, (_match, uri) => `URI="${proxyUrl(uri)}"`);
      if (!rewritten.startsWith("#")) rewritten = proxyUrl(rewritten.trim());
      return rewritten;
    })
    .join("\n");
}

app.get("/api/hls-subtitle/:token", (req, res) => {
  const targetUrl = resolveHlsProxyTarget(req.params.token);
  if (!targetUrl || !/\.vtt(?:[?#]|$)/i.test(targetUrl)) {
    return res.status(410).send("Sous-titres HLS expirés");
  }
  const segmentUrl = registerHlsProxyTarget(targetUrl);
  res.type("application/vnd.apple.mpegurl");
  res.set("Cache-Control", "no-store, max-age=0");
  return res.send([
    "#EXTM3U",
    "#EXT-X-VERSION:3",
    "#EXT-X-PLAYLIST-TYPE:VOD",
    "#EXT-X-TARGETDURATION:86400",
    "#EXT-X-MEDIA-SEQUENCE:0",
    "#EXTINF:86400.000,",
    segmentUrl,
    "#EXT-X-ENDLIST",
    "",
  ].join("\n"));
});

app.get("/api/hls-proxy/:token", async (req, res) => {
  const targetUrl = resolveHlsProxyTarget(req.params.token);
  if (!targetUrl) {
    console.warn("[HLS CLIENT] Jeton de relais invalide ou ancien");
    return res.status(410).send("Source HLS expirée");
  }
  const isManifest = /\.m3u8(?:[?#]|$)/i.test(targetUrl);
  let outboundProxy;
  try {
    const cachedManifest = isManifest ? hlsManifestCache.get(targetUrl) : null;
    if (cachedManifest && cachedManifest.expiresAt > Date.now()) {
      res.type("application/vnd.apple.mpegurl");
      res.set("Cache-Control", "no-store, max-age=0");
      return res.send(rewriteHlsManifest(cachedManifest.content, targetUrl));
    }
    outboundProxy = await getOutboundProxyConfig();
    const upstream = await axios.get(targetUrl, {
      responseType: isManifest ? "text" : "stream",
      ...(outboundProxy?.proxy ? { proxy: outboundProxy.proxy } : {}),
      headers: {
        Accept: isManifest ? "application/vnd.apple.mpegurl, application/x-mpegURL, */*" : "*/*",
        ...(req.headers.range ? { Range: req.headers.range } : {}),
      },
      timeout: isManifest ? 15000 : 30000,
      maxRedirects: 3,
      validateStatus: (status) => status >= 200 && status < 400,
    });
    res.status(upstream.status);
    const contentType = upstream.headers["content-type"];
    if (contentType) res.set("Content-Type", contentType);
    for (const header of ["content-range", "accept-ranges", "cache-control", "etag", "last-modified"]) {
      if (upstream.headers[header]) res.set(header, upstream.headers[header]);
    }
    res.set("Cross-Origin-Resource-Policy", "same-origin");
    if (isManifest) {
      // Ne jamais laisser le navigateur conserver un ancien manifeste réécrit.
      // Les URL signées restent stables et une ancienne version peut notamment
      // contenir une piste de sous-titres VTT déclarée comme playlist HLS.
      res.set("Cache-Control", "no-store, max-age=0");
      res.removeHeader("ETag");
      res.removeHeader("Last-Modified");
      hlsManifestCache.set(targetUrl, {
        content: upstream.data,
        expiresAt: Date.now() + (/#EXT-X-ENDLIST/i.test(String(upstream.data)) ? 10 * 60 * 1000 : 1500),
      });
      return res.send(rewriteHlsManifest(upstream.data, targetUrl));
    }
    upstream.data.on("error", () => {
      if (!res.headersSent) res.status(502).end();
      else res.end();
    });
    req.on("aborted", () => upstream.data.destroy());
    return upstream.data.pipe(res);
  } catch (error) {
    if (outboundProxy?.proxyId) webshareProxyPool.reportFailure(outboundProxy.proxyId);
    const logKey = `${targetUrl}:${error?.response?.status || error?.code || "error"}`;
    const lastLog = hlsProxyErrorLog.get(logKey) || 0;
    if (Date.now() - lastLog > 60_000) {
      hlsProxyErrorLog.set(logKey, Date.now());
      console.warn("Relais HLS indisponible:", error?.response?.status || error?.message || error);
    }
    if (!res.headersSent) return res.status(502).send("Segment HLS indisponible");
    return res.end();
  }
});

app.post("/api/hls-client-error", (req, res) => {
  const fatal = Boolean(req.body?.fatal);
  const diagnostic = {
    type: String(req.body?.type || "unknown").slice(0, 80),
    details: String(req.body?.details || "unknown").slice(0, 120),
    fatal,
    status: Number(req.body?.status) || null,
    url: String(req.body?.url || "").slice(0, 500),
  };
  if (fatal) {
    console.warn("[HLS CLIENT]", JSON.stringify(diagnostic));
  }
  res.status(204).end();
});
function obtenirPuppeteer() {
  if (!puppeteerCharge) puppeteerCharge = require("puppeteer");
  return puppeteerCharge;
}
app.post("/api/get-video-link", limiterExtraction, async (req, res) => {
  const { query } = req.body || {};
  if (!query || !query.toString().trim())
    return res.status(400).json({ success: false, error: "Query manquante" });
  const searchTerm = query.toString().trim();
  try {
    const searchUrl = `https://movix.fun/search?q=${encodeURIComponent(searchTerm)}`;
    const response = await axios.get(searchUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
        "Accept-Language": "en-US,en;q=0.9",
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      timeout: 20000,
    });
    const html = response.data || "";
    const candidateUrl = extractMovixCandidateUrl(html);
    if (!candidateUrl) {
      throw new Error("Aucun candidat vid�o trouv� sur Movix.");
    }
    const videoLink = await renderAndExtractVideo(candidateUrl);
    if (videoLink) {
      return res.json({
        success: true,
        videoLink,
        sourceUrl: candidateUrl,
        source: "movix",
      });
    }
    return res.json({
      success: true,
      videoLink: candidateUrl,
      sourceUrl: candidateUrl,
      source: "movix",
      warning:
        "Aucune source de lecture directe d�tect�e, lien de page renvoy�.",
    });
  } catch (movixError) {
    console.warn(
      "Movix non exploitable:",
      movixError && movixError.message ? movixError.message : movixError,
    );
  }
  try {
    const pureStreamCandidate = await findPureStreamCandidate(searchTerm);
    if (!pureStreamCandidate) {
      return res.status(404).json({
        success: false,
        error: "Aucun candidat vid�o trouv� sur Movix ni PureStream.",
      });
    }
    const videoLink = await renderAndExtractVideo(pureStreamCandidate, 25000);
    if (videoLink) {
      return res.json({
        success: true,
        videoLink,
        sourceUrl: pureStreamCandidate,
        source: "purestream",
      });
    }
    return res.json({
      success: true,
      videoLink: pureStreamCandidate,
      sourceUrl: pureStreamCandidate,
      source: "purestream",
      warning:
        "Aucune source de lecture directe d�tect�e sur PureStream, lien de page renvoy�.",
    });
  } catch (pureStreamError) {
    console.error(
      "Erreur PureStream:",
      pureStreamError && pureStreamError.message
        ? pureStreamError.message
        : pureStreamError,
    );
    res.status(500).json({
      success: false,
      error: "Erreur lors de la r�cup�ration des liens.",
    });
  }
});

app.get("/api/extract-generic", limiterExtraction, async (req, res) => {
  const targetUrl = String(req.query.url || "").trim();
  if (!targetUrl) {
    return res.status(400).json({ success: false, error: "URL manquante" });
  }
  try {
    const parsed = new URL(targetUrl);
    if (!/^https?:$/i.test(parsed.protocol)) {
      return res.status(400).json({ success: false, error: "URL invalide" });
    }
  } catch {
    return res.status(400).json({ success: false, error: "URL invalide" });
  }
  const isHls = (value) =>
    typeof value === "string" && /\.m3u8(?:[?#]|$)/i.test(value);
  try {
    const direct = await resolveDirectHlsUrl(targetUrl);
    if (isHls(direct)) {
      return res.json({ success: true, m3u8Url: direct });
    }
    const extracted = await renderAndExtractVideo(targetUrl, 25000);
    if (isHls(extracted)) {
      return res.json({ success: true, m3u8Url: extracted });
    }
    if (extracted && extracted !== targetUrl) {
      const nestedDirect = await resolveDirectHlsUrl(extracted);
      if (isHls(nestedDirect)) {
        return res.json({ success: true, m3u8Url: nestedDirect });
      }
      const nestedExtracted = await renderAndExtractVideo(extracted, 25000);
      if (isHls(nestedExtracted)) {
        return res.json({ success: true, m3u8Url: nestedExtracted });
      }
    }
    return res.json({ success: false, m3u8Url: null });
  } catch (error) {
    console.warn("Extraction générique HLS indisponible:", error?.message || error);
    return res.status(502).json({
      success: false,
      m3u8Url: null,
      error: "Extraction HLS indisponible",
    });
  }
});

app.get("/api/hls-sources", limiterExtraction, async (req, res) => {
  res.set("Cache-Control", "no-store, max-age=0");
  const title = String(req.query.title || "").trim().slice(0, 180);
  const tmdbId = Number.parseInt(String(req.query.tmdbId || ""), 10);
  const season = Number.parseInt(String(req.query.season || ""), 10);
  const episode = Number.parseInt(String(req.query.episode || ""), 10);
  const sourceOffset = Math.max(0, Number.parseInt(String(req.query.sourceOffset || "0"), 10) || 0);
  if (!title) return res.status(400).json({ success: false, error: "Titre manquant" });

  const query = Number.isInteger(season) && Number.isInteger(episode)
    ? `${title} S${season}E${episode}`
    : title;
  const cacheKey = `${Number.isInteger(tmdbId) ? tmdbId : query}:${season || 0}:${episode || 0}`.toLocaleLowerCase("fr-FR");
  const cached = cacheSourcesHls.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    const offset = cached.sources.length ? sourceOffset % cached.sources.length : 0;
    return res.json({
      success: true,
      sources: cached.sources.slice(offset).concat(cached.sources.slice(0, offset)),
      candidates: cached.candidates,
      diagnostic: cached.diagnostic || "available",
      cached: true,
    });
  }

  function sendSources(discoveredSources, diagnostic = "available") {
    const sources = Array.from(new Map((Array.isArray(discoveredSources) ? discoveredSources : [])
      .filter((source) => source && source.type === "hls" && typeof source.url === "string")
      .map((source) => [source.url, source])).values()).slice(0, MAX_HLS_SOURCES);
    cacheSourcesHls.set(cacheKey, {
      sources,
      candidates: [],
      diagnostic,
      expiresAt: Date.now() + HLS_SOURCES_TTL_MS,
    });
    const offset = sources.length ? sourceOffset % sources.length : 0;
    const orderedSources = sources.slice(offset).concat(sources.slice(0, offset));
    if (!res.destroyed) res.json({ success: true, sources: orderedSources, candidates: [], diagnostic });
  }
  const localCatalogueSources = [];
  const localSeries = ((await lireDonnees())?.series || []).filter((serie) => {
    const title = String(serie?.titre || "").trim();
    const titleMatch = title && (
      title.toLowerCase() === query.toLowerCase() ||
      title.toLowerCase().includes(query.toLowerCase()) ||
      query.toLowerCase().includes(title.toLowerCase())
    );
    const tmdbMatch = Number.isInteger(tmdbId) && tmdbId > 0 && Number(serie?.tmdbId) === tmdbId;
    return titleMatch || tmdbMatch;
  });

  for (const indexSerie of localSeries.slice(0, 5)) {
    const serie = indexSerie.catalogDetailKey ? await require("./services/postgres-catalog").hydrateSeries(initialiserPostgres(), indexSerie) : indexSerie;
    const pushHlsSources = (items, labelPrefix) => {
      if (!Array.isArray(items)) return;
      for (const item of items) {
        if (!item || typeof item !== "object") continue;
        const sourceUrl = typeof item.url === "string" ? item.url : null;
        if (!sourceUrl || !/\.m3u8(?:[?#]|$)/i.test(sourceUrl)) continue;
        localCatalogueSources.push({
          id: `local-${String(labelPrefix || "source").toLowerCase()}-${String(item.id || item.name || sourceUrl).slice(0, 24)}`,
          label: `${String(serie?.titre || "Série locale")} • ${String(labelPrefix || item.name || "Source locale")}`,
          url: proxyHlsSource(sourceUrl),
          type: "hls",
        });
      }
    };

    pushHlsSources(serie?.sources, "Série");
    for (const saison of Array.isArray(serie?.saisons) ? serie.saisons : []) {
      if (Number.isInteger(season) && Number(saison?.numero) !== season) continue;
      pushHlsSources(saison?.sources, `S${saison?.numero || 1}`);
      for (const episodeItem of Array.isArray(saison?.episodes) ? saison.episodes : []) {
        if (Number.isInteger(episode) && Number(episodeItem?.numero) !== episode) continue;
        pushHlsSources(episodeItem?.sources, `E${episodeItem?.numero || 1}`);
      }
    }
  }

  if (localCatalogueSources.length) {
    sendSources(localCatalogueSources);
    return;
  }
  try {
    const sources = await purstreamClient.findSources({ tmdbId, season, episode });
    if (sources.length) {
      sendSources(sources.map((source, index) => ({
        id: `purstream-${index}`,
        label: source.name.replace(/\s*\|\s*/g, " · "),
        url: proxyHlsSource(source.url),
        type: "hls",
      })));
    } else if (!res.destroyed) {
      res.json({ success: true, sources: [], candidates: [], diagnostic: "no_match" });
    }
  } catch (error) {
    console.warn("Recherche HLS PurStream indisponible:", error?.response?.status || error?.message);
    const stale = cacheSourcesHls.get(cacheKey);
    if (stale?.sources?.length && !res.destroyed) {
      const offset = stale.sources.length ? sourceOffset % stale.sources.length : 0;
      return res.json({
        success: true,
        sources: stale.sources.slice(offset).concat(stale.sources.slice(0, offset)),
        candidates: [],
        diagnostic: "stale_cache",
        cached: true,
      });
    }
    if (!res.destroyed) res.status(502).json({
      success: false,
      error: "Le fournisseur HLS est temporairement indisponible.",
      sources: [],
      candidates: [],
      diagnostic: error?.response?.status === 429 ? "provider_rate_limited" : "provider_unavailable",
    });
  }
});
installFrembedRoute(app);

function extractVideoLink(html) {
  if (!html || typeof html !== "string") return null;
  const $ = cheerio.load(html);
  const anchorSelectors = [
    'a[href*="/video/"]',
    'a[href*="/watch/"]',
    'a[href*="/movie/"]',
    'a[href*="/series/"]',
    'a[href*="movix.fun"]',
  ];
  for (const sel of anchorSelectors) {
    const a = $(sel).first();
    if (a && a.attr && a.attr("href")) {
      let href = a.attr("href");
      if (href.startsWith("//")) href = "https:" + href;
      if (href.startsWith("/")) href = "https://movix.fun" + href;
      return href;
    }
  }
  const m = html.match(/https?:\/\/(?:www\.)?movix\.fun\/[^"]+/);
  if (m) return m[0];
  return null;
}
function normalizeMovixUrl(href) {
  if (!href || typeof href !== "string") return null;
  let url = href.trim();
  if (!url || url === "#") return null;
  if (url.startsWith("//")) url = "https:" + url;
  if (url.startsWith("/")) url = "https://movix.fun" + url;
  if (!/^https?:\/\//i.test(url)) return null;
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes("movix.fun")) return parsed.href;
  } catch (err) {}
  return null;
}
function normalizePureStreamUrl(href) {
  if (!href || typeof href !== "string") return null;
  let url = href.trim();
  if (!url || url === "#") return null;
  if (url.startsWith("//")) url = "https:" + url;
  if (url.startsWith("/")) url = "https://purestream.onl" + url;
  if (!/^https?:\/\//i.test(url)) return null;
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes("purestream.onl")) return parsed.href;
  } catch (err) {}
  return null;
}
function extractPureStreamCandidateUrl(html) {
  if (!html || typeof html !== "string") return null;
  const $ = cheerio.load(html);
  const candidates = [];
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href");
    const normalized = normalizePureStreamUrl(href);
    if (!normalized) return;
    const lower = normalized.toLowerCase();
    if (
      lower.includes("/search") ||
      lower.includes("/login") ||
      lower.includes("/register") ||
      lower.includes("/profile") ||
      lower.includes("/auth")
    )
      return;
    if (
      lower.includes("/movie/") ||
      lower.includes("/tv/") ||
      lower.includes("/watch/")
    ) {
      candidates.push(normalized);
    }
  });
  if (candidates.length) return Array.from(new Set(candidates))[0];
  const m = html.match(
    /https?:\/\/(?:www\.)?purestream\.onl\/(?:movie|tv|watch)[^\s"'>]+/i,
  );
  if (m) return m[0];
  const generic = html.match(
    /https?:\/\/(?:www\.)?purestream\.onl\/[^\s"'>]+/i,
  );
  return generic ? generic[0] : null;
}
async function findPureStreamCandidate(searchTerm) {
  const candidateUrls = [
    `https://purestream.onl/?s=${encodeURIComponent(searchTerm)}`,
    `https://purestream.onl/search?q=${encodeURIComponent(searchTerm)}`,
  ];
  for (const candidateUrl of candidateUrls) {
    try {
      const response = await axios.get(candidateUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
          "Accept-Language": "fr-FR,fr;q=0.9",
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
        timeout: 20000,
      });
      const html = response.data || "";
      const candidate = extractPureStreamCandidateUrl(html);
      if (candidate) return candidate;
    } catch (err) {
      console.warn(
        "PureStream search failed for",
        candidateUrl,
        err && err.message ? err.message : err,
      );
    }
  }
  return null;
}
function extractMovixCandidateUrl(html) {
  if (!html || typeof html !== "string") return null;
  const $ = cheerio.load(html);
  const candidates = [];
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href");
    const normalized = normalizeMovixUrl(href);
    if (!normalized) return;
    const lower = normalized.toLowerCase();
    if (
      lower.includes("movix.png") ||
      lower.includes("/search") ||
      lower.includes("/login") ||
      lower.includes("/register")
    )
      return;
    if (
      lower.includes("/watch/") ||
      lower.includes("/movie/") ||
      lower.includes("/video/") ||
      lower.includes("/series/")
    ) {
      candidates.push(normalized);
    }
  });
  if (candidates.length) return Array.from(new Set(candidates))[0];
  const m = html.match(
    /https?:\/\/(?:www\.)?movix\.fun\/(?:watch|movie|video|series)[^\s"'>]+/i,
  );
  if (m) return m[0];
  const generic = html.match(/https?:\/\/(?:www\.)?movix\.fun\/[^\s"'>]+/i);
  return generic ? generic[0] : null;
}
async function getOutboundProxyConfig() {
  try {
    const webshareProxy = await webshareProxyPool.nextProxy();
    if (webshareProxy) return { proxy: webshareProxy.proxy, proxyId: webshareProxy.id };
  } catch (error) {
    console.warn("Pool Webshare indisponible, repli sur la configuration statique:", error?.message || error);
  }
  const raw = String(
    process.env.OUTBOUND_PROXY_URLS ||
      process.env.MOVIX_PROXY_URLS ||
      process.env.HTTP_PROXY_ROTATION ||
      "",
  ).trim();
  if (!raw) return null;
  const proxies = raw.split(",").map((entry) => entry.trim()).filter(Boolean);
  if (!proxies.length) return null;
  const selected = proxies[Math.floor(Math.random() * proxies.length)];
  try {
    const parsed = new URL(selected);
    return {
      proxy: {
        protocol: parsed.protocol.replace(":", ""),
        host: parsed.hostname,
        port: Number(parsed.port || (parsed.protocol === "https:" ? 443 : 80)),
      },
    };
  } catch {
    return null;
  }
}
function extractM3u8UrlsFromHtml(html) {
  if (!html || typeof html !== "string") return [];
  const matches = new Set();
  const patterns = [
    /https?:\/\/[^\s"'<>]+\.m3u8(?:\?[^\s"'<>]*)?/gi,
    /https?:\/\/[^\s"'<>]+\/master\.m3u8(?:\?[^\s"'<>]*)?/gi,
    /https?:\/\/[^\s"'<>]+\/playlist\.m3u8(?:\?[^\s"'<>]*)?/gi,
  ];
  for (const pattern of patterns) {
    for (const match of html.matchAll(pattern)) {
      if (match[0]) matches.add(match[0]);
    }
  }
  return Array.from(matches);
}
async function resolveDirectHlsUrl(pageUrl, timeout = 20000, depth = 0) {
  if (!pageUrl || depth > 2) return null;
  let outboundProxy;
  try {
    outboundProxy = await getOutboundProxyConfig();
    const response = await axios.get(pageUrl, {
      ...(outboundProxy?.proxy ? { proxy: outboundProxy.proxy } : {}),
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
        "Accept-Language": "fr-FR,fr;q=0.9",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      timeout,
      maxRedirects: 3,
      validateStatus: (status) => status >= 200 && status < 400,
    });
    const html = String(response.data || "");
    const direct = extractM3u8UrlsFromHtml(html);
    if (direct.length) return direct[0];
    const nested = extractMovixCandidateUrl(html) || extractPureStreamCandidateUrl(html);
    if (nested && nested !== pageUrl) return resolveDirectHlsUrl(nested, timeout, depth + 1);
    const embedded = Array.from(new Set((html.match(/https?:\/\/[^\s"'<>]+(?:\/embed\/|\/player\/)[^\s"'<>]*/gi) || [])));
    for (const candidate of embedded) {
      const resolved = await resolveDirectHlsUrl(candidate, timeout, depth + 1);
      if (resolved) return resolved;
    }
    return null;
  } catch (error) {
    if (outboundProxy?.proxyId) webshareProxyPool.reportFailure(outboundProxy.proxyId);
    return null;
  }
}
async function renderAndExtractVideo(url, timeout = 20000) {
  let browser;
  try {
    browser = await obtenirPuppeteer().launch({
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
      ...(process.env.PUPPETEER_EXECUTABLE_PATH
        ? { executablePath: process.env.PUPPETEER_EXECUTABLE_PATH }
        : {}),
    });
    const page = await browser.newPage();
    await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64)");
    await page.setExtraHTTPHeaders({ "Accept-Language": "en-US,en;q=0.9" });
    await page.goto(url, { waitUntil: "domcontentloaded", timeout });
    // `page.waitForTimeout` a été retiré de Puppeteer 25. Une promesse native
    // laisse au lecteur le même délai pour injecter son iframe/manifeste.
    await new Promise((resolve) => setTimeout(resolve, 2500));
    const extracted = await page.evaluate(() => {
      const seen = new Set();
      const pick = (value) => {
        if (!value || typeof value !== "string") return null;
        const trim = value.trim();
        if (!trim || seen.has(trim)) return null;
        seen.add(trim);
        return trim;
      };
      const candidates = [];
      const video = document.querySelector("video");
      if (video) {
        candidates.push(pick(video.currentSrc));
        const src =
          video.getAttribute("src") ||
          (video.querySelector("source") &&
            video.querySelector("source").getAttribute("src"));
        candidates.push(pick(src));
      }
      const iframes = Array.from(document.querySelectorAll("iframe"));
      for (const f of iframes) {
        candidates.push(pick(f.getAttribute("src")));
        candidates.push(pick(f.getAttribute("data-src")));
      }
      const dataAttrs = document.querySelectorAll(
        "[data-src],[data-video],[data-embed],[data-player],[src]",
      );
      for (const el of dataAttrs) {
        for (const attr of [
          "data-src",
          "data-video",
          "data-embed",
          "data-player",
          "src",
        ]) {
          candidates.push(pick(el.getAttribute(attr)));
        }
      }
      const allScripts = Array.from(document.scripts)
        .map((s) => s.textContent || "")
        .join("\n");
      const patterns = [
        /(https?:\/\/[^"']+\.(?:mp4|m3u8|m3u|mkv|webm)(?:\?[^"'\s>]*)?)/i,
        /(https?:\/\/[^"']+\/embed[^"'\s>]*)/i,
        /(https?:\/\/[^"']+\/player[^"'\s>]*)/i,
      ];
      for (const pattern of patterns) {
        const m = allScripts.match(pattern);
        if (m && m[1]) candidates.push(pick(m[1]));
      }
      for (const candidate of candidates) {
        if (candidate) {
          const lower = candidate.toLowerCase();
          if (
            lower.includes(".mp4") ||
            lower.includes(".m3u8") ||
            lower.includes(".m3u") ||
            lower.includes(".webm") ||
            lower.includes("/embed") ||
            lower.includes("/player") ||
            lower.includes("youtube.com") ||
            lower.includes("vimeo.com") ||
            lower.includes("vidyard.com") ||
            lower.includes("vidsrc") ||
            lower.includes("stream") ||
            lower.includes("iframe")
          ) {
            return candidate;
          }
        }
      }
      return null;
    });
    await browser.close();
    if (!extracted) return null;
    if (extracted.startsWith("//")) return "https:" + extracted;
    if (extracted.startsWith("/")) return new URL(url).origin + extracted;
    return extracted;
  } catch (err) {
    if (browser)
      try {
        await browser.close();
      } catch (e) {}
    console.error(
      "renderAndExtractVideo error:",
      err && err.message ? err.message : err,
    );
    return null;
  }
}
app.post("/api/import-movix", verifierAdmin, async (req, res) => {
  const { url } = req.body || {};
  if (!url || !url.toString().trim())
    return res.status(400).json({ success: false, error: "URL manquante" });
  try {
    const parsed = new URL(url);
    if (!/^(?:www\.)?movix\.fun$/i.test(parsed.hostname))
      return res
        .status(400)
        .json({ success: false, error: "Domaine non autorisé" });
    if (parsed.pathname.startsWith("/watch/")) {
      const video = await renderAndExtractVideo(url);
      return res.json({ success: true, type: "watch", url, video });
    }
    const browser = await obtenirPuppeteer().launch({
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
      ...(process.env.PUPPETEER_EXECUTABLE_PATH
        ? { executablePath: process.env.PUPPETEER_EXECUTABLE_PATH }
        : {}),
    });
    const page = await browser.newPage();
    await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64)");
    await page.goto(url, { waitUntil: "networkidle2", timeout: 20000 });
    const watchLinks = await page.evaluate(() => {
      const anchors = Array.from(document.querySelectorAll("a[href]"));
      const links = anchors
        .map((a) => a.href)
        .filter((h) => h && h.includes("/watch/"));
      return Array.from(new Set(links));
    });
    await browser.close();
    const episodes = [];
    for (const link of watchLinks) {
      try {
        const p = new URL(link).pathname;
        const sMatch = p.match(/\/s\/(\d+)/i);
        const eMatch = p.match(/\/e\/(\d+)/i);
        const seasonNum = sMatch ? Number(sMatch[1]) : null;
        const episodeNum = eMatch ? Number(eMatch[1]) : null;
        const title = null; // could be extracted later if needed
        const video = await renderAndExtractVideo(link);
        episodes.push({
          watchUrl: link,
          season: seasonNum,
          episode: episodeNum,
          video,
        });
      } catch (err) {
        console.error(
          "error extracting for",
          link,
          err && err.message ? err.message : err,
        );
      }
    }
    const seasonsMap = new Map();
    for (const ep of episodes) {
      const s = ep.season || 1;
      if (!seasonsMap.has(s))
        seasonsMap.set(s, { id: `saison_${s}`, numero: s, episodes: [] });
      seasonsMap.get(s).episodes.push({
        id: `episode_${s}_${ep.episode || 0}`,
        numero: ep.episode || 0,
        titre: ep.title || "",
        videoUrl: ep.video || "",
        watchUrl: ep.watchUrl,
      });
    }
    const seasons = Array.from(seasonsMap.values())
      .map((s) => {
        s.episodes.sort((a, b) => a.numero - b.numero);
        return s;
      })
      .sort((a, b) => a.numero - b.numero);
    return res.json({
      success: true,
      type: "series",
      url,
      seasons,
      rawEpisodeCount: episodes.length,
    });
  } catch (err) {
    console.error(
      "import-movix error:",
      err && err.message ? err.message : err,
    );
    return res
      .status(500)
      .json({ success: false, error: "Erreur lors de l�import depuis Movix" });
  }
});

let schemaNetflixPromise = null;
async function garantirSchemaNetflix() {
  if (schemaNetflixPromise) return schemaNetflixPromise;
  schemaNetflixPromise = (async () => {
    const db = initialiserPostgres();
    await db.query(`CREATE TABLE IF NOT EXISTS user_profiles(
    id SERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    avatar TEXT DEFAULT '👤',
    created_at TIMESTAMP DEFAULT NOW()
  )`);
    await db.query(`CREATE TABLE IF NOT EXISTS watch_history(
    id SERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    profile_id INTEGER REFERENCES user_profiles(id) ON DELETE CASCADE,
    content_id TEXT,
    title TEXT,
    progress INTEGER DEFAULT 0,
    updated_at TIMESTAMP DEFAULT NOW()
  )`);
    await db.query(
      "CREATE INDEX IF NOT EXISTS watch_history_user_profile_updated_idx ON watch_history(user_id, profile_id, updated_at DESC)",
    );
    await db.query(`
      ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;
      ALTER TABLE watch_history ENABLE ROW LEVEL SECURITY;
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          REVOKE ALL ON TABLE user_profiles, watch_history FROM anon;
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          REVOKE ALL ON TABLE user_profiles, watch_history FROM authenticated;
        END IF;
      END $$;
    `);
  })().catch((erreur) => {
    schemaNetflixPromise = null;
    throw erreur;
  });
  return schemaNetflixPromise;
}

app.get("/api/account/profiles", verifierUtilisateur, async (req, res) => {
  await garantirSchemaNetflix();
  const r = await initialiserPostgres().query(
    "SELECT * FROM user_profiles WHERE user_id=$1 ORDER BY id",
    [req.user.userId],
  );
  res.json(r.rows);
});
app.post("/api/account/profiles", verifierUtilisateur, async (req, res) => {
  await garantirSchemaNetflix();
  const name = String(req.body?.name || "Profil");
  const avatar = String(req.body?.avatar || "👤");
  const r = await initialiserPostgres().query(
    "INSERT INTO user_profiles(user_id,name,avatar) VALUES($1,$2,$3) RETURNING *",
    [req.user.userId, name, avatar],
  );
  res.json(r.rows[0]);
});
app.put("/api/account/profiles/:id", verifierUtilisateur, async (req, res) => {
  try {
    await garantirSchemaNetflix();
    const profileId = Number.parseInt(req.params.id, 10);
    const name = String(req.body?.name || "Profil")
      .trim()
      .slice(0, 30);
    const avatar = String(req.body?.avatar || "👤")
      .trim()
      .slice(0, 300);
    if (!Number.isInteger(profileId) || !name)
      return res.status(400).json({ erreur: "Profil invalide." });
    const r = await initialiserPostgres().query(
      "UPDATE user_profiles SET name=$1, avatar=$2 WHERE id=$3 AND user_id=$4 RETURNING *",
      [name, avatar, profileId, req.user.userId],
    );
    if (!r.rowCount)
      return res.status(404).json({ erreur: "Profil introuvable." });
    res.json(r.rows[0]);
  } catch (e) {
    console.error(e);
    res.status(500).json({ erreur: "Impossible de modifier le profil." });
  }
});
app.delete(
  "/api/account/profiles/:id",
  verifierUtilisateur,
  async (req, res) => {
    try {
      await garantirSchemaUtilisateurs();
      await garantirSchemaNetflix();
      const profileId = Number.parseInt(req.params.id, 10);
      if (!Number.isInteger(profileId))
        return res.status(400).json({ erreur: "Profil invalide." });
      const profile = await initialiserPostgres().query(
        "SELECT id FROM user_profiles WHERE id=$1 AND user_id=$2",
        [profileId, req.user.userId],
      );
      if (!profile.rowCount)
        return res.status(404).json({ erreur: "Profil introuvable." });
      await initialiserPostgres().query(
        "DELETE FROM user_progress WHERE user_id=$1 AND profile_id=$2",
        [req.user.userId, String(profileId)],
      );
      await initialiserPostgres().query(
        "DELETE FROM user_progress_items WHERE user_id=$1 AND profile_id=$2",
        [req.user.userId, String(profileId)],
      );
      await initialiserPostgres().query(
        "DELETE FROM user_profiles WHERE id=$1 AND user_id=$2",
        [profileId, req.user.userId],
      );
      res.json({ success: true });
    } catch (e) {
      console.error(e);
      res.status(500).json({ erreur: "Impossible de supprimer le profil." });
    }
  },
);
app.delete("/api/account", verifierUtilisateur, async (req, res) => {
  const client = await initialiserPostgres().connect();
  try {
    await garantirSchemaUtilisateurs();
    await garantirSchemaNetflix();
    await client.query("BEGIN");
    await client.query("DELETE FROM watch_history WHERE user_id=$1", [
      req.user.userId,
    ]);
    await client.query("DELETE FROM user_profiles WHERE user_id=$1", [
      req.user.userId,
    ]);
    await client.query("DELETE FROM user_progress WHERE user_id=$1", [
      req.user.userId,
    ]);
    await client.query("DELETE FROM users WHERE id=$1", [req.user.userId]);
    await client.query("COMMIT");
    effacerSession(res);
    res.json({ success: true });
  } catch (erreur) {
    await client.query("ROLLBACK");
    console.error(erreur);
    res.status(500).json({ erreur: "Impossible de supprimer le compte." });
  } finally {
    client.release();
  }
});

require('./services/community').registerCommunity(app, {
  db: initialiserPostgres, users: garantirSchemaUtilisateurs, profiles: garantirSchemaNetflix,
  auth: verifierUtilisateur, admin: verifierAdmin, catalog: lireDonnees,
  hydrate: item => item.catalogDetailKey ? require("./services/postgres-catalog").hydrateSeries(initialiserPostgres(), item) : item,
});

if (require.main === module) demarrerServeur(PORT);
module.exports = { app, slugifierContenu, injecterSeo, proxyHlsSource };
