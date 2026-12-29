# Lecteurs supplémentaires — vérification du 26 septembre 2026

Les fournisseurs s’ajoutent séparément. HLS/PurStream et Vidzy sont conservés.
Le lecteur Web propose maintenant Frembed, CineSrc et MoStream en supplément.
Aucun déploiement public ni changement des lecteurs TV natifs n’est effectué.

| Fournisseur | Résultat | Décision |
| --- | --- | --- |
| [Frembed](https://frembed.surf/api-docs) | API gratuite ; VF/TrueFrench vérifiée sur film et épisode, lecteur affichant VF HD. HD ne prouve pas 1080p. | Ajout, contrôle VF avant ouverture. |
| [CineSrc](https://cinesrc.st/docs) | Gratuit ; paramètre `quality=1080` documenté ; pas de garantie VF. | Conservé comme source séparée. |
| [MoStream](https://mostream.us/) | Gratuit/FHD et audio français annoncés ; URL du générateur `embed.php` répondant 200 sur film et épisode exact. Lecture, audio et résolution réels non confirmés. | Ajout avec son nom, sans badge VF/1080p confirmé. |
| [ScreenScape](https://flix.screenscape.me/embed) | Préférence audio `lan=french` documentée ; page quittée vers about:blank pendant les essais. | Pas ajouté sans lecture vérifiable. |
| [VidRock](https://vidrock.to/) | Paramètre `lang` limité aux sous-titres selon sa documentation. | Pas présenté comme nouveau lecteur VF. |
| [VidFast](https://vidfast.vc/) | Paramètre `sub=fr` pour sous-titres, pas de VF démontrée. | Pas ajouté comme VF. |
| [VidSrc](https://vidsrc.mov/) | 1080p annoncé, contenu principalement anglais. | Pas ajouté comme VF. |
| [Stellar](https://stellar.rip/en/api) | `/fr/` traduit uniquement le lecteur et les métadonnées, sans imposer l’audio. | Pas ajouté comme VF. |
| [NHD](https://nhdapi.com/docs) | Embed gratuit et audio multilingue annoncés, VF non confirmée ; page des pistes protégée par vérification. | Pas ajouté comme VF. |
| [ezvidapi](https://ezvidapi.com/) | API `/list` en HTTP 502 au moment du contrôle. | Non ajouté. |
| [Videasy](https://www.videasy.to/) | Fermeture de Videasy et Vidking annoncée pour le 15 septembre 2026. | Non ajouté. |
| [Nxsha](https://web.nxsha.space/embed) | Préférence audio `lang=fr` documentée, mais requêtes de vérification expirées. | Non ajouté sans accès vérifiable. |

MoStream utilise `https://mostream.us/embed.php?tmdb={id}` pour les films et
`&s={saison}&e={episode}` pour les séries. Sa documentation texte omet `.php`,
mais le générateur de sa page l’inclut. La route sans extension renvoie 404.

Les tests navigateur locaux simulent les lecteurs tiers : ils valident les
identifiants, la navigation, la conservation de tous les boutons et les choix
persistants. Un HTTP 200 ou une déclaration commerciale ne constitue pas une
preuve de lecture VF 1080p. Aucun fournisseur ajouté ne garantit ce format pour
la totalité du catalogue.
