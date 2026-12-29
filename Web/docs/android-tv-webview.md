# Site et télécommande Android TV

Ouvrir `/app.html?tv=1` dans la WebView pour activer immédiatement le focus TV.
Le mode reste actif pendant la session et s'active également à la première flèche.

- Flèches : parcourir les liens, cartes, boutons et commandes du lecteur HLS.
- OK / Entrée : activer le contrôle sélectionné.
- Dans un champ : gauche/droite déplacent le curseur, haut/bas quittent le champ.
- Dans une liste déroulante : haut/bas changent la valeur, gauche/droite quittent la liste.
- Retour / Échap : fermer une fenêtre ou les réglages, sortir du plein écran, puis revenir à la page précédente.
- Les touches multimédias Lecture, Pause et Lecture/Pause pilotent la vidéo HLS.

Le bouton HLS ou Vidzy mémorise le lecteur préféré dans `fs_player_preference`
(stockage local du navigateur). Une source indisponible est désactivée. Si HLS
échoue, le repli existant vers Vidzy reste disponible sans changer la préférence.

## Intégration de l'application

Le conteneur Android doit transmettre les touches directionnelles et OK à la
WebView. Pour la touche Retour native, appeler `window.FirstSeriesTV.back()` dans
la page principale : `true` indique qu'une fenêtre, le plein écran ou le focus
dans l'iframe a été traité ; `false` laisse au conteneur le retour dans son
historique ou la sortie de l'application. Cette fonction ne navigue pas elle-même.
Le conteneur doit également prendre en charge le plein écran vidéo de la WebView.

Vidzy est une iframe d'un autre domaine : le site ne peut ni modifier ses
commandes ni intercepter les touches lorsqu'elle détient le focus. Le retour
natif via la fonction ci-dessus permet de reprendre le focus sur le site.
La navigation interne de Vidzy et le plein écran doivent être validés sur le
matériel Android TV cible ; les tests navigateur ne les garantissent pas.

## Vérification

`node --test test/tv-navigation.test.js test/community-browser.test.js test/player-controls.test.js test/player-progress.test.js test/player-intro.test.js`

Ces tests couvrent les directions et OK, les champs, les fenêtres, la récupération
du focus, l'affichage simultané des lecteurs, une réponse HLS tardive après un
choix Vidzy et les régressions des commandes, de l'intro et de la progression.
