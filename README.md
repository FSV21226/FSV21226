# Ouvrir FirstSeries dans VS Code

1. Extraire complètement le ZIP dans un dossier de ton choix.
2. Dans VS Code : **Fichier → Ouvrir l’espace de travail à partir du fichier…**, puis sélectionner `FirstSeries.code-workspace`.
3. Le dossier FirstSeries apparaît dans l’explorateur : toutes les plateformes sont modifiables dans la même fenêtre.

On peut aussi utiliser **Fichier → Ouvrir le dossier…** sur FirstSeries pour modifier les fichiers. Ouvrir le fichier `.code-workspace` permet en plus d'utiliser les tâches et le débogage fournis.

## Raccourcis de développement

Dans **Terminal → Exécuter la tâche…**, choisir la plateforme : installation/démarrage/vérification/tests Web, compilation Android mobile ou TV, démarrage/compilation/tests Windows, compilation Samsung TV. Les tâches utilisent automatiquement le bon sous-dossier. Elles ciblent Windows, comme le PC d'origine.

Dans **Exécuter et déboguer**, choisir **Web : déboguer le serveur**, puis F5. Installer les dépendances Web et restaurer la configuration privée avant d'utiliser les fonctions qui en dépendent.

VS Code ouvre et modifie les sources immédiatement. Pour exécuter ou compiler, les outils Node.js, Java/SDK Android, .NET et Tizen doivent être installés comme décrit ci-dessous. VS Code ne remplace pas les outils de signature ou les SDK. Les extensions de langage peuvent être ajoutées selon les suggestions de VS Code ; aucune extension n'est imposée par cet espace de travail.

Le `.gitignore` racine protège les configurations privées usuelles et ignore les dépendances et builds. Aucun dépôt Git n'est initialisé automatiquement.

---

# FirstSeries — migration vers un nouveau PC

Archive préparée le 7 octobre 2026 depuis `Documents/First Series`. Les originaux n'ont pas été modifiés. L'ancienne sauvegarde voisine n'a pas été mélangée au projet actuel.

## Arborescence

- `Web/` : site, serveur Express, catalogue `data.json`, assets, services, tests, scripts, documentation et configurations Docker/Fly/Render/GitLab.
- `WebV2/` : interface React indépendante, compilée dans `WebV2/dist` puis servie par le serveur Express.
- `android/` : projet Gradle commun ; `app/` pour Android mobile et `tv/` pour Android TV / Google TV. Les deux modules partagent le wrapper et la configuration, conservés ensemble.
- `samsung-tv/` : application Samsung Tizen, avec son projet Tizen Studio `FirstSeries/`.
- `samsung-tv-package/` : variante de préparation Samsung ; même plateforme. Conservée car les tests la vérifient et certains fichiers diffèrent. Les copies identiques nécessaires à ces projets restent présentes : ce ne sont pas des sauvegardes obsolètes établies.
- `MIGRATION.json` : inventaire des fichiers livrés, empreintes SHA-256 et bilan du nettoyage.

## Avant de quitter l'ancien PC : restaurer les configurations privées

Les fichiers `.env`, `.env.local` et `.env.local.valid` ne sont PAS inclus. Ils restent intacts dans le dossier d'origine. `Web/.env.example` donne uniquement les noms des variables, sans leurs valeurs. Copier ce modèle en `Web/.env` et compléter, ou transférer les fichiers privés originaux vers `Web/` via un coffre chiffré ou une archive chiffrée avec mot de passe transmis séparément. Ne jamais les envoyer dans un ZIP public ni les commiter. Ne pas effacer l'ancien PC avant d'avoir vérifié ce transfert.

Préserver les valeurs des secrets JWT pour conserver les sessions existantes et l'accès à la base ; récupérer aussi les jetons des services et les variables de déploiement depuis leurs gestionnaires de secrets. Les comptes nécessitent notamment DATABASE_URL, USER_JWT_SECRET et ADMIN_JWT_SECRET. Les clés publiques Firebase présentes dans l'interface sont conservées.

Les profils/certificats Samsung Tizen et les éventuelles clés de signature Android sont généralement stockés hors de ce dépôt : exporter le certificat auteur, les clés et leurs mots de passe depuis l'ancien PC dans ce même coffre sécurisé. Ils sont nécessaires pour mettre à jour les applications déjà distribuées. Le ZIP ne fournit pas ces certificats.

Cette archive contient les données locales du projet, pas une sauvegarde de la base PostgreSQL distante, des comptes, des volumes serveur ou des préférences des applications installées. Avant d'abandonner l'ancien environnement, sauvegarder ces données via les outils du fournisseur si nécessaire. Ne pas exécuter les scripts de publication du catalogue simplement pour démarrer le développement.

## Web

Installer Node.js 22 (version du Dockerfile), puis depuis `FirstSeries/Web` :

```powershell
npm ci
# Restaurer .env avant les fonctions qui utilisent des services privés.
npm run check
npm test
npm start
```

Pour démarrer WebV2 localement, le serveur Express doit servir le build de
`WebV2/dist` :

```powershell
cd WebV2
npm ci
npm run build

cd ../Web
npm ci
npm start
```

Ouvrir http://localhost:3000. Un seul serveur est lancé : Express sert les API
et l'interface WebV2.

## Déployer sur Railway

Le dépôt contient un `Dockerfile` à la racine, conçu pour construire WebV2 puis
servir le résultat avec le serveur Express.

