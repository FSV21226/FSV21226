# Lecteur Frembed VF

Le bouton « Frembed · VF » est disponible dans le lecteur Web pour les films et
épisodes identifiés par TMDB. Le choix est mémorisé. Les applications utilisant
cette page Web en bénéficient ; les lecteurs TV natifs ne sont pas modifiés.

Avant de charger l’iframe, `/api/frembed-source` vérifie le titre et le couple
saison/épisode exact via l’API publique https://frembed.blog/api-docs. Seules les
versions VF, VFF, TrueFrench, French et VFQ sont acceptées. VOSTFR et VO sont
exclues. Les erreurs fournisseur ne sont pas mises en cache ; les réponses
valides sont conservées cinq minutes, au maximum 1 000 entrées.

Le lecteur utilise `/films?id={tmdb}&version=VF` ou
`/series?id={tmdb}&sa={saison}&epi={episode}&version=VF` sur `frembed.blog`.
Ces lecteurs sont ceux chargés par les embeds publics, avec sélection VF.
Aucune clé API n’est nécessaire. Le domaine exact est autorisé dans l’iframe
sécurisée ; aucune extraction de flux n’est réalisée.

La qualité publique observée est « HD », ce qui ne prouve pas une résolution
1080p. Aucun badge 1080p n’est donc affiché. La demande de 1080p reste à vérifier
sur les vidéos du fournisseur. Les tests locaux utilisent des réponses simulées
et ne constituent pas une validation de la lecture distante.
