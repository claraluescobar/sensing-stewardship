import defaults from "./scene.json";
import type { EnvironmentConfig } from "./environment";

export type Vec3 = [number, number, number];
export type SceneObject = {
  id: string;
  kind: "tree" | "plant" | "fish" | "fruit" | "seed" | "landscape" | "moth" | "snake";
  species?: string;
  asset?: string;
  render?: "mesh" | "particles";
  position: Vec3;
  rotation: Vec3;
  scale: number;
  particles: { size: number; density: number; color: string; scatter: number };
  foliage?: number[];
  canopyGrowth?: number[];
  flowering?: [number, number];
  stageAssets?: { from: number; asset: string }[];
  swim?: { path: Vec3[]; cycles: number; depth: [number, number]; feedingAt?: number; feedingTarget?: string };
  fall?: { parent?: string; attachment: Vec3; appear: number; release: number; mode: "float" | "sink" | "consume"; drift: [number, number]; consumer?: string; consumedAt?: number };
};
export type SceneConfig = {
  duration: number;
  water: { min: number; max: number; levels: number[]; wave: number };
  camera: { position: Vec3; target: Vec3 }[];
  objects: SceneObject[];
  environment: EnvironmentConfig;
};

export const defaultScene = defaults as SceneConfig;

export function seasonalValue(samples: number[], progress: number) {
  const position = Math.max(0, Math.min(1, progress)) * (samples.length - 1);
  const index = Math.floor(position);
  const fraction = position - index;
  return samples[index] + ((samples[index + 1] ?? samples[index]) - samples[index]) * fraction * fraction * (3 - 2 * fraction);
}
