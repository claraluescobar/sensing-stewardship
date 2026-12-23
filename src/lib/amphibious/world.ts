import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import { PLYLoader } from "three/addons/loaders/PLYLoader.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { clone as cloneSkeleton } from "three/addons/utils/SkeletonUtils.js";
import { assets } from "@/config/amphibious/assets";
import { defaultEnvironment, type EnvironmentConfig } from "@/config/amphibious/environment";
import { seasonalValue, type SceneConfig, type SceneObject, type Vec3 } from "@/config/amphibious/scene";
import { fallbackFishConfig, species, type FishConfig } from "@/config/amphibious/species";
import { createEnvironment, type Quality } from "./environment";
import { createFishSchool, type FishSchool, type InspectStatus } from "./fish";
import {
  buildFruitGeometry,
  buildPlant,
  buildSeedGeometry,
  buildTree,
  createLeafMesh,
  type LeafPlacement,
} from "./geometry";
import { createMaterialLibrary, type DissolveUniform, type SeasonalUniforms, type SharedUniforms } from "./materials";
import { cloud, procedural, sampleMesh } from "./particles";
import { createTextures } from "./textures";
import { createWater } from "./water";

export type WorldState = {
  progress: number;
  guided: boolean;
  paused: boolean;
  selected: string | null;
  editor: boolean;
  transform: "translate" | "rotate" | "scale";
  inspect: boolean;
  underwater: boolean;
};

type Cloud = ReturnType<typeof cloud>;
type Stage = { from: number; node: T.Group; mixer?: T.AnimationMixer; duration?: number; update: (() => void)[] };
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
const UNDERWATER_CAMERA = { position: [4.9, -0.19, 11], target: [0.2, -0.52, 3.6] } satisfies Record<string, Vec3>;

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
  const pixelRatio = Math.min(window.devicePixelRatio || 1, small ? 1.4 : 1.75);
  return {
    isMobile: small,
    pixelRatio,
    leafScale: small ? 0.55 : 1,
    shadows: !small,
    shadowSize: small ? 1024 : 2048,
    bloom: !small,
    antialias: !small,
    reflectionWidth: small ? 384 : 768,
    reflectionHeight: small ? 256 : 512,
    mist: small ? 5 : 8,
    dust: small ? 120 : 280,
  };
}

