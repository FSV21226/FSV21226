const test = require("node:test");
const assert = require("node:assert/strict");
const { app, proxyHlsSource } = require("../server");

test("toutes les sources HLS sont envoyées via le relais local", () => {
  const source = "https://cdn.example/video/master.m3u8?token=secret";
  const proxied = proxyHlsSource(source);

  assert.match(proxied, /^\/api\/hls-proxy\//);
  assert.notEqual(proxied, source);
  assert.equal(proxyHlsSource("https://example.com/embed/123"), "https://example.com/embed/123");
});

test("la recherche HLS interroge directement PurStream, conserve les alternatives et les met en cache", async (t) => {
  const serveur = app.listen(0);
  t.after(() => serveur.close());
  await new Promise((resolve) => serveur.once("listening", resolve));
  const axios = require("axios");
  const calls = [];
  t.mock.method(axios, "get", async (url) => {
    calls.push(url);
    if (url.includes("api/status")) return { data: { domain: "purstream.id" } };
    if (url.includes("themoviedb.org")) return { data: { name: "Regression", poster_path: "/match.jpg", posters: [] } };
    if (url.includes("search-bar/search")) return { data: { type: "success", data: { items: { movies: { items: [
      { id: 999, type: "tv", large_poster_path: "https://image.example/match.jpg" }
    ] } } } } };
    if (url.endsWith("/stream/999/episode?season=2&episode=3")) return { data: { type: "success", data: { items: { sources: [
      { stream_url: "https://cdn.example/embed", source_name: "Embed" },
      { stream_url: "https://cdn.example/master.m3u8", source_name: "Premier" },
      { stream_url: "https://cdn.example/other.m3u8", source_name: "Second" }
    ] } } } };
    throw new Error("Appel inattendu : " + url);
  });
  const oldToken = process.env.TMDB_API_TOKEN;
  process.env.TMDB_API_TOKEN = "test-token";
  t.after(() => { if (oldToken === undefined) delete process.env.TMDB_API_TOKEN; else process.env.TMDB_API_TOKEN = oldToken; });
  const url = `http://127.0.0.1:${serveur.address().port}/api/hls-sources?title=Regression&tmdbId=987654321&season=2&episode=3`;
  const response = await fetch(url);
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.sources.length, 2);
  assert.equal(payload.sources[0].label, "Premier");
  assert.equal(payload.sources[1].label, "Second");
  assert.match(payload.sources[0].url, /^\/api\/hls-proxy\//);
  assert.match(payload.sources[1].url, /^\/api\/hls-proxy\//);
  assert.ok(calls.some(url => url.startsWith("https://api.purstream.id/")));
  assert.ok(calls.every(url => !url.includes("movix")));
  const count = calls.length;
  const cached = await (await fetch(url)).json();
  assert.equal(cached.cached, true);
  assert.equal(calls.length, count);
  const rotated = await (await fetch(`${url}&sourceOffset=1`)).json();
  assert.equal(rotated.cached, true);
  assert.equal(rotated.sources[0].label, "Second");
  assert.equal(rotated.sources[1].label, "Premier");
});

test("la page d’accueil sert WebV2 avec les protections", async (t) => {
  const serveur = app.listen(0);
  t.after(() => serveur.close());
  await new Promise((resolve) => serveur.once("listening", resolve));
  const { port } = serveur.address();
  const reponse = await fetch(`http://127.0.0.1:${port}/`);
  const html = await reponse.text();

  assert.equal(reponse.status, 200);
  assert.equal(reponse.headers.get("x-content-type-options"), "nosniff");
  assert.match(
    reponse.headers.get("content-security-policy") || "",
    /object-src 'none'/,
  );
  assert.match(html, /<div id="root"><\/div>/);
  assert.match(html, /FirstSeries/);
  const script = html.match(/src="([^"]+\.js)"/)?.[1];
  assert.ok(script);
  const asset = await fetch(`http://127.0.0.1:${port}${script}`);
  assert.equal(asset.status, 200);
});

test("les anciennes pages WebV1 redirigent vers WebV2", async (t) => {
  const serveur = app.listen(0);
  t.after(() => serveur.close());
  await new Promise((resolve) => serveur.once("listening", resolve));
  const reponse = await fetch(
    `http://127.0.0.1:${serveur.address().port}/app.html`,
    { redirect: "manual" },
  );

  assert.equal(reponse.status, 302);
  assert.equal(reponse.headers.get("location"), "/");
});

test("le fond 16/9 Fanart.tv est retrouvé avec l'identifiant TMDB", async (t) => {
  const serveur = app.listen(0);
  t.after(() => serveur.close());
  await new Promise((resolve) => serveur.once("listening", resolve));
  const oldKey = process.env.FANART_API_KEY;
  const originalFetch = globalThis.fetch;
  process.env.FANART_API_KEY = "test-key";
  t.after(() => {
    if (oldKey === undefined) delete process.env.FANART_API_KEY;
    else process.env.FANART_API_KEY = oldKey;
  });
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.match(String(url), /fanart\.tv\/v3\/movies\/123/);
    assert.match(String(url), /api_key=test-key/);
    return new Response(
      JSON.stringify({
        moviebackground: [
          {
            url: "https://assets.example/background.jpg",
            width: "1920",
            height: "1080",
            likes: "12",
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });

  const response = await originalFetch(
    `http://127.0.0.1:${serveur.address().port}/api/tmdb/backdrop/movie/123`,
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.equal(payload.backdrop, "https://assets.example/background.jpg");
  assert.equal(payload.width, 1920);
  assert.equal(payload.height, 1080);
  assert.equal(payload.source, "fanart.tv");
});

test("le contrôle de santé répond directement avec un statut 200", async (t) => {
  const serveur = app.listen(0);
  t.after(() => serveur.close());
  await new Promise((resolve) => serveur.once("listening", resolve));
  const reponse = await fetch(`http://127.0.0.1:${serveur.address().port}/healthz`);

  assert.equal(reponse.status, 200);
  assert.deepEqual(await reponse.json(), { status: "ok" });
});

test("la mise à jour des saisons et épisodes est réservée à l'administration", async (t) => {
  const serveur = app.listen(0);
  t.after(() => serveur.close());
  await new Promise((resolve) => serveur.once("listening", resolve));
  const origine = `http://127.0.0.1:${serveur.address().port}`;
  const reponse = await fetch(`${origine}/api/admin/sync-series`, {
    method: "POST",
  });

  assert.equal(reponse.status, 401);
});

test("les routes inconnues répondent 404", async (t) => {
  const serveur = app.listen(0);
  t.after(() => serveur.close());
  await new Promise((resolve) => serveur.once("listening", resolve));
  const { port } = serveur.address();
  const reponse = await fetch(`http://127.0.0.1:${port}/page-inexistante`);
  assert.equal(reponse.status, 404);
});

test("le lecteur TV bloque les popups et gère le plein écran et le redémarrage", async (t) => {
  const serveur = app.listen(0);
  t.after(() => serveur.close());
  await new Promise((resolve) => serveur.once("listening", resolve));
  const { port } = serveur.address();
  const reponse = await fetch(`http://127.0.0.1:${port}/tv`);
  const html = await reponse.text();

  assert.equal(reponse.status, 200);
  assert.match(
    html,
    /sandbox="allow-scripts allow-same-origin allow-forms allow-presentation"/,
  );
  assert.doesNotMatch(html, /sandbox="[^"]*allow-popups/);
  assert.match(html, /function requestTvFullscreen/);
  assert.match(html, /searchParams\.set\('fs_restart',Date\.now\(\)\)/);
});

test("la lecture TV active automatiquement le lecteur Vidzy", async (t) => {
  const serveur = app.listen(0);
  t.after(() => serveur.close());
  await new Promise((resolve) => serveur.once("listening", resolve));
  const { port } = serveur.address();
  const origine = `http://127.0.0.1:${port}`;
  const creation = await fetch(`${origine}/api/tv/sessions`, {
    method: "POST",
  });
  const { code } = await creation.json();
  const lecture = await fetch(`${origine}/api/tv/sessions/${code}/play`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url: "https://vidzy.org/serie/1396/1/1/vf" }),
  });
  const session = await fetch(`${origine}/api/tv/sessions/${code}`).then(
    (response) => response.json(),
  );

  assert.equal(lecture.status, 200);
  assert.match(session.media.url, /[?&]autoplay=1(?:&|$)/);
  assert.match(session.media.url, /[?&]autonext=1(?:&|$)/);
  assert.match(session.media.url, /[?&]color=2b7fff(?:&|$)/);
});

test("le catalogue public est accessible depuis l'application Samsung TV", async (t) => {
  const serveur = app.listen(0);
  t.after(() => serveur.close());
  await new Promise((resolve) => serveur.once("listening", resolve));
  const { port } = serveur.address();
  const reponse = await fetch(`http://127.0.0.1:${port}/api/catalog`, {
    headers: { origin: "tizen://FSERIES001.FirstSeriesTV" },
  });

  assert.equal(reponse.status, 200);
  assert.equal(reponse.headers.get("access-control-allow-origin"), "*");
  assert.equal(
    reponse.headers.get("cross-origin-resource-policy"),
    "cross-origin",
  );
});

test("la connexion TV crée une session, un code et un QR code", async (t) => {
  const serveur = app.listen(0);
  t.after(() => serveur.close());
  await new Promise((resolve) => serveur.once("listening", resolve));
  const origine = `http://127.0.0.1:${serveur.address().port}`;
  const creation = await fetch(`${origine}/api/tv-auth/sessions`, {
    method: "POST",
  });
  const session = await creation.json();
  const attente = await fetch(`${origine}/api/tv-auth/sessions/${session.id}`);
  const qr = await fetch(`${origine}/api/tv-auth/sessions/${session.id}/qr`);

  assert.equal(creation.status, 201);
  assert.match(session.id, /^[a-f0-9]{48}$/);
  assert.match(session.code, /^\d{6}$/);
  assert.deepEqual(await attente.json(), { status: "pending" });
  assert.equal(qr.status, 200);
  assert.match(qr.headers.get("content-type") || "", /^image\/png/);
});

test("la page mobile de connexion TV reprend le code affiché", async (t) => {
  const serveur = app.listen(0);
  t.after(() => serveur.close());
  await new Promise((resolve) => serveur.once("listening", resolve));
  const reponse = await fetch(
    `http://127.0.0.1:${serveur.address().port}/tv-login?code=123456`,
  );
  const html = await reponse.text();

  assert.equal(reponse.status, 200);
  assert.match(html, /123456/);
  assert.match(html, /Se connecter et autoriser/);
});

test("l'API d'erreur HLS n'enregistre pas les erreurs non fatales", async (t) => {
  const serveur = app.listen(0);
  t.after(() => serveur.close());
  await new Promise((resolve) => serveur.once("listening", resolve));
  const { port } = serveur.address();
  const originalWarn = console.warn;
  const calls = [];
  console.warn = (...args) => calls.push(args.join(" "));
  t.after(() => { console.warn = originalWarn; });

  const reponse = await fetch(`http://127.0.0.1:${port}/api/hls-client-error`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      type: "networkError",
      details: "manifestLoadError",
      fatal: false,
      status: 404,
      url: "https://cdn.example/master.m3u8",
    }),
  });

  assert.equal(reponse.status, 204);
  assert.deepEqual(calls, []);
});

test("le proxy du lecteur TV refuse les sources autres que Vidzy", async (t) => {
  const serveur = app.listen(0);
  t.after(() => serveur.close());
  await new Promise((resolve) => serveur.once("listening", resolve));
  const reponse = await fetch(
    `http://127.0.0.1:${serveur.address().port}/api/tv-player?url=${encodeURIComponent("https://example.com/video")}`,
  );

  assert.equal(reponse.status, 400);
});

test("l'API d'URL du lecteur TV refuse les sources autres que Vidzy", async (t) => {
  const serveur = app.listen(0);
  t.after(() => serveur.close());
  await new Promise((resolve) => serveur.once("listening", resolve));
  const reponse = await fetch(
    `http://127.0.0.1:${serveur.address().port}/api/tv-player-url?url=${encodeURIComponent("https://example.com/video")}`,
  );

  assert.equal(reponse.status, 400);
  assert.equal(reponse.headers.get("access-control-allow-origin"), "*");
});
