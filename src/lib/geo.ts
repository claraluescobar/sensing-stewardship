export const WGS84_RADIUS = 6_378_137;

const GRATICULE_LEVELS: Array<{ minHeight: number; interval: number }> = [
  { minHeight: 25_000_000, interval: 30 },
  { minHeight: 10_000_000, interval: 15 },
  { minHeight: 4_000_000, interval: 10 },
  { minHeight: 1_500_000, interval: 5 },
  { minHeight: 600_000, interval: 2 },
  { minHeight: 250_000, interval: 1 },
  { minHeight: 80_000, interval: 0.5 },
  { minHeight: 0, interval: 0.25 },
];

export function getGraticuleInterval(height: number): number {
  for (const level of GRATICULE_LEVELS) {
    if (height >= level.minHeight) {
      return level.interval;
    }
  }
  return 0.25;
}

export function getVisibleSpan(height: number): number {
  const radius = WGS84_RADIUS;
  const safeHeight = Math.max(0, height);
  const horizon = Math.acos(radius / (radius + safeHeight));
  return (horizon * 180) / Math.PI;
}

export function normalizeLongitude(longitude: number): number {
  return ((((longitude + 180) % 360) + 360) % 360) - 180;
}

export function angularDifference(longitude: number, center: number): number {
  return normalizeLongitude(longitude - center);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function smoothstep(edge0: number, edge1: number, value: number): number {
  if (edge0 === edge1) {
    return value < edge0 ? 0 : 1;
  }
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function pad(value: number, length = 2): string {
  return String(Math.floor(Math.abs(value))).padStart(length, "0");
}

export function formatLatitude(
  latitude: number,
  precision: "minute" | "degree" = "minute",
): string {
  const hemisphere = latitude < 0 ? "S" : "N";
  const absolute = Math.abs(latitude);

  if (precision === "degree") {
    return `${absolute.toFixed(1)}°${hemisphere}`;
  }

  const degrees = Math.floor(absolute);
  const minutes = Math.floor((absolute - degrees) * 60);
  return `${pad(degrees)}°${pad(minutes)}′${hemisphere}`;
}

export function formatLongitude(
  longitude: number,
  precision: "minute" | "degree" = "minute",
): string {
  const normalized = normalizeLongitude(longitude);
  const hemisphere = normalized < 0 ? "W" : "E";
  const absolute = Math.abs(normalized);

  if (precision === "degree") {
    return `${absolute.toFixed(1)}°${hemisphere}`;
  }

  const degrees = Math.floor(absolute);
  const minutes = Math.floor((absolute - degrees) * 60);
  return `${pad(degrees, 3)}°${pad(minutes)}′${hemisphere}`;
}

export function formatGridLabel(
  value: number,
  axis: "latitude" | "longitude",
): string {
  if (Math.abs(value) < 0.0001) {
    return "0°";
  }

  const absolute = Math.abs(value);
  const rounded = Math.round(absolute * 100) / 100;
  const decimals = Number.isInteger(rounded)
    ? 0
    : Number.isInteger(rounded * 10)
      ? 1
      : 2;
  const suffix =
    axis === "latitude" ? (value > 0 ? "N" : "S") : value > 0 ? "E" : "W";

  return `${rounded.toFixed(decimals)}°${suffix}`;
}

export function formatAltitude(meters: number): string {
  if (!Number.isFinite(meters)) {
    return "—";
  }

  if (meters >= 1_000) {
    return `${Math.round(meters / 1_000).toLocaleString("en-US")} KM`;
  }

  return `${Math.round(meters).toLocaleString("en-US")} M`;
}

export function formatHeading(radians: number): string {
  const degrees = ((radians * 180) / Math.PI + 360) % 360;
  return `${String(Math.round(degrees)).padStart(3, "0")}°`;
}
