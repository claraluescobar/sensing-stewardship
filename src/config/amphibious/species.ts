export type SpeciesStatus = "Unidentified" | "Unverified" | "Verified";

export type SpeciesEvidence =
  | "Illustrative reconstruction"
  | "Procedural placeholder"
  | "AI-generated anatomical reconstruction"
  | "Scientific scan"
  | "Field observation"
  | "Documented research"
  | "Situated knowledge";

export type ModelProvenance = {
  kind: "Scientific scan" | "AI-generated anatomical reconstruction" | "Procedural placeholder" | "Mixed sources";
  note: string;
};

export type FishVariant = "cruiser" | "shoal" | "benthic";
export type FishBehaviour = "cruise" | "shoal" | "bottom-dweller";

/**
 * Rendering and movement parameters for a fish species. These are deliberately
 * kept in the data layer (not in the Three.js scene code) so a verified model
 * and field-informed behaviour can be configured without touching the renderer.
 * Values are illustrative scene units until sourced field data is recorded.
 */
export type FishConfig = {
  /** Temporary geometry variant used only when no verified mesh is supplied. */
  placeholder: FishVariant;
  /** Asset registry keys. Leave empty to use clearly labelled temporary geometry. */
  assetIds: { swim?: string; inspection?: string };
  /** Multiplier applied on top of the scene object's scale. */
  scale: number;
  /** Optional extra multiplier for the high-resolution inspection mesh. */
  inspectionScale?: number;
  /** Yaw offset (radians) to align a supplied GLB's forward axis with +X. */
  modelYawOffset?: number;
  /** Optional animation clip name to prefer in a supplied GLB. */
  animationName?: string;
  /** Number of independently animated individuals per scene object (desktop). */
  population: number;
  /** Relative individual size variation, e.g. 0.12 = ±12%. */
  sizeVariation: number;
  swim: {
    /** Cruising speed in scene units per second. */
    speed: number;
    /** Minimum and maximum distance below the water surface. */
    depth: [number, number];
    behaviour: FishBehaviour;
    /** Lateral spread of individuals around the shared path. */
    lateralSpread: number;
    /** How quickly individuals ease into turns (higher = faster). */
    turnRate: number;
    /** Tail-beat frequency in hertz. */
    tailFrequency: number;
    /** Tail-beat amplitude (radians for articulated meshes, relative bend for shaders). */
    tailAmplitude: number;
    /** Pectoral, dorsal and barbel movement amplitude. */
    finAmplitude: number;
    /** Clearance above the terrain for bottom-dwelling species. */
    bottomClearance?: number;
    /** Vertical bobbing amplitude. */
    bob: number;
  };
  inspection: {
    /** Framing multiplier applied to the fitted bounding radius. */
    distance: number;
    /** Animation time scale while the specimen is being inspected. */
    idleSpeed: number;
  };
};

export type Species = {
  label: string;
  status: SpeciesStatus;
  evidence: SpeciesEvidence;
  scientificName?: string;
  localName?: string;
  indigenousName?: string;
  commonName?: string;
  occurrence?: string;
  habitat?: string;
  seasonalOccurrence?: string;
  morphology?: string;
  dimensions?: string;
  seasonalBehaviour?: string;
  feeding?: string;
  reproduction?: string;
  ecologicalFunction?: string;
  relationships?: string;
  localOccurrenceEvidence?: string;
  provenance?: ModelProvenance;
  assetIds?: string[];
  fish?: FishConfig;
  references: string[];
  contributors?: string[];
};

const illustrative = {
  status: "Unidentified",
  evidence: "Illustrative reconstruction",
  references: ["reconstruction"],
} as const;

export const temporaryFishProvenance: ModelProvenance = {
  kind: "Procedural placeholder",
  note: "This temporary model is an illustrative form generated in code. It does not establish a species identification or a local occurrence.",
};

export const fallbackFishConfig: FishConfig = {
  placeholder: "cruiser",
  assetIds: {},
  scale: 1,
  modelYawOffset: 0,
  population: 4,
  sizeVariation: 0.1,
  swim: {
    speed: 1.05,
    depth: [0.2, 0.8],
    behaviour: "cruise",
    lateralSpread: 0.8,
    turnRate: 3.2,
    tailFrequency: 1.3,
    tailAmplitude: 0.4,
    finAmplitude: 0.26,
    bob: 0.05,
  },
  inspection: { distance: 1.3, idleSpeed: 0.55 },
};

