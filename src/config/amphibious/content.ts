export const PROJECT_PATH = "/projects/amphibious-territories";

export const exhibition = {
  title: "Amphibious Territories",
  subtitle: "The living ecological calendar",
  location: "Yahuarcaca, Amazonas, Colombia",
  index: "Sensing Stewardship / Project 01",
  introduction: "What becomes of a forest when the river rises? In Yahuarcaca, the seasonal movement of water is the starting point for an inquiry into the relationships between lagoon, forest and community.",
  prototypeNotice: "Research prototype",
  mediaNotice: "Illustrative sequence · documentary footage in production",
  reconstructionNotice: "Research prototype · Illustrative reconstruction · timing and identities pending verification",
  sourcesNotice: "Research prototype — this exhibition is a work in progress. Names, seasonal timing, spatial geometry and ecological relationships are illustrative unless a verified source is cited. Nothing here should be read as confirmed ecological or community knowledge.",
  fallback: "The spatial reconstruction is unavailable here. Explore the seasonal notes and sources below.",
  introSeconds: 12,
  phases: [
    { name: "Rising waters", local: "Aguas en ascenso", note: "Follow the waterline as it moves through the exposed roots." },
    { name: "High waters", local: "Aguas altas", note: "Look beneath the canopy at the space temporarily occupied by water." },
    { name: "Falling waters", local: "Aguas en descenso", note: "Watch the shoreline reappear as the water recedes." },
    { name: "Low waters", local: "Aguas bajas", note: "The exposed ground invites questions about how the lagoon is lived with and cared for. Field accounts are forthcoming." },
  ],
};

export type Source = {
  id: string;
  title: string;
  note?: string;
  href?: string;
  portrait?: string;
  biography?: string;
  approvedQuote?: string;
  affiliation?: string;
};

export const sources: { title: string; entries: Source[] }[] = [
  { title: "Local and Indigenous communities", entries: [{ id: "community", title: "Yahuarcaca and La Milagrosa", note: "Acknowledgements will be added after review and approval. No community names or testimonies are presented as verified research." }] },
  { title: "Individual knowledge contributors", entries: [{ id: "contributors-pending", title: "Contributors pending consent", note: "No contributor names, portraits, quotations or biographies are published until review and consent are complete." }] },
  { title: "Scientific and cultural research", entries: [{ id: "pulsos-del-agua", title: "Pulsos del agua: un acercamiento integrado a la Leticia anfibia (2026)", note: "Bibliographic details and access link pending confirmation. Not yet cited as verified evidence." }] },
  { title: "Field documentation and artistic interpretation", entries: [
    { id: "prototype", title: "Research prototype status", note: "This exhibition is an early research prototype. The scene, seasonal phases, species entries and spatial relationships are illustrative mockups prepared for review, not field observations or verified ecological data." },
    { id: "reconstruction", title: "Illustrative spatial reconstruction", note: "Procedural geometry and seasonal timing are exhibition mockups, not field observations. Species remain unidentified and unverified." },
  ] },
  { title: "Environmental datasets", entries: [{ id: "datasets-pending", title: "No environmental datasets cited yet", note: "Water levels, rainfall, species ranges and seasonal dates have not yet been sourced or verified." }] },
  { title: "3D asset creators and licences", entries: [{ id: "procedural-assets", title: "Procedural exhibition assets only", note: "No external 3D models, point clouds, audio recordings or documentary footage are currently bundled. All visible geometry and animation are generated in code; media slots are intentionally silent or illustrated." }] },
  { title: "Open-source libraries", entries: [
    { id: "three", title: "Three.js · MIT", href: "https://threejs.org/" },
    { id: "cesium", title: "CesiumJS · Apache-2.0", href: "https://cesium.com/platform/cesiumjs/" },
    { id: "next", title: "Next.js · MIT", href: "https://nextjs.org/" },
  ] },
];
