import * as T from "three";
import type { EnvironmentConfig, MaterialKey } from "@/config/amphibious/environment";
import type { TextureSet } from "./textures";
import { patchPerimeterFade } from "./boundary";

export type Uniform<T> = { value: T };
export type DissolveUniform = Uniform<number>;

export type SharedUniforms = {
  uTime: Uniform<number>;
  uWaterLevel: Uniform<number>;
  uGroundDryness: Uniform<number>;
};

export type SeasonalUniforms = {
  uFoliage: Uniform<number>;
  uCanopyGrowth: Uniform<number>;
};

export type PhotographicSurface = {
  color: T.Texture;
  normal: T.Texture;
  arm: T.Texture;
};

export type PhotographicSurfaces = {
  bark?: PhotographicSurface;
  ground?: PhotographicSurface;
};

const NOISE_GLSL = `
float amHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float amNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(amHash(i + vec3(0.0, 0.0, 0.0)), amHash(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(amHash(i + vec3(0.0, 1.0, 0.0)), amHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(amHash(i + vec3(0.0, 0.0, 1.0)), amHash(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(amHash(i + vec3(0.0, 1.0, 1.0)), amHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}
`;

type EnhanceOptions = {
  dissolve: DissolveUniform;
  time: Uniform<number>;
  sway?: number;
  seasonal?: SeasonalUniforms;
  edgeColor?: string;
  edgeStrength?: number;
  colorGrade?: "olive" | "bark";
  ground?: boolean;
  waterLevel?: Uniform<number>;
  dryness?: Uniform<number>;
};

