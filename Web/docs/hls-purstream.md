# Recherche HLS directe

`/api/hls-sources` utilise désormais `services/purstream.js`, sans appel à Movix.
Les applications web et TV conservent la même route et le relais HLS signé existant.
Les flux déjà présents dans le catalogue local restent prioritaires.

Le connecteur recherche les titres français et originaux fournis par TMDB,
vérifie le type film/série et les affiches, puis demande les sources PurStream
pour le film ou le couple saison/épisode exact. Seules les URL HTTP(S) m3u8
sont retenues. La récupération d'une source ne garantit pas sa lecture ultérieure.

Configuration :

- `TMDB_API_TOKEN` ou `TMDB_READ_ACCESS_TOKEN` : jeton TMDB ; `TMDB_API_KEY` accepte aussi une clé v3.
- `PURSTREAM_API_URL` (facultatif) : base complète de l'API, incluant `/api/v1`.
  Par défaut, découverte via `purstream.wiki/api/status`, avec repli sur
  `https://api.purstream.id/api/v1`.
- Le relais conserve sa configuration `HLS_PROXY_SECRET` existante.

## Pool de proxies Webshare

Définir `WEBSHARE_API_KEY` côté serveur active automatiquement le pool. FirstSeries
demande les proxies directs à l'API Webshare, conserve le pool dix minutes, puis
fait tourner les IP à chaque requête sortante du relais HLS. Un proxy qui échoue
est écarté pendant deux minutes. Les variables facultatives sont :

- `WEBSHARE_PROXY_POOL_SIZE` : 1 à 100, 100 par défaut.
- `WEBSHARE_PROXY_REFRESH_MS` : 60 000 à 3 600 000 ms, 10 minutes par défaut.
- `WEBSHARE_PROXY_FAILURE_COOLDOWN_MS` : 10 000 à 1 800 000 ms, 2 minutes par défaut.

Si Webshare est indisponible, les variables historiques `OUTBOUND_PROXY_URLS`,
`MOVIX_PROXY_URLS` ou `HTTP_PROXY_ROTATION` restent le repli. La clé API ne doit
jamais être placée dans le navigateur, les fichiers statiques ou le dépôt.

Chaque appel distant expire après 10 secondes (5 pour le statut). Les mappings
positifs sont conservés une heure, avec au plus 1 000 entrées ; les recherches
simultanées identiques sont mutualisées. La route conserve son cache de flux de
15 minutes. Les erreurs fournisseur ne sont pas mises en cache et produisent
HTTP 502 ; une recherche valide sans correspondance renvoie une liste vide.

Les anciennes routes d'import Movix restent distinctes ; elles ne sont plus
utilisées par cette recherche HLS. Les autres connecteurs ne sont pas intégrés.

Protocole étudié dans le dossier MovixOpenSource fourni par l'utilisateur,
`API/Mainapi/routes/purstream.js`. Ce module FirstSeries est une implémentation
distincte et ne reprend pas les services de cache, d'authentification ou de proxy Movix.

Validation : `npm test` et `npm run check`. Déployer le serveur pour activer
ce connecteur sur le site public ; aucun changement de configuration TV requis.
