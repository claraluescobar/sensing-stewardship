/**
 * The public processing manifest is produced by scripts/satellite/process_s2.py.
 * The editorial chapter holds each actual monthly composite in chronological
 * order. Missing months are gaps, never copies of neighbouring observations.
 */
export const satelliteRoot = "/projects/amphibious-territories/satellite";
export const satelliteManifestPath = `${satelliteRoot}/metadata/manifest.json`;

export type SatelliteFrame = {
  month: string;
  label: string;
  status: string;
  files: { rgb?: string; mono?: string; water?: string };
  dates_used_in_composite: string[];
  valid_pixel_fraction?: number;
  missing_pixel_fraction?: number;
  timeline: { t_start: number; t_end: number; season_phase: string };
};
