# Fonctionnalités personnelles du site

Les ajouts concernent le site Web. Les applications TV, Android et Windows ne sont pas modifiées.

- **Ma liste** : boutons sur les fiches, dans le lecteur et dans les nouvelles sélections ; liste sur l’accueil, accessible depuis l’en-tête.
- **Nouveaux épisodes** : suivre une série sur sa fiche. Les épisodes présents au moment de l’abonnement deviennent la référence ; les ajouts ultérieurs déclenchent un compteur dans la cloche. La consultation du site actualise les alertes toutes les minutes. « Marquer comme lu » acquitte les ajouts. Il ne s’agit pas de notifications push ou de courriels.
- **Ce soir** : humeur et temps disponible donnent jusqu’à trois titres distincts. Pour une série, le temps porte sur un épisode. Si moins de trois titres correspondent, seuls les résultats correspondants sont affichés.
- **Épisodes vus** : commandes individuelles et par saison, réversibles ; lien vers le premier épisode non vu. La fin d’un épisode dans le lecteur HLS l’enregistre automatiquement avant la navigation suivante. Les lecteurs intégrés externes nécessitent le bouton manuel.
- **Collections** : films strictement inférieurs à 90 minutes, genres à suspense, séries dont les épisodes disponibles représentent au plus huit heures. Les durées inconnues sont exclues ; les durées TMDB sont récupérées par lots puis mises en cache dans la session.
- **Signalements** : formulaire dans le lecteur pour les utilisateurs connectés, avec catégorie et précisions facultatives. Administration sur `/reports.html` avec la connexion administrateur existante, consultation et résolution/réouverture.

## Stockage et exploitation

Le module `services/community.js` initialise automatiquement `profile_library` et `playback_reports` à la première requête authentifiée. La connexion PostgreSQL doit disposer des droits de création des tables, comme pour le schéma existant. Aucune nouvelle variable d’environnement n’est nécessaire.

Les listes et épisodes vus appartiennent à un profil vérifié côté serveur ; la suppression du profil supprime sa bibliothèque par cascade. Les signalements sont conservés, avec suppression du lien utilisateur lors de la suppression du compte. Un compte est limité à un signalement par minute. L’administration affiche jusqu’à 200 signalements, non résolus en premier.

## Vérifications

`npm run check` et `npm test`. Les tests des nouvelles routes utilisent une base simulée et vérifient authentification, isolation des profils, validation et alertes. Le test navigateur utilise un serveur de données de test et couvre listes, changement de profil, suggestions, épisodes vus, affichage mobile et envoi d’un signalement. Aucune écriture dans une base de production n’est nécessaire pour ces vérifications.
