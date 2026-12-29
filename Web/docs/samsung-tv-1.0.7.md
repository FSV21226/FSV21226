# Samsung TV — version 1.0.7

## Installation

Le paquet signé `samsung-tv/FirstSeries/FirstSeries.wgt` utilise le profil Samsung `FirstSeriesSamsungTV2`. La mise à jour conserve l'identifiant `FSERIES001.FirstSeriesTV` et la connexion existante. Il est installé sur la TV `192.168.1.10`.

Les fichiers `index.html`, `js/app.js`, `css/app.css`, `js/hls.min.js`, `js/hls.LICENSE` sont synchronisés entre `samsung-tv`, `samsung-tv/FirstSeries` et `samsung-tv-package`. La bibliothèque HLS est distribuée localement avec sa licence, chargée avant le code de l'application. Aucun téléchargement de JavaScript distant n'est nécessaire au démarrage.

## Changements

- Ancien module `experience.js` et raccourci flottant absents du paquet installé ; suppression du doublon Compte dans la navigation.
- Écran « Qui regarde ? » plein écran à chaque démarrage avec un compte connecté, accessible également depuis Profils ou Mon compte. Le choix reste en mémoire pendant toute la session ouverte : naviguer ou terminer une vidéo ne redemande pas le profil. Avatars, ajout de profil, navigation à la télécommande et confinement du focus dans l'écran des profils.
- Progression demandée et enregistrée avec l'identifiant du profil choisi sur cette TV. Une réponse tardive du profil précédent ne remplace pas la progression affichée.
- Commandes Épisodes et Suivant dans le lecteur HLS. L'ancienne lecture et ses temporisateurs sont arrêtés avant de charger l'épisode suivant.
- Présentation de l'épisode suivant dans les 30 dernières secondes ; sans repère de générique de fin, le compte à rebours de 10 secondes commence seulement à la fin effective. « Rester sur cet épisode » annule l'automatisme pour la lecture courante. La fin d'une saison peut enchaîner sur la suivante.
- Introduction : prise en charge de `intro: { start, end }`, `introStart`/`introEnd` en secondes dans l'épisode ou la source, et des chapitres nommés Intro/Opening/Générique. `creditsStart` permet d'identifier le générique de fin. Ces repères ne sont pas inventés : les sources actuelles n'en fournissent généralement pas. Sans repère, aucun bouton Passer l'intro n'est affiché et aucun saut approximatif n'est effectué.

## Vérification

`node --test test/samsung-catalog.test.js test/samsung-player.test.js`

Les tests de navigateur utilisent des médias simulés pour vérifier les limites exactes d'intro, la navigation à la télécommande, le nettoyage de l'ancien lecteur, l'annulation, la fin de série, le passage entre saisons et la séparation des profils. La capture `samsung-tv/profiles.png` montre l'écran réel de la TV.

La présence de la bibliothèque HLS locale et la recherche dans une vidéo réelle ont également été vérifiées dans l'inspecteur de la TV. Le lecteur HLS a chargé l'épisode 2, affiché le compte à rebours à sa fin, puis démarré automatiquement l'épisode 3 de Stranger Things. La conservation du profil pendant la navigation a été contrôlée sur la TV. Les tests couvrent le saut exact avec repères et l'absence de saut ou de bouton quand les repères manquent.
