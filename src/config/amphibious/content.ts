import { seasonalEcology } from "./ecology";

export const PROJECT_PATH = "/projects/amphibious-territories";

export const earthObservation = {
  assetId: "satellite-analysis",
  location: "Yahuarcaca, Amazonas, Colombia",
  date: "",
  source: "",
};

export const exhibition = {
  title: "Amphibious Territories",
  introTitle: "Living with the Pulse of the Water",
  subtitle: "The living ecological calendar",
  location: "Yahuarcaca, Amazonas, Colombia",
  index: "Sensing Stewardship",
  introduction: "What becomes of a forest when the river rises? In Yahuarcaca, the seasonal movement of water is the starting point for an inquiry into the relationships between lagoon, forest and community.",
  reconstructionNotice: "Illustrative seasonal water levels · not measured at Yahuarcaca",
  fallback: "The spatial reconstruction is unavailable here. Explore the seasonal notes and sources below.",
  introSeconds: 2.4,
  introHoldSeconds: 1.5,
  phases: [
    { name: "Rising waters", local: "Aguas en ascenso", months: seasonalEcology[0].months, note: seasonalEcology[0].detail },
    { name: "High waters", local: "Aguas altas", months: seasonalEcology[1].months, note: seasonalEcology[1].detail },
    { name: "Falling waters", local: "Aguas en descenso", months: seasonalEcology[2].months, note: seasonalEcology[2].detail },
    { name: "Low waters", local: "Aguas bajas", months: seasonalEcology[3].months, note: seasonalEcology[3].detail },
  ],
};

export type Source = {
  id: string;
  title: string;
  publicationTitle?: string;
  supplementaryTitle?: string;
  citation?: string;
  note?: string;
  href?: string;
  linkLabel?: string;
  portrait?: string;
  biography?: string;
  approvedQuote?: string;
  affiliation?: string;
};

