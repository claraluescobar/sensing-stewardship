import * as T from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { MeshSurfaceSampler } from "three/addons/math/MeshSurfaceSampler.js";
import type { MaterialLibrary, SharedUniforms, DissolveUniform } from "./materials";
import { enhanceMaterial } from "./materials";
import { patchPerimeterFade } from "./boundary";
import { groundSurfaceHeight } from "./geometry";

export type BotanicalRenderMode = "mesh" | "points" | "hybrid";

export type BotanicalAssetKey =
  | "jacaranda-tree"
  | "jacaranda-tree-far"
  | "fern-02"
  | "anthurium-botany-01"
  | "calathea-orbifolia-01"
  | "pachira-aquatica-01"
  | "ficus-chinese"
  | "big-banyan"
  | "renaco-near" | "renaco-medium" | "renaco-far"
  | "punga-near" | "punga-medium" | "punga-far"
  | "timareo-near" | "timareo-medium" | "timareo-far";

export const BOTANICAL_SETTINGS: Record<BotanicalAssetKey, {
  path: string;
  height: number;
  baseY: number;
  pointCount: number;
  cloudCount: number;
}> = {
  "jacaranda-tree": {
    path: "/projects/amphibious-territories/models/jacaranda-tree-near.glb",
    height: 11.4,
    baseY: -1.05,
    pointCount: 7200,
    cloudCount: 80000,
  },
  "jacaranda-tree-far": {
    path: "/projects/amphibious-territories/models/jacaranda-tree-far.glb",
    height: 10.6,
    baseY: -1.05,
    pointCount: 2800,
    cloudCount: 30000,
  },
  "fern-02": {
    path: "/projects/amphibious-territories/models/fern-02.glb",
    height: 1.45,
    baseY: -0.95,
    pointCount: 2400,
    cloudCount: 12000,
  },
  "anthurium-botany-01": {
    path: "/projects/amphibious-territories/models/anthurium-botany-01.glb",
    height: 1.65,
    baseY: -0.95,
    pointCount: 2600,
    cloudCount: 18000,
  },
  "calathea-orbifolia-01": {
    path: "/projects/amphibious-territories/models/calathea-orbifolia-01.glb",
    height: 1.9,
    baseY: -0.95,
    pointCount: 2800,
    cloudCount: 16000,
  },
  "pachira-aquatica-01": {
    path: "/projects/amphibious-territories/models/pachira-aquatica-01.glb",
    height: 7.2,
    baseY: -1.05,
    pointCount: 4200,
    cloudCount: 60000,
  },
  "ficus-chinese": {
    path: "/projects/amphibious-territories/models/ficus-chinese.glb",
    height: 13.2,
    baseY: -1.25,
    pointCount: 9000,
    cloudCount: 140000,
  },
  "big-banyan": {
    path: "/projects/amphibious-territories/models/big-banyan.glb",
    height: 11.6,
    baseY: -1.05,
    pointCount: 10000,
    cloudCount: 180000,
  },
  "renaco-near": { path: "/projects/amphibious-territories/models/v5/renaco-near.glb", height: 13.2, baseY: 0, pointCount: 3800, cloudCount: 22000 },
  "renaco-medium": { path: "/projects/amphibious-territories/models/v5/renaco-medium.glb", height: 12.5, baseY: 0, pointCount: 1900, cloudCount: 9000 },
  "renaco-far": { path: "/projects/amphibious-territories/models/v5/renaco-far.glb", height: 11.8, baseY: 0, pointCount: 850, cloudCount: 4000 },
  "punga-near": { path: "/projects/amphibious-territories/models/v5/punga-near.glb", height: 15.2, baseY: 0, pointCount: 3500, cloudCount: 18000 },
  "punga-medium": { path: "/projects/amphibious-territories/models/v5/punga-medium.glb", height: 13.8, baseY: 0, pointCount: 1800, cloudCount: 8500 },
  "punga-far": { path: "/projects/amphibious-territories/models/v5/punga-far.glb", height: 12.7, baseY: 0, pointCount: 800, cloudCount: 3500 },
  "timareo-near": { path: "/projects/amphibious-territories/models/v5/timareo-near.glb", height: 11.4, baseY: 0, pointCount: 3300, cloudCount: 16000 },
  "timareo-medium": { path: "/projects/amphibious-territories/models/v5/timareo-medium.glb", height: 10.8, baseY: 0, pointCount: 1500, cloudCount: 7000 },
  "timareo-far": { path: "/projects/amphibious-territories/models/v5/timareo-far.glb", height: 10.4, baseY: 0, pointCount: 650, cloudCount: 3000 },
};

