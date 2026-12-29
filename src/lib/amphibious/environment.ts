import * as T from "three";
import type { EnvironmentConfig } from "@/config/amphibious/environment";
import {
  buildGroundGeometry,
  buildTree,
  createLeafMesh,
  createTaperedTube,
  groundSurfaceHeight,
  makeRng,
  mergeAll,
  transformTree,
  type LeafPlacement,
} from "./geometry";
import type { MaterialLibrary } from "./materials";
import type { SharedUniforms } from "./materials";
import type { TextureSet } from "./textures";
import { installForestBotanicals, type BotanicalRenderMode, type ForestPlacement } from "./botanical";
import type { ForestEmitter } from "./emitter";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";

export const FOG_HEX = "#111518";

function createBackgroundTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 256;
  const context = canvas.getContext("2d") as CanvasRenderingContext2D;
  const gradient = context.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, "#1b2225");
  gradient.addColorStop(0.45, "#0a0d0f");
  gradient.addColorStop(1, "#000000");
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  return texture;
}

export type Quality = {
  isMobile: boolean;
  pixelRatio: number;
  leafScale: number;
  shadows: boolean;
  shadowSize: number;
  bloom: boolean;
  antialias: boolean;
  reflectionWidth: number;
  reflectionHeight: number;
  mist: number;
  dust: number;
};

type TreeDef = [x: number, z: number, rotation: number, scale: number, seed: number];

// Never revive the procedural ficus forest; the imported botanical models
// below provide the midground and distant canopy.
const MID_TREES: TreeDef[] = [];
const FAR_TREES: TreeDef[] = [];

const UNDERSTORY_MIX: ForestPlacement["asset"][] = [
  "fern-02", "anthurium-botany-01", "calathea-orbifolia-01",
];

/** Deterministic irregular ring of understory plants around a mature base. */
function understoryAround(
  center: [number, number],
  radius: number,
  count: number,
  seed: number,
  clearance = 1.2,
  scaleBoost = 1,
): ForestPlacement[] {
  const rng = makeRng(seed);
  const result: ForestPlacement[] = [];
  for (let index = 0; index < count; index++) {
    const angle = (index / count) * Math.PI * 2 + (rng() - 0.5) * 1.1 + seed * 0.13;
    const distance = clearance + Math.sqrt(rng()) * Math.max(0.1, radius - clearance);
    const squash = 0.78 + rng() * 0.34;
    const asset = UNDERSTORY_MIX[(index + seed) % UNDERSTORY_MIX.length];
    result.push({
      asset,
      position: [center[0] + Math.cos(angle) * distance, 0, center[1] + Math.sin(angle) * distance * squash],
      rotation: rng() * Math.PI * 2,
      scale: (0.68 + rng() * 0.52) * scaleBoost,
    });
  }
  return result;
}

export const BOTANICAL_PLACEMENTS: ForestPlacement[] = [
  // Mature canopy trees: a smaller central/peripheral set, freeing the wasted
  // far placements to become understory inside the accessible forest instead.
  { asset: "jacaranda-tree", position: [-9.4, -0.09, 4.0], rotation: -0.45, scale: 1.1 },
  { asset: "pachira-aquatica-01", position: [11.7, -0.08, 5.8], rotation: 1.8, scale: 1.02 },
  { asset: "pachira-aquatica-01", position: [-11.8, -0.12, -8.8], rotation: 0.5, scale: 1 },
  { asset: "pachira-aquatica-01", position: [12.8, -0.12, -11.4], rotation: -0.6, scale: 0.96 },
  { asset: "jacaranda-tree", position: [-16.5, -0.1, -11.8], rotation: 0.6, scale: 1 },
  { asset: "jacaranda-tree", position: [17.8, -0.1, -14.2], rotation: -0.8, scale: 0.96 },
  // Peripheral canopy stays in view to conceal the boundary through fog.
  { asset: "jacaranda-tree-far", position: [-21.5, -0.08, -6.5], rotation: 1.3, scale: 1 },
  { asset: "jacaranda-tree-far", position: [21.0, -0.09, -6.0], rotation: -0.4, scale: 1.02 },
  { asset: "jacaranda-tree-far", position: [-8.5, -0.1, -18.8], rotation: 0.8, scale: 1.05, pointCloud: "full" },
  { asset: "jacaranda-tree-far", position: [10.2, -0.1, -20.2], rotation: 2.1, scale: 1.08, pointCloud: "full" },
  { asset: "jacaranda-tree-far", position: [0.5, -0.06, -26.5], rotation: -0.25, scale: 1.1, pointCloud: "full" },
  { asset: "jacaranda-tree-far", position: [-20.5, -0.08, -18.5], rotation: 0.7, scale: 0.98, pointCloud: "full" },
  { asset: "jacaranda-tree-far", position: [19.8, -0.09, -19.5], rotation: -1.9, scale: 1.04, pointCloud: "full" },
  // Foreground foliage frames the flooded side edges, keeping the central
  // underwater sightline and the fish/stingray corridor open.
  { asset: "fern-02", position: [-6.8, 0, 7.8], rotation: 1.6, scale: 1.08 },
  { asset: "calathea-orbifolia-01", position: [-8.2, 0, 5.4], rotation: 2.1, scale: 1 },
  { asset: "anthurium-botany-01", position: [9.2, 0, 7.4], rotation: -0.4, scale: 1.1 },
  { asset: "fern-02", position: [10.2, 0, 5.6], rotation: 2.4, scale: 0.95 },
  // Dense clusters around the central mature bases, with clearings between them.
  // Counts stay close to the original understory population; the flooded apron
  // clusters below absorb part of the placement budget from the driest clusters.
  ...understoryAround([0.1, -0.2], 3.8, 5, 1109, 1.45),
  ...understoryAround([-7, -4], 3.3, 3, 2213, 1.05),
  ...understoryAround([6, -5], 3.5, 4, 3329, 1.05),
  ...understoryAround([8.5, -10.5], 4.7, 6, 4433, 1.75),
  ...understoryAround([-9.4, 4], 2.9, 2, 5519, 1.2),
  ...understoryAround([11.7, 5.8], 2.8, 2, 6619, 1.15),
  ...understoryAround([-11.8, -8.8], 3.0, 2, 7727, 1.2),
  ...understoryAround([12.8, -11.4], 3.0, 2, 8831, 1.2),
  // Seasonally submerged forest apron: denser understory around flooded roots
  // and banks, kept clear of the central fish/stingray swimming corridor.
  ...understoryAround([0.2, 2.6], 2.4, 4, 9911, 1.05),
  ...understoryAround([-3.7, 3.0], 2.0, 3, 9923, 1.0),
  ...understoryAround([5.4, 2.5], 2.0, 3, 9931, 1.0),
  // Flood-tolerant midground trees and densely vegetated flanks framing the
  // underwater fish/stingray corridor without closing its open water.
  { asset: "pachira-aquatica-01", position: [-5.7, -0.08, 3.4], rotation: 0.7, scale: 0.78 },
  { asset: "pachira-aquatica-01", position: [6.3, -0.10, 3.0], rotation: -0.5, scale: 0.74 },
  ...understoryAround([-4.6, 4.2], 2.3, 3, 11012, 1.0, 1.0),
  ...understoryAround([6.4, 4.0], 2.1, 3, 11023, 1.0, 1.0),
  ...understoryAround([-0.4, 3.4], 2.2, 3, 11041, 1.0, 0.95),
  ...understoryAround([2.8, 3.2], 1.6, 2, 11057, 0.9, 0.95),
  ...understoryAround([-2.8, 5.0], 1.4, 2, 11091, 0.85, 0.9),
  ...understoryAround([4.4, 5.0], 1.4, 2, 11103, 0.85, 0.9),
  // Recognisable middle-ground point-cloud silhouettes: one partially
  // dissolved tree keeps its real trunk/branches while its canopy becomes
  // silver points; two more read as full spatial scans in the humid distance.
  { asset: "pachira-aquatica-01", position: [-3.8, 0, -6.4], rotation: 1.2, scale: 0.66, pointCloud: "canopy" },
  { asset: "jacaranda-tree-far", position: [0.6, 0, -10.5], rotation: 0.4, scale: 0.42, pointCloud: "full" },
  { asset: "jacaranda-tree-far", position: [-2.9, 0, -12.8], rotation: -0.8, scale: 0.5, pointCloud: "full" },
  { asset: "jacaranda-tree-far", position: [4.8, 0, -14.8], rotation: 1.1, scale: 0.5, pointCloud: "full" },
];

