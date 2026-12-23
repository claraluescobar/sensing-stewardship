import * as T from "three";
import type { EnvironmentConfig } from "@/config/amphibious/environment";
import {
  buildGroundGeometry,
  buildPlant,
  buildTree,
  createLeafMesh,
  groundSurfaceHeight,
  makeRng,
  mergeAll,
  transformTree,
  type LeafPlacement,
} from "./geometry";
import type { MaterialLibrary } from "./materials";
import type { SharedUniforms } from "./materials";
import type { TextureSet } from "./textures";

export const FOG_HEX = "#101a15";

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

const MID_TREES: TreeDef[] = [
  [-11.5, -7.5, 0.4, 0.86, 101],
  [10.5, -8.5, 1.9, 0.94, 202],
  [-16.5, -2.5, 2.7, 1.04, 303],
  [16.0, -3.0, 0.8, 0.92, 404],
  [-5.5, -15.5, 1.2, 0.96, 505],
  [6.5, -16.5, 2.1, 1.0, 606],
  [-20.0, -12.0, 0.2, 1.08, 707],
  [20.0, -13.5, 1.5, 1.0, 808],
  [-14.5, 3.5, 0.8, 0.94, 909],
  [15.5, 2.5, 2.4, 0.9, 1010],
];

const FAR_TREES: TreeDef[] = [
  [-29, -8, 0.4, 1.1, 1101],
  [-23, -21, 1.2, 1.0, 1102],
  [-12, -28, 2.1, 1.15, 1103],
  [0, -32, 0.7, 1.05, 1104],
  [12, -28, 2.8, 1.1, 1105],
  [23, -22, 1.5, 1.0, 1106],
  [31, -11, 0.2, 1.12, 1107],
  [-34, -21, 2.3, 1.06, 1108],
  [35, -23, 0.9, 1.08, 1109],
  [-37, 2, 1.7, 1.0, 1110],
  [38, 0, 2.6, 1.04, 1111],
  [-27, 11, 0.6, 0.95, 1112],
  [29, 12, 1.9, 0.98, 1113],
  [-18, -36, 2.9, 1.2, 1114],
  [19, -37, 1.1, 1.18, 1115],
  [-40, -11, 0.3, 1.1, 1116],
  [41, -13, 2.2, 1.06, 1117],
  [-31, 23, 1.4, 0.94, 1118],
  [33, 25, 0.8, 0.96, 1119],
  [-13, 32, 2.5, 1.0, 1120],
  [15, 34, 1.6, 0.98, 1121],
];

const MID_PALETTE = ["#3c4a38", "#445340", "#4b5a44", "#52614a", "#5a684f", "#647158"];
const FAR_PALETTE = ["#485443", "#4e5a48", "#55614d", "#5b6752", "#606b56"];
const PLANT_PALETTE = ["#2c3a2f", "#344438", "#3c4c3d", "#445341", "#4d5c47"];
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

function createBeamGeometry(length: number, radiusTop: number, radiusBottom: number, radialSegments = 20, heightSegments = 9) {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= heightSegments; i++) {
    const t = i / heightSegments;
    const y = t * length;
    const radius = radiusTop + (radiusBottom - radiusTop) * Math.pow(t, 0.85);
    for (let j = 0; j <= radialSegments; j++) {
      const angle = (j / radialSegments) * Math.PI * 2;
      positions.push(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
      uvs.push(j / radialSegments, t);
    }
  }
  const stride = radialSegments + 1;
  for (let i = 0; i < heightSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j, b = a + stride, c = b + 1, d = a + 1;
      indices.push(a, b, d, b, c, d);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function createBeamMaterial(textures: TextureSet, shared: SharedUniforms, intensity: number) {
  return new T.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uNoise: { value: textures.noise },
      uIntensity: { value: intensity },
      uColor: { value: new T.Color("#dde8d6") },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform sampler2D uNoise;
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        float facing = abs(dot(normalize(vNormalView), normalize(vViewPos)));
        float soft = pow(facing, 1.45);
        float along = smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.66, 1.0, vUv.y));
        float n1 = texture2D(uNoise, vec2(vUv.x * 1.7 + uTime * 0.006, vUv.y * 0.85 - uTime * 0.004)).r;
        float n2 = texture2D(uNoise, vec2(vUv.x * 3.3 - uTime * 0.004, vUv.y * 1.9 + uTime * 0.007)).r;
        float streak = smoothstep(0.25, 0.86, n1 * 0.65 + n2 * 0.55);
        float alpha = soft * along * (0.35 + 0.65 * streak) * uIntensity;
        gl_FragColor = vec4(uColor * (0.9 + 0.4 * streak), alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
  });
}

