import { DEFAULT_VIEW_HEIGHT } from "@/config/visuals";

function envNumber(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export type Project = {
  slug: string;
  name: string;
  kicker: string;
  location: string;
  preview: string;
  description: string;
  latitude: number;
  longitude: number;
  camera: {
    range: number;
    pitch: number;
    heading: number;
    duration: number;
  };
};

export const LA_MILAGROSA: Project = {
  slug: "amphibious-territories",
  name: "La Milagrosa",
  kicker: "Amphibious Territories",
  location: "Yahuarcaca, Amazonas, Colombia",
  preview:
    "Field notes from the floodplain forests of the Colombian Amazon, where water, land and care move with the seasons.",
  description:
    "La Milagrosa is a riparian community in the floodplain territories of Yahuarcaca, near Leticia in the Colombian Amazon. The case study follows the ways people live with, and care for, a landscape that is alternately land and water.",
  // The exact location is intentionally configurable. The default is an
  // approximate point near Leticia and the Yahuarcaca floodplain.
  latitude: envNumber(process.env.NEXT_PUBLIC_PROJECT_LAT, -4.214),
  longitude: envNumber(process.env.NEXT_PUBLIC_PROJECT_LON, -69.942),
  camera: {
    range: 420_000,
    pitch: -0.62,
    heading: 0.22,
    duration: 5.4,
  },
};

export const DEFAULT_VIEW = {
  latitude: 4,
  longitude: -64,
  height: DEFAULT_VIEW_HEIGHT,
  heading: 0,
  pitch: -Math.PI / 2,
  roll: 0,
};
