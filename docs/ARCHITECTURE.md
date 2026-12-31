# Architecture commune des applications

```text
<application>/
  prisma/            schema.prisma (et seed s’il existe)
  public/            logos et icônes
  docs/              captures et notes
  src/
    app/             routes, pages, API, layout
    components/
      layout/        navigation, barre latérale, coque
      ui/            éléments génériques (icônes, logo, fenêtres)
      <domaine>/     composants métier
    hooks/           useX.ts
    lib/             code partagé ; db.ts = client Prisma
      actions/       actions serveur
      server/        code réservé au serveur
    types/           types partagés
    styles/          globals.css et autres styles
  README.md  .env.example  .gitignore  next.config.mjs  tsconfig.json  package.json
```

Un dossier n’existe que si l’application en a besoin.

| Élément | Nommage |
| --- | --- |
| Composants | `PascalCase.tsx` |
| Hooks | `useCamelCase.ts` |
| Autres fichiers et dossiers | `kebab-case` |
| Imports | alias `@/…` (= `src/`), relatif dans le même dossier |

Les noms de routes (adresses) ne changent pas. Les dossiers techniques propres à une application (`scripts/`, `models/`, `training/`, `data/`) restent à la racine.
