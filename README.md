# Sensing Stewardship

A planetary observatory of care — an experimental public prototype exploring the relationship between human stewardship and ecosystem health. The landing page presents a CesiumJS globe rendered through a custom photographic optics pipeline; the first case study, **Amphibious Territories**, is an illustrative exhibition prototype about the Yahuarcaca floodplain near Leticia, Amazonas, Colombia.

## Project status

This is a **research prototype**, not a finished scientific resource.

- **Amphibious Territories** (`/projects/amphibious-territories`) uses procedural geometry, illustrative seasonal timing and unidentified placeholder organisms. It is labelled as a research prototype throughout the interface and its [knowledge and sources page](/projects/amphibious-territories/sources).
- No documentary footage, field audio, external 3D models, point clouds or verified environmental datasets are bundled yet. Media slots are intentionally silent or illustrated.
- No community names, contributor portraits, quotations or verified ecological claims are published pending review, consent and confirmation.
- `La Milagrosa` is the case-study site; the legacy `/projects/la-milagrosa` URL permanently redirects to `/projects/amphibious-territories`.

## Routes

| Route | Description |
| --- | --- |
| `/` | Observatory landing page with the interactive globe, graticule and case-study marker. |
| `/projects/amphibious-territories` | Amphibious Territories exhibition prototype (intro sequence, guided seasonal phases, free exploration). |
| `/projects/amphibious-territories/sources` | Knowledge, contributors, sources and licensing notes. |
| `/projects/amphibious-territories/editor` | Local scene editor, available only when `NODE_ENV=development`; returns 404 in production. |

## Getting started

Requires Node.js 20+ (developed on Node 26) and npm.

```bash
npm install        # also copies Cesium runtime assets via postinstall
npm run dev        # http://localhost:3000
```

Other scripts:

```bash
npm run build      # production build (copies Cesium assets first)
npm run start      # serve the production build
npm run lint       # ESLint
npx tsc --noEmit   # type check
node scripts/build-ocean-mask.mjs   # regenerate public/observatory/ocean-mask.png
```

`scripts/copy-cesium.mjs` copies Cesium's static runtime from `node_modules/cesium/Build/Cesium` into `public/cesium/` on install, dev and build. That folder is gitignored and generated automatically. `scripts/build-ocean-mask.mjs` requires the transitive `sharp` dependency that ships with Next.js.

### Environment variables

Both are optional and only position the case-study marker; defaults are an approximate point near Leticia in the Yahuarcaca floodplain.

| Variable | Default | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_PROJECT_LAT` | `-4.214` | Approximate case-study latitude. |
| `NEXT_PUBLIC_PROJECT_LON` | `-69.942` | Approximate case-study longitude. |

No secrets, API keys or server-side credentials are required. Do not commit `.env*` files.

## Rendering pipeline

The landing globe is built on CesiumJS with a custom post-processing chain and an independent 2D cartographic overlay:

- `src/config/visuals.ts` — central rendering, palette, typography and grid parameters.
- `src/lib/globeOptics/opticalPlate.ts` — matte land, masked liquid-metal ocean, depth-dependent atmosphere and highlight pass.
- `src/lib/globeOptics/print.ts` — quarter-resolution halation and restrained print/grain pass.
- `src/lib/globePostProcess.ts` — Cesium `PostProcessStageComposite`, camera/ellipsoid uniforms and ocean-atlas loading.
- `src/lib/graticule.ts` — adaptive graticule, collision-avoided labels and screen-grid annotations on a separate DOM canvas above WebGL effects.
- `src/components/GlobeCanvas.tsx` — Cesium viewer setup, imagery providers, camera transitions and post-render overlay updates.

`public/observatory/ocean-mask.png` is a 4096×2048 ocean-coverage atlas rasterised from Natural Earth 1:10m Ocean (public domain) by `scripts/build-ocean-mask.mjs`.

## Imagery, data and licences

- **Satellite imagery** — [Sentinel-2 cloudless 2020](https://cloudless.eox.at) by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2020), licensed under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Attribution is shown on the landing page and in the About panel. **This licence is non-commercial:** if this site is used commercially, replace the EOX layer or obtain a commercial licence from EOX.
- **Fallback imagery & ocean mask** — [Natural Earth](https://www.naturalearthdata.com/) (public domain), including Natural Earth II bundled with CesiumJS and the Natural Earth 1:10m Ocean mask.
- **Mineral relief** — adapted from [Dark Rock 02](https://polyhaven.com/a/dark_rock_02) and [Marble Rock 01](https://polyhaven.com/a/marble_rock_01) by Amal Kumar and [Plastered Stone Wall](https://polyhaven.com/a/plastered_stone_wall) by Rob Tuytel for Poly Haven ([CC0](https://polyhaven.com/license)).
- **Libraries** — [CesiumJS](https://cesium.com/platform/cesiumjs/) (Apache-2.0), [Three.js](https://threejs.org/) (MIT), [Next.js](https://nextjs.org/) (MIT), React (MIT).
- **Typefaces** — Cormorant Garamond, Space Grotesk and IBM Plex Mono, served via `next/font` under the SIL Open Font License 1.1.
- **Amphibious Territories** — no third-party models, recordings or documentary media are currently bundled. Any future assets must record creator and licence in `src/config/amphibious/assets.ts` and on the sources page.

## Editing the exhibition

See [`projects-amphibious-territories.md`](./projects-amphibious-territories.md) for the media, scene and credits editing guide, and `src/config/amphibious/` for exhibition content, species, assets and scene configuration.

## Deployment

The project is configured for automatic deployment on Vercel from the `main` branch of this repository. Vercel runs `npm install` (which copies Cesium runtime assets) and `npm run build`; no environment variables are required for the default configuration.

Before pushing, run `npm run lint`, `npx tsc --noEmit` and `npm run build`, then verify `/`, `/projects/amphibious-territories`, `/projects/amphibious-territories/sources` and the 404/redirect behaviour of the editor and legacy routes against `npm run start`.