// Publication gate: keep draft contributor identities, portraits, quotes, testimonies
// and acknowledgements OUT of this public config until consent and editorial review
// are complete. Likewise, add bibliographic entries only after source verification.
export const sources: { title: string; description?: string; entries: Source[] }[] = [
  { title: "Local and Indigenous communities", entries: [] },
  { title: "Individual knowledge contributors", entries: [] },
  { title: "Scientific and cultural research", entries: [] },
  {
    title: "Knowledge contributors & acknowledgements",
    // Personal names, roles and wording published after confirmation and review;
    // acknowledgement does not imply formal collaboration or endorsement.
    entries: [
      {
        id: "santiago-duque",
        title: "Prof. Santiago R. Duque",
        affiliation: "Associate Professor and Coordinator of the Amazonian Limnology Research Group and the Wetland Management Laboratory.",
        biography: "Instituto Amazónico de Investigaciones (IMANI), Universidad Nacional de Colombia, Sede Amazonia.",
        note: "Acknowledged for providing scientific and biocultural research documentation informing the ecological interpretation of Yahuarcaca.",
      },
      {
        id: "georgina-rubio",
        title: "Georgina Rubio Vargas",
        affiliation: "Community knowledge contributor and co-author of Seres y Saberes (2026).",
        note: "Acknowledged for her guidance during the field visit to La Milagrosa and for sharing knowledge of local ecological stewardship practices.",
      },
      {
        id: "local-ecological-stewardship",
        title: "Local ecological stewardship",
        note: "Acknowledgement of the Magütá (Tikuna), Cocama and Yagua communities of Yahuarcaca and the Organización de Pescadores Artesanales TIKÀ, whose ongoing practices of ecological stewardship inform this exhibition.",
      },
    ],
  },
  {
    title: "Research and documentation",
    entries: [
      {
        id: "escuela-de-pesca",
        title: "De Los Ríos-Anzola, J., Mayorga-Borja, L., Buitrago-Ospina, A. & Pérez-Cubillos, C. (2024)",
        publicationTitle: "Diseño participativo para la gobernanza ambiental: Una escuela de pesca en la Amazonia.",
        citation: "Bitácora Urbano Territorial, 34(3), 84–96.",
        note: "Reference for seasonal water-level fluctuations, aquatic biodiversity, participatory environmental governance and the work of TIKÀ.",
        href: "https://doi.org/10.15446/bitacora.v34n3.115057",
      },
      {
        id: "memoria-ambiental-tikuna",
        title: "Santos Angarita, A., Cassú Camps, E., Pérez Rúa, M. & Duque, S. R. (2013)",
        publicationTitle: "Memoria ambiental de los Tikuna en los lagos de Yahuarcaca (Amazonia colombiana).",
        citation: "Revista Colombia Amazónica, 6, 41–67.",
        note: "Reference for Indigenous environmental memory, historical ecological transformations and the hydrological characteristics of the lagoon system.",
        href: "https://www.sinchi.org.co/files/publicaciones/revista/pdf/6/4%20memoria%20ambiental%20de%20los%20tikuna%20en%20los%20lagos%20yahuarcaca%20amazonia%20colombiana.pdf",
      },
      {
        id: "frutas-para-peces",
        title: "Universidad Nacional de Colombia (2024)",
        publicationTitle: "Talar el bosque y perder la comida: deforestación en Amazonas impacta la alimentación de pueblos indígenas.",
        citation: "Agencia de Noticias UNAL, 22 August 2024.",
        note: "Reference for the Frutas para peces initiative, native fruit-bearing trees, fish nutrition, seed dispersal and Indigenous food security.",
        href: "https://agenciadenoticias.unal.edu.co/detalle/talar-el-bosque-y-perder-la-comida-deforestacion-en-amazonas-impacta-la-alimentacion-de-pueblos-indigenas",
      },
      {
        id: "yahuarcaca-connectivity",
        title: "Universidad Nacional de Colombia (2025)",
        publicationTitle: "Río Amazonas pierde conexión con Yahuarcaca y amenaza migración de peces.",
        citation: "Agencia de Noticias UNAL, 8 August 2025.",
        note: "Reference for the changing course of the Amazon, declining hydrological connectivity and the ecological consequences for migratory fish and flooded forests.",
        href: "https://agenciadenoticias.unal.edu.co/detalle/rio-amazonas-pierde-conexion-con-yahuarcaca-y-amenaza-migracion-de-peces",
      },
      {
        id: "piva-2023",
        title: "Ministerio de Ambiente y Desarrollo Sostenible — Visión Amazonía (2023)",
        publicationTitle: "Ejecución de proyectos PIVA 2023.",
        note: "Documentation of the TIKÀ environmental governance initiative, pepeadero nurseries, floodplain restoration and community participation, including La Milagrosa.",
        href: "https://visionamazonia.minambiente.gov.co/content/uploads/2023/06/Ejecucion_proyectos_PIVA_2023-1.pdf#page=183",
      },
    ],
  },
  {
    title: "Ecological research & biocultural knowledge",
    description: "Primary references informing the ecological calendar, botanical catalogue, seasonal simulation and relationships between floodplain vegetation and aquatic biodiversity.",
    entries: [
      {
        id: "humedales-tarapoto",
        title: "Trujillo & Duque (Eds.) (2014)",
        publicationTitle: "Los humedales de Tarapoto: aportes al conocimiento sobre su biodiversidad y uso.",
        note: "Research on the biodiversity and ecology of the Tarapoto wetlands, a separate Amazonian floodplain system.",
        href: "https://isbn.cloud/en/9789588554358/los-humedales-de-tarapoto-aportes-al-conocimiento-sobre-su-biodiversidad-y-uso/",
        linkLabel: "Publication record",
      },
      {
        id: "seres-y-saberes",
        title: "Parente-Fernández et al. (2026)",
        publicationTitle: "Seres y Saberes — Habitantes de nuestro territorio.",
        citation: "Fundación Grupo Proa.",
        supplementaryTitle: "Seres y Saberes — Carátula.",
      },
      {
        id: "pepeaderos-yahuarcaca",
        title: "Organización TIKÀ (2023)",
        publicationTitle: "Relevancia de los pepeaderos en la várzea de la quebrada y lagos de Yahuarcaca (Leticia, Amazonas).",
        note: "Community-authored poster documenting more than 106 locally recognised pepeaderos and 24 locally named fish that consume fruits and seeds in Yahuarcaca. Original document retained privately; not hosted on this site.",
      },
      {
        id: "calendario-ecologico-yahuarcaca",
        title: "",
        publicationTitle: "Calendario ecológico de los Lagos de Yahuarcaca.",
        note: "Community-authored calendar created with knowledge holders from the seven communities of Yahuarcaca; illustrated by Lulu Victoria-Lacy. Seasonal phases are approximate and vary between years. Original calendar retained privately; the link below is contextual reporting, not the calendar PDF.",
        href: "https://agenciadenoticias.unal.edu.co/detalle/calendario-indigena-revela-desajuste-en-los-ciclos-del-rio-amazonas",
        linkLabel: "Read about the calendar",
      },
      {
        id: "pulsos-del-agua",
        title: "Montoya Galvis, Juanita (Ed.) (2026)",
        publicationTitle: "Pulsos del agua: un acercamiento integrado a la Leticia anfibia.",
        citation: "Editorial Universidad Nacional de Colombia, Bogotá.",
        note: "Principal research reference for the seasonal dynamics of Yahuarcaca, amphibious landscapes, ecological calendars, situated knowledge and relationships between Indigenous communities and the flooded forest.",
        href: "https://portaldelibros.unal.edu.co/gpd-pulsos-de-agua-9786285032912-6ae39f0fd12f7.html",
      },
    ],
  },
  {
    title: "Artistic direction and field documentation",
    entries: [{
      id: "artistic-direction",
      title: "Clara Schmelter de Escobar",
      note: "Concept, field documentation, artistic direction, audiovisual composition and computational reconstruction.",
    }],
  },
  { title: "Environmental datasets", entries: [{
    id: "sentinel-2-yahuarcaca",
    title: "Copernicus Sentinel-2 Level-2A · Yahuarcaca monthly observations (2025–2026)",
    note: "Contains modified Copernicus Sentinel data 2025–2026, processed by Sensing Stewardship from the public Element 84 Earth Search STAC collection sentinel-2-c1-l2a. Cloud/shadow-masked monthly composites retain actual observation dates and mark missing pixels; NDWI shows optically detected open water, not forest inundation or water depth. Processing methods, scene IDs and data gaps are recorded in the satellite metadata.",
    href: "https://earth-search.aws.element84.com/v1",
  }] },
  { title: "3D asset creators and licences", entries: [
    { id: "procedural-assets", title: "Mixed procedural and botanical exhibition assets", note: "Procedural fallbacks remain alongside approved Poly Haven botanical models and photographic PBR textures. External models are illustrative morphological proxies, not evidence of local species occurrence." },
    {
      id: "ceiba-valery-li",
      title: "Valery.Li — Ceiba Pentandra Tree",
      note: "CC BY 4.0 (confirmed in the supplied GLB metadata). Original model: Ceiba pentandra; a possible geometric foundation for a future Punga (Pseudobombax munguba) reconstruction, not a model or identification of that species. Not yet used in the interactive scene. Any later modifications will be credited to Sensing Stewardship alongside the original creator.",
      href: "https://sketchfab.com/3d-models/ceiba-pentandra-tree-9142b8f06e384f1c9554c9b10da79d2a",
    },
    {
      id: "strangler-fig-tevy",
      title: "Tevy — Strangler Fig",
      note: "CC0 1.0 (confirmed in the supplied GLB metadata and source listing). Original strangler-fig model, not identified as Ficus trigona; a possible geometric foundation for a future Renaco reconstruction. Not yet used in the interactive scene. Any later modifications will be credited to Sensing Stewardship.",
      href: "https://tevy.dev/models/strangler-fig",
    },
  ] },
  { title: "Open-source libraries", entries: [
    { id: "three", title: "Three.js · MIT", href: "https://threejs.org/" },
    { id: "cesium", title: "CesiumJS · Apache-2.0", href: "https://cesium.com/platform/cesiumjs/" },
    { id: "next", title: "Next.js · MIT", href: "https://nextjs.org/" },
  ] },
];