export function createWorld(
  host: HTMLElement, configuration: SceneConfig, state: () => WorldState,
  callbacks: {
    select: (id: string | null) => void;
    anchor: (x: number, y: number, visible: boolean) => void;
    camera: (position: Vec3, target: Vec3) => void;
    transform: (id: string, position: Vec3, rotation: Vec3, scale: number) => void;
    unavailable: () => void;
    hover?: (label: string | null, x: number, y: number) => void;
    inspectStatus?: (status: InspectStatus) => void;
    initialCamera?: { position: Vec3; target: Vec3 };
  },
) {
  const quality = detectQuality();
  const environment = resolveEnvironment(configuration.environment);
  const textures = createTextures();
  const shared: SharedUniforms = { uTime: { value: 0 }, uWaterLevel: { value: 0 } };
  const library = createMaterialLibrary(textures, environment, shared);

  const renderer = new T.WebGLRenderer({ antialias: quality.antialias, alpha: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(quality.pixelRatio);
  renderer.setClearColor(0x07100c);
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = environment.exposure;
  renderer.shadowMap.enabled = quality.shadows;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.domElement.setAttribute("aria-label", "Interactive illustration of a seasonally flooded Amazonian forest");
  host.append(renderer.domElement);

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(42, 1, 0.08, 140);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.minDistance = 2.2;
  controls.maxDistance = 48;
  controls.maxPolarAngle = Math.PI * 0.57;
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

  const { water, uniforms: waterUniforms } = createWater(environment, textures, quality);
  scene.add(water);
  const environmentLayer = createEnvironment(scene, renderer, textures, library, shared, environment, quality);

  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let outputPass: OutputPass | null = null;
  if (quality.bloom) {
    const target = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, samples: quality.antialias ? 4 : 0 });
    composer = new EffectComposer(renderer, target);
    composer.setPixelRatio(quality.pixelRatio);
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(new T.Vector2(1, 1), 0.48, 0.72, 0.72);
    composer.addPass(bloomPass);
    outputPass = new OutputPass();
    composer.addPass(outputPass);
  }

  let disposed = false;
  const loadedModels = new Set<T.Group>();
  const gltfCache = new Map<string, Promise<GLTF>>();
  const gltfLoader = new GLTFLoader();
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

  const entries = new Map<string, Organism>();
  const pending: Promise<void>[] = [];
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

  function restoreEcosystemControls() {
    controls.minDistance = 2.2;
    controls.maxDistance = 48;
    controls.minPolarAngle = 0;
    controls.maxPolarAngle = Math.PI * 0.57;
    controls.enablePan = true;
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
    const placeholder = cloud(procedural(config.kind), config.particles);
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

    if (config.kind === "tree") {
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
                  const color = (material as T.MeshStandardMaterial).color;
                  if (color) entry.materials.push({ material: material as T.MeshPhysicalMaterial, base: color.clone() });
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
        } catch {
          dispose(stage.node);
        }
      })());
    }
  }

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
      clearHover();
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
    if (!entry) return;
    clearHover();
    callbacks.select(entry.fish && !current.editor ? `${entry.config.id}#${fish?.index ?? 0}` : entry.config.id);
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

  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const elapsed = Math.max(0, (now - lastFrame) / 1000);
    const delta = Math.min(0.1, elapsed);
    lastFrame = now;
    const current = state(), p = current.progress;
    const seasonalTime = p * configuration.duration;
    const ambientTime = reducedMotion ? 0 : (now - created) / 1000;
    if (current.guided) fishTime = seasonalTime;
    else if (!reducedMotion) fishTime += delta;
    inspectClock += reducedMotion ? 0 : delta;

    shared.uTime.value = ambientTime;
    const level = waterLevel(p);
    shared.uWaterLevel.value = level;

    const revealProgress = reducedMotion ? 1 : Math.min(1, (now - created) / 3200);
    const reveal = reducedMotion ? 0 : 1 - revealProgress * revealProgress * (3 - 2 * revealProgress);
    library.envDissolve.value = reveal;
    environmentLayer.update(ambientTime, reveal, reducedMotion);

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
    if (current.guided) {
      underwater = false;
      movingView = false;
    } else if (underwater !== current.underwater) {
      underwater = current.underwater;
      if (underwater) {
        overviewCamera.position.copy(camera.position);
        overviewCamera.target.copy(controls.target);
      }
      movingView = true;
      focusing = false;
      clearHover();
    }
    water.visible = !inspectActive;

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
      if (!editing && config.fall) {
        const fall = config.fall;
        node.visible = !hideByInspect && p >= fall.appear && (fall.mode !== "consume" || !fall.consumer || !entries.has(fall.consumer) || p < (fall.consumedAt ?? 1));
        node.position.copy(fallingPosition(config, p));
      }

      const stage = !inspectActive ? entry.stages.findLast(item => item.from <= p) : undefined;
      for (const item of entry.stages) item.node.visible = item === stage;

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
        entry.fish.update({
          time: fishTime,
          inspectTime: inspectClock,
          dt: delta,
          level,
          reducedMotion,
          guided: current.guided,
          visible: !stage && node.visible,
          soloIndex,
          feed,
        });
      }
      if (stage?.mixer) {
        stage.mixer.setTime(seasonalTime % Math.max(0.001, stage.duration ?? 1));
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
      entry.placeholder.visible = config.kind !== "fish" && !stage && !inspectActive && (persistentCloud || dissolve > 0.004);

      const emphasis = selectedBase && selectedBase !== config.id ? 0.42 : 1;
      for (const points of entry.clouds) {
        const uniforms = points.material.uniforms;
        uniforms.time.value = reducedMotion ? 0 : seasonalTime;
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
        entry.flower.mesh.visible = bloom > 0.01 && !stage;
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
      const interpolate = (key: "position" | "target", vector: T.Vector3) => {
        vector.set(...([0, 1, 2].map(axis => seasonalValue(configuration.camera.map(frame => frame[key][axis]), p)) as Vec3));
      };
      interpolate("position", camera.position);
      interpolate("target", controls.target);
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
        position.y += level;
        target.y += level;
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
    } else if (selectedEntry && selectedEntry.config.kind !== "fish" && !current.editor) {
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
    } else {
      focusing = false;
    }
    // OrbitControls applies its distance and polar limits even when input is
    // disabled. Apply those limits only after the camera reaches its new pose.
    if (cameraTransition) camera.lookAt(controls.target);
    else controls.update();

    if (selectedEntry && !current.guided && !current.editor && !inspectActive && inspectPhase !== "exit" && selectedEntry.node.visible) {
      selectedEntry.node.localToWorld(position.copy(selectedEntry.anchor));
      position.project(camera);
      callbacks.anchor(
        (position.x + 1) * width / 2,
        (1 - position.y) * height / 2,
        position.z > -1 && position.z < 1 && Math.abs(position.x) <= 1 && Math.abs(position.y) <= 1,
      );
    } else {
      callbacks.anchor(0, 0, false);
    }

    const beneathSurface = camera.position.y < level;
    environmentLayer.setView(inspectActive, beneathSurface);
    if (bloomPass) bloomPass.enabled = !inspectActive && !beneathSurface;
    callbacks.camera(camera.position.toArray(), controls.target.toArray());
    if (composer) composer.render();
    else renderer.render(scene, camera);
    if (hoverId && now - lastHoverUpdate > 75) updateHover(pickPosition.x, pickPosition.y);
  });

  return {
    ready: Promise.allSettled(pending),
    destroy() {
      disposed = true;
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