const MID_PALETTE = ["#3c4a38", "#445340", "#4b5a44", "#52614a", "#5a684f", "#647158"];
const FAR_PALETTE = ["#485443", "#4e5a48", "#55614d", "#5b6752", "#606b56"];
const REED_PALETTE = ["#43503a", "#4c5a3f", "#586547", "#3a4735", "#626c50"];
const LITTER_PALETTE = ["#5b563f", "#66583f", "#4f543d", "#736547", "#404837", "#7b6a4a"];

function createEnvironmentMap(renderer: T.WebGLRenderer) {
  const width = 512, height = 256;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, "#f0f4e9");
  gradient.addColorStop(0.2, "#c0cbb8");
  gradient.addColorStop(0.45, "#6a7862");
  gradient.addColorStop(0.68, "#2c392f");
  gradient.addColorStop(1, "#060b09");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  // Dark forest silhouettes around the horizon for contrast in reflections.
  ctx.fillStyle = "#0c1410";
  for (let i = 0; i < 26; i++) {
    const x = (i / 26) * width + Math.sin(i * 2.7) * 8;
    const bandWidth = 3 + (i % 3) * 3;
    ctx.globalAlpha = 0.42 + (i % 4) * 0.08;
    ctx.fillRect(x, 92 + (i % 5) * 5, bandWidth, 150);
  }
  ctx.globalAlpha = 1;
  const glow = ctx.createRadialGradient(105, 48, 0, 105, 48, 78);
  glow.addColorStop(0, "rgba(255,255,247,1)");
  glow.addColorStop(0.25, "rgba(238,246,226,0.85)");
  glow.addColorStop(0.62, "rgba(200,216,188,0.25)");
  glow.addColorStop(1, "rgba(180,200,170,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
  const secondary = ctx.createRadialGradient(390, 70, 0, 390, 70, 58);
  secondary.addColorStop(0, "rgba(236,244,228,0.7)");
  secondary.addColorStop(1, "rgba(200,215,190,0)");
  ctx.fillStyle = secondary;
  ctx.fillRect(280, 0, 232, 180);
  const texture = new T.CanvasTexture(canvas);
  texture.mapping = T.EquirectangularReflectionMapping;
  texture.colorSpace = T.SRGBColorSpace;
  texture.needsUpdate = true;
  const pmrem = new T.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const target = pmrem.fromEquirectangular(texture);
  texture.dispose();
  pmrem.dispose();
  return target;
}

