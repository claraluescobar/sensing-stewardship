# Amphibious Territories — editing guide

Preview the exhibition at `/projects/amphibious-territories`. With `npm run dev` running, the local editor is at `/projects/amphibious-territories/editor`.

## Replace temporary media

1. Copy approved files into the matching folder under `public/projects/amphibious-territories/`: `video`, `audio`, `images`, `models`, or `point-clouds`.
2. Open `src/config/amphibious/assets.ts`. Fill in `path` for `documentary`, `poster`, or an audio layer. A local path starts with `/projects/amphibious-territories/` (omit `public`). You can also paste a direct HTTPS file URL; the host must allow requests from the website, including cross-origin audio and models. Use an MP4 supported by the browser, and leave a path empty to keep the illustrated or silent fallback.
3. For a model, copy an entry in `assets.ts`, give it a unique key and ID, and fill in its path, format (`glb`, `gltf` or `ply`), creator, licence and species ID if verified. Use GLB for a self-contained model; keep any GLTF textures and binary files alongside the GLTF. PLY is for traditional point clouds; Gaussian splats need a separate renderer.
4. In `scene.json` (same folder as `assets.ts`), set an object's `"asset"` to the new key. Set `"render": "particles"` to sample a GLB/GLTF mesh, or `"render": "mesh"` to use its original textures. For a staged transition, add `"stageAssets": [{ "from": 0.5, "asset": "your-asset-key" }]`. `from` is a fraction of the seasonal cycle. For swimming schools, use the fish model slots below. The documentary sequence automatically follows the length of the supplied film. Put continuous environmental recordings in the audio layers separately so they play across the transition.

## Configure swimming fish and inspection models

- In `src/config/amphibious/assets.ts`, fill the swimming and inspection slots separately: `fish-a-swim` / `fish-a-inspect`, and the corresponding pairs for `fish-b` and `fish-c`. The swimming mesh should be low-poly with small textures and few materials. The detailed inspection mesh is loaded only when an individual is opened. Keep both models at comparable scales, Y-up and facing +X, or set `modelYawOffset` (radians) in `species.ts`. Use an in-place looping swim clip for rigged assets, ideally with tail and fin movement; `animationName` selects the clip if the file has several. Static meshes get a procedural tail bend.
- In `species.ts`, each `fish` entry links the two asset keys and defines its model scale, population, speed, depth range, swimming behaviour, tail and fin movement, and inspection framing. The smaller-screen population is reduced automatically. The closed spline comes from the object's `swim.path` in `scene.json`; use the editor to adjust it. For bottom-dwellers, `bottomClearance` keeps the fish near the terrain even as the water rises. Paths and parameters are illustrative scene values.
- Record the creator, redistribution licence, and provenance of each approved asset. Use `scientific-scan` and `ai-reconstruction` distinctly, and use `note` for a source, specimen ID, or reconstruction method. Record species identifications, names, ecological details and local or seasonal occurrence separately, with source IDs in `species.ts` that match entries in `content.ts`. Leave unsupported fields blank; model provenance does not establish local occurrence.
- The current three morphotypes are labelled temporary procedural geometry. Keep the asset paths empty until approved files are available. In free exploration, use **Underwater view** and select **High waters** to see the schools. Click or tap an individual, or use **Organisms** to open inspection without pointing at a moving fish.

## Edit the scene

In the local editor, choose an object from the list or click its geometry. Drag the handles in Move, Rotate or Scale mode. Preview the seasonal cycle with the slider. Set the water range, adjust particles or duplicate the object. Attachment points and swimming paths are lists of coordinates in `[x, y, z]` order; `y` is up. Use the camera controls to frame a view, choose a keyframe, then save the current view to it. **Export scene.json** downloads a replacement for `src/config/amphibious/scene.json`. Keep a copy of the original before replacing it.

The prototype uses normalized seasonal positions from `0` to `1`; they are not field measurements. Configure each object's timing separately. Fruit defaults to illustrative flotation. Sinking and consumption can be configured; only add a consumer or feeding relationship once the evidence is recorded in the registry.

## Edit the text and credits

- `content.ts`: introduction, seasonal notes, sources and approved contributor details. Give each source a unique ID. Keep portraits, biographies and quotations out of the file until approved.
- `species.ts`: organism names, evidence type, verification status, ecological information and source IDs. Leave unknown fields blank. An illustrative model is not a species observation.
- `assets.ts`: file locations, creators, licences and seasonal audio gains. An empty recording path is intentionally silent.
