# Catalogue local

Le serveur utilise PostgreSQL lorsque `DATABASE_URL` est configurée, sinon `data.json`.
`CATALOG_STORAGE=local` force le fichier local ; `CATALOG_STORAGE=postgres` force le
comportement historique. Les API existantes
`/api/catalog` et `/api/series/:identifier` restent compatibles avec le Web et les applications.
Une erreur de lecture locale est signalée, sans substitution silencieuse par un catalogue vide.
Les écritures locales utilisent un fichier temporaire puis un remplacement atomique.

## Sélection et reconstruction

```sh
node scripts/build-local-catalog.js
```

Le script ajoute **2 200 nouveaux titres** au fichier existant : 1 400 films et
800 séries. Il conserve intégralement les anciennes fiches et les commentaires.
Chaque exécution ajoute une nouvelle sélection absente du catalogue ; ce n'est pas
une commande de simple actualisation des fiches existantes.

La sélection exploite les tendances hebdomadaires TMDB, les titres les mieux notés,
les productions françaises populaires et la popularité globale. Les œuvres sans
affiche, synopsis ou date, les contenus adultes signalés par TMDB et les œuvres
dont la première sortie est future sont exclus. Les métadonnées sont demandées en
français, avec les saisons et épisodes des séries. La popularité est un signal de
sélection mesuré à l'import, pas une prédiction garantie de l'audience française.

Le token TMDB est lu depuis l'environnement, jamais enregistré dans le catalogue.
Le cache de réponses dure 24 heures et permet de reprendre un import interrompu.
Il est exclu de Git et des images Docker, dans `.catalog-cache/`, avec une sauvegarde
du catalogue précédent. Le remplacement final n'a lieu qu'après import complet et
contrôle de l'absence de doublons TMDB/type parmi les ajouts. Un changement du fichier
source pendant l'import interrompt la publication pour éviter de l'écraser.

`docs/local-catalog-report.json` contient les chiffres, la date et la liste des ajouts.
Les images restent hébergées chez TMDB. Les adresses de lecture suivent le format
déjà utilisé par l'application ; leur disponibilité n'a pas été vérifiée
(`playbackVerified: false`). Le catalogue contient des métadonnées, pas les fichiers vidéo.

## Mise à jour des épisodes et saisons

Quand `TMDB_API_TOKEN` est configuré, le serveur vérifie les séries déjà présentes
au démarrage puis toutes les 24 heures. Les nouveaux épisodes et saisons sont ajoutés
à partir des métadonnées TMDB ; les épisodes et modifications existants ne sont pas
remplacés. Les erreurs pour une série sont journalisées et n'empêchent pas les autres
séries d'être vérifiées. Cette actualisation ne peut pas garantir la disponibilité
d'une source vidéo.

La même synchronisation peut être lancée manuellement depuis l'administration, dans
la section « Saisons et épisodes ». Elle nécessite une session administrateur et
affiche l'avancement ainsi que le nombre d'ajouts et d'erreurs.

## Migration vers PostgreSQL / Supabase

Configurer `SUPABASE_DATABASE_URL` dans `Web/.env` avec l’URI PostgreSQL de
connexion de la base Supabase (ne pas la publier). `DATABASE_URL` reste accepté
comme solution de repli. La base doit être joignable depuis la machine qui lance
la migration ; le script crée `app_data` si la table n’existe pas.

Commencer par une simulation, qui affiche les nombres sans conserver de changement :

```sh
cd Web
node scripts/publish-catalog-postgres.js
```

Après vérification, exécuter la migration :

```sh
node scripts/publish-catalog-postgres.js --apply
```

Le script sauvegarde le catalogue distant dans `.catalog-cache/`, ajoute les titres
absents et vérifie l'intégralité du résultat dans une transaction avant validation.
Une base vierge est prise en charge ; les fiches déjà en ligne et les commentaires
distants sont conservés. Ne pas interrompre le processus pendant la transaction.

Les nouvelles séries sont enregistrées intégralement dans des lignes `app_data` séparées, sous les clés `catalog_detail:<id>`. Le catalogue principal garde les fiches légères et les références. Le serveur charge ces détails grâce à `services/postgres-catalog.js`. Il faut déployer cette version du serveur pour accéder aux épisodes des nouvelles séries. Les fiches et épisodes préexistants restent intacts.

Pour que le serveur utilise ensuite cette base, définir également `DATABASE_URL`
avec la même URI PostgreSQL dans son environnement de déploiement.

Pour conserver les modifications administrateur entre les déploiements, copier le
catalogue initial sur un volume persistant et définir `CATALOG_DATA_PATH` vers ce
fichier. Sans volume persistant, le redéploiement restaure la copie livrée dans l'image.
Le stockage fichier convient à une seule instance serveur écrivant le catalogue.

Sources : [Tendances et popularité TMDB](https://developer.themoviedb.org/docs/popularity-and-trending),
[Discover Movie](https://developer.themoviedb.org/reference/discover-movie),
[Discover TV](https://developer.themoviedb.org/reference/discover-tv).
