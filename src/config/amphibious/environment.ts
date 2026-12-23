export type MaterialProfile = {
  roughness: number;
  metalness: number;
  reflectivity: number;
  clearcoat: number;
  clearcoatRoughness: number;
};

export type MaterialKey = "bark" | "wetBark" | "foliage" | "fish" | "fruit" | "seed" | "ground";

export type EnvironmentConfig = {
  fogDensity: number;
  exposure: number;
  lightIntensity: number;
  beamIntensity: number;
  water: {
    tint: string;
    opacity: number;
    reflection: number;
    ripple: number;
  };
  materials: Record<MaterialKey, MaterialProfile>;
};

export const materialLabels: Record<MaterialKey, string> = {
  bark: "Charcoal bark",
  wetBark: "Wet roots & roots",
  foliage: "Olive foliage",
  fish: "Silver fish scales",
  fruit: "Hanging fruit",
  seed: "Seed",
  ground: "Wet mud & banks",
};

export const defaultEnvironment: EnvironmentConfig = {
  fogDensity: 0.021,
  exposure: 1.08,
  lightIntensity: 4.2,
  beamIntensity: 0.55,
  water: {
    tint: "#07100d",
    opacity: 0.88,
    reflection: 0.92,
    ripple: 0.85,
  },
  materials: {
    bark: { roughness: 0.82, metalness: 0.04, reflectivity: 0.25, clearcoat: 0.08, clearcoatRoughness: 0.6 },
    wetBark: { roughness: 0.24, metalness: 0.16, reflectivity: 0.85, clearcoat: 1, clearcoatRoughness: 0.12 },
    foliage: { roughness: 0.54, metalness: 0.02, reflectivity: 0.35, clearcoat: 0.12, clearcoatRoughness: 0.45 },
    fish: { roughness: 0.4, metalness: 0.6, reflectivity: 0.68, clearcoat: 0.32, clearcoatRoughness: 0.36 },
    fruit: { roughness: 0.5, metalness: 0.05, reflectivity: 0.4, clearcoat: 0.3, clearcoatRoughness: 0.35 },
    seed: { roughness: 0.58, metalness: 0.04, reflectivity: 0.35, clearcoat: 0.2, clearcoatRoughness: 0.4 },
    ground: { roughness: 0.52, metalness: 0.12, reflectivity: 0.55, clearcoat: 0.4, clearcoatRoughness: 0.35 },
  },
};