function createAtmosphereMotes(shared: SharedUniforms, count: number, pixelRatio: number) {
  const rng = makeRng(991);
  const clusters = [
    { x: -5.0, y: 4.6, z: -6.0, rx: 4.8, ry: 3.4, rz: 4.4 },
    { x: 5.2, y: 3.4, z: 1.8, rx: 4.0, ry: 2.6, rz: 3.4 },
    { x: -9.0, y: 2.8, z: 5.0, rx: 3.2, ry: 1.8, rz: 2.8 },
    { x: 3.4, y: 5.2, z: -11.0, rx: 5.6, ry: 4.0, rz: 4.6 },
    { x: -1.8, y: 2.4, z: 7.2, rx: 4.0, ry: 1.4, rz: 2.2 },
    { x: 10.5, y: 3.4, z: -6.0, rx: 3.4, ry: 2.4, rz: 4.0 },
    { x: 0.0, y: 6.8, z: -1.0, rx: 8.5, ry: 3.4, rz: 8.0 },
  ];
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const cluster = clusters[Math.floor(rng() * clusters.length)];
    const angle = rng() * Math.PI * 2;
    const radius = Math.sqrt(rng());
    positions[i * 3] = cluster.x + Math.cos(angle) * radius * cluster.rx;
    positions[i * 3 + 1] = Math.max(0.35, cluster.y + (rng() - 0.5) * 2 * cluster.ry * Math.sqrt(rng()));
    positions[i * 3 + 2] = cluster.z + Math.sin(angle) * radius * cluster.rz;
    seeds[i] = rng();
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(positions, 3));
  geometry.setAttribute("aSeed", new T.BufferAttribute(seeds, 1));
  const material = new T.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uPixelRatio: { value: pixelRatio },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uPixelRatio;
      attribute float aSeed;
      varying float vAlpha;
      varying vec3 vTint;
      float amShaft(vec3 p) {
        float sum = 0.0;
        sum += exp(-dot(p.xz - vec2(-5.0, -6.0), p.xz - vec2(-5.0, -6.0)) / 13.0) * smoothstep(1.2, 6.0, p.y);
        sum += exp(-dot(p.xz - vec2(3.6, 1.8), p.xz - vec2(3.6, 1.8)) / 9.0) * smoothstep(0.8, 4.5, p.y);
        sum += exp(-dot(p.xz - vec2(-3.5, 2.6), p.xz - vec2(-3.5, 2.6)) / 10.0) * smoothstep(1.0, 5.0, p.y);
        sum += exp(-dot(p.xz - vec2(7.0, -9.5), p.xz - vec2(7.0, -9.5)) / 12.0) * smoothstep(1.0, 5.5, p.y);
        return clamp(sum, 0.0, 1.0);
      }
      void main() {
        float phase = aSeed * 6.2831853;
        vec3 p = position;
        // Extremely slow organic drift, no rushing or pulsing motion.
        p.x += sin(uTime * 0.032 + phase + position.z * 0.17) * 0.55;
        p.y += sin(uTime * 0.021 + phase * 1.7) * 0.18 + cos(uTime * 0.014 + phase * 0.6) * 0.08;
        p.z += cos(uTime * 0.028 + phase * 1.3 + position.x * 0.13) * 0.45;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float depth = max(2.0, -mv.z);
        float shaft = amShaft(p);
        float depthFade = exp(-depth * 0.038) * smoothstep(0.8, 4.5, depth);
        vAlpha = (0.16 + aSeed * 0.2 + shaft * 0.46) * depthFade;
        vTint = mix(vec3(0.56, 0.60, 0.57), vec3(0.88, 0.90, 0.86), 0.35 + shaft * 0.5);
        gl_PointSize = clamp(uPixelRatio * (0.9 + aSeed * 1.55) * 22.0 / depth, 0.75, 3.4);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      varying vec3 vTint;
      void main() {
        float radius = length(gl_PointCoord - 0.5);
        float soft = 1.0 - smoothstep(0.1, 0.5, radius);
        gl_FragColor = vec4(vTint, soft * vAlpha * 0.72);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: T.NormalBlending,
  });
  const points = new T.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 4;
  return points;
}