export function enhanceMaterial(material: T.MeshPhysicalMaterial, options: EnhanceOptions) {
  const sway = options.sway ?? 0;
  const edgeColor = new T.Color(options.edgeColor ?? "#c9d4c8");
  const edgeStrength = options.edgeStrength ?? 1.35;
  const staticFoliage = { value: 1 };
  const staticGrowth = { value: 1 };
  const staticWaterLevel = { value: -100 };
  const staticDryness = { value: 0 };
  material.onBeforeCompile = shader => {
    shader.uniforms.uDissolve = options.dissolve;
    shader.uniforms.uTime = options.time;
    shader.uniforms.uAmWaterLevel = options.waterLevel ?? staticWaterLevel;
    shader.uniforms.uAmGroundDryness = options.dryness ?? staticDryness;
    shader.uniforms.uSway = { value: sway };
    shader.uniforms.uEdgeColor = { value: edgeColor };
    shader.uniforms.uEdgeStrength = { value: edgeStrength };
    shader.uniforms.uFoliage = options.seasonal?.uFoliage ?? staticFoliage;
    shader.uniforms.uCanopyGrowth = options.seasonal?.uCanopyGrowth ?? staticGrowth;

    shader.vertexShader = `uniform float uTime;\nuniform float uSway;\nuniform float uCanopyGrowth;\nvarying vec3 vAmWorldPos;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 amInstancePos = instanceMatrix[3].xyz;
        float amPhase = amInstancePos.x * 0.37 + amInstancePos.z * 0.29 + amInstancePos.y * 0.21;
        float amSwayAmount = sin(uTime * 0.68 + amPhase) * 0.045 + sin(uTime * 1.37 + amPhase * 1.7) * 0.017;
        transformed.x += amSwayAmount * uSway * (0.3 + position.y * 1.1);
        transformed.z += amSwayAmount * 0.72 * uSway * (0.3 + position.y * 1.1);
      #endif
      transformed.xz *= mix(0.86, 1.0, uCanopyGrowth);
      transformed.y *= mix(0.82, 1.0, uCanopyGrowth);
      #ifdef USE_INSTANCING
        vec4 amLocal = instanceMatrix * vec4(transformed, 1.0);
      #else
        vec4 amLocal = vec4(transformed, 1.0);
      #endif
      vAmWorldPos = (modelMatrix * amLocal).xyz;`,
    );

    shader.fragmentShader = `uniform float uDissolve;\nuniform float uTime;\nuniform float uSway;\nuniform float uEdgeStrength;\nuniform vec3 uEdgeColor;\nuniform float uFoliage;\nuniform float uAmWaterLevel;\nuniform float uAmGroundDryness;\nvarying vec3 vAmWorldPos;\n${NOISE_GLSL}\n` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <clipping_planes_fragment>",
      `#include <clipping_planes_fragment>
      float amDissolveNoise = amNoise(vAmWorldPos * 3.15 + vec3(0.0, 0.0, 0.0));
      if (uDissolve > 0.001 && amDissolveNoise < uDissolve) discard;`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      diffuseColor.rgb *= mix(vec3(0.8, 0.79, 0.7), vec3(1.0), uFoliage);
      ${options.colorGrade ? `float amLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(amLuma), ${options.colorGrade === "olive" ? "0.52" : "0.34"});
      diffuseColor.rgb *= ${options.colorGrade === "olive" ? "vec3(0.88, 0.91, 0.73)" : "vec3(0.94, 0.83, 0.7)"};` : ""}
      ${options.ground ? `
      // World-space sediment variation breaks the tiled map into irregular damp
      // and drier soil patches with decomposing leaf litter and fine grit.
      vec2 amGroundXZ = vAmWorldPos.xz;
      float amGroundLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(amGroundLuma) * vec3(1.04, 0.96, 0.88), 0.46);
      float amMacro = amNoise(vec3(amGroundXZ * 0.17, 1.37)) * 0.62 + amNoise(vec3(amGroundXZ * 0.53, 4.21)) * 0.38;
      float amPatch = smoothstep(0.36, 0.68, amMacro);
      float amMid = amNoise(vec3(amGroundXZ * 1.9, 7.7));
      float amGrit = amNoise(vec3(amGroundXZ * 11.5, 2.3));
      float amLitter = smoothstep(0.7, 0.84, amNoise(vec3(amGroundXZ * 4.6, 9.1)));
      vec3 amMudTone = mix(vec3(0.94, 0.88, 0.78), vec3(0.40, 0.39, 0.38), amPatch);
      amMudTone *= 0.8 + amMid * 0.28;
      amMudTone *= 0.86 + amGrit * 0.26;
      diffuseColor.rgb *= amMudTone;
      diffuseColor.rgb += vec3(0.032, 0.025, 0.016) * amLitter * (1.0 - amPatch * 0.45);
      // Receding water leaves a narrowing damp band just above the waterline;
      // the newly exposed terrace progressively dries lighter and more matte.
      float amAboveWater = max(0.0, vAmWorldPos.y - uAmWaterLevel);
      float amWetWidth = mix(1.25, 0.42, uAmGroundDryness);
      float amWetBand = (1.0 - smoothstep(0.0, amWetWidth, amAboveWater)) * mix(1.0, 0.78, uAmGroundDryness);
      float amDryExposure = (1.0 - amWetBand) * smoothstep(0.0, 0.6, amAboveWater);
      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.66, 0.70, 0.67), amWetBand * 0.78);
      diffuseColor.rgb *= mix(vec3(1.0), vec3(1.17, 1.10, 0.99), amDryExposure * mix(0.22, 0.9, uAmGroundDryness));
      ` : ""}
      float amBelowWater = smoothstep(0.0, 0.16, uAmWaterLevel - vAmWorldPos.y);
      if (amBelowWater > 0.001) {
        float amSubmergeDepth = clamp((uAmWaterLevel - vAmWorldPos.y) / 3.4, 0.0, 1.0);
        vec3 amWaterTint = mix(vec3(0.7, 0.78, 0.7), vec3(0.25, 0.33, 0.29), amSubmergeDepth);
        diffuseColor.rgb *= mix(vec3(1.0), amWaterTint, amBelowWater * (0.35 + 0.55 * amSubmergeDepth));
      }`,
    );
    if (options.ground) {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor * mix(0.72, 1.14, amPatch) + (amGrit - 0.5) * 0.16, 0.4, 1.0);
        roughnessFactor = clamp(mix(roughnessFactor, roughnessFactor * 0.48, amWetBand)
          + amDryExposure * uAmGroundDryness * 0.1, 0.28, 1.0);`,
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        float amBumpH = amNoise(vec3(amGroundXZ * 15.0, 3.0));
        vec2 amBump = vec2(
          amNoise(vec3((amGroundXZ + vec2(0.055, 0.0)) * 15.0, 3.0)) - amBumpH,
          amNoise(vec3((amGroundXZ + vec2(0.0, 0.055)) * 15.0, 3.0)) - amBumpH
        );
        normal = normalize(normal + (viewMatrix * vec4(amBump.x, 0.0, amBump.y, 0.0) * 2.1).xyz);`,
      );
    }
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
      if (uDissolve > 0.001) {
        float amEdge = smoothstep(0.09, 0.0, amDissolveNoise - uDissolve);
        totalEmissiveRadiance += uEdgeColor * amEdge * uEdgeStrength;
      }`,
    );
  };
  material.customProgramCacheKey = () => `am-pbr-${sway > 0 ? "sway" : "still"}-${options.colorGrade ?? "natural"}-${options.ground ? "ground-v2" : "plain"}`;
  patchPerimeterFade(material, "vAmWorldPos");
  return material;
}

