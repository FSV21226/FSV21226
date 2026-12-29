# Samsung TV — version 1.0.8

Correctif de l'activation automatique des sous-titres HLS, installé sur la TV 192.168.1.10.

HLS applique sa piste DEFAULT après l'événement SUBTITLE_TRACKS_UPDATED : l'ancienne remise à -1 dans cet événement était ensuite écrasée. Le lecteur désactive désormais subtitleDisplay dès sa création, réapplique le choix après la sélection interne, et désactive aussi les pistes natives ajoutées tardivement. Les chapitres et métadonnées restent intacts.

Les sous-titres sont désactivés au démarrage de chaque vidéo. L'utilisateur peut toujours les activer avec le bouton Sous-titres ; son choix est conservé lors d'une actualisation des pistes de la même vidéo. Le changement d'épisode remet le choix sur Non.

Validation : 29 tests passent avec `node --test test/samsung-player.test.js test/samsung-catalog.test.js`, dont une reproduction de l'ordre des événements HLS, les pistes tardives, l'activation/désactivation manuelle et le changement d'épisode.

Contrôle sur une vidéo réelle de la TV : pistes English, Français et Français (Forced) toutes désactivées au démarrage ; activation manuelle affichant uniquement la piste choisie ; retour sur Non avec zéro piste affichée. Le paquet signé FirstSeries.wgt et samsung-tv.zip ont été actualisés.
