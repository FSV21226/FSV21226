# FirstSeries

Site et applications FirstSeries : catalogue de films et séries, recherche,
comptes, profils et lecture vidéo. Le serveur utilise Node.js, Express et PostgreSQL.

## Lancer le site

Utiliser Node.js 22, comme dans le Dockerfile du projet.

```sh
npm ci
npm start
```

Pour arrêter le serveur depuis un autre terminal, dans ce même dossier :

```sh
npm stop
```

Cette commande cible uniquement FirstSeries démarré depuis ce projet (avec
`npm start`, `npm run dev` ou `node server.js`). Un serveur déjà lancé avant
l’ajout de cette commande doit être redémarré une fois pour la prendre en charge.
Après un arrêt forcé, le serveur nettoie automatiquement son socket de contrôle périmé au démarrage.

Le serveur écoute sur le port 3000 par défaut. La variable `PORT` permet de le modifier.
Il sert directement le build WebV2 depuis `../WebV2/dist`, sans démarrer Vite ni
l’interface WebV1. Après une modification de WebV2, exécuter `npm run build`
dans `../WebV2` avant de redémarrer le serveur.
La configuration locale est chargée depuis `.env`.
Les comptes nécessitent une URL PostgreSQL (`DATABASE_URL` ou
`SUPABASE_DATABASE_URL`), `USER_JWT_SECRET` et `ADMIN_JWT_SECRET`.
Les intégrations de catalogue utilisent notamment `TMDB_API_TOKEN` et `OMDB_API_KEY`.
Pour les fonds HD 16/9 provenant de Fanart.tv, ajouter `FANART_API_KEY`.
Les fichiers `.env` contiennent une configuration privée et ne doivent pas être publiés.

## Organisation

- `server.js` : serveur HTTP et routes API.
- `services/` : intégrations de lecture et gestion des proxys.
- `../WebV2/` : interface WebV2 indépendante, compilée dans `../WebV2/dist`.
- `data.json` : données du catalogue.
- Le catalogue utilise le fichier local par défaut ; voir [la procédure et les imports](docs/local-catalog.md).
- `test/` et `scripts/check.js` : tests et validation JavaScript.
- `../android/` : application Kotlin / Jetpack Compose.
- `../samsung-tv/` : application Tizen et projet Tizen Studio `FirstSeries/`.
- `../samsung-tv-package/` : copie de préparation du package TV, également vérifiée par les tests.
- `../windows/` : application C# / WPF.
- `docs/` : documentation technique et notes de versions TV.

Les instructions propres aux applications se trouvent dans leurs README respectifs.
Les anciens dossiers `.tv-update-*` et les sorties `.buildResult` sont des fichiers
intermédiaires et sont exclus des nouveaux ajouts Git.

## Vérifier

```sh
npm run check
npm test
```

## Déploiement

Le Dockerfile fournit Node.js et Chromium pour les fonctionnalités utilisant Puppeteer.
Les configurations de déploiement sont dans `fly.toml`, `render.yaml` et `.gitlab-ci.yml`.