type PrepareOptions = {
  height: number;
  baseY: number;
  dissolve: DissolveUniform;
  shared: SharedUniforms;
  shadows: boolean;
  preserveMaterials?: boolean;
  mutedBanyan?: boolean;
};

export type PreparedBotanical = {
  template: T.Group;
  materials: T.MeshPhysicalMaterial[];
  mutedBanyan: boolean;
};

const alphaMaskCache = new WeakMap<T.Texture, T.Texture>();

function luminanceAlphaMask(texture: T.Texture) {
  const cached = alphaMaskCache.get(texture);
  if (cached) return cached;
  const image = texture.image as CanvasImageSource & { width: number; height: number };
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d") as CanvasRenderingContext2D;
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  for (let index = 0; index < pixels.data.length; index += 4) {
    const luminance = pixels.data[index] * 0.2126 + pixels.data[index + 1] * 0.7152 + pixels.data[index + 2] * 0.0722;
    const alpha = T.MathUtils.smoothstep(luminance, 6, 26) * 255;
    pixels.data[index] = pixels.data[index + 1] = pixels.data[index + 2] = alpha;
    pixels.data[index + 3] = 255;
  }
  context.putImageData(pixels, 0, 0);
  const mask = new T.CanvasTexture(canvas);
  mask.wrapS = mask.wrapT = T.RepeatWrapping;
  mask.flipY = texture.flipY;
  mask.anisotropy = 4;
  alphaMaskCache.set(texture, mask);
  return mask;
}

function isFoliage(mesh: T.Mesh, material: T.Material) {
  return /leaf|leaves|foliage|fern|anthurium|calathea|branches_03|branches_04|material\.00[1-3]|chlorophyll|palmate|terminal spray|elliptic blades/i.test(`${mesh.name} ${material.name}`);
}

export function prepareBotanicalModel(gltf: GLTF, options: PrepareOptions): PreparedBotanical {
  const root = gltf.scene.clone(true);
  const materials = new Map<T.Material, T.MeshPhysicalMaterial>();
  const uniqueMaterials = new Set<T.MeshPhysicalMaterial>();
  const mutedBanyan = options.mutedBanyan === true;

  root.traverse(object => {
    if (!(object instanceof T.Mesh)) return;
    const tune = (source: T.Material) => {
      const existing = materials.get(source);
      if (existing) return existing;
      const material = source.clone() as T.MeshPhysicalMaterial;
      const foliage = isFoliage(object, source);
      if (!options.preserveMaterials) {
        material.roughness = foliage ? 0.72 : 0.86;
        material.metalness = 0;
        material.envMapIntensity = foliage ? 0.45 : 0.65;
        if ("clearcoat" in material) material.clearcoat = 0;
      }
      if (foliage) {
        material.side = T.DoubleSide;
        if (!options.preserveMaterials) material.transparent = false;
        if (material.map && /jacaranda_tree_leaves/i.test(source.name)) {
          material.alphaMap = luminanceAlphaMask(material.map);
          material.alphaTest = 0.16;
        } else if (material.map && /material\.00[1-3]/i.test(source.name)) {
          material.alphaTest = Math.max(material.alphaTest, 0.2);
          material.transparent = false;
        }
      }
      enhanceMaterial(material, {
        dissolve: options.dissolve,
        time: options.shared.uTime,
        sway: foliage ? 0.32 : 0,
        edgeStrength: 0,
        colorGrade: mutedBanyan ? (foliage ? "olive" : "bark") : undefined,
        waterLevel: options.shared.uWaterLevel,
      });
      materials.set(source, material);
      uniqueMaterials.add(material);
      return material;
    };
    object.material = Array.isArray(object.material)
      ? object.material.map(tune)
      : tune(object.material);
    object.userData.botanicalFoliage = Array.isArray(object.material)
      ? object.material.some(material => isFoliage(object, material))
      : isFoliage(object, object.material);
    object.castShadow = options.shadows;
    object.receiveShadow = options.shadows;
    object.frustumCulled = true;
  });

  const initialBounds = new T.Box3().setFromObject(root);
  const size = initialBounds.getSize(new T.Vector3());
  if (!Number.isFinite(size.y) || size.y <= 0) throw new Error("Botanical asset has invalid bounds");
  root.scale.multiplyScalar(options.height / size.y);
  root.updateMatrixWorld(true);
  const scaledBounds = new T.Box3().setFromObject(root);
  const centre = scaledBounds.getCenter(new T.Vector3());
  root.position.x -= centre.x;
  root.position.z -= centre.z;
  root.position.y += options.baseY - scaledBounds.min.y;
  root.updateMatrixWorld(true);

  const template = new T.Group();
  template.add(root);
  template.updateMatrixWorld(true);
  return { template, materials: [...uniqueMaterials], mutedBanyan };
}