function createUnderwaterMotes(shared: SharedUniforms, count: number, pixelRatio: number) {
  const rng = makeRng(481);
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = -4.5 + rng() * 12.5;
    positions[i * 3 + 1] = -1.05 + rng() * 2.55;
    positions[i * 3 + 2] = 1.2 + rng() * 8.8;
    seeds[i] = rng();
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(positions, 3));
  geometry.setAttribute("aSeed", new T.BufferAttribute(seeds, 1));
  const material = new T.ShaderMaterial({
    uniforms: {
      time: shared.uTime,
      uWaterLevel: shared.uWaterLevel,
      uPixelRatio: { value: pixelRatio },
    },
    vertexShader: `
      uniform float time;
      uniform float uWaterLevel;
      uniform float uPixelRatio;
      attribute float aSeed;
      varying float vAlpha;
      void main() {
        float phase = aSeed * 6.2831853;
        vec3 p = position;
        p.x += sin(time * 0.05 + phase + position.z * 0.4) * 0.34;
        p.y += cos(time * 0.036 + phase * 1.6) * 0.09;
        p.z += sin(time * 0.042 + phase * 0.8 + position.x * 0.35) * 0.28;
        if (p.y > uWaterLevel - 0.06) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          vAlpha = 0.0;
          return;
        }
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float depth = max(1.5, -mv.z);
        float surfaceFade = smoothstep(0.0, 0.45, uWaterLevel - p.y);
        vAlpha = (0.2 + aSeed * 0.28) * smoothstep(0.5, 2.0, depth) * exp(-depth * 0.045) * surfaceFade;
        gl_PointSize = clamp(uPixelRatio * (0.7 + aSeed * 1.1) * 18.0 / depth, 0.65, 2.5);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        float radius = length(gl_PointCoord - 0.5);
        float soft = 1.0 - smoothstep(0.08, 0.5, radius);
        vec3 organic = mix(vec3(0.63, 0.64, 0.57), vec3(0.86, 0.87, 0.8), 0.4);
        gl_FragColor = vec4(organic, soft * vAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: T.NormalBlending,
  });
  const points = new T.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 4;
  points.visible = false;
  return points;
}

type LightShaft = { mesh: T.Mesh; material: T.ShaderMaterial; baseOpacity: number; phase: number };

function createLightShafts(textures: TextureSet, shared: SharedUniforms): LightShaft[] {
  const geometry = new T.PlaneGeometry(1, 1);
  const definitions: [number, number, number, number, number, number, number, number][] = [
    // x, y, z, width, height, rotZ, rotY, opacity
    [-3.8, 5.1, -6.8, 2.5, 11.2, 0.24, 0.22, 0.085],
    [3.7, 4.8, -1.8, 2.0, 10.2, 0.20, -0.32, 0.055],
    [-0.8, 5.5, -12.5, 2.8, 11.5, 0.26, 0.1, 0.062],
  ];
  return definitions.map(([x, y, z, width, height, rotZ, rotY, opacity], index) => {
    const material = new T.ShaderMaterial({
      uniforms: {
        uTime: shared.uTime,
        uOpacity: { value: opacity },
        uNoise: { value: textures.noise },
        uTint: { value: new T.Color("#c8d0bd") },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uOpacity;
        uniform sampler2D uNoise;
        uniform vec3 uTint;
        varying vec2 vUv;
        void main() {
          float xEdge = smoothstep(0.0, 0.27, vUv.x) * smoothstep(1.0, 0.73, vUv.x);
          float yEdge = smoothstep(0.0, 0.58, vUv.y) * smoothstep(1.0, 0.9, vUv.y);
          float streaks = texture2D(uNoise, vec2(vUv.x * 1.35 + uTime * 0.0025, vUv.y * 0.42 - uTime * 0.0045)).r;
          float fine = texture2D(uNoise, vec2(vUv.x * 3.4 - uTime * 0.004, vUv.y * 1.2 + uTime * 0.003)).r;
          float body = 0.42 + 0.36 * streaks + 0.22 * fine;
          float alpha = xEdge * yEdge * body * uOpacity;
          gl_FragColor = vec4(uTint, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      side: T.DoubleSide,
      fog: false,
    });
    const mesh = new T.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(0, rotY, rotZ);
    mesh.scale.set(width, height, 1);
    mesh.renderOrder = 1;
    mesh.frustumCulled = true;
    return { mesh, material, baseOpacity: opacity, phase: index * 1.4 };
  });
}

function createVeil(
  bark: T.BufferGeometry | null,
  wet: T.BufferGeometry | null,
  leaves: LeafPlacement[],
  shared: SharedUniforms,
  pixelRatio: number,
) {
  const rng = makeRng(771);
  const positions: number[] = [];
  const colors: number[] = [];
  const sampleGeometry = (geometry: T.BufferGeometry | null, count: number, base: T.Color) => {
    if (!geometry) return;
    const attribute = geometry.getAttribute("position");
    if (!attribute) return;
    for (let i = 0; i < count; i++) {
      const index = Math.floor(rng() * attribute.count);
      positions.push(attribute.getX(index), attribute.getY(index), attribute.getZ(index));
      const shade = 0.55 + rng() * 0.55;
      colors.push(base.r * shade, base.g * shade, base.b * shade);
    }
  };
  sampleGeometry(bark, 2600, new T.Color("#7f877c"));
  sampleGeometry(wet, 700, new T.Color("#aeb7ad"));
  const silver = new T.Color("#c6cec2");
  for (let i = 0; i < 4200 && leaves.length; i++) {
    const leaf = leaves[Math.floor(rng() * leaves.length)];
    positions.push(
      leaf.position.x + (rng() - 0.5) * 0.7,
      leaf.position.y + (rng() - 0.5) * 0.5,
      leaf.position.z + (rng() - 0.5) * 0.7,
    );
    const color = leaf.color.clone().multiplyScalar(1.15 + rng() * 0.3).lerp(silver, rng() * 0.18);
    colors.push(color.r, color.g, color.b);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  const material = new T.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uReveal: { value: 1 },
      uPixelRatio: { value: pixelRatio },
      uSize: { value: 30 },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uReveal;
      uniform float uPixelRatio;
      uniform float uSize;
      varying vec3 vColor;
      varying float vFade;
      void main() {
        float phase = dot(position, vec3(1.7, 2.3, 1.1));
        vec3 p = position;
        p += vec3(
          sin(uTime * 0.25 + phase),
          cos(uTime * 0.21 + phase * 1.3),
          sin(uTime * 0.19 + phase * 0.7)
        ) * (0.07 + uReveal * 0.34);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vColor = color;
        vFade = exp(-max(0.0, -mv.z) * 0.014);
        gl_PointSize = clamp(uSize * uPixelRatio * (0.55 + 0.45 * fract(phase * 0.37)) / max(4.0, -mv.z), 1.0, 6.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vFade;
      uniform float uReveal;
      void main() {
        float edge = 1.0 - smoothstep(0.08, 0.5, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(vColor, edge * vFade * uReveal * 0.95);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    vertexColors: true,
  });
  const points = new T.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 3;
  return points;
}

export function createEnvironment(
  scene: T.Scene,
  renderer: T.WebGLRenderer,
  textures: TextureSet,
  library: MaterialLibrary,
  shared: SharedUniforms,
  environment: EnvironmentConfig,
  quality: Quality,
  loadGLTF: (url: string) => Promise<GLTF>,
  pending: Promise<unknown>[],
  botanicalView: { mode: BotanicalRenderMode },
  pointFogColor: string,
  fogDensity: number,
  pixelRatio: number,
  emitter?: ForestEmitter,
) {
  const rng = makeRng(20261222);
  const fogColor = new T.Color(FOG_HEX);
  const underwaterFog = new T.Color("#071012");
  const background = createBackgroundTexture();
  const fog = new T.FogExp2(FOG_HEX, environment.fogDensity);
  scene.background = background;
  scene.fog = fog;
  const envMap = createEnvironmentMap(renderer);
  scene.environment = envMap.texture;
  scene.environmentIntensity = 0.8;

  const materials = library.environment;
  const landscape = new T.Group();
  const atmosphere = new T.Group();
  const decorativeEffects = new T.Group();
  atmosphere.add(decorativeEffects);
  const forestLights = new T.Group();
  scene.add(landscape, atmosphere, forestLights);

  // Ground and wet banks.
  const ground = new T.Mesh(buildGroundGeometry(), library.ground);
  ground.receiveShadow = true;
  ground.name = "am-ground";
  landscape.add(ground);

  // Layered vegetation: midground and background forest.
  const envBark: T.BufferGeometry[] = [];
  const envWet: T.BufferGeometry[] = [];
  const envLeaves: LeafPlacement[] = [];
  const farColor = fogColor.clone();

  const addTree = (def: TreeDef, detail: "mid" | "far") => {
    const [x, z, rotation, scale, seed] = def;
    const tree = buildTree({
      seed,
      detail,
      leafCount: Math.round((detail === "mid" ? 760 : 270) * quality.leafScale),
      palette: detail === "mid" ? MID_PALETTE : FAR_PALETTE,
      hangingRoots: detail === "mid" ? 6 : 0,
      branchCount: detail === "mid" ? 4 : 3,
    });
    const matrix = new T.Matrix4().compose(
      new T.Vector3(x, -0.05, z),
      new T.Quaternion().setFromEuler(new T.Euler(0, rotation, 0)),
      new T.Vector3(scale, scale, scale),
    );
    transformTree(tree, matrix, color => {
      if (detail === "mid") color.multiplyScalar(0.94).lerp(farColor, 0.07);
      else color.multiplyScalar(0.84).lerp(farColor, 0.24);
    });
    if (tree.bark) envBark.push(tree.bark);
    if (tree.wet) envWet.push(tree.wet);
    envLeaves.push(...tree.leaves);
  };
  for (const def of MID_TREES) addTree(def, "mid");
  for (const def of FAR_TREES) addTree(def, "far");

  // Reeds and low leaf blades gather in irregular patches around the mature
  // tree bases and the flooded edge instead of forming a uniform centre ring.
  const reedColors = REED_PALETTE.map(value => new T.Color(value));
  const foliagePatches = [
    { x: 0.1, z: 0.1, rx: 5.4, rz: 4.8, weight: 1.7 },
    { x: 8.5, z: -10.5, rx: 4.4, rz: 3.9, weight: 0.95 },
    { x: -7, z: -4, rx: 3.5, rz: 3.1, weight: 0.8 },
    { x: 6, z: -5, rx: 3.6, rz: 3.1, weight: 0.8 },
    { x: -9.4, z: 4.2, rx: 3.0, rz: 2.8, weight: 0.55 },
    { x: 11.7, z: 5.8, rx: 2.9, rz: 2.5, weight: 0.5 },
    { x: -6.4, z: 5.4, rx: 3.0, rz: 2.2, weight: 0.45 },
    { x: 9.4, z: 4.8, rx: 3.0, rz: 2.4, weight: 0.45 },
    { x: 0.8, z: -12.5, rx: 5.0, rz: 3.0, weight: 0.6 },
    { x: -11.8, z: -8.8, rx: 3.1, rz: 2.7, weight: 0.45 },
    { x: 12.8, z: -11.4, rx: 3.1, rz: 2.7, weight: 0.45 },
  ];
  const patchTotal = foliagePatches.reduce((sum, patch) => sum + patch.weight, 0);
  const pickPatch = () => {
    let pick = rng() * patchTotal;
    for (const patch of foliagePatches) {
      pick -= patch.weight;
      if (pick <= 0) return patch;
    }
    return foliagePatches[0];
  };
  const reedTarget = Math.round(260 * quality.leafScale);
  for (let i = 0, placed = 0; i < reedTarget * 5 && placed < reedTarget; i++) {
    const patch = pickPatch();
    const angle = rng() * Math.PI * 2;
    const radius = Math.sqrt(rng());
    const x = patch.x + Math.cos(angle) * radius * patch.rx;
    const z = patch.z + Math.sin(angle) * radius * patch.rz;
    const y = groundSurfaceHeight(x, z) + 0.03;
    if (y < -1.02) continue;
    const broad = rng() < 0.24;
    const length = broad ? 0.42 + rng() * 0.46 : 0.52 + rng() * 0.94;
    const width = broad ? 0.36 + rng() * 0.3 : 0.11 + rng() * 0.14;
    const quaternion = new T.Quaternion().setFromEuler(new T.Euler(
      (rng() - 0.5) * (broad ? 1.1 : 0.5),
      rng() * Math.PI * 2,
      (rng() - 0.5) * (broad ? 1.1 : 0.45),
      "YXZ",
    ));
    const color = reedColors[Math.floor(rng() * reedColors.length)].clone().multiplyScalar(0.72 + rng() * 0.4);
    envLeaves.push({ position: new T.Vector3(x, y, z), quaternion, scale: new T.Vector3(length * width, length, length * 0.8), color });
    placed++;
  }

  // Fallen leaves and litter settle in thicker drifts around trunks and roots.
  const litterColors = LITTER_PALETTE.map(value => new T.Color(value));
  const litterLeaves: LeafPlacement[] = [];
  const litterTarget = 230;
  for (let i = 0, placed = 0; i < litterTarget * 6 && placed < litterTarget; i++) {
    const patch = pickPatch();
    const angle = rng() * Math.PI * 2;
    const radius = Math.sqrt(rng());
    const x = patch.x + Math.cos(angle) * radius * patch.rx * 0.9;
    const z = patch.z + Math.sin(angle) * radius * patch.rz * 0.9;
    const y = groundSurfaceHeight(x, z) + 0.025;
    if (y < -0.95) continue;
    const length = 0.13 + rng() * 0.24;
    const quaternion = new T.Quaternion().setFromEuler(new T.Euler(
      -Math.PI / 2 + (rng() - 0.5) * 0.3,
      rng() * Math.PI * 2,
      (rng() - 0.5) * 0.45,
      "YXZ",
    ));
    const color = litterColors[Math.floor(rng() * litterColors.length)].clone().multiplyScalar(0.7 + rng() * 0.45);
    litterLeaves.push({ position: new T.Vector3(x, y, z), quaternion, scale: new T.Vector3(length * (0.65 + rng() * 0.5), length, length), color });
    placed++;
  }

  // Submerged flood-tolerant grasses and broadleaf blades rooted directly in
  // the riverbed and flooded banks. They reuse the shared instanced leaf mesh,
  // adding no draw calls while thickening the foreground and middle ground
  // around the open fish/stingray corridor.
  const floodGrassRng = makeRng(48271);
  const floodPalette = ["#365236", "#426340", "#4f7349", "#2c452f", "#5a7e53"].map(value => new T.Color(value));
  const floodPatches: { x: number; z: number; rx: number; rz: number; weight: number; heightScale?: number }[] = [
    { x: 0.4, z: 3.4, rx: 3.4, rz: 1.45, weight: 1.6 },
    { x: -1.8, z: 5.0, rx: 1.1, rz: 0.75, weight: 0.75 },
    { x: 3.9, z: 5.0, rx: 1.1, rz: 0.75, weight: 0.75 },
    { x: -4.2, z: 4.6, rx: 1.6, rz: 1.6, weight: 0.85 },
    { x: 5.5, z: 4.4, rx: 1.6, rz: 1.5, weight: 0.85 },
    { x: 2.5, z: 2.4, rx: 2.2, rz: 1.1, weight: 0.7 },
    { x: 0.1, z: 9.7, rx: 0.7, rz: 0.55, weight: 0.8 },
    { x: 2.8, z: 9.7, rx: 0.7, rz: 0.55, weight: 0.8 },
    { x: 1.45, z: 9.8, rx: 0.9, rz: 0.45, weight: 0.5, heightScale: 0.72 },
    { x: -4.6, z: 9.4, rx: 1.45, rz: 1.2, weight: 0.7 },
    { x: 6.5, z: 9.2, rx: 1.35, rz: 1.2, weight: 0.7 },
    { x: -4.0, z: 7.0, rx: 1.0, rz: 1.0, weight: 0.5 },
    { x: 5.8, z: 7.0, rx: 1.0, rz: 1.0, weight: 0.5 },
  ];
  const floodPatchTotal = floodPatches.reduce((sum, patch) => sum + patch.weight, 0);
  const pickFloodPatch = () => {
    let pick = floodGrassRng() * floodPatchTotal;
    for (const patch of floodPatches) {
      pick -= patch.weight;
      if (pick <= 0) return patch;
    }
    return floodPatches[0];
  };
  const inOpenFishCorridor = (x: number, z: number) => x > -2.35 && x < 4.35 && z > 5.65 && z < 8.95;
  const floodClumpTarget = Math.round(145 * quality.leafScale);
  for (let i = 0, placed = 0; i < floodClumpTarget * 6 && placed < floodClumpTarget; i++) {
    const patch = pickFloodPatch();
    const angle = floodGrassRng() * Math.PI * 2;
    const radius = Math.sqrt(floodGrassRng());
    const cx = patch.x + Math.cos(angle) * radius * patch.rx;
    const cz = patch.z + Math.sin(angle) * radius * patch.rz;
    if (inOpenFishCorridor(cx, cz)) continue;
    const clumpGround = groundSurfaceHeight(cx, cz);
    if (clumpGround < -1.52) continue;
    const blades = 3 + Math.floor(floodGrassRng() * 3);
    for (let blade = 0; blade < blades; blade++) {
      const bx = cx + (floodGrassRng() - 0.5) * 0.36;
      const bz = cz + (floodGrassRng() - 0.5) * 0.36;
      if (inOpenFishCorridor(bx, bz)) continue;
      const baseY = groundSurfaceHeight(bx, bz) + 0.008;
      const broad = floodGrassRng() < 0.28;
      const deepBoost = Math.max(0, -baseY - 0.4) * 0.3;
      const heightScale = patch.heightScale ?? 1;
      const height = (broad
        ? Math.min(1.42, 0.66 + floodGrassRng() * 0.85 + deepBoost)
        : Math.min(1.95, 0.78 + floodGrassRng() * 1.25 + deepBoost)) * heightScale;
      const widthFactor = broad ? 0.27 + floodGrassRng() * 0.14 : 0.085 + floodGrassRng() * 0.085;
      const tiltX = (floodGrassRng() - 0.5) * (broad ? 0.42 : 0.28);
      const tiltZ = (floodGrassRng() - 0.5) * (broad ? 0.42 : 0.28);
      const quaternion = new T.Quaternion().setFromEuler(new T.Euler(
        tiltX,
        floodGrassRng() * Math.PI * 2,
        tiltZ,
        "YXZ",
      ));
      const color = floodPalette[Math.floor(floodGrassRng() * floodPalette.length)].clone()
        .multiplyScalar(0.72 + floodGrassRng() * 0.32);
      envLeaves.push({
        position: new T.Vector3(bx, baseY, bz),
        quaternion,
        scale: new T.Vector3(height * widthFactor, height, height * 0.86),
        color,
      });
    }
    placed++;
  }

  const envBarkGeometry = mergeAll(envBark);
  const envWetGeometry = mergeAll(envWet);
  if (envBarkGeometry) {
    const mesh = new T.Mesh(envBarkGeometry, materials.bark);
    mesh.castShadow = quality.shadows;
    mesh.receiveShadow = quality.shadows;
    landscape.add(mesh);
  }
  if (envWetGeometry) {
    const mesh = new T.Mesh(envWetGeometry, materials.wetBark);
    mesh.castShadow = quality.shadows;
    mesh.receiveShadow = false;
    landscape.add(mesh);
  }
  const envLeafMesh = createLeafMesh(envLeaves, materials.foliage, false);
  envLeafMesh.renderOrder = 1;
  landscape.add(envLeafMesh);
  const litterMesh = createLeafMesh(litterLeaves, materials.litter, false);
  landscape.add(litterMesh);

  // Low root flares physically bridge the larger trunks into the mud and
  // become visible habitat around flooded bases during high water.
  const rootRng = makeRng(6413);
  const rootGeometries: T.BufferGeometry[] = [];
  const rootBases: [number, number, number][] = [
    [0, 0, 1], [8.5, -10.5, 1.15], [-9.4, 4, 0.9], [11.7, 5.8, 0.9],
    [-5.7, 3.4, 0.92], [6.3, 3.0, 0.86],
  ];
  for (const [baseX, baseZ, scale] of rootBases) {
    const count = 4;
    for (let index = 0; index < count; index++) {
      const angle = index / count * Math.PI * 2 + (rootRng() - 0.5) * 0.7 + baseX * 0.11;
      const reach = (1.5 + rootRng() * 1.15) * scale;
      const points: [number, number, number][] = [];
      for (let step = 0; step <= 3; step++) {
        const t = step / 3;
        const wobble = Math.sin(t * 4.2 + index * 2.1 + baseZ) * 0.24 * t;
        const x = baseX + Math.cos(angle + wobble) * (0.28 + t * reach);
        const z = baseZ + Math.sin(angle + wobble) * (0.28 + t * reach) * 0.86;
        const lift = step === 0 ? 0.24 : step === 1 ? 0.09 : 0.015;
        points.push([x, groundSurfaceHeight(x, z) + lift, z]);
      }
      rootGeometries.push(createTaperedTube(
        points, 0.085 * scale, 0.018, 7, 5, rootRng, 0.09, 0.42,
      ));
    }
  }
  // Arching submerged roots frame the foreground and middle ground. Every end
  // is embedded in the measured terrain height so no root floats free.
  const floodRootRng = makeRng(9713);
  const addFloodRoot = (
    startX: number, startZ: number, endX: number, endZ: number,
    height: number, radius: number, bow: number,
  ) => {
    const dx = endX - startX, dz = endZ - startZ;
    const length = Math.max(0.1, Math.hypot(dx, dz));
    const nx = -dz / length, nz = dx / length;
    const points: [number, number, number][] = [];
    for (let step = 0; step <= 5; step++) {
      const t = step / 5;
      const bend = Math.sin(t * Math.PI) * bow;
      const x = startX + dx * t + nx * bend;
      const z = startZ + dz * t + nz * bend;
      const arch = Math.sin(t * Math.PI) * height * (0.84 + 0.16 * Math.sin(t * Math.PI * 2 + bow * 3));
      const y = groundSurfaceHeight(x, z) + 0.012 + Math.max(0, arch);
      points.push([x, y, z]);
    }
    rootGeometries.push(createTaperedTube(points, radius, 0.016, 10, 6, floodRootRng, 0.12, 0.42));
  };
  const floodRootArches: [number, number, number, number, number, number, number][] = [
    [-0.45, 9.8, 0.15, 8.4, 1.42, 0.105, 0.22],
    [-1.1, 8.0, -0.45, 7.0, 1.05, 0.07, -0.15],
    [3.55, 9.8, 2.7, 8.7, 1.38, 0.1, 0.18],
    [4.15, 8.0, 3.45, 7.1, 1.02, 0.075, 0.15],
    [-1.6, 6.0, -0.8, 5.0, 1.12, 0.085, 0.15],
    [4.35, 5.8, 3.7, 4.8, 1.08, 0.08, -0.12],
    [-2.2, 4.2, -0.6, 3.4, 1.35, 0.09, 0.24],
    [2.2, 4.3, 3.7, 3.7, 1.25, 0.085, -0.2],
    [-0.8, 4.8, -1.4, 3.2, 1.8, 0.1, 0.18],
    [2.9, 4.5, 3.5, 3.0, 1.7, 0.09, -0.18],
  ];
  for (const [sx, sz, ex, ez, height, radius, bow] of floodRootArches) {
    addFloodRoot(sx, sz, ex, ez, height, radius, bow);
  }
  const rootGeometry = mergeAll(rootGeometries);
  if (rootGeometry) {
    const roots = new T.Mesh(rootGeometry, materials.bark);
    roots.castShadow = quality.shadows;
    roots.receiveShadow = quality.shadows;
    roots.name = "am-root-flares";
    landscape.add(roots);
    // Feed real root surfaces into the independent atmospheric emission layer.
    emitter?.addGeometry(rootGeometry, quality.isMobile ? 1600 : 4200);
  }

  const botanicals = installForestBotanicals({
    parent: landscape,
    placements: BOTANICAL_PLACEMENTS,
    loadGLTF,
    pending,
    library,
    shared,
    shadows: quality.shadows,
    view: botanicalView,
    fogColor: pointFogColor,
    fogDensity,
    pixelRatio,
    mobile: quality.isMobile,
    emitter,
  });

  // Selective directional light filtering through the canopy.
  const hemisphere = new T.HemisphereLight(0xa7b7a6, 0x0e130f, 0.78);
  forestLights.add(hemisphere);
  const sun = new T.DirectionalLight(0xe9f0e2, environment.lightIntensity);
  sun.position.set(-10, 20, -9);
  sun.target.position.set(0, 2.8, 0);
  sun.castShadow = quality.shadows;
  if (quality.shadows) {
    sun.shadow.mapSize.set(quality.shadowSize, quality.shadowSize);
    sun.shadow.camera.left = -25;
    sun.shadow.camera.right = 25;
    sun.shadow.camera.top = 25;
    sun.shadow.camera.bottom = -25;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 65;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.045;
    sun.shadow.radius = 3;
  }
  forestLights.add(sun, sun.target);
  const fill = new T.DirectionalLight(0xb7c5b5, 0.68);
  fill.position.set(13, 7, 19);
  forestLights.add(fill);
  const ambientBounce = new T.PointLight(0xd5e2d1, 10, 36, 2);
  ambientBounce.position.set(-1.5, 8.2, 2.8);
  forestLights.add(ambientBounce);

  const specimenLights = new T.Group();
  const key = new T.DirectionalLight(0xf0f3f5, 2.6);
  key.position.set(3, 5, 4);
  const rim = new T.DirectionalLight(0xc4d0dd, 1.2);
  rim.position.set(-2, 3, -4);
  specimenLights.add(key, rim, new T.HemisphereLight(0xe1e5e9, 0x545956, 1.1));
  specimenLights.visible = false;
  scene.add(specimenLights);
  const specimenBackground = new T.Color("#0b0e10");

  // Luminous canopy openings behind the forest wall.
  const glowSprites: { sprite: T.Sprite; baseOpacity: number; phase: number }[] = [];
  const addGlow = (x: number, y: number, z: number, sx: number, sy: number, opacity: number, color: string, boost = 1) => {
    const softened = opacity * 0.42;
    const material = new T.SpriteMaterial({
      map: textures.glow,
      color: new T.Color(color).multiplyScalar(boost),
      transparent: true,
      opacity: softened,
      depthWrite: false,
      fog: false,
      blending: T.AdditiveBlending,
    });
    const sprite = new T.Sprite(material);
    sprite.position.set(x, y, z);
    sprite.scale.set(sx, sy, 1);
    decorativeEffects.add(sprite);
    glowSprites.push({ sprite, baseOpacity: softened, phase: glowSprites.length * 1.7 });
  };
  addGlow(-5, 8.4, -20, 24, 22, 0.9, "#e7efe0", 1.25);
  addGlow(-4, 8.0, -19, 9, 10, 0.95, "#f4f8ef", 1.7);
  addGlow(12, 7.2, -25, 17, 15, 0.5, "#dfe8d9", 1.15);
  addGlow(-19, 6.5, -23, 15, 13, 0.42, "#d8e2d2", 1.1);
  addGlow(-5, 15.6, -5, 11, 10, 0.5, "#edf3e6", 1.35);
  addGlow(0, 3.2, -34, 58, 24, 0.15, "#b7c6b3", 1);

  // Diffuse light and drifting mist replace the former theatrical cone meshes.
  const mistSprites: { sprite: T.Sprite; baseX: number; baseOpacity: number; phase: number; speed: number; drift: number }[] = [];
  const mistDefinitions: [number, number, number, number, number, number][] = ([
    [-5, 2.1, -9, 28, 9, 0.16],
    [7, 2.6, -13, 32, 10, 0.13],
    [-11, 3.0, -16, 34, 11, 0.12],
    [2, 1.5, 1.5, 22, 6, 0.08],
    [-7, 1.9, 5, 24, 7, 0.09],
    [11, 2.0, 1, 26, 8, 0.1],
    [0, 4.2, -23, 44, 14, 0.15],
    [-16, 3.6, 10, 26, 8, 0.08],
  ] as [number, number, number, number, number, number][]).slice(0, quality.mist);
  mistDefinitions.forEach(([x, y, z, sx, sy, opacity], index) => {
    const material = new T.SpriteMaterial({
      map: textures.mist,
      color: new T.Color("#d3dbd2"),
      transparent: true,
      opacity,
      depthWrite: false,
      fog: false,
    });
    const sprite = new T.Sprite(material);
    sprite.position.set(x, y, z);
    sprite.scale.set(sx, sy, 1);
    sprite.renderOrder = 1;
    atmosphere.add(sprite);
    mistSprites.push({ sprite, baseX: x, baseOpacity: opacity, phase: index * 1.9, speed: 0.045 + index * 0.007, drift: 0.6 + (index % 3) * 0.3 });
  });

  // Suspended silver-white motes in irregular clusters throughout the forest.
  const dust = createAtmosphereMotes(shared, quality.dust, quality.pixelRatio);
  atmosphere.add(dust);

  // Subtle dawn mist hovering immediately above the seasonal water surface
  // and drifting between the distant vegetation layers.
  const waterMist: {
    sprite: T.Sprite; baseX: number; baseZ: number; baseOpacity: number; phase: number; lift: number;
  }[] = [];
  const waterMistDefs: [number, number, number, number, number, number][] = [
    // x, z, width, height, opacity, lift above water
    [-3.8, 6.4, 26, 4.0, 0.075, 0.5],
    [4.6, 7.2, 30, 4.4, 0.062, 0.75],
    [-6.4, 1.6, 24, 3.4, 0.055, 0.45],
    [2.6, -4.5, 28, 3.8, 0.058, 0.6],
    [8.2, -8.5, 28, 4.2, 0.06, 0.7],
    [-1.5, -13.5, 32, 4.8, 0.065, 0.8],
    [1.5, 3.2, 38, 5.0, 0.045, 0.9],
  ];
  waterMistDefs.forEach(([x, z, width, height, opacity, lift], index) => {
    const material = new T.SpriteMaterial({
      map: textures.mist,
      color: new T.Color("#d2d7cc"),
      transparent: true,
      opacity,
      depthWrite: false,
      fog: false,
    });
    const sprite = new T.Sprite(material);
    sprite.position.set(x, shared.uWaterLevel.value + lift, z);
    sprite.scale.set(width, height, 1);
    sprite.renderOrder = 1;
    atmosphere.add(sprite);
    waterMist.push({
      sprite, baseX: x, baseZ: z, baseOpacity: opacity, phase: index * 1.7, lift,
    });
  });

  const underwaterMotes = createUnderwaterMotes(shared, quality.isMobile ? 90 : 190, quality.pixelRatio);
  scene.add(underwaterMotes);

  // Soft feathered sun shafts; no hard cone edges or spotlight geometry.
  const shafts = createLightShafts(textures, shared);
  const shaftGroup = new T.Group();
  shaftGroup.name = "am-canopy-light-shafts";
  for (const shaft of shafts) shaftGroup.add(shaft.mesh);
  atmosphere.add(shaftGroup);

  // Keep a faint point-cloud layer after the forest geometry comes into view.
  const veil = createVeil(envBarkGeometry, envWetGeometry, envLeaves, shared, quality.pixelRatio);
  landscape.add(veil);

  const update = (time: number, reveal: number, reducedMotion: boolean) => {
    const t = reducedMotion ? 0 : time;
    (dust.material as T.ShaderMaterial).uniforms.uTime.value = t;
    for (const shaft of shafts) {
      shaft.material.uniforms.uTime.value = t;
      const pulse = reducedMotion ? 1 : 0.9 + 0.1 * Math.sin(time * 0.11 + shaft.phase);
      shaft.material.uniforms.uOpacity.value = shaft.baseOpacity * pulse;
    }
    for (const item of mistSprites) {
      const x = reducedMotion ? item.baseX : item.baseX + Math.sin(time * item.speed + item.phase) * item.drift;
      item.sprite.position.x = x;
      const distance = item.sprite.position.distanceTo(ambientBounce.position);
      const lightWeight = Math.exp(-(distance * distance) / 36);
      item.sprite.material.opacity = item.baseOpacity * (0.18 + 0.62 * lightWeight);
    }
    for (const item of waterMist) {
      const drift = reducedMotion ? 0 : Math.sin(time * 0.047 + item.phase) * 1.1;
      item.sprite.position.x = item.baseX + drift;
      item.sprite.position.z = item.baseZ + (reducedMotion ? 0 : Math.cos(time * 0.039 + item.phase) * 0.45);
      item.sprite.position.y = shared.uWaterLevel.value + item.lift + (reducedMotion ? 0 : Math.sin(time * 0.06 + item.phase) * 0.07);
      const pulse = reducedMotion ? 1 : 0.86 + 0.14 * Math.sin(time * 0.09 + item.phase * 1.3);
      item.sprite.material.opacity = item.baseOpacity * pulse;
    }
    for (const item of glowSprites) {
      const material = item.sprite.material as T.SpriteMaterial;
      const pulse = reducedMotion ? 1 : 0.94 + 0.06 * Math.sin(time * 0.17 + item.phase);
      material.opacity = item.baseOpacity * pulse;
    }
    const veilMaterial = veil.material as T.ShaderMaterial;
    // Keep the faint point-cloud layer present after the forest reveal, as in
    // the earlier version, so its loose particles drift continuously.
    veilMaterial.uniforms.uReveal.value = 0.22 + reveal * 0.78;
    veilMaterial.uniforms.uTime.value = t;
    botanicals.update();
  };

  return {
    botanicalSpecimens: botanicals.specimens,
    update,
    setView(inspecting: boolean, underwater: boolean) {
      landscape.visible = !inspecting;
      atmosphere.visible = !inspecting && !underwater;
      underwaterMotes.visible = !inspecting && underwater;
      forestLights.visible = !inspecting;
      ambientBounce.intensity = underwater ? 1.5 : 10;
      specimenLights.visible = inspecting;
      scene.background = inspecting ? specimenBackground : underwater ? underwaterFog : background;
      fog.color.copy(underwater && !inspecting ? underwaterFog : fogColor);
      fog.density = environment.fogDensity * (underwater && !inspecting ? 2.7 : 1);
    },
    dispose() {
      envMap.dispose();
      background.dispose();
      scene.environment = null;
    },
  };
}