1. Créer un nouveau projet Railway depuis ce dépôt.
2. Dans **Settings → Source**, conserver la racine du dépôt (`/`) comme répertoire
   de build.
3. Railway doit utiliser le `Dockerfile` racine. Le fichier `railway.toml`
   sélectionne ce Dockerfile automatiquement.
4. Ajouter les variables d'environnement nécessaires (`DATABASE_URL`,
   `USER_JWT_SECRET`, `ADMIN_JWT_SECRET`, `TMDB_API_TOKEN`,
   `FANART_API_KEY`, etc.).
5. Déployer. Railway fournit automatiquement la variable `PORT`.
6. Vérifier `/healthz` et ouvrir l'URL publique.

Le serveur utilise `PORT` si Railway le fournit. Il n'est pas nécessaire de
lancer Vite ou un second serveur sur Railway.

Ouvrir http://localhost:3000 (ou le PORT configuré). Pour un catalogue local, renseigner CATALOG_STORAGE=local. Sans DATABASE_URL, le serveur utilise data.json ; les comptes et services externes demandent leur configuration. `npm stop` arrête le serveur du projet.

Pour déployer, utiliser Web comme répertoire de travail/contexte Docker. Si le dépôt GitLab a FirstSeries pour racine, déplacer sa configuration CI Web/.gitlab-ci.yml à la racine et adapter le travail au dossier Web, ou configurer explicitement ce fichier CI et ce répertoire. Restaurer les secrets dans le fournisseur, jamais dans le code. Voir Web/README.md et Web/docs/.

## Android mobile et Android TV

Installer Android Studio, SDK Android 36 et le JDK 25 demandé par le wrapper. Ouvrir `FirstSeries/android`, synchroniser Gradle et laisser Android Studio créer local.properties avec le chemin du SDK du nouveau PC. Le wrapper Gradle 9.4.1 et son JAR sont inclus.

Depuis `FirstSeries/android` :

```powershell
.\gradlew.bat :app:assembleDebug
.\gradlew.bat :tv:assembleDebug
```

Les APK sont recréés dans les dossiers build/outputs de chaque module. Voir android/README.md et android/tv/README.md pour les contrôles et l'installation. Configurer les URL API dans les fichiers build.gradle.kts si nécessaire. Le module TV constitue bien une application distincte du mobile.

## iPhone

Le projet SwiftUI natif se trouve dans `ios/FirstSeriesIOS/FirstSeriesIOS.xcodeproj`.

- Ouvrir le projet avec Xcode sur macOS.
- Sélectionner la destination iPhone ou un simulateur iOS.
- Compiler et lancer le schéma `FirstSeries`.

L’application utilise l’API `https://firstseries.org`, présente l’accueil, la recherche, les fiches détaillées et le lecteur vidéo AVPlayer.

## Samsung TV

Installer Tizen Studio, Samsung TV Extensions et Samsung Certificate Extension. Restaurer le profil de signature, importer `samsung-tv/` ou son projet `FirstSeries/` dans Tizen Studio et vérifier config.xml (identifiant et DUID du téléviseur).

Depuis la racine `FirstSeries` :

```powershell
tizen build-web -- samsung-tv
tizen package -t wgt -s NOM_DU_PROFIL -- samsung-tv/.buildResult
```

Les WGT et signatures intermédiaires sont recréés. Voir samsung-tv/README.md. Les variantes Tizen sont conservées intégralement car leur équivalence n'est pas établie.

## Windows

Installer le SDK .NET 10, les outils WPF et WebView2. Depuis la racine `FirstSeries` :

```powershell
dotnet run --project windows/FirstSeries.Windows
dotnet run --project windows/tests
dotnet build windows/FirstSeries.Windows -c Release
./windows/scripts/package.ps1 -Version 1.0.2
```

Choisir une version supérieure à la dernière version effectivement publiée. Le script recrée les outils Velopack et artifacts/. Les chemins de l'icône ont été adaptés à Web/favicon.ico. Voir windows/README.md pour la publication et les mises à jour.

## Nettoyage et vérification

Retirés de l'archive : node_modules, caches catalogue/Gradle/Kotlin, sorties build/bin/obj, installateurs Windows et outils téléchargeables, APK/WGT, signatures de build, captures de debug Android, exports de contrôle Android TV, logs, fichiers temporaires, métadonnées IDE inutiles, .git et configuration propre à l'ancien PC. Les assets de l'interface, le catalogue, les sources, les fichiers de verrouillage, le wrapper Gradle et les scripts de reconstruction sont conservés. Les documents et exports créatifs dont l'inutilité n'est pas certaine sont conservés.

Le site a été déplacé dans Web ; les références interplateformes des tests Samsung, du script de bannière Android et des icônes Windows ont été adaptées. Certains README historiques décrivent encore l'ancienne racine ; suivre en priorité ce document.

L'historique Git local n'est pas livré car il peut contenir d'anciens secrets. Pour retrouver l'historique, cloner le dépôt distant sur le nouveau PC puis y reporter ces fichiers en respectant la nouvelle arborescence. Les sources actuelles, y compris les changements locaux, sont incluses.

Validation : contrôle d'intégrité CRC de tous les membres du ZIP, extraction complète et comparaison des empreintes SHA-256. Contrôles de syntaxe Web et tests ciblés Samsung réalisés ; les compilations Android, Tizen et Windows et les services privés ne sont pas validés sur le nouveau PC.