type PbrOptions = {
  name: string;
  color?: string;
  map?: T.Texture;
  bumpMap?: T.Texture;
  bumpScale?: number;
  roughnessMap?: T.Texture;
  side?: T.Side;
  transparent?: boolean;
  opacity?: number;
  envMapIntensity?: number;
  iridescence?: number;
  emissive?: string;
  emissiveIntensity?: number;
  sway?: number;
  seasonal?: SeasonalUniforms;
  edgeColor?: string;
  edgeStrength?: number;
};

export type MaterialLibrary = ReturnType<typeof createMaterialLibrary>;

export function createMaterialLibrary(
  textures: TextureSet,
  environment: EnvironmentConfig,
  shared: SharedUniforms,
) {
  const staticDissolve: DissolveUniform = { value: 0 };
  const staticSeasonal: SeasonalUniforms = { uFoliage: { value: 1 }, uCanopyGrowth: { value: 1 } };
  const photographic: PhotographicSurfaces = {};
  const barkMaterials = new Set<T.MeshPhysicalMaterial>();
  const groundMaterials = new Set<T.MeshPhysicalMaterial>();

  function applySurface(material: T.MeshPhysicalMaterial, surface: PhotographicSurface) {
    material.map = surface.color;
    material.normalMap = surface.normal;
    material.normalScale.set(0.7, 0.7);
    material.aoMap = surface.arm;
    material.roughnessMap = surface.arm;
    material.metalnessMap = null;
    material.bumpMap = null;
    material.needsUpdate = true;
  }

  function createPBR(
    key: MaterialKey,
    dissolve: DissolveUniform,
    options: PbrOptions,
  ) {
    const profile = environment.materials[key];
    const material = new T.MeshPhysicalMaterial({
      name: options.name,
      color: new T.Color(options.color ?? "#ffffff"),
      map: options.map ?? null,
      bumpMap: options.bumpMap ?? null,
      bumpScale: options.bumpScale ?? 0.3,
      roughnessMap: options.roughnessMap ?? null,
      roughness: profile.roughness,
      metalness: profile.metalness,
      reflectivity: profile.reflectivity,
      clearcoat: profile.clearcoat,
      clearcoatRoughness: profile.clearcoatRoughness,
      side: options.side ?? T.FrontSide,
      transparent: options.transparent ?? false,
      opacity: options.opacity ?? 1,
      envMapIntensity: options.envMapIntensity ?? 0.9,
      iridescence: options.iridescence ?? 0,
      iridescenceIOR: 1.32,
      iridescenceThicknessMinimum: 120,
      iridescenceThicknessMaximum: 380,
      emissive: new T.Color(options.emissive ?? "#000000"),
      emissiveIntensity: options.emissiveIntensity ?? 0,
    });
    if (key === "bark" || key === "wetBark") {
      barkMaterials.add(material);
      if (photographic.bark) applySurface(material, photographic.bark);
    } else if (key === "ground") {
      groundMaterials.add(material);
      if (photographic.ground) applySurface(material, photographic.ground);
    }
    enhanceMaterial(material, {
      dissolve,
      time: shared.uTime,
      sway: options.sway,
      seasonal: options.seasonal,
      edgeColor: options.edgeColor,
      edgeStrength: options.edgeStrength,
      ground: key === "ground",
      waterLevel: shared.uWaterLevel,
      dryness: shared.uGroundDryness,
    });
    return material;
  }

  const envDissolve: DissolveUniform = { value: 0 };

  function createEnvironmentMaterials() {
    return {
      bark: createPBR("bark", envDissolve, {
        name: "am-env-bark",
        map: textures.bark.map,
        bumpMap: textures.bark.bumpMap,
        bumpScale: 0.55,
        roughnessMap: textures.bark.roughnessMap,
        envMapIntensity: 0.75,
      }),
      wetBark: createPBR("wetBark", envDissolve, {
        name: "am-env-wet-bark",
        color: "#b8b4ac",
        map: textures.bark.map,
        bumpMap: textures.bark.bumpMap,
        bumpScale: 0.42,
        roughnessMap: textures.bark.roughnessMap,
        envMapIntensity: 0.85,
      }),
      foliage: createPBR("foliage", envDissolve, {
        name: "am-env-foliage",
        map: textures.leaf,
        bumpMap: textures.leaf,
        bumpScale: 0.12,
        side: T.DoubleSide,
        sway: 1,
        seasonal: staticSeasonal,
        envMapIntensity: 0.65,
        edgeColor: "#bcc8b8",
      }),
      litter: createPBR("foliage", envDissolve, {
        name: "am-env-litter",
        map: textures.leaf,
        bumpMap: textures.leaf,
        bumpScale: 0.08,
        side: T.DoubleSide,
        sway: 0,
        seasonal: staticSeasonal,
        envMapIntensity: 0.45,
        edgeColor: "#bcc8b8",
      }),
    };
  }

  function createTreeMaterials(dissolve: DissolveUniform, seasonal?: SeasonalUniforms) {
    return {
      bark: createPBR("bark", dissolve, {
        name: "am-tree-bark",
        map: textures.bark.map,
        bumpMap: textures.bark.bumpMap,
        bumpScale: 0.55,
        roughnessMap: textures.bark.roughnessMap,
        envMapIntensity: 0.8,
      }),
      wetBark: createPBR("wetBark", dissolve, {
        name: "am-tree-wet-bark",
        color: "#b8b4ac",
        map: textures.bark.map,
        bumpMap: textures.bark.bumpMap,
        bumpScale: 0.42,
        roughnessMap: textures.bark.roughnessMap,
        envMapIntensity: 0.9,
      }),
      foliage: createPBR("foliage", dissolve, {
        name: "am-tree-foliage",
        map: textures.leaf,
        bumpMap: textures.leaf,
        bumpScale: 0.12,
        side: T.DoubleSide,
        sway: 1,
        seasonal: seasonal ?? staticSeasonal,
        envMapIntensity: 0.7,
        edgeColor: "#c4d0c0",
      }),
    };
  }

  function createPlantMaterials(dissolve: DissolveUniform) {
    return {
      stem: createPBR("wetBark", dissolve, {
        name: "am-plant-stem",
        color: "#aaa69e",
        map: textures.bark.map,
        bumpMap: textures.bark.bumpMap,
        bumpScale: 0.35,
        roughnessMap: textures.bark.roughnessMap,
        envMapIntensity: 0.85,
      }),
      foliage: createPBR("foliage", dissolve, {
        name: "am-plant-foliage",
        map: textures.leaf,
        bumpMap: textures.leaf,
        bumpScale: 0.1,
        side: T.DoubleSide,
        sway: 1,
        seasonal: staticSeasonal,
        envMapIntensity: 0.8,
        edgeColor: "#c4d0c0",
      }),
    };
  }

  function createFishMaterials(dissolve: DissolveUniform) {
    return {
      body: createPBR("fish", dissolve, {
        name: "am-fish-scales",
        color: "#7f8881",
        map: textures.scales.map,
        bumpMap: textures.scales.bumpMap,
        bumpScale: 0.38,
        roughnessMap: textures.scales.roughnessMap,
        side: T.DoubleSide,
        envMapIntensity: 0.78,
        iridescence: 0.12,
        edgeColor: "#aebbb3",
        edgeStrength: 0.5,
      }),
      fin: createPBR("fish", dissolve, {
        name: "am-fish-fin",
        color: "#8f9892",
        bumpMap: textures.scales.bumpMap,
        bumpScale: 0.16,
        side: T.DoubleSide,
        envMapIntensity: 0.68,
        edgeColor: "#a8b5ad",
        edgeStrength: 0.38,
      }),
      plate: createPBR("fish", dissolve, {
        name: "am-fish-plate",
        color: "#6f7771",
        bumpMap: textures.scales.bumpMap,
        bumpScale: 0.2,
        side: T.DoubleSide,
        envMapIntensity: 0.72,
        edgeColor: "#9ba8a0",
        edgeStrength: 0.42,
      }),
      eye: enhanceMaterial(new T.MeshPhysicalMaterial({
        name: "am-fish-eye",
        color: new T.Color("#050908"),
        roughness: 0.12,
        metalness: 0.25,
        clearcoat: 0.8,
        clearcoatRoughness: 0.1,
        envMapIntensity: 0.9,
      }), { dissolve, time: shared.uTime, edgeColor: "#c6d2ca", edgeStrength: 0.4, waterLevel: shared.uWaterLevel }),
    };
  }

  function createFruitMaterial(dissolve: DissolveUniform) {
    return createPBR("fruit", dissolve, {
      name: "am-camu-camu-berry",
      color: "#682f48",
      map: textures.fruit.map,
      bumpMap: textures.fruit.bumpMap,
      bumpScale: 0.25,
      envMapIntensity: 0.85,
      edgeColor: "#e0d5b8",
    });
  }

  function createSeedMaterial(dissolve: DissolveUniform) {
    return createPBR("seed", dissolve, {
      name: "am-seed",
      color: "#e0d3ad",
      map: textures.fruit.map,
      bumpMap: textures.fruit.bumpMap,
      bumpScale: 0.2,
      envMapIntensity: 0.8,
      edgeColor: "#e6dcc0",
    });
  }

  const ground = createPBR("ground", staticDissolve, {
    name: "am-ground",
    color: "#8f8274",
    map: textures.mud.map,
    bumpMap: textures.mud.bumpMap,
    bumpScale: 1.1,
    roughnessMap: textures.mud.roughnessMap,
    envMapIntensity: 0.3,
  });
  ground.color.set("#8f8274");
  ground.normalScale.set(1.35, 1.35);

  function createFlowerMaterial(dissolve: DissolveUniform) {
    return createPBR("foliage", dissolve, {
      name: "am-flower",
      color: "#e3e1c7",
      map: textures.leaf,
      bumpMap: textures.leaf,
      bumpScale: 0.08,
      side: T.DoubleSide,
      sway: 1,
      seasonal: staticSeasonal,
      transparent: true,
      opacity: 0,
      envMapIntensity: 0.7,
      emissive: "#d8d8be",
      emissiveIntensity: 0.16,
      edgeColor: "#f0eee0",
    });
  }

  return {
    envDissolve,
    usePhotographicSurfaces(surfaces: PhotographicSurfaces) {
      Object.assign(photographic, surfaces);
      if (surfaces.bark) {
        for (const material of barkMaterials) applySurface(material, surfaces.bark);
      }
      if (surfaces.ground) {
        for (const material of groundMaterials) {
          applySurface(material, surfaces.ground);
          material.normalScale.set(1.35, 1.35);
        }
      }
    },
    environment: createEnvironmentMaterials(),
    ground,
    createTreeMaterials,
    createPlantMaterials,
    createFishMaterials,
    createFruitMaterial,
    createSeedMaterial,
    createFlowerMaterial,
  };
}