export function botanicalAssemblyGeometry(prepared: PreparedBotanical, count: number) {
  const positions: number[] = [];
  const samplers: { mesh: T.Mesh; transforms: T.Matrix4[] }[] = [];
  let drawCount = 0;
  prepared.template.traverse(object => {
    if (!(object instanceof T.Mesh)) return;
    const transforms: T.Matrix4[] = [];
    if (object instanceof T.InstancedMesh) {
      for (let index = 0; index < object.count; index++) {
        const instance = new T.Matrix4();
        object.getMatrixAt(index, instance);
        transforms.push(object.matrixWorld.clone().multiply(instance));
      }
    } else {
      transforms.push(object.matrixWorld.clone());
    }
    drawCount += transforms.length;
    samplers.push({ mesh: object, transforms });
  });

  const point = new T.Vector3();
  for (const { mesh, transforms } of samplers) {
    const sampler = new MeshSurfaceSampler(mesh).build();
    const sampleCount = Math.max(1, Math.round(count / Math.max(1, drawCount)));
    for (const transform of transforms) {
      for (let index = 0; index < sampleCount; index++) {
        sampler.sample(point);
        point.applyMatrix4(transform);
        positions.push(point.x, point.y, point.z);
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  return geometry;
}

export function botanicalPointGeometry(prepared: PreparedBotanical, count: number, edgeOnly = true) {
  prepared.template.updateMatrixWorld(true);
  const positions: number[] = [];
  const samplers: { mesh: T.Mesh; transforms: T.Matrix4[] }[] = [];
  let drawCount = 0;
  prepared.template.traverse(object => {
    if (!(object instanceof T.Mesh)) return;
    const transforms: T.Matrix4[] = [];
    if (object instanceof T.InstancedMesh) {
      for (let index = 0; index < object.count; index++) {
        const instance = new T.Matrix4();
        object.getMatrixAt(index, instance);
        transforms.push(object.matrixWorld.clone().multiply(instance));
      }
    } else {
      transforms.push(object.matrixWorld.clone());
    }
    drawCount += transforms.length;
    samplers.push({ mesh: object, transforms });
  });
  const normals: number[] = [];
  const bounds = new T.Box3().setFromObject(prepared.template);
  const size = bounds.getSize(new T.Vector3());
  const center = bounds.getCenter(new T.Vector3());
  const radius = Math.max(0.001, Math.max(size.x, size.z) * 0.5);
  const point = new T.Vector3();
  const normal = new T.Vector3();
  const attempts = edgeOnly ? 2.4 : 1;
  const target = Math.max(1, Math.round(count * attempts));
  for (const { mesh, transforms } of samplers) {
    const sampler = new MeshSurfaceSampler(mesh).build();
    const sampleCount = Math.max(1, Math.round(target / Math.max(1, drawCount)));
    for (const transform of transforms) {
      for (let index = 0; index < sampleCount; index++) {
        sampler.sample(point, normal);
        point.applyMatrix4(transform);
        normal.transformDirection(transform).normalize();
        if (edgeOnly) {
          const ny = (point.y - bounds.min.y) / Math.max(0.001, size.y);
          const radial = Math.hypot(point.x - center.x, point.z - center.z) / radius;
          // Canopy edges, upper branches, and lower central aerial roots.
          if (!(ny > 0.3 || radial > 0.28 || (ny > 0.1 && radial < 0.36))) continue;
        }
        point.addScaledVector(normal, 0.018);
        positions.push(point.x, point.y, point.z);
        normals.push(normal.x, normal.y, normal.z);
        if (positions.length >= count * 3) break;
      }
      if (positions.length >= count * 3) break;
    }
    if (positions.length >= count * 3) break;
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("aDriftNormal", new T.Float32BufferAttribute(normals, 3));
  geometry.computeBoundingSphere();
  return geometry;
}

export function createSilverPointCloud(
  geometry: T.BufferGeometry,
  options: { shared: SharedUniforms; pixelRatio: number; opacity?: number; size?: number },
) {
  const material = new T.ShaderMaterial({
    uniforms: {
      time: options.shared.uTime,
      opacity: { value: options.opacity ?? 0.55 },
      uWaterLevel: options.shared.uWaterLevel,
      uPixelRatio: { value: options.pixelRatio },
      uSize: { value: options.size ?? 1.15 },
    },
    vertexShader: `
      uniform float time;
      uniform float opacity;
      uniform float uWaterLevel;
      uniform float uPixelRatio;
      uniform float uSize;
      attribute vec3 aDriftNormal;
      varying float vAlpha;
      varying vec3 vTint;
      void main() {
        float seed = fract(sin(dot(position, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        float dirLength = length(aDriftNormal);
        vec3 outward = dirLength > 0.001 ? aDriftNormal / dirLength : vec3(0.0, 1.0, 0.0);
        vec3 tangent = normalize(cross(outward, vec3(0.13, 0.91, 0.37)) + vec3(0.0001));
        // Each particle slowly detaches from its leaf/branch surface, drifts
        // outwards and disperses before fading back to the surface.
        float cycle = fract(time * (0.021 + seed * 0.021) + seed * 37.0);
        float travel = cycle * (0.24 + seed * 0.68);
        vec3 p = position;
        p += outward * travel;
        p += tangent * (sin(time * 0.1 + seed * 21.0) * 0.12 + (seed - 0.5) * 0.3) * cycle;
        p.y += (0.04 + seed * 0.13) * cycle;
        p.x += sin(time * 0.06 + seed * 12.0) * 0.06 * cycle;
        p.z += cos(time * 0.055 + seed * 8.0) * 0.06 * cycle;
        vec4 world = modelMatrix * vec4(p, 1.0);
        vec4 mv = viewMatrix * world;
        float depth = max(1.5, -mv.z);
        float nearFade = smoothstep(0.6, 2.4, depth);
        float farFade = 1.0 - smoothstep(38.0, 58.0, depth);
        float underwater = smoothstep(0.0, 0.16, uWaterLevel - world.y);
        float life = smoothstep(0.0, 0.14, cycle) * (1.0 - smoothstep(0.58, 1.0, cycle));
        // Drifting light through the canopy lifts nearby scientific points
        // without making the whole cloud glow uniformly.
        float shaft = exp(-dot(world.xz - vec2(-4.0, -7.0), world.xz - vec2(-4.0, -7.0)) / 22.0) * smoothstep(1.0, 8.0, world.y);
        shaft += exp(-dot(world.xz - vec2(6.0, -2.0), world.xz - vec2(6.0, -2.0)) / 16.0) * smoothstep(1.0, 7.0, world.y) * 0.7;
        float glint = clamp(shaft * 0.6 + smoothstep(0.72, 1.0, seed) * 0.32, 0.0, 1.0);
        vAlpha = opacity * (0.42 + seed * 0.5 + glint * 0.18) * life * nearFade * farFade * mix(1.0, 0.9, underwater);
        vTint = mix(vec3(0.68, 0.74, 0.70), vec3(0.97, 0.98, 0.94), clamp(seed * 0.7 + glint * 0.35, 0.0, 1.0));
        gl_PointSize = clamp(uPixelRatio * uSize * (0.66 + seed * 0.68) * 22.0 / depth, 0.9, 3.2);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      varying vec3 vTint;
      void main() {
        float radius = length(gl_PointCoord - 0.5);
        float soft = 1.0 - smoothstep(0.08, 0.5, radius);
        gl_FragColor = vec4(vTint, soft * vAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: T.NormalBlending,
  });
  patchPerimeterFade(material);
  const points = new T.Points(geometry, material);
  // Keep scientific point overlays out of the low-resolution planar water
  // reflection, where sub-pixel points would otherwise blur into white blobs.
  points.layers.set(2);
  points.frustumCulled = true;
  points.renderOrder = 3;
  points.userData.fullCount = geometry.getAttribute("position").count;
  return points;
}

export function createBotanicalPointCloud(
  prepared: PreparedBotanical,
  count: number,
  options: { shared: SharedUniforms; pixelRatio: number; opacity?: number; size?: number; edgeOnly?: boolean },
) {
  return createSilverPointCloud(
    botanicalPointGeometry(prepared, count, options.edgeOnly ?? true),
    options,
  );
}

/** Sample arbitrary existing geometry for root/vegetation point-cloud layers. */
export function sampleGeometrySurfaces(source: T.BufferGeometry, count: number, offset = 0.02) {
  const mesh = new T.Mesh(source);
  const sampler = new MeshSurfaceSampler(mesh).build();
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const point = new T.Vector3();
  const normal = new T.Vector3();
  for (let index = 0; index < count; index++) {
    sampler.sample(point, normal);
    normal.normalize();
    point.addScaledVector(normal, offset);
    point.toArray(positions, index * 3);
    normal.toArray(normals, index * 3);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(positions, 3));
  geometry.setAttribute("aDriftNormal", new T.BufferAttribute(normals, 3));
  geometry.computeBoundingSphere();
  return geometry;
}

type TexturePixels = { data: Uint8ClampedArray; width: number; height: number };

function texturePixels(texture: T.Texture | null, cache: WeakMap<T.Texture, TexturePixels>): TexturePixels | undefined {
  if (!texture) return undefined;
  const cached = cache.get(texture);
  if (cached) return cached;
  const image = texture.image as CanvasImageSource & { width: number; height: number };
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 2048 / Math.max(image.width, image.height));
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d") as CanvasRenderingContext2D;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = { data: context.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height };
  cache.set(texture, pixels);
  return pixels;
}

function createPointMaterial(fogColor: string, fogDensity: number, pixelRatio: number) {
  const material = new T.ShaderMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
      uFogColor: { value: new T.Color(fogColor) },
      uFogDensity: { value: fogDensity },
      uFoliageOnly: { value: 0 },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uFoliageOnly;
      attribute float aSize;
      attribute float aAlpha;
      attribute float aSeed;
      attribute float aFoliage;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vDepth;
      void main() {
        if (uFoliageOnly > 0.5 && aFoliage < 0.5) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }
        vec3 p = position;
        p.x += sin(uTime * 0.19 + aSeed * 19.0) * 0.006;
        p.y += sin(uTime * 0.13 + aSeed * 27.0) * 0.004;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vDepth = -mv.z;
        vColor = color;
        vAlpha = aAlpha;
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(aSize * uPixelRatio * 50.0 / max(4.0, -mv.z), 1.4, 4.2);
      }
    `,
    fragmentShader: `
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vDepth;
      void main() {
        float radius = length(gl_PointCoord - 0.5);
        float soft = 1.0 - smoothstep(0.12, 0.5, radius);
        float fog = 1.0 - exp(-uFogDensity * uFogDensity * vDepth * vDepth);
        vec3 mineral = mix(vColor * 1.08, uFogColor, fog);
        gl_FragColor = vec4(mineral, soft * vAlpha * (1.0 - fog * 0.18));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  patchPerimeterFade(material);
  return material;
}

export async function createTexturedBotanicalPoints(
  prepared: PreparedBotanical,
  options: { count: number; fogColor: string; fogDensity: number; pixelRatio: number },
) {
  const positions: number[] = [];
  const colors: number[] = [];
  const sizes: number[] = [];
  const alphas: number[] = [];
  const seeds: number[] = [];
  const foliageFlags: number[] = [];
  const cache = new WeakMap<T.Texture, TexturePixels>();
  const point = new T.Vector3();
  const normal = new T.Vector3();
  const uv = new T.Vector2();
  const sampledColor = new T.Color();
  const bounds = new T.Box3().setFromObject(prepared.template);
  const centre = bounds.getCenter(new T.Vector3());
  const radius = Math.max(0.001, Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z) * 0.5);
  const meshes: T.Mesh[] = [];
  prepared.template.traverse(object => {
    if (object instanceof T.Mesh) meshes.push(object);
  });
  const samplers = meshes.map(mesh => {
    const sampler = new MeshSurfaceSampler(mesh).build();
    const distribution = sampler.distribution ?? [];
    const area = distribution[distribution.length - 1] ?? 0;
    return { mesh, sampler, area, instances: mesh instanceof T.InstancedMesh ? mesh.count : 1 };
  });
  const areaTotal = samplers.reduce((sum, item) => sum + item.area * item.instances, 0);
  const silver = new T.Color("#b9c0c0");
  const charcoal = new T.Color("#454b49");
  const barkBrown = new T.Color("#75695b");

  let attempts = 0;
  for (const { mesh, sampler, area, instances } of samplers) {
    const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as T.MeshStandardMaterial;
    const foliage = Boolean(mesh.userData.botanicalFoliage);
    const pixels = texturePixels(material.map, cache);
    const count = Math.max(1, Math.round(options.count * area / Math.max(0.001, areaTotal)));
    const transforms: T.Matrix4[] = [];
    if (mesh instanceof T.InstancedMesh) {
      for (let index = 0; index < instances; index++) {
        const instance = new T.Matrix4();
        mesh.getMatrixAt(index, instance);
        transforms.push(mesh.matrixWorld.clone().multiply(instance));
      }
    } else {
      transforms.push(mesh.matrixWorld.clone());
    }

    for (const transform of transforms) {
      let accepted = 0;
      for (let index = 0; index < count * (foliage ? 5 : 2) && accepted < count; index++) {
        if (++attempts % 2048 === 0) {
          await new Promise<void>(resolve => setTimeout(resolve, 0));
        }
        sampler.sample(point, normal, sampledColor, uv);
        let red = 0.55, green = 0.55, blue = 0.5;
        if (pixels) {
          const u = ((uv.x % 1) + 1) % 1;
          const v = ((uv.y % 1) + 1) % 1;
          const x = Math.min(pixels.width - 1, Math.max(0, Math.floor(u * pixels.width)));
          const y = Math.min(pixels.height - 1, Math.max(0, Math.floor((material.map?.flipY ? 1 - v : v) * pixels.height)));
          const offset = (y * pixels.width + x) * 4;
          red = pixels.data[offset] / 255;
          green = pixels.data[offset + 1] / 255;
          blue = pixels.data[offset + 2] / 255;
          if (pixels.data[offset + 3] / 255 < Math.max(0.1, material.alphaTest)) continue;
          if (foliage && /jacaranda_tree_leaves/i.test(material.name)) {
            const luminance = (red * 0.2126 + green * 0.7152 + blue * 0.0722) * 255;
            if (T.MathUtils.smoothstep(luminance, 6, 26) < 0.16) continue;
          }
        }

        point.applyMatrix4(transform);
        const edge = Math.min(1, Math.hypot(point.x - centre.x, point.z - centre.z) / radius);
        const edgeDissolve = T.MathUtils.smoothstep(edge, 0.58, 1);
        if (Math.random() < edgeDissolve * 0.82) continue;
        const mineral = new T.Color(red, green, blue);
        if (prepared.mutedBanyan) {
          const luminance = mineral.r * 0.2126 + mineral.g * 0.7152 + mineral.b * 0.0722;
          mineral.lerp(new T.Color(luminance, luminance, luminance), foliage ? 0.52 : 0.34);
          mineral.multiply(foliage ? new T.Color(0.88, 0.91, 0.73) : new T.Color(0.94, 0.83, 0.7));
        }
        if (foliage) {
          mineral.multiplyScalar(0.72 + Math.random() * 0.32);
          if (Math.random() < 0.1) mineral.lerp(silver, 0.12 + Math.random() * 0.12);
          else mineral.lerp(charcoal, 0.05 + Math.random() * 0.08);
        } else {
          mineral.lerp(barkBrown, 0.16);
          if (Math.random() < 0.08) mineral.lerp(silver, 0.08);
        }
        positions.push(point.x, point.y, point.z);
        colors.push(mineral.r, mineral.g, mineral.b);
        sizes.push(0.55 + Math.random() * 0.75);
        alphas.push((0.72 + Math.random() * 0.18) * (1 - edgeDissolve * 0.45));
        seeds.push(Math.random());
        foliageFlags.push(foliage ? 1 : 0);
        accepted++;
      }
    }
  }

  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("aSize", new T.Float32BufferAttribute(sizes, 1));
  geometry.setAttribute("aAlpha", new T.Float32BufferAttribute(alphas, 1));
  geometry.setAttribute("aSeed", new T.Float32BufferAttribute(seeds, 1));
  geometry.setAttribute("aFoliage", new T.Float32BufferAttribute(foliageFlags, 1));
  if (positions.length === 0) {
    geometry.dispose();
    throw new Error("Botanical point sampling produced no visible textured points");
  }
  const points = new T.Points(geometry, createPointMaterial(options.fogColor, options.fogDensity, options.pixelRatio));
  points.userData.fullCount = positions.length / 3;
  geometry.computeBoundingSphere();
  points.frustumCulled = true;
  points.renderOrder = 2;
  return points;
}

const pointCloudCache = new WeakMap<PreparedBotanical, Promise<T.Points>>();

export function loadBotanicalPoints(
  prepared: PreparedBotanical,
  options: { count: number; fogColor: string; fogDensity: number; pixelRatio: number },
) {
  let request = pointCloudCache.get(prepared);
  if (!request) {
    if (process.env.NODE_ENV === "development") console.info("Botanical point cloud generation started", options.count);
    request = createTexturedBotanicalPoints(prepared, options).then(points => {
      if (process.env.NODE_ENV === "development") console.info("Botanical point cloud ready", points.userData.fullCount);
      return points;
    }).catch(error => {
      pointCloudCache.delete(prepared);
      console.error("Botanical point cloud generation failed", error);
      throw error;
    });
    pointCloudCache.set(prepared, request);
  }
  return request;
}

export function applyBotanicalMode(
  model: T.Group,
  points: T.Points | undefined,
  mode: BotanicalRenderMode,
  time: number,
  cameraPosition?: T.Vector3,
  mobile = false,
) {
  if (model.userData.botanicalMode !== mode || model.userData.botanicalPointsReady !== Boolean(points)) {
    model.traverse(object => {
      if (!(object instanceof T.Mesh)) return;
      object.visible = !points || mode === "mesh" || (mode === "hybrid" && !object.userData.botanicalFoliage);
    });
    model.userData.botanicalMode = mode;
    model.userData.botanicalPointsReady = Boolean(points);
  }
  if (!points) return;
  points.visible = mode !== "mesh";
  const material = points.material as T.ShaderMaterial;
  material.uniforms.uTime.value = time;
  material.uniforms.uFoliageOnly.value = mode === "hybrid" ? 1 : 0;
  if (cameraPosition) {
    const distance = cameraPosition.distanceTo(points.position);
    let ratio = distance > 45 ? 0.2 : distance > 30 ? 0.45 : distance > 18 ? 0.75 : 1;
    if (mobile) ratio *= 0.55;
    const fullCount = points.userData.fullCount as number;
    if (!points.userData.sharedGeometry) {
      points.geometry.setDrawRange(0, Math.max(256, Math.floor(fullCount * ratio)));
    }
  } else {
    if (!points.userData.sharedGeometry) points.geometry.setDrawRange(0, Infinity);
  }
}

export type ForestPlacement = {
  asset: BotanicalAssetKey;
  position: [number, number, number];
  rotation: number;
  scale: number;
  /** Optional deliberate sink/elevation relative to the terrain (metres). */
  groundOffset?: number;
  /** Scientific point-cloud treatment: overlay, canopy-only dissolve, or full silhouette. */
  pointCloud?: "overlay" | "canopy" | "full";
};

export type BotanicalSpecimen = {
  asset: BotanicalAssetKey;
  placement: ForestPlacement;
  model: T.Group;
  localAnchor: T.Vector3;
};

/** Pick a persistent surface point on the prepared mesh for specimen annotations. */
export function specimenAnchor(template: T.Group) {
  template.updateMatrixWorld(true);
  const box = new T.Box3().setFromObject(template);
  const size = box.getSize(new T.Vector3());
  const center = box.getCenter(new T.Vector3());
  const y = box.min.y + size.y * 0.58;
  const raycaster = new T.Raycaster();
  const origin = new T.Vector3();
  const direction = new T.Vector3();
  const offsets = [0, 0.22, -0.22, 0.44, -0.44];
  for (const offset of offsets) {
    origin.set(center.x + size.x * offset, y, box.max.z + Math.max(1.5, size.z));
    direction.set(0, 0, -1);
    raycaster.set(origin, direction);
    const hit = raycaster.intersectObject(template, true)[0];
    if (hit) {
      template.worldToLocal(hit.point);
      return hit.point.clone();
    }
  }
  return new T.Vector3(center.x, y, Math.max(box.min.z, box.max.z * 0.25));
}

export function installForestBotanicals(options: {
  parent: T.Group;
  placements: ForestPlacement[];
  loadGLTF: (url: string) => Promise<GLTF>;
  pending: Promise<unknown>[];
  library: MaterialLibrary;
  shared: SharedUniforms;
  shadows: boolean;
  view: { mode: BotanicalRenderMode };
  fogColor: string;
  fogDensity: number;
  pixelRatio: number;
  mobile: boolean;
  emitter?: { addPrepared: (prepared: PreparedBotanical, count: number, matrix: T.Matrix4) => void };
}) {
  const specimens: BotanicalSpecimen[] = [];
  const grouped = new Map<BotanicalAssetKey, ForestPlacement[]>();
  for (const placement of options.placements) {
    const list = grouped.get(placement.asset) ?? [];
    list.push(placement);
    grouped.set(placement.asset, list);
  }

  for (const [key, placements] of grouped) {
    const settings = BOTANICAL_SETTINGS[key];
    const task = options.loadGLTF(settings.path).then(gltf => {
      const prepared = prepareBotanicalModel(gltf, {
        height: settings.height,
        baseY: settings.baseY,
        dissolve: options.library.envDissolve,
        shared: options.shared,
        shadows: options.shadows,
      });
      const localAnchor = specimenAnchor(prepared.template);
      for (const placement of placements) {
        // Align the lowest point of the prepared template with the actual
        // terrain at this placement, accounting for the asset's normalised
        // origin and per-placement scale.
        const terrainY = groundSurfaceHeight(placement.position[0], placement.position[2]);
        const embed = placement.groundOffset ?? -0.06;
        const floorOffset = terrainY + embed - settings.baseY * placement.scale - placement.position[1];
        const model = prepared.template.clone(true);
        model.position.fromArray(placement.position);
        model.position.y += floorOffset;
        model.rotation.y = placement.rotation;
        model.scale.setScalar(placement.scale);
        options.parent.add(model);
        model.updateMatrixWorld(true);
        specimens.push({ asset: key, placement, model, localAnchor: localAnchor.clone() });

        // Every plant stays a fully realistic mesh. Sample its real leaf,
        // branch and stem surfaces into the global atmospheric emission field.
        if (options.emitter) {
          const emissionSamples = settings.height >= 5 ? 500 : 170;
          options.emitter.addPrepared(prepared, emissionSamples, model.matrixWorld);
        }
      }
    }).catch(error => {
      console.error(`Unable to load botanical asset ${key}`, error);
    });
    options.pending.push(task);
  }

  const update = () => {};
  return { update, specimens };
}