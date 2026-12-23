export type Species = {
  label: string;
  status: "Unidentified" | "Unverified" | "Verified";
  evidence: "Illustrative reconstruction" | "Field observation" | "Documented research" | "Situated knowledge";
  scientificName?: string;
  localName?: string;
  commonName?: string;
  occurrence?: string;
  habitat?: string;
  morphology?: string;
  dimensions?: string;
  seasonalBehaviour?: string;
  feeding?: string;
  reproduction?: string;
  ecologicalFunction?: string;
  relationships?: string;
  assetIds?: string[];
  references: string[];
  contributors?: string[];
};

const illustrative = {
  status: "Unidentified",
  evidence: "Illustrative reconstruction",
  references: ["reconstruction"],
} as const;

export const species: Record<string, Species> = Object.fromEntries(
  Object.entries({
    tree: "Unidentified tree",
    understory: "Unidentified understory plant",
    fish: "Unidentified fish",
    fruit: "Unidentified fruit",
    seed: "Unidentified seed",
  }).map(([id, label]) => [id, { ...illustrative, label, references: [...illustrative.references] }]),
);

export const speciesFields = {
  localName: "Local name", commonName: "Common name", occurrence: "Occurrence",
  habitat: "Habitat", morphology: "Morphology", dimensions: "Dimensions",
  seasonalBehaviour: "Seasonal behaviour", feeding: "Feeding", reproduction: "Reproduction",
  ecologicalFunction: "Ecological function", relationships: "Ecological relationships",
} as const;
