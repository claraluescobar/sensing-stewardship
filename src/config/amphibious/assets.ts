export type Asset = {
  id: string;
  path: string;
  format: "glb" | "gltf" | "ply" | "video" | "audio" | "image";
  speciesId?: string;
  licence?: string;
  creator?: string;
};

export const assets: Record<string, Asset> = {
  documentary: { id: "documentary", path: "", format: "video" },
  poster: { id: "poster", path: "", format: "image" },
  forest: { id: "forest", path: "", format: "audio" },
  water: { id: "water", path: "", format: "audio" },
  insects: { id: "insects", path: "", format: "audio" },
  birds: { id: "birds", path: "", format: "audio" },
  underwater: { id: "underwater", path: "", format: "audio" },
};

export const soundLayers = [
  { asset: "forest", gain: [0.65, 0.5, 0.7, 0.8] },
  { asset: "water", gain: [0.72, 0.58, 0.42, 0.18], position: [-4, 0, 0] },
  { asset: "insects", gain: [0.25, 0.12, 0.35, 0.5] },
  { asset: "birds", gain: [0.35, 0.4, 0.28, 0.25], position: [5, 7, -3] },
  { asset: "underwater", gain: [0.15, 0.65, 0.3, 0.03], position: [0, -1, 0] },
];
