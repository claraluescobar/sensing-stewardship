import { pepeaderos } from "./ecology";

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
  /** Optional field-informed foraging role; currently fallen fruit is supported. */
  foraging?: "fallen-fruit";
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
  references: [],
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

species["fruit-a"] = {
  label: "Camu-camu",
  status: "Unverified",
  evidence: "Illustrative reconstruction",
  scientificName: "Myrciaria dubia",
  commonName: "Camu-camu",
  occurrence: "This species is a broader Amazonian example; occurrence at the Yahuarcaca reconstruction site is not established by the supplied local documents.",
  habitat: "A flood-tolerant shrub or small tree of Amazonian riverbanks and seasonally flooded areas.",
  morphology: "Multiple branching stems, opposite lanceolate–elliptic evergreen leaves and globose berries, typically about 2–3 cm across, ripening red-purple to purplish-black.",
  ecologicalFunction: "Documented example of flood-adapted vegetation involved in fish-mediated seed dispersal; the depicted fall and drift are illustrative, not an observed event at this site.",
  provenance: { kind: "Procedural placeholder", note: "Botanically informed illustrative geometry; no specimen scan or site occurrence is claimed." },
  references: ["https://apps.worldagroforestry.org/treedb2/AFTPDFS/Myrciaria_dubia.PDF", "https://pmc.ncbi.nlm.nih.gov/articles/PMC9933082/"],
};
species["seed-a"] = { ...species["fruit-a"], label: "Camu-camu seed", morphology: "An illustrative single seed of Myrciaria dubia; the fruit may contain one to four seeds." };

for (const [id, title, assetId] of [
  ["renaco", "Renaco", "renaco-near"],
  ["punga", "Punga / Invira", "punga-near"],
  ["timareo", "Timareo", "timareo-near"],
] as const) {
  const plant = pepeaderos.find(entry => entry.id === id)!;
  species[id] = {
    label: title,
    status: "Verified",
    evidence: "Situated knowledge",
    scientificName: plant.scientificName,
    localName: plant.spanishName,
    indigenousName: plant.indigenousName,
    habitat: plant.habitat,
    morphology: plant.morphology,
    ecologicalFunction: plant.ecologicalFunction,
    relationships: `${plant.fruit} ${plant.ecologicalFunction} Fish named by TIKÀ: ${plant.fishCommonNames.join(", ")}.`,
    seasonalBehaviour: plant.floweringFruiting ?? "No month-by-month fruiting schedule is established for this species here.",
    localOccurrenceEvidence: "Recorded for Yahuarcaca by Organización TIKÀ (2023); the depicted tree is a botanical reconstruction, not a field scan or a measured individual.",
    provenance: { kind: "Mixed sources", note: "Botanical reconstruction adapted from the approved V5 collection, with reduced web LODs and separate subsurface roots. Not a field scan or a record of this individual tree." },
    assetIds: [assetId],
    references: [...plant.sourceIds],
  };
}

species.urania = {
  label: "Green-banded urania",
  status: "Unverified",
  evidence: "Illustrative reconstruction",
  commonName: "Green-banded urania / sunset moth",
  scientificName: "Urania leilus",
  habitat: "Neotropical forest vegetation and open riverine habitats; local occurrence is not established by this illustration.",
  morphology: "Black wings with metallic green markings, supplied by the original model and textures. Illustrative flight includes intermittent settling.",
  provenance: { kind: "Mixed sources", note: "Supplied model by butterflybliss, CC BY-SA 4.0. Geometry retained; the rigged fly animation is independently timed and original colour/normal/specular textures are retained. Runtime iridescent material response added. Adaptation is offered under the same CC BY-SA 4.0 licence. Local occurrence unverified." },
  assetIds: ["fauna-urania"],
  references: ["https://skfb.ly/pDP9W"],
};
species.boa = {
  label: "Boa constrictor",
  status: "Unverified",
  evidence: "Illustrative reconstruction",
  commonName: "Boa constrictor",
  scientificName: "Boa constrictor",
  habitat: "Neotropical forest branches, exposed roots and shallow water; route and behaviour are illustrative, not site observations.",
  morphology: "Supplied high-resolution specimen scan with original scale texture; a conservative real-time LOD preserves its anatomical surface and cross-sections.",
  provenance: { kind: "Mixed sources", note: "Boa Constrictor by RISD Nature Lab, CC BY 4.0. Original million-triangle scan and attribution preserved; 232,300-triangle Meshopt runtime LOD with original texture resolution. Serpentine vertex deformation added. Local occurrence unverified." },
  assetIds: ["fauna-boa"],
  references: ["https://skfb.ly/pOUuZ"],
};