export const species: Record<string, Species> = Object.fromEntries(
  Object.entries({
    tree: "Unidentified tree",
    understory: "Unidentified understory plant",
    fish: "Unidentified fish",
    fruit: "Unidentified fruit",
    seed: "Unidentified seed",
  }).map(([id, label]) => [id, { ...illustrative, label, references: [...illustrative.references] }]),
);

species["fish-a"] = {
  label: "Unidentified fish · morphotype A",
  status: "Unidentified",
  evidence: "Illustrative reconstruction",
  provenance: temporaryFishProvenance,
  references: ["reconstruction", "procedural-assets"],
  fish: {
    placeholder: "cruiser",
    assetIds: { swim: "fish-a-swim", inspection: "fish-a-inspect" },
    scale: 1,
    population: 5,
    sizeVariation: 0.12,
    swim: {
      speed: 1.15,
      depth: [0.24, 0.82],
      behaviour: "cruise",
      lateralSpread: 0.85,
      turnRate: 3.2,
      tailFrequency: 1.35,
      tailAmplitude: 0.42,
      finAmplitude: 0.28,
      bob: 0.06,
    },
    inspection: { distance: 1.3, idleSpeed: 0.55 },
  },
};

species["fish-b"] = {
  label: "Unidentified fish · morphotype B",
  status: "Unidentified",
  evidence: "Illustrative reconstruction",
  provenance: temporaryFishProvenance,
  references: ["reconstruction", "procedural-assets"],
  fish: {
    placeholder: "shoal",
    assetIds: { swim: "fish-b-swim", inspection: "fish-b-inspect" },
    scale: 0.95,
    population: 6,
    sizeVariation: 0.1,
    swim: {
      speed: 0.95,
      depth: [0.2, 0.68],
      behaviour: "shoal",
      lateralSpread: 0.42,
      turnRate: 4.2,
      tailFrequency: 1.7,
      tailAmplitude: 0.34,
      finAmplitude: 0.22,
      bob: 0.04,
    },
    inspection: { distance: 1.35, idleSpeed: 0.6 },
  },
};

species["fish-c"] = {
  label: "Unidentified fish · morphotype C",
  status: "Unidentified",
  evidence: "Illustrative reconstruction",
  provenance: temporaryFishProvenance,
  references: ["reconstruction", "procedural-assets"],
  fish: {
    placeholder: "benthic",
    assetIds: { swim: "fish-c-swim", inspection: "fish-c-inspect" },
    scale: 1,
    population: 3,
    sizeVariation: 0.08,
    swim: {
      speed: 0.55,
      depth: [0.14, 1.4],
      behaviour: "bottom-dweller",
      lateralSpread: 0.55,
      turnRate: 2.2,
      tailFrequency: 0.8,
      tailAmplitude: 0.3,
      finAmplitude: 0.2,
      bottomClearance: 0.16,
      bob: 0.025,
    },
    inspection: { distance: 1.35, idleSpeed: 0.45 },
  },
};

export const speciesFields = {
  localName: "Local name",
  indigenousName: "Indigenous name",
  commonName: "Common name",
  occurrence: "Occurrence",
  habitat: "Habitat",
  ecologicalFunction: "Ecological function",
  seasonalOccurrence: "Seasonal occurrence",
  seasonalBehaviour: "Seasonal behaviour",
  morphology: "Morphology",
  dimensions: "Dimensions",
  feeding: "Feeding",
  reproduction: "Reproduction",
  relationships: "Ecological relationships",
  localOccurrenceEvidence: "Local occurrence evidence",
} as const;

/** Order used by the species inspection view. Missing entries are shown as pending. */
export const inspectionFields: { key: keyof typeof speciesFields; pending: string }[] = [
  { key: "localName", pending: "Not yet documented — pending verification." },
  { key: "indigenousName", pending: "Not yet documented — pending verification." },
  { key: "ecologicalFunction", pending: "Not yet documented — pending verification." },
  { key: "habitat", pending: "Not yet documented — pending verification." },
  { key: "seasonalOccurrence", pending: "Not yet documented — pending verification." },
  { key: "occurrence", pending: "Not yet documented — pending verification." },
  { key: "localOccurrenceEvidence", pending: "No local occurrence records cited yet." },
];
