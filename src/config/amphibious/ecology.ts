/**
 * Yahuarcaca ecological catalogue. These are documented organisms and
 * relationships, not identifications of the meshes currently used in the
 * illustrative 3D scene. Fish are retained by the poster's local common names;
 * no scientific fish identity is inferred from them.
 *
 * Sources: Organización TIKÀ (2023), "Relevancia de los pepeaderos..." poster;
 * Parente-Fernández et al. (2026), "Seres y Saberes", pp. 49–50; the
 * community-authored "Calendario ecológico de los Lagos de Yahuarcaca".
 * Tarapoto is a different wetland system and is not evidence of local occurrence.
 */

export type Pepeadero = {
  id: string;
  spanishName: string;
  indigenousName: string;
  scientificName: string;
  morphology: string;
  fruit: string;
  habitat: string;
  floweringFruiting?: string;
  fishCommonNames: readonly string[];
  ecologicalFunction: string;
  culturalSignificance?: string;
  sourceIds: readonly string[];
  modelProxy?: { assetId: string; actualSpecies: string; caveat: string };
};

export const pepeaderos: readonly Pepeadero[] = [
  {
    id: "renaco",
    spanishName: "Renaco",
    indigenousName: "Painü",
    scientificName: "Ficus trigona",
    morphology: "A strangler fig that begins as an epiphyte on another tree; bears many small reddish fruits.",
    fruit: "Small reddish fruits eaten by fish when available to the flooded habitat.",
    habitat: "Lower floodplain terraces (restingas bajas).",
    fishCommonNames: ["chiripira", "picalón", "sabaleta", "sábalo", "sardinas"],
    ecologicalFunction: "A locally recognised pepeadero; its fruit provides food for fish in seasonally inundated forest.",
    sourceIds: ["pepeaderos-yahuarcaca"],
  },
  {
    id: "timareo",
    spanishName: "Timareo",
    indigenousName: "Türinmã akü",
    scientificName: "Laetia corymbulosa",
    morphology: "Floodplain tree with rough bark and small flowers; mature fruits turn yellow and expose seeds in white pulp.",
    fruit: "Yellow fruits with seeds surrounded by white pulp; fruit falls into the water as the forest begins to flood.",
    habitat: "Floodplain terraces and the edges of rivers, lakes, streams and channels.",
    floweringFruiting: "Flowers generally as the Amazon begins to rise; fruit develops with the onset of inundation. Timing varies with conditions.",
    fishCommonNames: ["sardinas", "matupirí de escama gruesa", "picalón", "pintadillo", "acarawashu", "cará común"],
    ecologicalFunction: "Fallen fruit nourishes fish that gather beneath the tree during rising water; the poster identifies these fish by local name.",
    culturalSignificance: "Seres y Saberes also records medicinal uses of its bark.",
    sourceIds: ["pepeaderos-yahuarcaca", "seres-y-saberes"],
  },
  {
    id: "capinuri",
    spanishName: "Capinurí",
    indigenousName: "Kopumürí",
    scientificName: "Maquira coriacea",
    morphology: "Large tropical tree over 40 metres tall with pronounced buttress roots.",
    fruit: "Small fruits consumed by fish.",
    habitat: "Floodplain forest around the Yahuarcaca wetlands.",
    fishCommonNames: ["palometa", "gamitana", "sardinas", "lisas"],
    ecologicalFunction: "A locally documented source of fruit for floodplain fish.",
    culturalSignificance: "The TIKÀ poster describes a local ceremonial use of its fallen branches.",
    sourceIds: ["pepeaderos-yahuarcaca"],
  },
  {
    id: "punga",
    spanishName: "Punga / Invira",
    indigenousName: "Íwira",
    scientificName: "Pseudobombax munguba",
    morphology: "Floodplain tree whose mature red fruit opens to release cotton-covered seeds.",
    fruit: "Red mature fruit opens; cotton-like fibres surround the dispersed seeds.",
    habitat: "Lower floodplain terraces and chuquiales.",
    fishCommonNames: ["sardinas", "palometas", "sabaletas", "lisas"],
    ecologicalFunction: "Seeds are eaten by locally named fish; the poster associates this tree with the inundated forest.",
    sourceIds: ["pepeaderos-yahuarcaca"],
  },
  {
    id: "insira",
    spanishName: "Insira",
    indigenousName: "Íriwáma chíckü",
    scientificName: "Maclura tinctoria",
    morphology: "Rough-barked tree with milky latex and textured yellowish mature fruits.",
    fruit: "Yellowish, textured fruit eaten by fish.",
    habitat: "Mainly lower floodplain terraces.",
    fishCommonNames: ["sábalo", "sabaleta", "palometa", "yaraquí", "picalón", "lisas"],
    ecologicalFunction: "Fruit provides food for fish in floodplain habitat.",
    culturalSignificance: "The TIKÀ poster records medicinal uses of its milky latex.",
    sourceIds: ["pepeaderos-yahuarcaca"],
  },
  {
    id: "tamara",
    spanishName: "Tamara",
    indigenousName: "Tãmara tépüüne",
    scientificName: "Crataeva tapia",
    morphology: "Tree or shrub with textured fruits and edible, sweet-tart pulp.",
    fruit: "Rough-textured fruits with edible pulp.",
    habitat: "Mainly lower floodplain terraces.",
    fishCommonNames: ["bacú", "gamitana", "paco", "sábalo", "sabaleta", "lisas"],
    ecologicalFunction: "Fruits provide food for locally named fish.",
    sourceIds: ["pepeaderos-yahuarcaca"],
  },
  {
    id: "hubo",
    spanishName: "Hubo / Uvo",
    indigenousName: "Yõmerü",
    scientificName: "Spondias mombin",
    morphology: "Large floodplain tree with yellow edible fruits.",
    fruit: "Yellow fruit eaten by fish; Seres y Saberes also describes fruit for other forest animals.",
    habitat: "Higher floodplain terraces; also recorded on lower terraces and river margins in Seres y Saberes.",
    floweringFruiting: "Seres y Saberes reports flowering generally February–May and fruit ripening May–October, often during falling or low water. These are not fixed annual dates.",
    fishCommonNames: ["sábalo", "piraña roja", "piraña blanca"],
    ecologicalFunction: "Fruit is recorded as food for the locally named fish; the precise month of fish feeding here is not established.",
    culturalSignificance: "The TIKÀ poster records edible fruits and medicinal use of the bark.",
    sourceIds: ["pepeaderos-yahuarcaca", "seres-y-saberes"],
  },
  {
    id: "bacuri",
    spanishName: "Bacurí",
    indigenousName: "Pokurí",
    scientificName: "Garcinia sp.",
    morphology: "Tree with round fruit; the TIKÀ poster identifies only the genus.",
    fruit: "Round floating fruit with edible white pulp.",
    habitat: "Floodplain habitat around the Yahuarcaca lakes.",
    fishCommonNames: ["sábalo", "sabaleta", "gamitana", "paco", "sardinas"],
    ecologicalFunction: "Floating fruit provides food for fish; a species-level identification is not established.",
    culturalSignificance: "The TIKÀ poster describes the resin as medicinal.",
    sourceIds: ["pepeaderos-yahuarcaca"],
  },
];