species["fish-a"] = {
  label: "Piranha · species undetermined",
  status: "Unidentified",
  evidence: "Illustrative reconstruction",
  commonName: "Piranha",
  scientificName: "Serrasalmidae (family; species undetermined)",
  habitat: "Freshwater habitat is characteristic of the piranha group; the exact habitat of this unidentified model cannot be assigned to a species.",
  occurrence: "No local occurrence or species identity is established by the supplied model.",
  feeding: "Illustrative frugivory: an individual approaches fallen canopy fruit in the flooded forest. The TIKÀ poster records locally named fish consuming pepeadero fruits; because this model is species-undetermined, the behaviour is not attributed to a particular local fruit-eating species.",
  provenance: { kind: "Mixed sources", note: "Textured model by Julian Johnson-Mortimer (CC BY 4.0); species identity and local occurrence remain unverified." },
  assetIds: ["fauna-piranha"],
  references: ["https://www.fishbase.se/summary/FamilySummary.php?ID=686", "https://skfb.ly/6WR6I"],
  fish: {
    placeholder: "cruiser",
    assetIds: { swim: "fauna-piranha", inspection: "fauna-piranha" },
    scale: 1,
    modelYawOffset: Math.PI / 2,
    population: 5,
    sizeVariation: 0.12,
    foraging: "fallen-fruit",
    swim: {
      speed: 0.2,
      depth: [0.24, 0.82],
      behaviour: "cruise",
      lateralSpread: 0.85,
      turnRate: 1.15,
      tailFrequency: 0.55,
      tailAmplitude: 0.17,
      finAmplitude: 0.08,
      bob: 0.02,
    },
    inspection: { distance: 1.3, idleSpeed: 0.24 },
  },
};

species["fish-b"] = {
  label: "Black piranha",
  status: "Unverified",
  evidence: "Illustrative reconstruction",
  commonName: "Black piranha / redeye piranha",
  scientificName: "Serrasalmus rhombeus",
  habitat: "Freshwater rivers of the Amazon and Orinoco basins; adults have been reported in rapids.",
  feeding: "FishBase describes the species as primarily carnivorous; this scene does not depict a documented feeding event.",
  occurrence: "The species' broader basin distribution does not verify occurrence at this particular site.",
  provenance: { kind: "Mixed sources", note: "Creator-labelled Serrasalmus rhombeus model by Nullified (CC BY 4.0); identification of the depicted individual is not independently verified." },
  assetIds: ["fauna-black-piranha"],
  references: ["https://fishbase.se/summary/speciessummary.php?id=11970", "https://skfb.ly/pEZTP"],
  fish: {
    placeholder: "shoal",
    assetIds: { swim: "fauna-black-piranha", inspection: "fauna-black-piranha" },
    scale: 1,
    modelYawOffset: Math.PI / 2,
    population: 2,
    sizeVariation: 0.08,
    swim: {
      speed: 0.17,
      depth: [0.25, 1.1],
      behaviour: "cruise",
      lateralSpread: 0.38,
      turnRate: 1.0,
      tailFrequency: 0.42,
      tailAmplitude: 0.13,
      finAmplitude: 0.055,
      bob: 0.018,
    },
    inspection: { distance: 1.35, idleSpeed: 0.25 },
  },
};

species["fish-c"] = {
  label: "Ocellate river stingray",
  status: "Unverified",
  evidence: "Illustrative reconstruction",
  commonName: "Ocellate river stingray",
  scientificName: "Potamotrygon motoro",
  habitat: "Freshwater rivers of the Amazon, Orinoco and Paraná–Paraguay basins.",
  morphology: "A flattened disc with broad pectoral fins and a slender tail, adapted to movement near the riverbed.",
  occurrence: "The species' basin-wide distribution does not establish occurrence in this reconstructed location.",
  provenance: { kind: "Mixed sources", note: "Creator-labelled Potamotrygon motoro model by Fayer Wildlife 3D (CC BY 4.0); identification of the depicted individual is not independently verified." },
  assetIds: ["fauna-motoro"],
  references: ["https://www.fishbase.se/FieldGuide/FieldGuideSummary.php?genusname=Potamotrygon&speciesname=motoro&c_code=032", "https://skfb.ly/p9YCI"],
  fish: {
    placeholder: "benthic",
    assetIds: { swim: "fauna-motoro", inspection: "fauna-motoro" },
    scale: 0.85,
    modelYawOffset: Math.PI / 2,
    population: 1,
    sizeVariation: 0,
    swim: {
      speed: 0.045,
      depth: [0.12, 1.6],
      behaviour: "bottom-dweller",
      lateralSpread: 0.05,
      turnRate: 0.45,
      tailFrequency: 0.16,
      tailAmplitude: 0.055,
      finAmplitude: 0.06,
      bottomClearance: 0.12,
      bob: 0.005,
    },
    inspection: { distance: 1.35, idleSpeed: 0.14 },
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
