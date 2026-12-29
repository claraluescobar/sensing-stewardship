import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import { PLYLoader } from "three/addons/loaders/PLYLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { clone as cloneSkeleton } from "three/addons/utils/SkeletonUtils.js";
import { assets } from "@/config/amphibious/assets";
import { defaultEnvironment, type EnvironmentConfig } from "@/config/amphibious/environment";
import { seasonalValue, type SceneConfig, type SceneObject, type Vec3 } from "@/config/amphibious/scene";
import { fallbackFishConfig, species, type FishConfig } from "@/config/amphibious/species";
import { createEnvironment, FOG_HEX, type Quality } from "./environment";
import { createFishSchool, type FishSchool, type InspectStatus } from "./fish";
import {
  buildFruitGeometry,
  buildPlant,
  buildSeedGeometry,
  buildTree,
  createLeafMesh,
  groundSurfaceHeight,
  type LeafPlacement,
} from "./geometry";
import { createMaterialLibrary, type DissolveUniform, type SeasonalUniforms, type SharedUniforms } from "./materials";
import { cloud, procedural, sampleMesh } from "./particles";
import { createTextures } from "./textures";
import { createWater } from "./water";
import {
  BOTANICAL_SETTINGS,
  botanicalAssemblyGeometry,
  loadBotanicalPoints,
  applyBotanicalMode,
  prepareBotanicalModel,
  specimenAnchor,
  type BotanicalAssetKey,
  type BotanicalRenderMode,
} from "./botanical";
import { loadPhotographicSurfaces } from "./surfaces";
import { patchPerimeterFade } from "./boundary";
import { createNewFauna } from "./newFauna";
import { createAquaticParticles, type AquaticSource } from "./aquatic";
import { createForestEmitter } from "./emitter";
import { createFruitDispersal } from "./fruitDispersal";

export type SpeciesAnnotation = {
  id: string;
  scientificName: string;
  x: number;
  baseY: number;
  topY: number;
  opacity: number;
};

export type WorldState = {
  progress: number;
  cameraProgress?: number;
  guided: boolean;
  paused: boolean;
  selected: string | null;
  editor: boolean;
  transform: "translate" | "rotate" | "scale";
  inspect: boolean;
  underwater: boolean;
  botanicalMode?: BotanicalRenderMode;
  satelliteOpen?: boolean;
};

type Cloud = ReturnType<typeof cloud>;
type Stage = { from: number; node: T.Group; mixer?: T.AnimationMixer; duration?: number; update: (() => void)[]; botanical?: boolean; points?: T.Points; ensurePoints?: () => Promise<void> };
type MaterialEntry = { material: T.MeshPhysicalMaterial; base: T.Color };
type Organism = {
  config: SceneObject;
  node: T.Group;
  detail: T.Group;
  placeholder: Cloud;
  clouds: Cloud[];
  stages: Stage[];
  materials: MaterialEntry[];
  dissolve: DissolveUniform;
  seasonal?: SeasonalUniforms;
  flower?: { mesh: T.InstancedMesh; material: T.MeshPhysicalMaterial };
  path?: T.CatmullRomCurve3;
  anchor: T.Vector3;
  fish?: FishSchool;
  fishConfig?: FishConfig;
};

const PLANT_PALETTE = ["#2c3a2f", "#344438", "#3c4c3d", "#445341", "#4d5c47"];
const FLOWER_PALETTE = ["#dfdec4", "#e8e6d0", "#d4d5bc", "#f0eddc"];
const INSPECT_OFFSET = new T.Vector3(0.42, 0.26, 1).normalize();
const UNDERWATER_CAMERA = { position: [1.45, 0.98, 12.6], target: [0.45, 0.5, 4.8] } satisfies Record<string, Vec3>;
const EXPLORE_HOME = { position: [4.8, 1.05, 10.2], target: [3.0, 2.1, -6.2] } satisfies Record<string, Vec3>;
// Free-exploration stays inside the visually developed interior. The guided camera
// is not constrained by these limits so its authored keyframes remain intact.
const EXPLORE_TARGET = { minX: -5.5, maxX: 7.5, minY: 0.45, maxY: 6.2, minZ: -9.2, maxZ: 4.6 } as const;
const EXPLORE_AREA = { x: 1.5, z: -4.5, rx: 15.5, rz: 19.5 } as const;
const EXPLORE_MAX_DISTANCE = 22.5;
const UNDERWATER_TARGET = { minX: -4.2, maxX: 7.0, minZ: 1.8, maxZ: 8.0 } as const;
const UNDERWATER_MAX_DISTANCE = 13.5;

function dispose(...roots: T.Object3D[]) {
  const geometries = new Set<T.BufferGeometry>();
  const materials = new Set<T.Material>();
  const textures = new Set<T.Texture>();
  for (const root of roots) {
    root.traverse(object => {
      if (object instanceof T.InstancedMesh) object.dispose();
      if (object instanceof T.SkinnedMesh) object.skeleton.dispose();
      if (object instanceof T.Mesh || object instanceof T.Points || object instanceof T.Line) geometries.add(object.geometry);
      if (object instanceof T.Mesh || object instanceof T.Points || object instanceof T.Line || object instanceof T.Sprite) {
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
      }
    });
  }
  geometries.forEach(geometry => geometry.dispose());
  materials.forEach(material => {
    for (const value of Object.values(material)) {
      if (value instanceof T.Texture) textures.add(value);
    }
    material.dispose();
  });
  textures.forEach(texture => texture.dispose());
}

function resolveEnvironment(input: EnvironmentConfig | undefined): EnvironmentConfig {
  return {
    ...defaultEnvironment,
    ...input,
    water: { ...defaultEnvironment.water, ...input?.water },
    materials: { ...defaultEnvironment.materials, ...input?.materials },
  };
}

function detectQuality(): Quality {
  const small = window.matchMedia("(max-width: 720px)").matches || window.matchMedia("(pointer: coarse)").matches;
  // An integrated GPU pays for every pixel of the water reflection and shadow pass.
  // Keep texture detail and geometry intact; adapt only screen-space work.
  const pixelRatio = Math.min(window.devicePixelRatio || 1, small ? 1 : 1.15);
  return {
    isMobile: small,
    pixelRatio,
    leafScale: small ? 0.55 : 1,
    shadows: !small,
    shadowSize: 1024,
    bloom: false,
    antialias: !small,
    reflectionWidth: small ? 224 : 320,
    reflectionHeight: small ? 160 : 224,
    mist: small ? 5 : 8,
    dust: small ? 180 : 420,
  };
}