export const botanicalRenderSlots: Record<string, { video: string; poster: string }> =
  Object.fromEntries(pepeaderos.map(plant => [plant.id, { video: "", poster: "" }]));

/**
 * A link between a fish mesh and a locally documented common name is only a
 * browsing aid. The unidentified piranha mesh cannot be identified as the
 * poster's "piraña roja" or "piraña blanca".
 */
export const displayedFishLinks: Record<string, { plantIds: readonly string[]; caveat: string }> = {
  "fish-a": {
    plantIds: ["hubo"],
    caveat: "The TIKÀ poster records red and white piranhas eating Hubo fruit. The displayed piranha model is species-undetermined and is not identified as either of those fish.",
  },
};

export const seasonalEcology = [
  {
    id: "rising",
    months: "around November–December",
    detail: "River water begins to reconnect channels, lakes and floodplain forest. Seres y Saberes describes Timareo flowering as the water starts to rise, with fruit developing as the forest begins to flood.",
    sourceIds: ["calendario-ecologico-yahuarcaca", "seres-y-saberes"],
  },
  {
    id: "high",
    months: "around January–May",
    detail: "Inundated forest offers fish food, refuge and reproductive habitat. The TIKÀ poster describes fruit-eating fish and their role in seed dispersal; it does not provide a species-by-month fish schedule.",
    sourceIds: ["calendario-ecologico-yahuarcaca", "pepeaderos-yahuarcaca"],
  },
  {
    id: "falling",
    months: "around June–July",
    detail: "As the flood pulse recedes, connections and available aquatic habitats change. Seres y Saberes describes Hubo fruits ripening over a broader May–October period; local fish-feeding dates are not specified.",
    sourceIds: ["calendario-ecologico-yahuarcaca", "seres-y-saberes"],
  },
  {
    id: "low",
    months: "around August–October",
    detail: "Lower water exposes more ground and alters access between channels and lakes. Fishing and cultivation follow seasonal conditions documented by the community-authored calendar, without fixed annual dates.",
    sourceIds: ["calendario-ecologico-yahuarcaca"],
  },
] as const;

export const reciprocityConclusion =
  "The forest nourishes the fish.\nThe fish regenerate the forest.\nAn ecology sustained through reciprocity and generations of care.";
