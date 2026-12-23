export type AssetProvenance = "scientific-scan" | "ai-reconstruction" | "procedural-placeholder" | "pending";

export const assetProvenanceLabels: Record<AssetProvenance, string> = {
  "scientific-scan": "Scientific scan",
  "ai-reconstruction": "AI-generated anatomical reconstruction",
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
};

export const assets: Record<string, Asset> = {
  documentary: { id: "documentary", path: "", format: "video" },
  poster: { id: "poster", path: "", format: "image" },
  forest: { id: "forest", path: "", format: "audio" },
  water: { id: "water", path: "", format: "audio" },
  insects: { id: "insects", path: "", format: "audio" },
  birds: { id: "birds", path: "", format: "audio" },
  underwater: { id: "underwater", path: "", format: "audio" },
  // Fish model slots. Paths are intentionally empty until a mesh with a
  // documented creator, redistribution licence and provenance is approved.
  // Fill `path` with a local file under public/projects/amphibious-territories/models
  // or a direct HTTPS URL. The swim mesh is loaded for every individual in the
  // school; the inspection mesh is lazy-loaded the first time an individual is
  // selected. Provenance must distinguish scientific scans, AI-generated
  // anatomical reconstructions and procedural placeholders.
  "fish-a-swim": { id: "fish-a-swim", path: "", format: "glb", speciesId: "fish-a", modelRole: "swim", provenance: "pending", note: "Low-resolution swimming mesh slot · morphotype A" },
  "fish-a-inspect": { id: "fish-a-inspect", path: "", format: "glb", speciesId: "fish-a", modelRole: "inspection", provenance: "pending", note: "High-resolution inspection mesh slot · morphotype A" },
  "fish-b-swim": { id: "fish-b-swim", path: "", format: "glb", speciesId: "fish-b", modelRole: "swim", provenance: "pending", note: "Low-resolution swimming mesh slot · morphotype B" },
  "fish-b-inspect": { id: "fish-b-inspect", path: "", format: "glb", speciesId: "fish-b", modelRole: "inspection", provenance: "pending", note: "High-resolution inspection mesh slot · morphotype B" },
  "fish-c-swim": { id: "fish-c-swim", path: "", format: "glb", speciesId: "fish-c", modelRole: "swim", provenance: "pending", note: "Low-resolution swimming mesh slot · morphotype C" },
  "fish-c-inspect": { id: "fish-c-inspect", path: "", format: "glb", speciesId: "fish-c", modelRole: "inspection", provenance: "pending", note: "High-resolution inspection mesh slot · morphotype C" },
};

export const soundLayers = [
  { asset: "forest", gain: [0.65, 0.5, 0.7, 0.8] },
  { asset: "water", gain: [0.72, 0.58, 0.42, 0.18], position: [-4, 0, 0] },
  { asset: "insects", gain: [0.25, 0.12, 0.35, 0.5] },
  { asset: "birds", gain: [0.35, 0.4, 0.28, 0.25], position: [5, 7, -3] },
  { asset: "underwater", gain: [0.15, 0.65, 0.3, 0.03], position: [0, -1, 0] },
];