function createDust(textures: TextureSet, shared: SharedUniforms, count: number, pixelRatio: number) {
  const rng = makeRng(991);
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rng() - 0.5) * 20;
    positions[i * 3 + 1] = 0.4 + rng() * 12;
    positions[i * 3 + 2] = (rng() - 0.5) * 18;
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(positions, 3));
  const material = new T.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uPixelRatio: { value: pixelRatio },
      uSize: { value: 26 },
      uColor: { value: new T.Color("#e7efe2") },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uSize;
      varying float vFade;
      void main() {
        float phase = dot(position, vec3(1.7, 2.3, 1.1));
        vec3 p = position;
        p.x += sin(uTime * 0.11 + phase) * 0.65;
        p.y += sin(uTime * 0.08 + phase * 1.4) * 0.35;
        p.z += cos(uTime * 0.09 + phase * 0.7) * 0.45;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vFade = 0.35 + 0.65 * smoothstep(-0.2, 0.8, sin(uTime * 0.4 + phase));
        gl_PointSize = clamp(uSize * uPixelRatio * (0.6 + 0.4 * fract(phase)) / max(3.0, -mv.z), 1.0, 5.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      varying float vFade;
      void main() {
        float edge = 1.0 - smoothstep(0.1, 0.5, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(uColor, edge * vFade * 0.55);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  const points = new T.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 5;
  return points;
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
) {
  const rng = makeRng(20261222);
  const fogColor = new T.Color(FOG_HEX);
  const underwaterFog = new T.Color("#132421");
  const fog = new T.FogExp2(FOG_HEX, environment.fogDensity);
  scene.background = fogColor.clone();
  scene.fog = fog;
  const envMap = createEnvironmentMap(renderer);
  scene.environment = envMap.texture;
  scene.environmentIntensity = 0.8;

  const materials = library.environment;
  const landscape = new T.Group();
  const atmosphere = new T.Group();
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

  // Emergent reeds and ferns around the flooded tree bases.
  const reedColors = REED_PALETTE.map(value => new T.Color(value));
  for (let i = 0; i < Math.round(260 * quality.leafScale); i++) {
    const angle = rng() * Math.PI * 2;
    const radius = 1.5 + Math.pow(rng(), 0.7) * 6.2;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius * 0.9 + 0.4;
    const y = groundSurfaceHeight(x, z) + 0.03;
    if (y < -0.84) continue;
    const broad = rng() < 0.22;
    const length = broad ? 0.45 + rng() * 0.45 : 0.55 + rng() * 0.95;
    const width = broad ? 0.38 + rng() * 0.3 : 0.12 + rng() * 0.14;
    const quaternion = new T.Quaternion().setFromEuler(new T.Euler(
      (rng() - 0.5) * (broad ? 1.1 : 0.5),
      rng() * Math.PI * 2,
      (rng() - 0.5) * (broad ? 1.1 : 0.45),
      "YXZ",
    ));
    const color = reedColors[Math.floor(rng() * reedColors.length)].clone().multiplyScalar(0.72 + rng() * 0.4);
    envLeaves.push({ position: new T.Vector3(x, y, z), quaternion, scale: new T.Vector3(length * width, length, length * 0.8), color });
  }

  // Fallen leaves and litter resting on the exposed mud.
  const litterColors = LITTER_PALETTE.map(value => new T.Color(value));
  const litterLeaves: LeafPlacement[] = [];
  for (let i = 0; i < 230; i++) {
    const angle = rng() * Math.PI * 2;
    const radius = 0.8 + Math.pow(rng(), 0.75) * 7.5;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius * 0.9;
    const y = groundSurfaceHeight(x, z) + 0.025;
    if (y < -0.95) continue;
    const length = 0.15 + rng() * 0.22;
    const quaternion = new T.Quaternion().setFromEuler(new T.Euler(
      -Math.PI / 2 + (rng() - 0.5) * 0.3,
      rng() * Math.PI * 2,
      (rng() - 0.5) * 0.45,
      "YXZ",
    ));
    const color = litterColors[Math.floor(rng() * litterColors.length)].clone().multiplyScalar(0.7 + rng() * 0.45);
    litterLeaves.push({ position: new T.Vector3(x, y, z), quaternion, scale: new T.Vector3(length * (0.65 + rng() * 0.5), length, length), color });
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

  // Extra low understory ferns around the clearing edge.
  const understory = buildPlant(8821, PLANT_PALETTE, Math.round(220 * quality.leafScale));
  const understoryLeaves = understory.leaves.map(leaf => {
    leaf.position.applyMatrix4(new T.Matrix4().compose(
      new T.Vector3(-8.5, -0.2, -1.5),
      new T.Quaternion().setFromEuler(new T.Euler(0, 1.2, 0)),
      new T.Vector3(0.9, 0.9, 0.9),
    ));
    leaf.scale.multiplyScalar(0.9);
    return leaf;
  });
  if (understory.bark) {
    understory.bark.applyMatrix4(new T.Matrix4().compose(
      new T.Vector3(-8.5, -0.2, -1.5),
      new T.Quaternion().setFromEuler(new T.Euler(0, 1.2, 0)),
      new T.Vector3(0.9, 0.9, 0.9),
    ));
    const mesh = new T.Mesh(understory.bark, materials.wetBark);
    mesh.castShadow = quality.shadows;
    landscape.add(mesh);
  }
  const understoryMesh = createLeafMesh(understoryLeaves, materials.foliage, false);
  landscape.add(understoryMesh);

  // Selective directional light filtering through the canopy.
  const hemisphere = new T.HemisphereLight(0xa7b7a6, 0x0e130f, 0.52);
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
  const fill = new T.DirectionalLight(0xb7c5b5, 0.48);
  fill.position.set(13, 7, 19);
  forestLights.add(fill);
  const shaftLight = new T.PointLight(0xe5eee0, 26, 24, 1.8);
  shaftLight.position.set(-1.5, 3.4, 2.8);
  forestLights.add(shaftLight);

  const specimenLights = new T.Group();
  const key = new T.DirectionalLight(0xf0f3f5, 2.6);
  key.position.set(3, 5, 4);
  const rim = new T.DirectionalLight(0xc4d0dd, 1.2);
  rim.position.set(-2, 3, -4);
  specimenLights.add(key, rim, new T.HemisphereLight(0xe1e5e9, 0x545956, 1.1));
  specimenLights.visible = false;
  scene.add(specimenLights);
  const specimenBackground = new T.Color("#111916");

  // Luminous canopy openings behind the forest wall.
  const glowSprites: { sprite: T.Sprite; baseOpacity: number; phase: number }[] = [];
  const addGlow = (x: number, y: number, z: number, sx: number, sy: number, opacity: number, color: string, boost = 1) => {
    const material = new T.SpriteMaterial({
      map: textures.glow,
      color: new T.Color(color).multiplyScalar(boost),
      transparent: true,
      opacity,
      depthWrite: false,
      fog: false,
      blending: T.AdditiveBlending,
    });
    const sprite = new T.Sprite(material);
    sprite.position.set(x, y, z);
    sprite.scale.set(sx, sy, 1);
    atmosphere.add(sprite);
    glowSprites.push({ sprite, baseOpacity: opacity, phase: glowSprites.length * 1.7 });
  };
  addGlow(-5, 8.4, -20, 24, 22, 0.9, "#e7efe0", 1.25);
  addGlow(-4, 8.0, -19, 9, 10, 0.95, "#f4f8ef", 1.7);
  addGlow(12, 7.2, -25, 17, 15, 0.5, "#dfe8d9", 1.15);
  addGlow(-19, 6.5, -23, 15, 13, 0.42, "#d8e2d2", 1.1);
  addGlow(-5, 15.6, -5, 11, 10, 0.5, "#edf3e6", 1.35);
  addGlow(0, 3.2, -34, 58, 24, 0.15, "#b7c6b3", 1);

  // Soft volumetric light shafts.
  const beamDefinitions: { start: T.Vector3; end: T.Vector3; top: number; bottom: number; strength: number }[] = [
    { start: new T.Vector3(-5.5, 15.8, -6), end: new T.Vector3(-1.0, 0.15, 2.2), top: 0.9, bottom: 3.8, strength: 1.0 },
    { start: new T.Vector3(-3.0, 14.2, -3.2), end: new T.Vector3(1.3, 0.15, 4.4), top: 0.7, bottom: 2.9, strength: 0.8 },
    { start: new T.Vector3(-8.4, 16.4, -9), end: new T.Vector3(-5.2, 0.15, 0.6), top: 1.1, bottom: 4.2, strength: 0.5 },
    { start: new T.Vector3(1.0, 15.2, -8.5), end: new T.Vector3(4.2, 0.15, 0.8), top: 0.8, bottom: 3.0, strength: 0.38 },
    { start: new T.Vector3(-10.5, 14.4, 1.5), end: new T.Vector3(-7.4, 0.15, 5.2), top: 0.6, bottom: 2.4, strength: 0.3 },
  ].slice(0, quality.isMobile ? 3 : 5);
  const beams: T.Mesh[] = [];
  for (const definition of beamDefinitions) {
    const direction = definition.end.clone().sub(definition.start);
    const length = direction.length();
    const geometry = createBeamGeometry(length, definition.top, definition.bottom);
    const material = createBeamMaterial(textures, shared, environment.beamIntensity * definition.strength);
    const mesh = new T.Mesh(geometry, material);
    mesh.position.copy(definition.start);
    mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), direction.normalize());
    mesh.renderOrder = 4;
    mesh.frustumCulled = false;
    atmosphere.add(mesh);
    beams.push(mesh);
  }

  // Layered mist sheets drifting through the midground.
  const mistSprites: { sprite: T.Sprite; baseX: number; phase: number; speed: number; drift: number }[] = [];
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
      color: new T.Color("#9eab9c"),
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
    mistSprites.push({ sprite, baseX: x, phase: index * 1.9, speed: 0.045 + index * 0.007, drift: 0.6 + (index % 3) * 0.3 });
  });

  // Dust motes suspended in the shafts.
  const dust = createDust(textures, shared, quality.dust, quality.pixelRatio);
  atmosphere.add(dust);

  // Keep a faint point-cloud layer after the forest geometry comes into view.
  const veil = createVeil(envBarkGeometry, envWetGeometry, envLeaves, shared, quality.pixelRatio);
  landscape.add(veil);

  const update = (time: number, reveal: number, reducedMotion: boolean) => {
    const t = reducedMotion ? 0 : time;
    for (const mesh of beams) {
      const material = mesh.material as T.ShaderMaterial;
      material.uniforms.uTime.value = t;
    }
    dust.visible = !reducedMotion;
    if (!reducedMotion) {
      const material = dust.material as T.ShaderMaterial;
      material.uniforms.uTime.value = time;
    }
    for (const item of mistSprites) {
      const x = reducedMotion ? item.baseX : item.baseX + Math.sin(time * item.speed + item.phase) * item.drift;
      item.sprite.position.x = x;
    }
    for (const item of glowSprites) {
      const material = item.sprite.material as T.SpriteMaterial;
      const pulse = reducedMotion ? 1 : 0.94 + 0.06 * Math.sin(time * 0.17 + item.phase);
      material.opacity = item.baseOpacity * pulse;
    }
    const veilMaterial = veil.material as T.ShaderMaterial;
    veilMaterial.uniforms.uReveal.value = 0.22 + reveal * 0.78;
    veilMaterial.uniforms.uTime.value = t;
  };

  return {
    update,
    setView(inspecting: boolean, underwater: boolean) {
      landscape.visible = !inspecting;
      atmosphere.visible = !inspecting && !underwater;
      forestLights.visible = !inspecting;
      shaftLight.intensity = underwater ? 5 : 26;
      specimenLights.visible = inspecting;
      scene.background = inspecting ? specimenBackground : underwater ? underwaterFog : fogColor;
      fog.color.copy(underwater && !inspecting ? underwaterFog : fogColor);
      fog.density = environment.fogDensity * (underwater && !inspecting ? 2.7 : 1);
    },
    dispose() {
      envMap.dispose();
      scene.environment = null;
    },
  };
}