export function createWorld(
  host: HTMLElement, configuration: SceneConfig, state: () => WorldState,
  callbacks: {
    select: (id: string | null) => void;
    anchor?: (x: number, y: number, visible: boolean) => void;
    annotations?: (items: SpeciesAnnotation[]) => void;
    camera: (position: Vec3, target: Vec3) => void;
    transform: (id: string, position: Vec3, rotation: Vec3, scale: number) => void;
    unavailable: () => void;
    hover?: (label: string | null, x: number, y: number) => void;
    inspectStatus?: (status: InspectStatus) => void;
    initialCamera?: { position: Vec3; target: Vec3 };
    faunaReady?: (configs: SceneObject[]) => void;
  },
) {
  const quality = detectQuality();
  const auditParams = new URLSearchParams(window.location.search);
  const auditEnabled = auditParams.has("perf");
  const auditVariant = auditEnabled ? auditParams.get("audit") : null;
  if (auditVariant === "noShadows") quality.shadows = false;
  const environment = resolveEnvironment(configuration.environment);
  const textures = createTextures();
  const shared: SharedUniforms = { uTime: { value: 0 }, uWaterLevel: { value: 0 }, uGroundDryness: { value: 0 } };
  const library = createMaterialLibrary(textures, environment, shared);

  const renderer = new T.WebGLRenderer({ antialias: quality.antialias, alpha: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(quality.pixelRatio);
  renderer.setClearColor(0x030405);
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = environment.exposure;
  renderer.shadowMap.enabled = quality.shadows;
  if (auditEnabled) renderer.info.autoReset = false;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const gpuTimer = auditEnabled ? gl.getExtension("EXT_disjoint_timer_query_webgl2") as
    { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null : null;
  let gpuQuery: WebGLQuery | null = null;
  const auditSamples: { cpuMs: number; renderMs: number; environmentMs: number; fishMs: number; gpuMs: number | null; calls: number; triangles: number }[] = [];
  const auditWindow = window as Window & { __amAudit?: {
    latest?: object;
    samples: typeof auditSamples;
    snapshot: () => object;
  } };
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.domElement.setAttribute("aria-label", "Interactive illustration of a seasonally flooded Amazonian forest");
  host.append(renderer.domElement);

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(42, 1, 0.08, 140);
  camera.layers.enable(2);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.minDistance = 0.2;
  controls.maxDistance = 1000;
  controls.maxPolarAngle = Math.PI;
  const transform = new TransformControls(camera, renderer.domElement);
  transform.setSize(0.8);
  const gizmo = transform.getHelper();
  scene.add(gizmo);
  transform.enabled = false;
  const dragPosition = new T.Vector3(), dragRotation = new T.Euler();
  transform.addEventListener("dragging-changed", event => {
    controls.enabled = !event.value;
    const node = transform.object;
    if (!node) return;
    if (event.value) {
      dragPosition.copy(node.position);
      dragRotation.copy(node.rotation);
    } else {
      const config = entries.get(node.userData.organism)?.config;
      if (!config) return;
      const position = node.position.clone().sub(dragPosition).add(new T.Vector3(...config.position)).toArray();
      const rotation: Vec3 = [
        node.rotation.x - dragRotation.x + config.rotation[0],
        node.rotation.y - dragRotation.y + config.rotation[1],
        node.rotation.z - dragRotation.z + config.rotation[2],
      ];
      const factor = config.kind === "fish" ? config.scale : 1;
      const scale = Math.max(0.05, factor * (node.scale.x + node.scale.y + node.scale.z) / 3);
      callbacks.transform(config.id, position, rotation, scale);
    }
  });
  const initialCamera = callbacks.initialCamera ?? configuration.camera[0];
  camera.position.fromArray(initialCamera.position);
  controls.target.fromArray(initialCamera.target);
  controls.update();
  // Continuous spline paths for the guided sequence; sampled with a slower,
  // independently timed, eased camera clock.
  const guidedPositionCurve = new T.CatmullRomCurve3(
    configuration.camera.map(frame => new T.Vector3(...frame.position)), false, "centripetal", 0.5,
  );
  const guidedTargetCurve = new T.CatmullRomCurve3(
    configuration.camera.map(frame => new T.Vector3(...frame.target)), false, "centripetal", 0.5,
  );

  let disposed = false;
  const loadedModels = new Set<T.Group>();
  const gltfCache = new Map<string, Promise<GLTF>>();
  const gltfLoader = new GLTFLoader();
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  const loadGLTF = (url: string) => {
    let request = gltfCache.get(url);
    if (!request) {
      request = gltfLoader.loadAsync(url).then(gltf => {
        if (disposed) {
          dispose(gltf.scene);
          throw new Error("The exhibition scene was closed");
        }
        loadedModels.add(gltf.scene);
        return gltf;
      }).catch(error => {
        gltfCache.delete(url);
        throw error;
      });
      gltfCache.set(url, request);
    }
    return request;
  };
  const pending: Promise<unknown>[] = [];
  loadPhotographicSurfaces(library, pending);

  const botanicalView = { mode: "mesh" as BotanicalRenderMode };
  const { water, uniforms: waterUniforms } = createWater(environment, textures, quality);
  const renderReflection = water.onBeforeRender;
  let reflectionFrame = 0;
  let reflectionInterval = quality.isMobile ? 3 : 2;
  water.onBeforeRender = function (...args) {
    if (auditVariant === "noReflection" || ++reflectionFrame % reflectionInterval !== 0) return;
    const reflectionCamera = (water as unknown as {
      getReflectionCamera?: (camera: T.Camera) => T.Camera;
    }).getReflectionCamera?.(args[2] as T.Camera);
    // Scientific point clouds stay out of the low-resolution planar mirror so
    // they do not smear into bright blobs on the water surface.
    reflectionCamera?.layers.disable(2);
    renderReflection.call(water, ...args);
  };
  scene.add(water);
  const forestEmitter = createForestEmitter(shared, quality.pixelRatio, quality.isMobile ? 26000 : 46000);
  scene.add(forestEmitter.points);
  const environmentLayer = createEnvironment(
    scene, renderer, textures, library, shared, environment, quality, loadGLTF, pending,
    botanicalView, FOG_HEX, environment.fogDensity, quality.pixelRatio, forestEmitter,
  );
  const newFauna = createNewFauna({
    parent: scene, loadGLTF, pending, mobile: quality.isMobile,
    barkMaterial: library.environment.bark,
  });
  const aquaticParticles = createAquaticParticles(shared, quality.pixelRatio);
  scene.add(aquaticParticles.group);
  callbacks.faunaReady?.(newFauna.configs);
  const faunaProxy = new T.Object3D();
  scene.add(faunaProxy);
  if (auditEnabled) auditWindow.__amAudit = {
    samples: auditSamples,
    snapshot: () => {
      const geometry = new Set<T.BufferGeometry>(), maps = new Set<T.Texture>();
      scene.traverse(object => {
        if (object instanceof T.Mesh || object instanceof T.Points || object instanceof T.Line) {
          geometry.add(object.geometry);
        }
        if ("material" in object && object.material) {
          for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
            if (!(material instanceof T.Material)) continue;
            for (const value of Object.values(material)) if (value instanceof T.Texture) maps.add(value);
          }
        }
      });
      let geometryBytes = 0, textureBytes = 0;
      for (const shape of geometry) {
        for (const attribute of Object.values(shape.attributes)) {
          geometryBytes += attribute instanceof T.InterleavedBufferAttribute
            ? attribute.data.array.byteLength : attribute.array.byteLength;
        }
        if (shape.index) geometryBytes += shape.index.array.byteLength;
      }
      for (const texture of maps) {
        const image = texture.image as { width?: number; height?: number } | undefined;
        textureBytes += (image?.width ?? 0) * (image?.height ?? 0) * 4 * 4 / 3;
      }
      return {
        gpuTimerSupported: Boolean(gpuTimer),
        buffer: [renderer.domElement.width, renderer.domElement.height],
        dpr: quality.pixelRatio,
        reflectionInterval,
        geometryBytes, textureBytes,
        gpuResources: { ...renderer.info.memory },
        sceneObjects: { geometries: geometry.size, textures: maps.size },
        progress: state().progress,
        waterLevel: waterLevel(state().progress),
        fruitDispersal: fruitDispersal.stats(),
        camera: camera.position.toArray(),
        target: controls.target.toArray(),
        annotationCandidates: annotationCandidates.map(item => ({ id: item.id, name: item.scientificName })),
        annotations: computeAnnotations(),
        aquatic: aquaticParticles.stats(waterLevel(state().progress)),
        snakeAnchor: newFauna.anchorSnapshot(),
        mothPositions: newFauna.mothPositions(),
        points: (() => {
          const layers: { name: string; visible: boolean; parentVisible: boolean; count: number; opacity: number | null; center?: number[] }[] = [];
          scene.traverse(object => {
            if (!(object instanceof T.Points)) return;
            const uniform = (object.material as T.ShaderMaterial).uniforms?.opacity;
            object.updateWorldMatrix(true, false);
            object.geometry.computeBoundingBox();
            const center = object.geometry.boundingBox
              ? object.geometry.boundingBox.clone().applyMatrix4(object.matrixWorld).getCenter(new T.Vector3()).toArray()
              : undefined;
            layers.push({
              name: object.name || "(unnamed)",
              visible: object.visible,
              parentVisible: Boolean(object.parent?.visible),
              count: object.geometry.getAttribute("position")?.count ?? 0,
              opacity: typeof uniform?.value === "number" ? uniform.value : null,
              center,
            });
          });
          return layers;
        })(),
      };
    },
  };

  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let outputPass: OutputPass | null = null;
  if (quality.bloom) {
    const target = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, samples: quality.antialias ? 4 : 0 });
    composer = new EffectComposer(renderer, target);
    composer.setPixelRatio(quality.pixelRatio);
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(new T.Vector2(1, 1), 0.26, 0.55, 0.82);
    composer.addPass(bloomPass);
    outputPass = new OutputPass();
    composer.addPass(outputPass);
  }

  const entries = new Map<string, Organism>();
  const addMaterials = (entry: Organism, ...materials: T.MeshPhysicalMaterial[]) => {
    for (const material of materials) {
      if (!entry.materials.some(item => item.material === material)) {
        entry.materials.push({ material, base: material.color.clone() });
      }
    }
  };

  // Inspection camera state. Kept outside the entity loop so the hover and
  // pointer handlers can react without rebuilding the world.
  let inspectActive = false;
  let inspectEntryId: string | null = null;
  let inspectIndex: number | null = null;
  let inspectPhase: "idle" | "enter" | "hold" | "exit" = "idle";
  let fishTime = 0;
  let inspectClock = 0;
  let driftClock = 0;
  let lastFrame = performance.now();
  const savedCamera = { position: new T.Vector3(), target: new T.Vector3() };
  const overviewCamera = { position: new T.Vector3(), target: new T.Vector3() };
  const fishTarget = new T.Vector3();
  const heldTarget = new T.Vector3();
  const inspectGoal = new T.Vector3();
  const inspectOffset = new T.Vector3();
  const inspectQuaternion = new T.Quaternion();
  const inspectFrame = host.querySelector<HTMLElement>(".am-inspection-frame");
  const viewShift = new T.Vector2(), frameShift = new T.Vector2();
  let frameSize = 1, width = 1, height = 1;
  let lastFit = 1;
  let underwater = false, movingView = false;
  let previousGuided = state().guided && !state().editor;

  function restoreEcosystemControls() {
    // Guided, inspection transitions and editor transforms use unconstrained
    // OrbitControls limits; free-exploration applies its own framed interior below.
    controls.minDistance = 0.2;
    controls.maxDistance = 1000;
    controls.minPolarAngle = 0;
    controls.maxPolarAngle = Math.PI;
    controls.minAzimuthAngle = -Infinity;
    controls.maxAzimuthAngle = Infinity;
    controls.enablePan = true;
  }

  function applyExploreControlLimits(underwaterView: boolean) {
    controls.minDistance = 1.8;
    controls.maxDistance = 48; // distance is smoothly constrained in constrainExploreCamera
    controls.minPolarAngle = underwaterView ? 0.30 : 0.34;
    controls.maxPolarAngle = Math.PI * (underwaterView ? 0.60 : 0.55);
    controls.minAzimuthAngle = -0.82;
    controls.maxAzimuthAngle = 0.82;
    controls.enablePan = true;
  }

  const constrainOffset = new T.Vector3();

  function constrainExploreCamera(elapsed: number, level: number, underwaterView: boolean, reducedMotion: boolean) {
    const strength = reducedMotion ? 1 : 1 - Math.exp(-10 * elapsed);
    const target = controls.target;
    const pos = camera.position;

    // Orbit target stays in the developed interior.
    const minTX = underwaterView ? UNDERWATER_TARGET.minX : EXPLORE_TARGET.minX;
    const maxTX = underwaterView ? UNDERWATER_TARGET.maxX : EXPLORE_TARGET.maxX;
    const minTZ = underwaterView ? UNDERWATER_TARGET.minZ : EXPLORE_TARGET.minZ;
    const maxTZ = underwaterView ? UNDERWATER_TARGET.maxZ : EXPLORE_TARGET.maxZ;
    const tx = T.MathUtils.clamp(target.x, minTX, maxTX);
    const tz = T.MathUtils.clamp(target.z, minTZ, maxTZ);
    if (tx !== target.x) target.x += (tx - target.x) * strength;
    if (tz !== target.z) target.z += (tz - target.z) * strength;
    const targetBed = groundSurfaceHeight(target.x, target.z);
    const targetFloor = underwaterView
      ? targetBed + 0.22
      : Math.max(EXPLORE_TARGET.minY, targetBed + 0.28);
    const targetCeiling = underwaterView ? Math.max(targetFloor + 0.05, level - 0.12) : EXPLORE_TARGET.maxY;
    const desiredTargetY = T.MathUtils.clamp(target.y, targetFloor, targetCeiling);
    target.y += (desiredTargetY - target.y) * strength;
    // Keep the target safely out of the bed / above the surface even during large pans.
    if (underwaterView && target.y > level - 0.02) target.y = level - 0.06;
    if (target.y < targetBed + 0.08) target.y = targetBed + 0.08;

    // Maximum zoom-out, then the bounded horizontal interior ellipse.
    const maxDistance = underwaterView ? UNDERWATER_MAX_DISTANCE : EXPLORE_MAX_DISTANCE;
    constrainOffset.copy(pos).sub(target);
    let distance = constrainOffset.length();
    if (distance < 1e-4) {
      constrainOffset.set(0, 1, 1);
      distance = constrainOffset.length();
    }
    if (distance > maxDistance) {
      const desired = target.clone().addScaledVector(constrainOffset, maxDistance / distance);
      if (reducedMotion || distance > maxDistance * 1.12) pos.copy(desired);
      else pos.lerp(desired, strength);
    }
    const dx = pos.x - EXPLORE_AREA.x, dz = pos.z - EXPLORE_AREA.z;
    const radial = Math.hypot(dx / EXPLORE_AREA.rx, dz / EXPLORE_AREA.rz);
    // Small tolerance keeps the authored guided handoff pose exactly in place
    // when it lands just beyond the soft exploration ellipse.
    if (radial > 1.02) {
      const fx = EXPLORE_AREA.x + dx / radial;
      const fz = EXPLORE_AREA.z + dz / radial;
      if (reducedMotion || radial > 1.08) {
        pos.x = fx; pos.z = fz;
      } else {
        pos.x += (fx - pos.x) * strength;
        pos.z += (fz - pos.z) * strength;
      }
    }

    // Terrain-aware camera collision: never enter the riverbed / solid ground.
    // In underwater mode the camera also stays below the water surface.
    const camBed = groundSurfaceHeight(pos.x, pos.z);
    const floor = underwaterView
      ? camBed + 0.36
      : Math.max(camBed + 0.58, level + 0.12);
    const ceiling = underwaterView ? level - 0.08 : 12.0;
    if (pos.y < floor) {
      if (reducedMotion || pos.y < floor - 0.14) pos.y = floor;
      else pos.y += (floor - pos.y) * strength;
    } else if (pos.y > ceiling) {
      if (reducedMotion || pos.y > ceiling + 0.6) pos.y = ceiling;
      else pos.y += (ceiling - pos.y) * strength;
    }
    camera.lookAt(target);
  }

  function applyInspectControls(radius: number, distance: number) {
    controls.minDistance = Math.max(0.35, radius * 1.12);
    controls.maxDistance = Math.max(distance * 2.8, radius * 6);
    controls.minPolarAngle = 0.04;
    controls.maxPolarAngle = Math.PI * 0.96;
    controls.enablePan = false;
  }

  function inspectionDistance(radius: number, multiplier: number) {
    const halfAngle = Math.atan(Math.tan(T.MathUtils.degToRad(camera.fov) / 2) * frameSize / height);
    return radius / Math.sin(halfAngle) * multiplier;
  }

  function applyViewShift() {
    if (viewShift.lengthSq() > 0) camera.setViewOffset(width, height, viewShift.x * width, viewShift.y * height, width, height);
    else if (camera.view?.enabled) camera.clearViewOffset();
  }

  function enterInspection(entry: Organism, school: FishSchool, index: number) {
    if (!inspectActive && inspectPhase !== "exit") {
      savedCamera.position.copy(camera.position);
      savedCamera.target.copy(controls.target);
    }
    if (inspectEntryId && inspectIndex != null) {
      entries.get(inspectEntryId)?.fish?.endInspect(inspectIndex, fishTime);
    }
    inspectActive = true;
    inspectEntryId = entry.config.id;
    inspectIndex = index;
    inspectPhase = "enter";
    school.beginInspect(index, fishTime, inspectClock);
    clearHover();
    void school.loadInspection(index);
  }

  function exitInspection() {
    if (inspectEntryId && inspectIndex != null) {
      entries.get(inspectEntryId)?.fish?.endInspect(inspectIndex, fishTime);
    }
    inspectActive = false;
    inspectEntryId = null;
    inspectIndex = null;
    inspectPhase = "exit";
    restoreEcosystemControls();
  }

  function cancelInspectionImmediate() {
    exitInspection();
    inspectPhase = "idle";
    viewShift.set(0, 0);
    applyViewShift();
  }

  for (const config of configuration.objects) {
    const node = new T.Group();
    node.userData.organism = config.id;
    scene.add(node);
    const dissolve: DissolveUniform = { value: 1 };
    const placeholder = cloud(config.kind === "fish" ? new T.BufferGeometry() : procedural(config.kind), config.particles);
    (placeholder.material as T.ShaderMaterial).uniforms.opacity.value = 0;
    node.add(placeholder);
    const detail = new T.Group();
    detail.name = `am-detail-${config.id}`;
    node.add(detail);
    const entry: Organism = {
      config,
      node,
      detail,
      placeholder,
      clouds: [placeholder],
      stages: [],
      materials: [],
      dissolve,
      anchor: new T.Vector3(0, config.kind === "tree" ? 5.4 : config.kind === "plant" ? 1.35 : 0.12, 0),
      path: config.swim && config.swim.path.length > 1
        ? new T.CatmullRomCurve3(config.swim.path.map(point => new T.Vector3(...point)), true)
        : undefined,
    };

    if (config.kind === "tree" && !BOTANICAL_SETTINGS[config.asset as BotanicalAssetKey]) {
      const seasonal: SeasonalUniforms = { uFoliage: { value: 1 }, uCanopyGrowth: { value: 1 } };
      const materials = library.createTreeMaterials(dissolve, seasonal);
      const tree = buildTree({
        seed: 4207,
        detail: "hero",
        leafCount: Math.round(5400 * quality.leafScale),
        hangingRoots: 30,
        branchCount: 6,
      });
      if (tree.bark) {
        const mesh = new T.Mesh(tree.bark, materials.bark);
        mesh.castShadow = quality.shadows;
        mesh.receiveShadow = quality.shadows;
        detail.add(mesh);
      }
      if (tree.wet) {
        const mesh = new T.Mesh(tree.wet, materials.wetBark);
        mesh.castShadow = quality.shadows;
        detail.add(mesh);
      }
      const leafMesh = createLeafMesh(tree.leaves, materials.foliage, quality.shadows);
      leafMesh.name = "am-hero-foliage";
      leafMesh.visible = false;
      detail.add(leafMesh);
      addMaterials(entry, materials.bark, materials.wetBark, materials.foliage);
      entry.seasonal = seasonal;

      const flowerMaterial = library.createFlowerMaterial(dissolve);
      const flowerPalette = FLOWER_PALETTE.map(value => new T.Color(value));
      const flowerPlacements: LeafPlacement[] = tree.leaves
        .filter((_, index) => index % 9 === 0)
        .slice(0, Math.round(460 * quality.leafScale))
        .map((leaf, index) => ({
          position: leaf.position.clone().add(new T.Vector3(0, 0.08, 0)),
          quaternion: leaf.quaternion.clone(),
          scale: leaf.scale.clone().multiplyScalar(0.36 + (index % 5) * 0.035),
          color: flowerPalette[index % flowerPalette.length].clone().multiplyScalar(0.85 + (index % 4) * 0.05),
        }));
      const flowerMesh = createLeafMesh(flowerPlacements, flowerMaterial, false);
      flowerMesh.visible = false;
      detail.add(flowerMesh);
      addMaterials(entry, flowerMaterial);
      entry.flower = { mesh: flowerMesh, material: flowerMaterial };
    } else if (config.kind === "plant") {
      const materials = library.createPlantMaterials(dissolve);
      const plant = buildPlant(
        config.id.endsWith("west") ? 7121 : 8443,
        PLANT_PALETTE,
        Math.round(290 * quality.leafScale),
      );
      if (plant.bark) {
        const mesh = new T.Mesh(plant.bark, materials.stem);
        mesh.castShadow = quality.shadows;
        detail.add(mesh);
      }
      const leafMesh = createLeafMesh(plant.leaves, materials.foliage, quality.shadows);
      detail.add(leafMesh);
      addMaterials(entry, materials.stem, materials.foliage);
    } else if (config.kind === "fish") {
      const configuredFish = config.species ? species[config.species]?.fish : undefined;
      const fishConfig = configuredFish ?? {
        ...fallbackFishConfig,
        swim: { ...fallbackFishConfig.swim, depth: config.swim?.depth ?? fallbackFishConfig.swim.depth },
      };
      entry.fishConfig = fishConfig;
      const fishPath = entry.path ?? new T.CatmullRomCurve3([
        new T.Vector3(-2, -0.4, 3),
        new T.Vector3(2, -0.4, 4),
        new T.Vector3(0, -0.4, 5.5),
      ], true);
      entry.path = fishPath;
      entry.fish = createFishSchool({
        entryId: config.id,
        fish: fishConfig,
        modelScale: config.scale,
        parent: node,
        path: fishPath,
        duration: configuration.duration,
        guidedCycles: configuredFish ? undefined : config.swim?.cycles,
        library,
        dissolve,
        quality: { isMobile: quality.isMobile, shadows: quality.shadows },
        loadGLTF,
        shared,
        onInspectStatus: (status, index) => {
          if (inspectEntryId === config.id && inspectIndex === index) callbacks.inspectStatus?.(status);
        },
      });
      pending.push(entry.fish.ready);
      entry.anchor.set(0, 0.05, 0);
    } else if (config.kind === "fruit") {
      const material = library.createFruitMaterial(dissolve);
      const mesh = new T.Mesh(buildFruitGeometry(), material);
      mesh.castShadow = quality.shadows;
      detail.add(mesh);
      addMaterials(entry, material);
      entry.anchor.set(0, 0.05, 0);
    } else if (config.kind === "seed") {
      const material = library.createSeedMaterial(dissolve);
      const mesh = new T.Mesh(buildSeedGeometry(), material);
      mesh.castShadow = quality.shadows;
      detail.add(mesh);
      addMaterials(entry, material);
      entry.anchor.set(0, 0.02, 0);
    }
    entries.set(config.id, entry);

    for (const { from, asset } of [...(config.asset ? [{ from: 0, asset: config.asset }] : []), ...(config.stageAssets ?? [])]) {
      const assetFile = assets[asset];
      if (!assetFile?.path) continue;
      pending.push((async () => {
        const stage: Stage = { from, node: new T.Group(), update: [] };
        try {
          if (assetFile.format === "ply") {
            const geometry = await new PLYLoader().loadAsync(assetFile.path);
            const points = cloud(geometry, config.particles);
            entry.clouds.push(points);
            stage.node.add(points);
          } else if (assetFile.format === "glb" || assetFile.format === "gltf") {
            const gltf = await loadGLTF(assetFile.path);
            const botanical = BOTANICAL_SETTINGS[asset as BotanicalAssetKey];
            if (botanical) {
              const prepared = prepareBotanicalModel(gltf, {
                height: botanical.height,
                // The prepared template's lowest point sits at local y = baseY.
                // Solve for the baseY that places that point on the actual terrain
                // after the parent object's position and scale are applied. This
                // grounds floodplain trees, understory ferns and other instances
                // individually rather than with one shared constant elevation.
                baseY: (groundSurfaceHeight(config.position[0], config.position[2]) - 0.07 - config.position[1])
                  / Math.max(0.05, config.scale),
                dissolve,
                shared,
                shadows: quality.shadows,
                preserveMaterials: asset === "ficus-chinese" || asset === "big-banyan",
                mutedBanyan: asset === "big-banyan",
              });
              if (config.kind === "tree" || config.kind === "plant") {
                const anchor = specimenAnchor(prepared.template);
                prepared.template.updateMatrix();
                entry.anchor.copy(anchor).applyMatrix4(prepared.template.matrix);
              }
              stage.node.add(prepared.template);
              stage.botanical = true;
              stage.ensurePoints = (() => {
                let request: Promise<void> | undefined;
                return () => request ??= loadBotanicalPoints(prepared, {
                  count: botanical.cloudCount,
                  fogColor: FOG_HEX,
                  fogDensity: environment.fogDensity,
                  pixelRatio: quality.pixelRatio,
                }).then(points => {
                  if (disposed) {
                    points.geometry.dispose();
                    (points.material as T.Material).dispose();
                    return;
                  }
                  stage.points = points;
                  stage.node.add(points);
                }).catch(() => {
                  // Keep the imported mesh visible if optional point generation fails.
                });
              })();
              entry.placeholder.geometry.dispose();
              entry.placeholder.geometry = botanicalAssemblyGeometry(prepared, botanical.pointCount);
              if (config.kind === "tree" || config.kind === "plant") {
                prepared.template.updateMatrixWorld(true);
                const nodeMatrix = new T.Matrix4().compose(
                  new T.Vector3(...config.position),
                  new T.Quaternion().setFromEuler(new T.Euler(...config.rotation)),
                  new T.Vector3(config.scale, config.scale, config.scale),
                );
                forestEmitter.addPrepared(
                  prepared,
                  config.kind === "tree" ? 5200 : 1400,
                  nodeMatrix.multiply(prepared.template.matrixWorld),
                );
              }
              addMaterials(entry, ...prepared.materials);
            } else {
              const model = cloneSkeleton(gltf.scene);
              stage.node.add(model);
              if (gltf.animations.length) {
                stage.mixer = new T.AnimationMixer(model);
                stage.mixer.clipAction(gltf.animations[0]).play();
                stage.duration = gltf.animations[0].duration;
              }
              const meshes: T.Mesh[] = [];
              model.traverse(child => { if (child instanceof T.Mesh) meshes.push(child); });
              for (const mesh of meshes) {
                if (config.render === "particles") {
                  const sampled = sampleMesh(mesh, Math.max(24, Math.round(4800 / meshes.length)));
                  const points = cloud(sampled.geometry, config.particles);
                  points.frustumCulled = !sampled.update;
                  mesh.add(points);
                  mesh.layers.set(1);
                  if (sampled.update) stage.update.push(sampled.update);
                  entry.clouds.push(points);
                } else {
                  mesh.material = Array.isArray(mesh.material) ? mesh.material.map(material => material.clone()) : mesh.material.clone();
                  for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
                    patchPerimeterFade(material);
                    const color = (material as T.MeshStandardMaterial).color;
                    if (color) entry.materials.push({ material: material as T.MeshPhysicalMaterial, base: color.clone() });
                  }
                }
              }
            }
          }
          if (disposed) {
            dispose(stage.node);
            return;
          }
          stage.node.visible = false;
          node.add(stage.node);
          entry.stages.push(stage);
          entry.stages.sort((a, b) => a.from - b.from);
        } catch (error) {
          console.error(`Unable to load botanical stage ${asset} for ${config.id}`, error);
          dispose(stage.node);
        }
      })());
    }
  }

  // Illustrative high-water fruit fall and occasional fish feeding from the
  // existing central Ficus canopy. Data-level foraging configuration keeps the
  // interacting fish species explicit and un-attributed where unidentified.
  const fruitDispersal = createFruitDispersal({
    parent: scene,
    library,
    shared,
    mobile: quality.isMobile,
    shadows: quality.shadows,
    fish: [...entries.values()]
      .filter(entry => entry.fish && entry.fishConfig?.foraging === "fallen-fruit")
      .map(entry => ({ entryId: entry.config.id, school: entry.fish! })),
  });
  const canopyEntry = entries.get("canopy");

  function resizeWorld() {
    width = Math.max(1, host.clientWidth);
    height = Math.max(1, host.clientHeight);
    const frameWidth = inspectFrame?.clientWidth || width;
    const frameHeight = inspectFrame?.clientHeight || height;
    frameSize = Math.max(1, Math.min(frameWidth, frameHeight));
    frameShift.set(
      0.5 - ((inspectFrame?.offsetLeft ?? 0) + frameWidth / 2) / width,
      0.5 - ((inspectFrame?.offsetTop ?? 0) + frameHeight / 2) / height,
    );
    renderer.setSize(width, height);
    camera.aspect = width / height;
    applyViewShift();
    camera.updateProjectionMatrix();
    composer?.setPixelRatio(quality.pixelRatio);
    composer?.setSize(width, height);
  }
  const resize = new ResizeObserver(resizeWorld);
  resize.observe(host);
  if (inspectFrame) resize.observe(inspectFrame);
  resizeWorld();

  const ray = new T.Raycaster();
  ray.params.Points = { threshold: 0.18 };
  const pointer = new T.Vector2();
  const pickPosition = new T.Vector2();
  const fishTargets: T.Mesh[] = [];
  let down: { id: number; x: number; y: number; dragged: boolean } | null = null;
  let hoverId: string | null = null;
  let lastHoverUpdate = 0;

  function aimRay(x: number, y: number) {
    const rect = host.getBoundingClientRect();
    pointer.set((x - rect.left) / width * 2 - 1, 1 - (y - rect.top) / height * 2);
    ray.setFromCamera(pointer, camera);
  }

  function pickFish() {
    fishTargets.length = 0;
    for (const entry of entries.values()) {
      if (!entry.node.visible || !entry.fish) continue;
      for (const fish of entry.fish.instances) {
        if (fish.root.visible && fish.root.parent?.visible) fishTargets.push(fish.hitProxy);
      }
    }
    const root = ray.intersectObjects(fishTargets, false)[0]?.object.parent;
    if (!root) return null;
    return { id: root.userData.organism as string, index: root.userData.fishIndex as number };
  }

  function pickOrganism() {
    for (const hit of ray.intersectObjects([...entries.values()].map(item => item.node), true)) {
      let subject: T.Object3D | null = hit.object;
      let visible = true;
      while (subject) {
        if (!subject.visible) visible = false;
        if (entries.get(subject.userData.organism)?.node === subject) break;
        subject = subject.parent;
      }
      if (!subject || !visible || !subject.visible) continue;
      return entries.get(subject.userData.organism as string);
    }
    return null;
  }

  const clearHover = () => {
    if (hoverId !== null || renderer.domElement.style.cursor === "pointer") {
      hoverId = null;
      renderer.domElement.style.cursor = "";
      callbacks.hover?.(null, 0, 0);
    }
  };
  const pointerDown = (event: PointerEvent) => {
    if (event.isPrimary && event.button === 0) down = { id: event.pointerId, x: event.clientX, y: event.clientY, dragged: false };
    else if (down) down.dragged = true;
  };
  function updateHover(x: number, y: number) {
    const current = state();
    if (current.guided || current.editor || current.inspect || inspectPhase !== "idle" || movingView || down?.dragged) {
      clearHover();
      return;
    }
    aimRay(x, y);
    const hit = pickFish();
    if (hit) {
      const id = `${hit.id}#${hit.index}`;
      const entry = entries.get(hit.id);
      const speciesId = entry?.config.species ?? "fish";
      const label = species[speciesId]?.label ?? species.fish.label;
      const temporary = entry?.fish?.instances[hit.index].usesPlaceholder;
      const now = performance.now();
      if (id !== hoverId || now - lastHoverUpdate > 45) {
        hoverId = id;
        lastHoverUpdate = now;
        renderer.domElement.style.cursor = "pointer";
        callbacks.hover?.(temporary ? `${label} · Temporary model` : label, x, y);
      }
    } else {
      const fauna = ray.intersectObjects(newFauna.pickRoots(), true)[0];
      const id = fauna ? newFauna.pick(fauna.object) : undefined;
      if (id) {
        hoverId = id;
        renderer.domElement.style.cursor = "pointer";
        callbacks.hover?.(species[newFauna.configs.find(item => item.id === id)?.species ?? id]?.label ?? id, x, y);
      } else clearHover();
    }
  }
  const pointerMove = (event: PointerEvent) => {
    if (down?.id === event.pointerId && Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6) down.dragged = true;
    if (event.pointerType === "touch") return;
    pickPosition.set(event.clientX, event.clientY);
    updateHover(event.clientX, event.clientY);
  };
  const pointerLeave = () => clearHover();
  const pointerCancel = () => { down = null; clearHover(); };
  const pointerUp = (event: PointerEvent) => {
    if (!down || event.pointerId !== down.id) return;
    const dragged = down.dragged || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6;
    down = null;
    const current = state();
    if (dragged || current.guided || current.inspect || inspectPhase !== "idle" || movingView || transform.dragging || transform.axis) return;
    aimRay(event.clientX, event.clientY);
    const fish = pickFish();
    const entry = fish ? entries.get(fish.id) : pickOrganism();
    const fauna = ray.intersectObjects(newFauna.pickRoots(), true)[0];
    const faunaId = fauna ? newFauna.pick(fauna.object) : undefined;
    if (!entry && !faunaId) return;
    clearHover();
    if (faunaId) { callbacks.select(faunaId); return; }
    if (entry) {
      callbacks.select(entry.fish && !current.editor ? `${entry.config.id}#${fish?.index ?? 0}` : entry.config.id);
    }
  };
  renderer.domElement.addEventListener("pointerdown", pointerDown);
  renderer.domElement.addEventListener("pointermove", pointerMove);
  renderer.domElement.addEventListener("pointerleave", pointerLeave);
  renderer.domElement.addEventListener("pointercancel", pointerCancel);
  renderer.domElement.addEventListener("pointerup", pointerUp);
  renderer.domElement.addEventListener("webglcontextlost", callbacks.unavailable);
  const position = new T.Vector3(), target = new T.Vector3(), tangent = new T.Vector3();
  const focusOffset = new T.Vector3();
  let previous: string | null = null, focusing = false;
  const stopFocus = () => { focusing = false; };
  controls.addEventListener("start", stopFocus);
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const created = performance.now();
  let qualityWindowStart = created;
  let qualityFrames = 0;
  let slowWindows = 0;
  let fastWindows = 0;
  let pulseStart = -1e9;

  function waterLevel(progress: number) {
    return T.MathUtils.lerp(configuration.water.min, configuration.water.max, seasonalValue(configuration.water.levels, progress));
  }

  function fallingPosition(config: SceneObject, progress: number, visited = new Set<string>()): T.Vector3 {
    const fall = config.fall;
    const origin = new T.Vector3(...config.position);
    if (!fall || visited.has(config.id)) return origin;
    visited.add(config.id);
    const attachment = new T.Vector3(...fall.attachment);
    const parent = fall.parent ? entries.get(fall.parent)?.config : undefined;
    if (parent) {
      attachment.multiplyScalar(parent.scale).applyEuler(new T.Euler(...parent.rotation))
        .add(fallingPosition(parent, Math.min(progress, fall.release), visited));
    }
    const elapsed = (progress - fall.release) * configuration.duration;
    if (elapsed <= 0) return origin.add(attachment);
    const impact = Math.sqrt(Math.max(0, attachment.y + origin.y - waterLevel(fall.release)) / 4.9);
    const drift = Math.max(0, elapsed - impact);
    origin.add(attachment);
    if (elapsed < impact) {
      origin.y -= 4.9 * elapsed ** 2;
    } else {
      origin.y = waterLevel(progress) + (fall.mode === "sink" ? -Math.min(1.6, drift * 0.38) : Math.sin(progress * configuration.duration * 2) * 0.045);
      origin.x += drift * fall.drift[0];
      origin.z += drift * fall.drift[1];
    }
    return origin;
  }

  // ---------------------------------------------------------------------------
  // Spatial species annotations (Free exploration only)
  //
  // Every annotation has a persistent 3D anchor attached to its specimen
  // (mesh surface point for plants/trees, live body point for fauna). The
  // leader is a fixed world-space segment rising from that anchor; its two
  // endpoints are projected every frame. No screen-space layout or overlap
  // avoidance moves annotations, so stationary specimens stay anchored while
  // the camera is stationary, and fish labels follow the animated root
  // directly without interpolation lag.
  // ---------------------------------------------------------------------------
  type AnnotationCandidate = {
    id: string;
    scientificName: string;
    kind: "fish" | "moth" | "snake" | "plant" | "tree";
    entryId?: string;
    index?: number;
    object?: T.Object3D;
    localAnchor?: T.Vector3;
    leader: number;
    far: number;
    fade: number;
  };

  const botanicalAnnotationMetadata: Partial<Record<BotanicalAssetKey, {
    name: string;
    kind: "plant" | "tree";
    max: number;
    leader: number;
    far: number;
    fade: number;
  }>> = {
    "ficus-chinese": { name: "Ficus microcarpa", kind: "tree", max: 1, leader: 1.05, far: 30, fade: 13 },
    "pachira-aquatica-01": { name: "Pachira aquatica", kind: "tree", max: 1, leader: 0.95, far: 26, fade: 11 },
    "jacaranda-tree": { name: "Jacaranda mimosifolia", kind: "tree", max: 1, leader: 0.95, far: 26, fade: 11 },
    "calathea-orbifolia-01": { name: "Goeppertia orbifolia", kind: "plant", max: 2, leader: 0.38, far: 15, fade: 6.5 },
    "anthurium-botany-01": { name: "Anthurium sp.", kind: "plant", max: 2, leader: 0.38, far: 15, fade: 6.5 },
  };

  const annotationName = (speciesId?: string) => {
    const record = speciesId ? species[speciesId] : undefined;
    const name = record?.scientificName?.trim();
    if (!record || !name) return null;
    if (record.status === "Unidentified") {
      // Keep the documented family-level label for the unidentified piranha
      // rather than inventing a species name.
      return speciesId === "fish-a" ? name : null;
    }
    // Proper binomials from the species database are displayed directly.
    return /^[A-Z][a-z]+ [a-z]+$/.test(name) ? name : null;
  };
  const annotationCandidates: AnnotationCandidate[] = [];
  const annotatedFishSpecies = new Set<string>();
  for (const entry of entries.values()) {
    if (entry.config.kind !== "fish" || !entry.fish) continue;
    const speciesKey = entry.config.species ?? entry.config.id;
    if (annotatedFishSpecies.has(speciesKey)) continue;
    const name = annotationName(entry.config.species);
    if (!name) continue;
    annotatedFishSpecies.add(speciesKey);
    // One stable representative individual per represented fish species keeps
    // annotations legible without duplicate labels on every school member.
    const index = 0;
    annotationCandidates.push({
      id: `fish:${entry.config.id}:${index}`,
      scientificName: name,
      kind: "fish",
      entryId: entry.config.id,
      index,
      leader: Math.max(0.14, entry.fish.topOffset(index) * 0.9),
      far: 22,
      fade: 9,
    });
  }
  for (const config of newFauna.configs) {
    const name = annotationName(config.species);
    if (!name) continue;
    if (config.kind === "moth") {
      // One scientific annotation follows one representative moth directly.
      if (config.id === "urania-a") annotationCandidates.push({
        id: `moth:${config.id}`, scientificName: name, kind: "moth", entryId: config.id, leader: 0.2, far: 18, fade: 7,
      });
    } else if (config.kind === "snake") annotationCandidates.push({
      id: `snake:${config.id}`, scientificName: name, kind: "snake", entryId: config.id, leader: 0.28, far: 20, fade: 8,
    });
  }

  // Scene-level botanical specimen (the central ficus canopy).
  if (canopyEntry) {
    const meta = botanicalAnnotationMetadata["ficus-chinese"];
    if (meta) annotationCandidates.push({
      id: "tree:canopy",
      scientificName: meta.name,
      kind: meta.kind,
      object: canopyEntry.node,
      localAnchor: canopyEntry.anchor,
      leader: meta.leader,
      far: meta.far,
      fade: meta.fade,
    });
  }

  // Botanical placements load asynchronously; register a curated, stable set
  // once each prepared specimen appears, using its persistent mesh anchor.
  const registeredSpecimens = new WeakSet<object>();
  const specimenCounts = new Map<string, number>();
  function registerBotanicalSpecimens() {
    for (const specimen of environmentLayer.botanicalSpecimens) {
      if (registeredSpecimens.has(specimen)) continue;
      registeredSpecimens.add(specimen);
      const meta = botanicalAnnotationMetadata[specimen.asset];
      if (!meta) continue;
      const count = specimenCounts.get(specimen.asset) ?? 0;
      if (count >= meta.max) continue;
      // Prefer specimens inside the accessible exploration interior.
      const radial = Math.hypot(
        (specimen.placement.position[0] - 1.5) / 34,
        (specimen.placement.position[2] + 4) / 39,
      );
      if (radial > 0.56) continue;
      specimenCounts.set(specimen.asset, count + 1);
      annotationCandidates.push({
        id: `plant:${specimen.asset}:${count}`,
        scientificName: meta.name,
        kind: meta.kind,
        object: specimen.model,
        localAnchor: specimen.localAnchor,
        leader: meta.leader,
        far: meta.far,
        fade: meta.fade,
      });
    }
  }

  const aquaticSources: AquaticSource[] = [];
  const aquaticPosition = new T.Vector3();
  const annotationAnchor = new T.Vector3();
  const annotationLabel = new T.Vector3();
  const annotationNdc = new T.Vector3();
  const annotationLabelNdc = new T.Vector3();
  const annotationForward = new T.Vector3();
  const annotationView = new T.Vector3();

  function computeAnnotations(): SpeciesAnnotation[] {
    if (!callbacks.annotations) return [];
    registerBotanicalSpecimens();
    camera.getWorldDirection(annotationForward);
    const visible: SpeciesAnnotation[] = [];

    for (const candidate of annotationCandidates) {
      // Terrestrial fauna and plant labels are hidden with the underwater view.
      if (underwater && candidate.kind !== "fish") continue;

      if (candidate.kind === "fish") {
        const entry = candidate.entryId ? entries.get(candidate.entryId) : undefined;
        const school = entry?.fish;
        const instance = school?.instances[candidate.index ?? 0];
        if (!entry || !school || !instance || !instance.root.visible || !entry.node.visible) continue;
        instance.root.getWorldPosition(annotationAnchor);
        // Anchor just above the body surface so the lower leader endpoint
        // almost touches the animated fish. Flat benthic rays need a tighter
        // clearance because their bounding height includes the raised tail.
        const bottomDweller = entry.fishConfig?.swim.behaviour === "bottom-dweller";
        annotationAnchor.y += school.topOffset(candidate.index ?? 0) * (bottomDweller ? 0.58 : 0.94) + 0.008;
      } else if (candidate.kind === "moth") {
        if (!newFauna.getMothPosition(candidate.entryId ?? "", annotationAnchor)) continue;
        annotationAnchor.y += 0.035;
      } else if (candidate.kind === "snake") {
        if (!newFauna.getSnakePosition(annotationAnchor)) continue;
        annotationAnchor.y += 0.12;
      } else {
        if (!candidate.object || !candidate.localAnchor) continue;
        candidate.object.updateWorldMatrix(true, false);
        annotationAnchor.copy(candidate.localAnchor).applyMatrix4(candidate.object.matrixWorld);
      }

      annotationView.copy(annotationAnchor).sub(camera.position);
      const distance = annotationView.length();
      if (distance < 0.25 || distance > candidate.far) continue;
      if (annotationView.dot(annotationForward) <= 0.05) continue;
      const opacity = T.MathUtils.smoothstep(candidate.far - distance, 0, candidate.fade);
      if (opacity <= 0.02) continue;

      // Fixed world-space leader rising from the anchor; both endpoints are
      // projected, so the line scales and moves physically with the scene.
      annotationLabel.copy(annotationAnchor);
      annotationLabel.y += candidate.leader;

      annotationNdc.copy(annotationAnchor).project(camera);
      annotationLabelNdc.copy(annotationLabel).project(camera);
      if (annotationNdc.z < -1 || annotationNdc.z > 1 || annotationLabelNdc.z < -1 || annotationLabelNdc.z > 1) continue;

      const x = (annotationNdc.x + 1) * 0.5 * width;
      const baseY = (1 - annotationNdc.y) * 0.5 * height;
      const topY = (1 - annotationLabelNdc.y) * 0.5 * height;
      if (x < -90 || x > width + 90 || baseY < -90 || baseY > height + 90) continue;
      if (!(baseY - topY > 2)) continue;

      visible.push({
        id: candidate.id,
        scientificName: candidate.scientificName,
        x,
        baseY,
        topY,
        opacity: Math.min(1, opacity * 1.15),
      });
    }
    return visible;
  }

  renderer.setAnimationLoop(() => {
    const now = performance.now();
    let environmentMs = 0, fishMs = 0;
    const elapsed = Math.max(0, (now - lastFrame) / 1000);
    const delta = Math.min(0.1, elapsed);
    lastFrame = now;
    const current = state(), p = current.progress;
    // Suspend the 3D render loop behind the opaque satellite overlay so the
    // video plays smoothly while preserving the exact exploration state.
    if (current.satelliteOpen) return;
    // Seasonal time drives water/timeline/vegetation phenology; ambient drift
    // time drives animals, foliage sway, mist and particles independently.
    if (!reducedMotion) {
      driftClock += delta * 0.38;
      fishTime += delta;
    }
    const ambientTime = reducedMotion ? 0 : driftClock;
    inspectClock += reducedMotion ? 0 : delta;

    shared.uTime.value = ambientTime;
    const level = waterLevel(p);
    shared.uWaterLevel.value = level;
    shared.uGroundDryness.value = T.MathUtils.smoothstep(p, 0.55, 0.94);

    const revealProgress = reducedMotion ? 1 : Math.min(1, (now - created) / 3200);
    const reveal = reducedMotion ? 0 : 1 - revealProgress * revealProgress * (3 - 2 * revealProgress);
    library.envDissolve.value = reveal;
    botanicalView.mode = current.botanicalMode ?? "mesh";
    const environmentStart = performance.now();
    environmentLayer.update(ambientTime, reveal, reducedMotion);
    if (auditEnabled) environmentMs = performance.now() - environmentStart;

    water.position.y = level;
    waterUniforms.uTime.value = ambientTime;
    waterUniforms.uWave.value = reducedMotion
      ? 0
      : Math.max(0.24, configuration.water.wave * 3.6) * (0.55 + seasonalValue(configuration.water.levels, p) * 0.45);

    const rawSelected = current.selected;
    const hashIndex = rawSelected ? rawSelected.indexOf("#") : -1;
    const selectedBase = rawSelected ? (hashIndex >= 0 ? rawSelected.slice(0, hashIndex) : rawSelected) : null;
    const selectedFishIndex = hashIndex >= 0 ? Number(rawSelected!.slice(hashIndex + 1)) : null;
    const selectedEntry = selectedBase ? entries.get(selectedBase) : undefined;
    const selectedSchool = selectedEntry?.fish;
    const wantsInspection = Boolean(
      current.inspect && !current.editor && !current.guided && selectedSchool
      && selectedFishIndex != null && Number.isInteger(selectedFishIndex) && selectedSchool.instances[selectedFishIndex],
    );

    if (current.guided && (inspectActive || inspectPhase !== "idle")) {
      cancelInspectionImmediate();
    } else if (wantsInspection && selectedEntry && selectedSchool && selectedFishIndex != null) {
      if (!inspectActive || inspectEntryId !== selectedEntry.config.id || inspectIndex !== selectedFishIndex) {
        enterInspection(selectedEntry, selectedSchool, selectedFishIndex);
      }
    } else if (inspectActive) {
      exitInspection();
    }
    if (auditEnabled && auditParams.has("camera")) {
      const pose = auditParams.get("camera")?.split(",").map(Number);
      if (pose?.length === 6 && pose.every(Number.isFinite)) {
        camera.position.set(pose[0], pose[1], pose[2]);
        controls.target.set(pose[3], pose[4], pose[5]);
      }
    }
    // When Guided ends naturally at the final seasonal state, keep the exact
    // camera pose and gently ramp camera constraints in for a seamless handoff.
    // An early Skip still glides back to the framed exploration home.
    if (previousGuided && !current.guided && !current.editor) {
      underwater = false;
      if (current.progress >= 0.999) {
        // Preserve the current guided camera pose; interactive controls are
        // already enabled on this frame.
        movingView = false;
      } else {
        overviewCamera.position.fromArray(EXPLORE_HOME.position);
        overviewCamera.position.y = Math.max(EXPLORE_HOME.position[1], level + 0.55);
        overviewCamera.target.fromArray(EXPLORE_HOME.target);
        movingView = true;
      }
      focusing = false;
      clearHover();
    }
    previousGuided = current.guided && !current.editor;

    if (current.guided) {
      underwater = false;
      movingView = false;
    } else if (underwater !== current.underwater) {
      if (!underwater && current.underwater) {
        overviewCamera.position.copy(camera.position);
        overviewCamera.target.copy(controls.target);
      }
      underwater = current.underwater;
      movingView = true;
      focusing = false;
      clearHover();
    }
    water.visible = !inspectActive;
    fruitDispersal.update({
      dt: delta,
      progress: p,
      level,
      visible: !inspectActive && !current.editor,
      enabled: !current.editor && !reducedMotion,
    });
    newFauna.update(ambientTime, current.inspect ? selectedBase : null);
    if (faunaProxy.visible && selectedBase?.startsWith("urania")) {
      newFauna.getMothPosition(selectedBase, faunaProxy.position);
    } else if (faunaProxy.visible && selectedBase === "boa-a") {
      newFauna.getSnakePosition(faunaProxy.position);
    }

    const selectionChanged = selectedBase !== previous;
    if (selectionChanged) {
      previous = selectedBase;
      if (selectedBase) pulseStart = now;
    }

    for (const entry of entries.values()) {
      const { config, node } = entry;
      const editing = current.editor && transform.object === node && transform.dragging;
      if (!editing) {
        node.position.fromArray(config.position);
        node.rotation.set(...config.rotation);
        node.scale.setScalar(config.kind === "fish" ? 1 : config.scale);
      }
      const hideByInspect = inspectActive && inspectEntryId !== config.id;
      node.visible = !hideByInspect;
      if (!editing && config.kind !== "fish" && entry.path && config.swim) {
        const t = ((p * config.swim.cycles) % 1 + 1) % 1;
        entry.path.getPointAt(t, position);
        entry.path.getTangentAt(t, tangent);
        const { depth, feedingAt, feedingTarget } = config.swim;
        const food = feedingTarget ? entries.get(feedingTarget) : undefined;
        if (food?.config.fall && p >= food.config.fall.appear && p < (food.config.fall.consumedAt ?? 1) && feedingAt !== undefined) {
          const strength = Math.max(0, 1 - Math.abs(p - feedingAt) / 0.035);
          const foodPosition = fallingPosition(food.config, p).sub(node.position);
          foodPosition.y -= level;
          position.lerp(foodPosition, strength);
        }
        node.position.add(position);
        node.position.y = T.MathUtils.clamp(level + node.position.y, level - depth[1], level - depth[0]);
        node.rotation.y += Math.atan2(-tangent.z, tangent.x);
      }
      if (config.id === "fruit-a" || config.id === "seed-a") {
        node.visible = !inspectActive && !current.guided;
      }
      if (!editing && config.fall) {
        const fall = config.fall;
        node.visible = !hideByInspect && p >= fall.appear && (fall.mode !== "consume" || !fall.consumer || !entries.has(fall.consumer) || p < (fall.consumedAt ?? 1));
        node.position.copy(fallingPosition(config, p));
      }

      const stage = !inspectActive ? entry.stages.findLast(item => item.from <= p) : undefined;
      for (const item of entry.stages) item.node.visible = item === stage;
      if (stage?.botanical) {
        if (current.botanicalMode !== "mesh") void stage.ensurePoints?.();
        applyBotanicalMode(stage.node, stage.points, current.botanicalMode ?? "mesh", ambientTime, camera.position, quality.isMobile);
      }

      if (entry.fish) {
        let feed: { position: T.Vector3; strength: number } | null = null;
        if (config.swim?.feedingTarget && config.swim.feedingAt !== undefined) {
          const food = entries.get(config.swim.feedingTarget);
          if (food?.config.fall && p >= food.config.fall.appear && p < (food.config.fall.consumedAt ?? 1)) {
            const strength = Math.max(0, 1 - Math.abs(p - config.swim.feedingAt) / 0.035);
            if (strength > 0.001) {
              feed = { position: fallingPosition(food.config, p), strength };
            }
          }
        }
        const soloIndex = inspectActive && inspectEntryId === config.id ? inspectIndex : null;
        const fishStart = performance.now();
        entry.fish.update({
          time: fishTime,
          inspectTime: inspectClock,
          dt: delta,
          level,
          reducedMotion,
          guided: current.guided,
          visible: !stage && node.visible,
          soloIndex,
          feeds: fruitDispersal.feedsFor(config.id),
          feed,
        });
        if (auditEnabled) fishMs += performance.now() - fishStart;
      }
      if (stage?.mixer) {
        stage.mixer.setTime(ambientTime % Math.max(0.001, stage.duration ?? 1));
        stage.node.updateMatrixWorld(true);
        stage.update.forEach(update => update());
      }

      let dissolve = reveal;
      if (!inspectActive && selectedBase === config.id) {
        const pulse = 1 - Math.min(1, Math.max(0, (now - pulseStart) / 1400));
        const amount = config.kind === "fish" ? 0.58 : config.kind === "tree" ? 0.3 : 0.42;
        dissolve = Math.max(dissolve, pulse * pulse * pulse * amount);
      }
      if (inspectActive && inspectEntryId === config.id) dissolve = 0;
      entry.dissolve.value = dissolve;
      entry.detail.visible = !stage;
      const persistentCloud = config.kind === "landscape";
      const placeholderAllowed = config.id !== "canopy" || stage?.botanical === true;
      entry.placeholder.visible = placeholderAllowed && config.kind !== "fish" && (!stage || stage.botanical === true) && !inspectActive && (persistentCloud || dissolve > 0.004);

      const emphasis = selectedBase && selectedBase !== config.id ? 0.42 : 1;
      for (const points of entry.clouds) {
        const uniforms = points.material.uniforms;
        uniforms.time.value = reducedMotion ? 0 : ambientTime;
        uniforms.emphasis.value = T.MathUtils.lerp(uniforms.emphasis.value, emphasis, 0.09);
        uniforms.foliage.value = config.foliage ? seasonalValue(config.foliage, p) : 1;
        uniforms.foliageScale.value = config.kind === "plant" ? 4 : 1;
        uniforms.canopyGrowth.value = config.canopyGrowth ? seasonalValue(config.canopyGrowth, p) : 1;
        uniforms.swim.value = config.kind === "fish" && points === entry.placeholder && !reducedMotion ? 0.13 : 0;
        uniforms.bloom.value = Number(!!config.flowering && p >= config.flowering[0] && p <= config.flowering[1]);
        uniforms.scatter.value = reducedMotion
          ? 0
          : config.particles.scatter * (dissolve * 1.6 + Math.pow(Math.sin(p * Math.PI * 2), 2) * 0.5);
        uniforms.opacity.value = points === entry.placeholder && !persistentCloud ? Math.min(1, dissolve * 1.15) : 1;
      }

      if (entry.seasonal) {
        entry.seasonal.uFoliage.value = config.foliage ? seasonalValue(config.foliage, p) : 1;
        entry.seasonal.uCanopyGrowth.value = config.canopyGrowth ? seasonalValue(config.canopyGrowth, p) : 1;
      }
      if (entry.flower) {
        const active = config.flowering && p >= config.flowering[0] && p <= config.flowering[1];
        const t = active && config.flowering
          ? (p - config.flowering[0]) / Math.max(0.0001, config.flowering[1] - config.flowering[0])
          : 0;
        const bloom = active ? Math.sin(Math.min(1, Math.max(0, t)) * Math.PI) : 0;
        entry.flower.mesh.visible = false;
        entry.flower.material.opacity = bloom * 0.92;
      }

      for (const { material, base } of entry.materials) {
        material.color.copy(base).multiplyScalar(emphasis);
      }
    }

    const transformTarget = selectedEntry;
    if (current.editor && transformTarget && transformTarget.node.visible) {
      if (transform.object !== transformTarget.node) transform.attach(transformTarget.node);
      transform.enabled = true;
      transform.setMode(current.transform);
    } else if (transform.object) {
      transform.detach();
      transform.enabled = false;
    }

    const cameraTransition = inspectPhase === "enter" || inspectPhase === "exit" || (!inspectActive && movingView);
    controls.enabled = !current.guided && !transform.dragging && !cameraTransition;
    const ease = reducedMotion ? 1 : 1 - Math.exp(-6 * elapsed);

    if (current.guided) {
      const cameraClock = T.MathUtils.clamp(current.cameraProgress ?? p, 0, 1);
      // Smootherstep gives gentle acceleration at the start, deceleration at
      // the end and continuous velocity between spline keyframes.
      const eased = cameraClock * cameraClock * cameraClock * (cameraClock * (cameraClock * 6 - 15) + 10);
      guidedPositionCurve.getPointAt(eased, camera.position);
      guidedTargetCurve.getPointAt(eased, controls.target);
      // During the low-water phase, ease the camera slightly higher and tilt
      // it down toward the receding shoreline to show the drying forest floor.
      // Following the camera clock keeps the tilt itself just as slow while the
      // water and month timeline run faster.
      const lowWater = T.MathUtils.smoothstep(T.MathUtils.clamp(cameraClock, 0, 1), 0.52, 0.77);
      if (lowWater > 0.001) {
        camera.position.y += lowWater * 0.85;
        controls.target.y -= lowWater * 1.35;
      }
    } else if (inspectActive && inspectEntryId && inspectIndex != null) {
      const entry = entries.get(inspectEntryId);
      const school = entry?.fish;
      const instance = school?.instances[inspectIndex];
      if (entry && school && instance) {
        instance.root.getWorldPosition(fishTarget);
        const radius = Math.max(0.1, school.inspectRadius(inspectIndex));
        const multiplier = entry.fishConfig?.inspection.distance ?? 1.3;
        const distance = inspectionDistance(radius, multiplier);
        applyInspectControls(radius, distance);
        if (inspectPhase === "enter") {
          instance.root.getWorldQuaternion(inspectQuaternion);
          inspectOffset.copy(INSPECT_OFFSET).multiplyScalar(distance).applyQuaternion(inspectQuaternion);
          inspectGoal.copy(fishTarget).add(inspectOffset);
          controls.target.lerp(fishTarget, ease);
          camera.position.lerp(inspectGoal, ease);
          viewShift.lerp(frameShift, ease);
          const tolerance = Math.max(0.02, radius * 0.08);
          if (reducedMotion || (camera.position.distanceTo(inspectGoal) < tolerance && controls.target.distanceTo(fishTarget) < tolerance)) {
            controls.target.copy(fishTarget);
            camera.position.copy(inspectGoal);
            viewShift.copy(frameShift);
            lastFit = distance;
            inspectPhase = "hold";
          }
        } else {
          camera.position.add(position.copy(fishTarget).sub(heldTarget));
          const fit = T.MathUtils.lerp(lastFit, distance, ease);
          camera.position.sub(fishTarget).multiplyScalar(fit / lastFit).add(fishTarget);
          lastFit = fit;
          controls.target.copy(fishTarget);
          viewShift.copy(frameShift);
        }
        heldTarget.copy(fishTarget);
        applyViewShift();
      }
    } else if (inspectPhase === "exit") {
      controls.target.lerp(savedCamera.target, ease);
      camera.position.lerp(savedCamera.position, ease);
      viewShift.multiplyScalar(1 - ease);
      if (reducedMotion || (camera.position.distanceTo(savedCamera.position) < 0.03 && controls.target.distanceTo(savedCamera.target) < 0.03)) {
        camera.position.copy(savedCamera.position);
        controls.target.copy(savedCamera.target);
        viewShift.set(0, 0);
        inspectPhase = "idle";
        previous = null;
      }
      applyViewShift();
    } else if (movingView) {
      if (underwater) {
        position.fromArray(UNDERWATER_CAMERA.position);
        target.fromArray(UNDERWATER_CAMERA.target);
        // Keep both surface fish and the benthic stingray framed as the water
        // column deepens during high-water months, looking just below the
        // open waterline so fish silhouette against the flooded forest.
        const bedAtTarget = groundSurfaceHeight(target.x, target.z);
        target.y = Math.max(bedAtTarget + 0.86, level - 0.5);
        position.y = Math.max(bedAtTarget + 0.95, level - 0.16);
      } else {
        position.copy(overviewCamera.position);
        target.copy(overviewCamera.target);
      }
      camera.position.lerp(position, ease);
      controls.target.lerp(target, ease);
      if (camera.position.distanceToSquared(position) < 0.0025 && controls.target.distanceToSquared(target) < 0.0025) {
        camera.position.copy(position);
        controls.target.copy(target);
        movingView = false;
      }
    } else if ((selectedEntry && selectedEntry.config.kind !== "fish" || selectedBase?.startsWith("urania") || selectedBase === "boa-a") && !current.editor) {
      faunaProxy.visible = !selectedEntry;
      if (!selectedEntry) {
        target.copy(faunaProxy.position);
        if (selectionChanged) {
          focusOffset.set(selectedBase?.startsWith("urania") ? 0.06 : 0.8, selectedBase?.startsWith("urania") ? 0.05 : 0.3, selectedBase?.startsWith("urania") ? 0.3 : 1.2).normalize()
            .multiplyScalar(selectedBase?.startsWith("urania") ? 0.24 : selectedBase === "boa-a" ? 5.5 : 1.6);
          focusing = true;
        }
        if (focusing) {
          controls.target.lerp(target, reducedMotion ? 1 : 0.065);
          camera.position.lerp(position.copy(target).add(focusOffset), reducedMotion ? 1 : 0.065);
        }
      } else {
        selectedEntry.node.localToWorld(target.copy(selectedEntry.anchor));
        if (selectionChanged) {
          const distance = selectedEntry.config.kind === "tree" ? 17 : selectedEntry.config.kind === "plant" ? 6.5 : 2.6;
          focusOffset.copy(camera.position).sub(controls.target).normalize().multiplyScalar(distance);
          focusing = true;
        }
        if (focusing && selectedEntry.node.visible) {
          controls.target.lerp(target, reducedMotion ? 1 : 0.065);
          camera.position.lerp(position.copy(target).add(focusOffset), reducedMotion ? 1 : 0.065);
        }
      }
    } else {
      focusing = false;
    }
    // OrbitControls applies its distance and polar limits even when input is
    // disabled. Keep guided/inspection/transition limits wide; free exploration
    // uses its bounded interior and smooth camera constraints instead.
    const inspectTransition = inspectPhase === "enter" || inspectPhase === "exit";
    const exploreActive = !current.guided && !current.editor && !inspectActive && !inspectTransition && !movingView;
    if (exploreActive) applyExploreControlLimits(underwater);
    else if (!inspectActive && !inspectTransition) restoreEcosystemControls();
    if (cameraTransition) camera.lookAt(controls.target);
    else controls.update();
    if (exploreActive) constrainExploreCamera(elapsed, level, underwater, reducedMotion);
    camera.updateMatrixWorld(true);

    if (selectedEntry && !current.guided && !current.editor && !inspectActive && inspectPhase !== "exit" && selectedEntry.node.visible) {
      selectedEntry.node.localToWorld(position.copy(selectedEntry.anchor));
      position.project(camera);
      callbacks.anchor?.(
        (position.x + 1) * width / 2,
        (1 - position.y) * height / 2,
        position.z > -1 && position.z < 1 && Math.abs(position.x) <= 1 && Math.abs(position.y) <= 1,
      );
    } else {
      callbacks.anchor?.(0, 0, false);
    }

    if (callbacks.annotations) {
      const annotationsAllowed = !current.guided && !current.editor && !inspectActive && !inspectTransition;
      callbacks.annotations(annotationsAllowed ? computeAnnotations() : []);
    }

    const beneathSurface = camera.position.y < level;
    aquaticSources.length = 0;
    if (beneathSurface && !inspectActive && !current.guided) {
      for (const entry of entries.values()) {
        const school = entry.fish;
        if (!school || !entry.node.visible) continue;
        school.instances.forEach((instance, index) => {
          if (!instance.root.visible) return;
          instance.root.getWorldPosition(aquaticPosition);
          aquaticSources.push({
            id: `${entry.config.id}:${index}`,
            x: aquaticPosition.x,
            y: aquaticPosition.y,
            z: aquaticPosition.z,
          });
        });
      }
    }
    aquaticParticles.update(
      reducedMotion ? 0 : delta * 0.38,
      level,
      aquaticSources,
      !current.guided && !inspectActive && beneathSurface,
      reducedMotion,
    );
    water.visible = !inspectActive && auditVariant !== "noWater";
    waterUniforms.uOpacity.value = environment.water.opacity;
    environmentLayer.setView(inspectActive, beneathSurface);
    if (bloomPass) bloomPass.enabled = !inspectActive && !beneathSurface;
    callbacks.camera(camera.position.toArray(), controls.target.toArray());
    const renderStart = performance.now();
    let startedGpuQuery = false;
    let gpuMs: number | null = null;
    if (auditEnabled) {
      renderer.info.reset();
      if (gpuQuery && gl.getQueryParameter(gpuQuery, gl.QUERY_RESULT_AVAILABLE)) {
        if (!gpuTimer || !gl.getParameter(gpuTimer.GPU_DISJOINT_EXT)) {
          gpuMs = Number(gl.getQueryParameter(gpuQuery, gl.QUERY_RESULT)) / 1e6;
        }
        gl.deleteQuery(gpuQuery);
        gpuQuery = null;
      }
      if (gpuTimer && !gpuQuery) {
        gpuQuery = gl.createQuery();
        if (gpuQuery) {
          gl.beginQuery(gpuTimer.TIME_ELAPSED_EXT, gpuQuery);
          startedGpuQuery = true;
        }
      }
    }
    if (composer) composer.render();
    else renderer.render(scene, camera);
    if (auditEnabled) {
      if (gpuTimer && startedGpuQuery) gl.endQuery(gpuTimer.TIME_ELAPSED_EXT);
      const sample = {
        cpuMs: performance.now() - now,
        renderMs: performance.now() - renderStart,
        environmentMs, fishMs, gpuMs,
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
      };
      auditSamples.push(sample);
      if (auditSamples.length > 240) auditSamples.shift();
      if (auditWindow.__amAudit) auditWindow.__amAudit.latest = sample;
    }
    if (!auditEnabled && document.visibilityState === "visible" && now - created > 9000) {
      qualityFrames++;
      const duration = now - qualityWindowStart;
      if (duration > 4000) {
        const fps = qualityFrames * 1000 / duration;
        slowWindows = fps < 42 ? slowWindows + 1 : 0;
        fastWindows = fps > 56 ? fastWindows + 1 : 0;
        if (slowWindows >= 2) {
          reflectionInterval = Math.min(4, reflectionInterval + 1);
          if (quality.pixelRatio > 0.85) {
            quality.pixelRatio = Math.max(0.85, quality.pixelRatio - 0.1);
            renderer.setPixelRatio(quality.pixelRatio);
            resizeWorld();
          }
          slowWindows = 0;
        } else if (fastWindows >= 3 && quality.pixelRatio < Math.min(window.devicePixelRatio, 1.15)) {
          quality.pixelRatio = Math.min(1.15, window.devicePixelRatio, quality.pixelRatio + 0.1);
          renderer.setPixelRatio(quality.pixelRatio);
          resizeWorld();
          fastWindows = 0;
        }
        qualityFrames = 0;
        qualityWindowStart = now;
      }
    } else if (document.visibilityState !== "visible") {
      qualityFrames = 0;
      qualityWindowStart = now;
    }
    if (hoverId && now - lastHoverUpdate > 75) updateHover(pickPosition.x, pickPosition.y);
  });

  return {
    ready: Promise.allSettled(pending),
    destroy() {
      disposed = true;
      if (auditEnabled) {
        if (gpuQuery) gl.deleteQuery(gpuQuery);
        delete auditWindow.__amAudit;
      }
      resize.disconnect();
      renderer.setAnimationLoop(null);
      for (const entry of entries.values()) entry.fish?.dispose();
      renderer.domElement.removeEventListener("pointerdown", pointerDown);
      renderer.domElement.removeEventListener("pointermove", pointerMove);
      renderer.domElement.removeEventListener("pointerleave", pointerLeave);
      renderer.domElement.removeEventListener("pointercancel", pointerCancel);
      renderer.domElement.removeEventListener("pointerup", pointerUp);
      renderer.domElement.removeEventListener("webglcontextlost", callbacks.unavailable);
      controls.dispose();
      transform.dispose();
      environmentLayer.dispose();
      bloomPass?.dispose();
      outputPass?.dispose();
      composer?.dispose();
      water.dispose();
      dispose(scene, ...loadedModels);
      loadedModels.clear();
      gltfCache.clear();
      textures.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
