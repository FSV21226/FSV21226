# FirstSeries WebV2

Interface React FirstSeries, prête pour un déploiement standalone.

```sh
npm ci
npm run build
```

Pour lancer uniquement le site WebV2 avec le serveur Express :

```sh
cd ../Web
npm start
```

Le mode Vite `npm run dev` reste disponible pour le développement autonome,
mais il n’est pas nécessaire pour démarrer le site.

## Déploiement Railway

Railway utilise `npm run build` puis `npm start`.
`npm start` lance `vite preview` sur le port injecté par Railway.

Dans les variables Railway, définis `VITE_API_BASE_URL` avec l’URL publique
du serveur FirstSeries qui expose `/api`.

Exemple :

```env
VITE_API_BASE_URL=https://api-firstseries.example.com
```

Le frontend est standalone, mais le catalogue, l’authentification, la recherche,
les classements TMDB et le lecteur HLS restent servis par le serveur backend.

## Base Vite

Cette base fournit React avec TypeScript, Vite, Tailwind CSS et Oxlint.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `tsrs` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.
