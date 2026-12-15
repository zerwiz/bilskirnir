# Third-party notices

Bot HQ is MIT-licensed (see `LICENSE`). It bundles or depends on the third-party work listed below. npm dependencies not listed here are covered by their own licenses, included in their packages.

## Lucide icons

The web UI's icons come from [Lucide](https://lucide.dev), via the `lucide-react` package (pinned to 1.61.0 in `web/package.json`). The original UI glyphs have been restored; Lucide remains listed here while its dependency is retained.

```
ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```

Some Lucide icons are derived from [Feather](https://feathericons.com). Those are under the MIT License:

```
Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Restored UI artwork

The original UI artwork is restored from the project's design export: bot silhouettes and eyes (`web/artwork/` and `web/src/avatar/shapes.gen.ts`), UI icons and app tiles (`web/public/assets/`), and the favicon. Artwork originating in xAI/Cursor's Grok Bot app and third-party app logos remains the property of its respective owners; the project's MIT license does not grant rights to that artwork. Inclusion does not imply affiliation or endorsement.

App logos supplied at runtime by Composio also remain the property of their respective owners. The Google sign-in mark is a trademark of Google LLC.

## CHANGE LOG

- **2026-11-12** — vendored from Bot HQ (MIT) into `apps/bilskirnir` (plan 259); kept as upstream wrote it, and from here appended, never rewritten.

## game-icons.net — the house's fourteen characters (added 2026-11-13, plan 275)

The fourteen agent characters in `web/artwork/characters/` are from [game-icons.net](https://game-icons.net)
([github.com/game-icons/icons](https://github.com/game-icons/icons)), licensed under
[Creative Commons Attribution 3.0](https://creativecommons.org/licenses/by/3.0/). They are recoloured in the Ymir
mark's bronze on stone when drawn; the files themselves are unchanged.

| Character | Icon | Artist |
|---|---|---|
| Huginn | raven | Lorc |
| Fenrir | wolf-head | Lorc |
| Jörmungandr | ouroboros | Lorc |
| Sleipnir | horse-head | Lorc |
| Hræsvelgr | eagle-emblem | Lorc |
| Eikþyrnir | stag-head | Lorc |
| Máni | moon | Lorc |
| Ratatoskr | squirrel | Delapouite |
| Mjölnir | thor-hammer | Delapouite |
| Gungnir | spear-feather | Delapouite |
| Skíðblaðnir | drakkar | Delapouite |
| Heiðrún | goat | Skoll |
| Gullinbursti | boar | Caro Asercion |
| Sól | heraldic-sun | Caro Asercion |

| Sindri | anvil | Lorc |
| Völundr | anvil-impact | Lorc |
| Brokk | bellows | Delapouite |
| Bragi | lyre | Lorc |
| Forseti | scales | Lorc |
| Móðguðr | stone-bridge | Delapouite |
| Mímir | well | Delapouite |
| Muninn | feather | Lorc |
| Kvasir | magnifying-glass | Lorc |
| Sága | scroll-unfurled | Lorc |
| Snotra | quill-ink | Lorc |
| Skírnir | envelope | Lorc |
| Sýn | eyeball | Lorc |
| Týr | fist | Lorc |
| Víðarr | checked-shield | Lorc |
| Urðr | hourglass | Lorc |
| Vör | stethoscope | Delapouite |
| Eir | healing | Delapouite |
| Gróa | sprout | Lorc |
| Galdr | rune-stone | Lorc |
| Hnoss | gem-pendant | Lorc |
| Jörð | mountains | Lorc |
| Frigg | sewing-needle | Lorc |
| Andhrímnir | cauldron | Lorc |
| Nanna | flowers | Lorc |
## Artifact runtimes (plan 452)

The Docs panel draws artifacts in a locked frame that can reach nothing outside the hall, so the libraries an artifact
may use are served by the hall itself. All three are MIT-licensed; each package carries its own licence file.

- [React](https://react.dev) and React DOM 18.3.1 (`react`, `react-dom`): the React artifact runtime.
- [Mermaid](https://mermaid.js.org) 11 (`mermaid`): the diagram renderer.
- [esbuild](https://esbuild.github.io) 0.23.1 (`esbuild`): compiles a React artifact's JSX on the server.

The design was studied from public descriptions of Claude's artifacts and one open-source rebuild (MIT); no code was
taken from either.
