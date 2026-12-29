export type AssetProvenance = "scientific-scan" | "ai-reconstruction" | "photogrammetric-reconstruction" | "botanical-model" | "illustrative-fauna-model" | "procedural-placeholder" | "pending";

export const assetProvenanceLabels: Record<AssetProvenance, string> = {
  "scientific-scan": "Scientific scan",
  "ai-reconstruction": "AI-generated anatomical reconstruction",
  "photogrammetric-reconstruction": "Photogrammetric reconstruction",
  "botanical-model": "Botanical model · illustrative proxy",
  "illustrative-fauna-model": "Fauna model · illustrative proxy",
  "procedural-placeholder": "Procedural placeholder",
  pending: "Provenance pending",
};

export type Asset = {
  id: string;
  path: string;
  format: "glb" | "gltf" | "ply" | "video" | "audio" | "image";
  speciesId?: string;
  licence?: string;
  creator?: string;
  provenance?: AssetProvenance;
  modelRole?: "swim" | "inspection";
  note?: string;
  /** Optional WebVTT subtitle/caption track for the documentary film. */
  captions?: string;
};

export const assets: Record<string, Asset> = {
  documentary: {
    id: "documentary",
    path: "/projects/amphibious-territories/video/intro-web.mp4",
    captions: "",
    format: "video",
    note: "Optimised web encode of the 1:43 introduction film (1920×1080, H.264/AAC with faststart); the original master stays local and is not committed. Optional captions accepts a WebVTT file path.",
    licence: "Original project film",
  },
  poster: { id: "poster", path: "", format: "image" },
  "satellite-timelapse": {
    id: "satellite-timelapse",
    path: "/projects/amphibious-territories/satellite/previews/yahuarcaca-lakes-2025-2026.mp4",
    format: "video",
    note: "Silent editorial preview of 12 held monthly Sentinel-2 composites; dates and crop method in satellite/metadata/export.json. Replace this path independently for a new edited sequence; empty path uses the dated PNG fallback.",
  },
  "satellite-analysis": {
    id: "satellite-analysis",
    path: "/projects/amphibious-territories/satellite/previews/yahuarcaca-sandbank-and-lakes-v7.mp4",
    format: "video",
    note: "Satellite analysis film of the Yahuarcaca sandbank and lakes (V7), opened in an embedded overlay from Free exploration. Stored under public/ so the static MP4 is served directly from the project path on both local preview and Vercel.",
  },
  forest: {
    id: "forest",
    path: "/projects/amphibious-territories/audio/sensing.mp3",
    format: "audio",
    creator: "Original project field recording",
    note: "Original Amazon field recording (sensing.mp3) supplied in the project folder. Looped continuously as the exhibition ambience; low-pass filtered underwater.",
  },
  water: { id: "water", path: "", format: "audio" },
  insects: { id: "insects", path: "", format: "audio" },
  birds: { id: "birds", path: "", format: "audio" },
  underwater: { id: "underwater", path: "", format: "audio" },
  "fauna-piranha": {
    id: "fauna-piranha", path: "/projects/amphibious-territories/models/fauna-piranha.glb", format: "glb",
    speciesId: "fish-a", creator: "Julian Johnson-Mortimer",
    licence: "CC BY 4.0 · https://creativecommons.org/licenses/by/4.0/",
    provenance: "illustrative-fauna-model",
    note: "Piranha model, species unidentified. Source and supplied attribution: https://skfb.ly/6WR6I. Original textured GLB retained unchanged (3,627,108 B); runtime wet-roughness tuning, caustics and GPU swimming deformation. Original and attribution preserved in assets/amphibious-source/fauna/piraniah/; not proof of local occurrence.",
  },
  "fauna-black-piranha": {
    id: "fauna-black-piranha", path: "/projects/amphibious-territories/models/fauna-black-piranha.glb", format: "glb",
    speciesId: "fish-b", creator: "Nullified",
    licence: "CC BY 4.0 · https://creativecommons.org/licenses/by/4.0/",
    provenance: "illustrative-fauna-model",
    note: "Creator identifies this model as Black Piranha (Serrasalmus rhombeus). Source and supplied attribution: https://skfb.ly/pEZTP. Original textured GLB retained unchanged (16,758,412 B); runtime wet-roughness tuning, caustics and GPU swimming deformation. Original and attribution preserved in assets/amphibious-source/fauna/black-piranha-adult-serrasalmus-rhombeus/; local occurrence unverified.",
  },
  "fauna-motoro": {
    id: "fauna-motoro", path: "/projects/amphibious-territories/models/fauna-motoro.glb", format: "glb",
    speciesId: "fish-c", creator: "Fayer Wildlife 3D",
    licence: "CC BY 4.0 · https://creativecommons.org/licenses/by/4.0/",
    provenance: "illustrative-fauna-model",
    note: "Creator identifies this model as Potamotrygon motoro. Source and supplied attribution: https://skfb.ly/p9YCI. Original textured PBR GLB retained unchanged (7,920,984 B); runtime wet-roughness tuning, caustics and GPU fin undulation. Original and attribution preserved in assets/amphibious-source/fauna/potamotrygon-motoro/; local occurrence unverified.",
  },
  "fauna-urania": {
    id: "fauna-urania", path: "/projects/amphibious-territories/models/fauna/green-banded-urania-sunset-moth/urania.glb", format: "glb",
    speciesId: "urania", creator: "butterflybliss", licence: "CC BY-SA 4.0 · https://creativecommons.org/licenses/by-sa/4.0/",
    provenance: "illustrative-fauna-model",
    note: "Supplied green-banded urania model, rig and original textures. Geometry retained; independently timed supplied fly clip and angle-dependent material response added. CC BY-SA 4.0 adaptation. Supplied attribution file preserved.",
  },
  "fauna-boa": {
    id: "fauna-boa", path: "/projects/amphibious-territories/models/fauna/boa/boa_constrictor_runtime.glb", format: "glb",
    speciesId: "boa", creator: "RISD Nature Lab", licence: "CC BY 4.0 · https://creativecommons.org/licenses/by/4.0/",
    provenance: "scientific-scan",
    note: "Original million-triangle scan retained in the local source archive with supplied attribution. Runtime 232,300-triangle LOD preserves anatomical detail and original texture resolution; serpentine vertex deformation added.",
  },
  "jacaranda-tree": {
    id: "jacaranda-tree",
    path: "/projects/amphibious-territories/models/jacaranda-tree-near.glb",
    format: "glb",
    creator: "Rico Cilliers · Poly Haven",
    licence: "CC0 1.0 · https://polyhaven.com/license",
    provenance: "botanical-model",
    note: "Illustrative non-native Jacaranda proxy; Amazonian occurrence unverified. Source: https://polyhaven.com/a/jacaranda_tree. Raw LOD0 simplified to 4% vertices, normalised and repacked with Meshopt/WebP.",
  },
  "jacaranda-tree-far": {
    id: "jacaranda-tree-far",
    path: "/projects/amphibious-territories/models/jacaranda-tree-far.glb",
    format: "glb",
    creator: "Rico Cilliers · Poly Haven",
    licence: "CC0 1.0 · https://polyhaven.com/license",
    provenance: "botanical-model",
    note: "Distant illustrative botanical proxy derived from the near Jacaranda LOD at 20% of its vertices; Meshopt/WebP repack.",
  },
  "fern-02": {
    id: "fern-02",
    path: "/projects/amphibious-territories/models/fern-02.glb",
    format: "glb",
    creator: "Rob Tuytel (scanning), Rico Cilliers (modeling) · Poly Haven",
    licence: "CC0 1.0 · https://polyhaven.com/license",
    provenance: "photogrammetric-reconstruction",
    note: "Illustrative fern morphology, not a verified local species. Source: https://polyhaven.com/a/fern_02. 1K glTF repacked with Meshopt/WebP; original low-poly anatomy retained.",
  },
  "anthurium-botany-01": {
    id: "anthurium-botany-01",
    path: "/projects/amphibious-territories/models/anthurium-botany-01.glb",
    format: "glb",
    creator: "Rob Tuytel (scanning), Rico Cilliers (modeling) · Poly Haven",
    licence: "CC0 1.0 · https://polyhaven.com/license",
    provenance: "photogrammetric-reconstruction",
    note: "Illustrative broad-leaf morphology, not a verified local species. Source: https://polyhaven.com/a/anthurium_botany_01. 1K glTF repacked with Meshopt/WebP.",
  },
  "calathea-orbifolia-01": {
    id: "calathea-orbifolia-01",
    path: "/projects/amphibious-territories/models/calathea-orbifolia-01.glb",
    format: "glb",
    creator: "Rob Tuytel (scanning), Rico Cilliers (modeling) · Poly Haven",
    licence: "CC0 1.0 · https://polyhaven.com/license",
    provenance: "photogrammetric-reconstruction",
    note: "Illustrative broad-leaf morphology, not a verified local species. Source: https://polyhaven.com/a/calathea_orbifolia_01. 1K glTF repacked with Meshopt/WebP.",
  },
  "pachira-aquatica-01": {
    id: "pachira-aquatica-01",
    path: "/projects/amphibious-territories/models/pachira-aquatica-01.glb",
    format: "glb",
    creator: "Rob Tuytel (scanning), Rico Cilliers (modeling) · Poly Haven",
    licence: "CC0 1.0 · https://polyhaven.com/license",
    provenance: "photogrammetric-reconstruction",
    note: "Wetland-associated illustrative small-tree proxy; braided cultivated forms are confined to the midground and local occurrence is unverified. Source: https://polyhaven.com/a/pachira_aquatica_01. 1K glTF repacked with Meshopt/WebP.",
  },
  "ficus-chinese": {
    id: "ficus-chinese",
    path: "/projects/amphibious-territories/models/ficus-chinese.glb",
    format: "glb",
    creator: "Valery.Li",
    licence: "CC BY 4.0 · https://creativecommons.org/licenses/by/4.0/",
    provenance: "botanical-model",
    note: "Chinese Banyan (Ficus microcarpa), illustrative botanical proxy rather than a verified Yahuarcaca specimen. Source: https://skfb.ly/o7XxS. Original 111,392 triangles / 17 textures. Geometry and texture resolution preserved; WebP repack and metallic-roughness material conversion for Three.js compatibility, from 13,225,516 B to 3,619,740 B.",
  },
  "big-banyan": {
    id: "big-banyan",
    path: "/projects/amphibious-territories/models/big-banyan.glb",
    format: "glb",
    creator: "iGauravRajput",
    licence: "CC BY 4.0 · https://creativecommons.org/licenses/by/4.0/",
    provenance: "botanical-model",
    note: "Big banyan tree, illustrative botanical proxy rather than a verified Yahuarcaca specimen. Source: https://skfb.ly/pQQvN. Original 253,687 triangles / 4,004 nodes. Mesh and foliage atlas dimensions retained; the single 8K bark atlas is 4K to control GPU memory. Instancing, Meshopt and WebP repack.",
  },
  ...Object.fromEntries(
    (["renaco", "punga", "timareo"] as const).flatMap((name) =>
      (["near", "medium", "far", "roots"] as const).map((lod) => {
        const id = `${name}-${lod}`;
        return [id, {
          id,
          path: `/projects/amphibious-territories/models/v5/${id}.glb`,
          format: "glb" as const,
          speciesId: name,
          creator: "Sensing Stewardship · V5 botanical collection",
          provenance: "botanical-model" as const,
          note: `${name} ${lod} botanical reconstruction from the approved V5 collection, not a field scan. Separate simplified PBR GLB. Root mesh is loaded only in subsurface exploration. Sources: Organización TIKÀ (2023) for Yahuarcaca occurrence; Parente-Fernández et al. (2026) additionally for Timareo.`,
        }] as const;
      }),
    ),
  ),
  "timareo-fruit": {
    id: "timareo-fruit",
    path: "/projects/amphibious-territories/models/v5/timareo-fruit.glb",
    format: "glb",
    speciesId: "timareo",
    creator: "Sensing Stewardship · V5 botanical collection",
    provenance: "botanical-model",
    note: "Reduced Timareo fruit reconstruction, optionally shown at the onset of inundation, not a dated field observation.",
  },
  "bark-bluegum": {
    id: "bark-bluegum",
    path: "/projects/amphibious-territories/textures/bark_bluegum_color_1k.jpg",
    format: "image",
    creator: "Dimitrios Savva · Poly Haven",
    licence: "CC0 1.0 · https://polyhaven.com/license",
    provenance: "pending",
    note: "Photographic weathered bark PBR. Source: https://polyhaven.com/a/bark_bluegum. 1K diffuse, Normal GL and ARM used without colour alteration.",
  },
  "brown-mud-03": {
    id: "brown-mud-03",
    path: "/projects/amphibious-territories/textures/brown_mud_03_color_1k.jpg",
    format: "image",
    creator: "Rob Tuytel · Poly Haven",
    licence: "CC0 1.0 · https://polyhaven.com/license",
    provenance: "pending",
    note: "Photographic wet-soil PBR used on the alluvial ground. Source: https://polyhaven.com/a/brown_mud_03. 1K diffuse, Normal GL and ARM.",
  },
  "brown-mud-rocks-01": {
    id: "brown-mud-rocks-01",
    path: "/projects/amphibious-territories/textures/brown_mud_rocks_01_color_1k.jpg",
    format: "image",
    creator: "Rob Tuytel · Poly Haven",
    licence: "CC0 1.0 · https://polyhaven.com/license",
    provenance: "pending",
    note: "Riverbank PBR downloaded as an approved alternate for later depositional patches. Source: https://polyhaven.com/a/brown_mud_rocks_01. 1K diffuse, Normal GL and ARM.",
  },
};

export const soundLayers = [
  { asset: "forest", gain: [0.65, 0.5, 0.7, 0.8] },
  { asset: "water", gain: [0.72, 0.58, 0.42, 0.18], position: [-4, 0, 0] },
  { asset: "insects", gain: [0.25, 0.12, 0.35, 0.5] },
  { asset: "birds", gain: [0.35, 0.4, 0.28, 0.25], position: [5, 7, -3] },
  { asset: "underwater", gain: [0.15, 0.65, 0.3, 0.03], position: [0, -1, 0] },
];
