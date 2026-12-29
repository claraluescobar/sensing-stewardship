import * as T from "three";
import { patchPerimeterFade } from "./boundary";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkeleton } from "three/addons/utils/SkeletonUtils.js";
import { assets } from "@/config/amphibious/assets";
import type { FishConfig } from "@/config/amphibious/species";
import { buildFishPlaceholder, groundSurfaceHeight, makeRng, type FishPlaceholder } from "./geometry";
import type { DissolveUniform, MaterialLibrary, SharedUniforms } from "./materials";

export type InspectStatus = "idle" | "loading" | "ready" | "temporary";

type FishMaterials = ReturnType<MaterialLibrary["createFishMaterials"]>;

type FishBendUniforms = {
  uFishPhase: { value: number };
  uFishAmp: { value: number };
  uFinAmp: { value: number };
};

type Articulation = {
  rear: T.Group;
  tail: T.Group;
  dorsal: T.Group;
  pectoralLeft: T.Group;
  pectoralRight: T.Group;
  ventral: T.Group;
  barbels?: T.Group;
};

type PlaceholderBuild = {
  root: T.Group;
  articulation: Articulation;
  size: T.Vector3;
};

type ModelAnimation = {
  mixer?: T.AnimationMixer;
  bend?: FishBendUniforms;
};

type InspectionModel = ModelAnimation & {
  source: "asset" | "temporary";
  radius: number;
  articulation?: Articulation;
};

type FishInstance = {
  index: number;
  root: T.Group;
  swimMount: T.Group;
  inspectMount: T.Group;
  placeholder?: PlaceholderBuild;
  usesPlaceholder: boolean;
  swimAnimation?: ModelAnimation;
  swimSize: T.Vector3;
  inspectModel?: InspectionModel;
  inspectLoading?: Promise<void>;
  phase: number;
  phaseSeconds: number;
  speedFactor: number;
  lateral: number;
  depthFactor: number;
  bobPhase: number;
  animOffset: number;
  clockOffset: number;
  yaw: number;
  pitch: number;
  roll: number;
  yawInitialized: boolean;
  inspectHold: boolean;
  inspectBaseTime: number;
  inspectPhaseBase: number;
  inspectPhaseStart: number;
  hitProxy: T.Mesh;
};

export type FishFeedTarget = {
  index: number;
  /** World-space point the fish is approaching (e.g. a drifting fruit). */
  position: T.Vector3;
  /** Smoothed 0–1 attraction weight; 0 follows the normal swimming path. */
  strength: number;
  /** Optional distance from the target at which the fish's nose arrives. */
  standoff?: number;
};

type FishUpdateContext = {
  /** Deterministic scene clock used for guided playback and free exploration. */
  time: number;
  /** Real-time clock for the inspected specimen's idle tail beat. */
  inspectTime: number;
  dt: number;
  level: number;
  reducedMotion: boolean;
  guided: boolean;
  visible: boolean;
  soloIndex: number | null;
  feeds?: FishFeedTarget[];
  feed?: { position: T.Vector3; strength: number; standoff?: number } | null;
};

type FishSchoolOptions = {
  entryId: string;
  fish: FishConfig;
  modelScale: number;
  parent: T.Group;
  path: T.CatmullRomCurve3;
  guidedCycles?: number;
  duration: number;
  library: MaterialLibrary;
  dissolve: DissolveUniform;
  quality: { isMobile: boolean; shadows: boolean };
  loadGLTF: (url: string) => Promise<GLTF>;
  shared: SharedUniforms;
  onInspectStatus?: (status: InspectStatus, index: number) => void;
};

export type FishSchool = {
  instances: FishInstance[];
  ready: Promise<void>;
  update: (context: FishUpdateContext) => void;
  inspectRadius: (index: number) => number;
  topOffset: (index: number) => number;
  beginInspect: (index: number, time: number, inspectTime: number) => void;
  endInspect: (index: number, time: number) => void;
  loadInspection: (index: number) => Promise<void>;
  dispose: () => void;
};

const UP = new T.Vector3(0, 1, 0);
const Z_AXIS = new T.Vector3(0, 0, 1);
const X_AXIS = new T.Vector3(1, 0, 0);
const paddedSwimBounds = new WeakSet<T.BufferGeometry>();

function hashString(value: string) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function wrapAngle(angle: number) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function tuneFishMaterials(root: T.Object3D) {
  const tuned = new Map<T.Material, T.Material>();
  root.traverse(object => {
    if (!(object instanceof T.Mesh)) return;
    const tune = (source: T.Material) => {
      if (!(source instanceof T.MeshStandardMaterial)) return source;
      const existing = tuned.get(source);
      if (existing) return existing;
      const material = source.clone();
      // Keep the supplied pigmentation, normal/roughness maps and alpha.
      // Only damp extreme highlights in the underwater environment.
      material.roughness = Math.max(0.38, material.roughness);
      material.metalness = Math.min(0.22, material.metalness);
      material.envMapIntensity = 0.68;
      if (material instanceof T.MeshPhysicalMaterial) {
        material.clearcoat = Math.min(0.14, Math.max(material.clearcoat, 0.08));
        material.clearcoatRoughness = Math.max(material.clearcoatRoughness, 0.42);
        material.iridescence = Math.min(0.07, Math.max(material.iridescence, 0.035));
      }
      tuned.set(source, material);
      return material;
    };
    object.material = Array.isArray(object.material) ? object.material.map(tune) : tune(object.material);
  });
}

function applyFishBend(root: T.Object3D, size: T.Vector3, scale: number, ray: boolean, shared: SharedUniforms) {
  const uniforms: FishBendUniforms = {
    uFishPhase: { value: 0 }, uFishAmp: { value: 0 }, uFinAmp: { value: 0 },
  };
  root.updateMatrixWorld(true);
  const toFish = root.matrixWorld.clone().invert();
  root.traverse(object => {
    if (!(object instanceof T.Mesh)) return;
    const meshToFish = toFish.clone().multiply(object.matrixWorld);
    const fishToMesh = meshToFish.clone().invert();
    const bend = (material: T.Material) => {
      const cloned = material.clone();
      cloned.onBeforeCompile = shader => {
        shader.uniforms.uFishPhase = uniforms.uFishPhase;
        shader.uniforms.uFishAmp = uniforms.uFishAmp;
        shader.uniforms.uFinAmp = uniforms.uFinAmp;
        shader.uniforms.uFishLength = { value: Math.max(size.x, 0.001) };
        shader.uniforms.uFishWidth = { value: Math.max(size.z, 0.001) };
        shader.uniforms.uMeshToFish = { value: meshToFish };
        shader.uniforms.uFishToMesh = { value: fishToMesh };
        shader.uniforms.uCausticTime = shared.uTime;
        shader.uniforms.uWaterLevel = shared.uWaterLevel;
        shader.vertexShader = `
          uniform float uFishPhase, uFishAmp, uFinAmp, uFishLength, uFishWidth;
          uniform mat4 uMeshToFish, uFishToMesh;
          varying vec3 vAquaticWorld;
        ` + shader.vertexShader;
        // Work in the aligned model's coordinates, including meshes nested below
        // rotated/scaled glTF nodes, so the bend reaches the same tail on each part.
        shader.vertexShader = shader.vertexShader.replace(
          "#include <project_vertex>",
          `vec3 fishPosition = (uMeshToFish * vec4(transformed, 1.0)).xyz;
           float tailWeight = smoothstep(0.0, 0.75, 0.18 - fishPosition.x / uFishLength);
           ${ray
             ? `float finWeight = smoothstep(0.18, 0.8, abs(fishPosition.z) / (uFishWidth * 0.5));
                float finWave = sin(uFishPhase * 0.55 - fishPosition.x / uFishLength * 4.2 - abs(fishPosition.z) * 3.1);
                vec3 displacement = vec3(0.0, finWave * uFinAmp * finWeight * uFishWidth * 0.34,
                  sin(uFishPhase * 0.45 - tailWeight) * uFishAmp * tailWeight * uFishLength * 0.14);`
             : `float flex = sin(uFishPhase - tailWeight * 2.7) * uFishAmp * tailWeight * uFishLength * 0.24;
                vec3 displacement = vec3(0.0, sin(uFishPhase * 0.7 + fishPosition.x * 3.0) * uFinAmp * 0.008, flex);`}
           transformed += (uFishToMesh * vec4(displacement, 0.0)).xyz;
           vAquaticWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
           #include <project_vertex>`,
        );
        shader.fragmentShader = `
          uniform float uCausticTime, uWaterLevel;
          varying vec3 vAquaticWorld;
        ` + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <tonemapping_fragment>",
          `float submerged = smoothstep(-0.03, 0.22, uWaterLevel - vAquaticWorld.y);
           float caustic = sin(vAquaticWorld.x * 5.7 + uCausticTime * 0.68
             + sin(vAquaticWorld.z * 3.6 - uCausticTime * 0.42) * 1.8);
           float streak = pow(max(0.0, caustic), 8.0);
           gl_FragColor.rgb *= 0.94 + submerged * streak * 0.085;
           #include <tonemapping_fragment>`,
        );
      };
      cloned.customProgramCacheKey = () => ray ? "am-ray-undulation-v1" : "am-fish-wave-v1";
      patchPerimeterFade(cloned, "vAquaticWorld");
      return cloned;
    };
    object.material = Array.isArray(object.material) ? object.material.map(bend) : bend(object.material);
    // Account for shader displacement while keeping distant/offscreen fish culled.
    if (!paddedSwimBounds.has(object.geometry)) {
      object.geometry.computeBoundingSphere();
      if (object.geometry.boundingSphere) object.geometry.boundingSphere.radius *= 1.5;
      paddedSwimBounds.add(object.geometry);
    }
    object.frustumCulled = true;
  });
  // Bounds and phase are in unscaled fish coordinates; only the mesh mount scales.
  root.scale.setScalar(scale);
  return uniforms;
}

type PreparedModel = {
  template: T.Group;
  clip?: T.AnimationClip;
  size: T.Vector3;
};

function prepareModel(gltf: GLTF, fish: FishConfig): PreparedModel {
  const aligned = new T.Group();
  aligned.rotation.y = fish.modelYawOffset ?? 0;
  // The same loader result may be used by more than one school, role or stage.
  aligned.add(cloneSkeleton(gltf.scene));
  const box = new T.Box3().setFromObject(aligned);
  const size = box.getSize(new T.Vector3());
  if (box.isEmpty() || !Number.isFinite(size.lengthSq()) || size.lengthSq() === 0) {
    throw new Error("Fish model has no usable geometry");
  }
  const template = new T.Group();
  aligned.position.copy(box.getCenter(new T.Vector3())).negate();
  template.add(aligned);
  tuneFishMaterials(template);
  const clip = gltf.animations.find(item => fish.animationName && item.name === fish.animationName) ?? gltf.animations[0];
  return { template, clip, size };
}

function attachModel(mount: T.Group, model: PreparedModel, options: FishSchoolOptions, scale = 1): ModelAnimation {
  const root = cloneSkeleton(model.template);
  mount.add(root);
  if (!model.clip?.duration) {
    return { bend: applyFishBend(root, model.size, scale, options.fish.swim.behaviour === "bottom-dweller", options.shared) };
  }
  root.scale.setScalar(scale);
  const mixer = new T.AnimationMixer(root);
  mixer.clipAction(model.clip).play();
  return { mixer };
}

function buildPlaceholderGroup(placeholder: FishPlaceholder, materials: FishMaterials, shadows: boolean): PlaceholderBuild {
  const root = new T.Group();
  const addMesh = (geometry: T.BufferGeometry, material: T.Material, parent: T.Object3D) => {
    const mesh = new T.Mesh(geometry, material);
    mesh.castShadow = shadows;
    parent.add(mesh);
    return mesh;
  };
  const body = new T.Group();
  root.add(body);
  addMesh(placeholder.front, materials.body, body);
  addMesh(placeholder.eyes, materials.eye, body);
  if (placeholder.scutes) addMesh(placeholder.scutes, materials.plate, body);

  const rear = new T.Group();
  rear.position.fromArray(placeholder.pivots.split);
  body.add(rear);
  addMesh(placeholder.rear, materials.body, rear);

  const tail = new T.Group();
  tail.position.fromArray(placeholder.pivots.tail).sub(new T.Vector3().fromArray(placeholder.pivots.split));
  rear.add(tail);
  addMesh(placeholder.tail, materials.fin, tail);

  const dorsal = new T.Group();
  dorsal.position.fromArray(placeholder.pivots.dorsal);
  body.add(dorsal);
  addMesh(placeholder.dorsal, materials.fin, dorsal);

  const pectoralLeft = new T.Group();
  pectoralLeft.position.fromArray(placeholder.pivots.pectoralLeft);
  body.add(pectoralLeft);
  addMesh(placeholder.pectoralLeft, materials.fin, pectoralLeft);

  const pectoralRight = new T.Group();
  pectoralRight.position.fromArray(placeholder.pivots.pectoralRight);
  body.add(pectoralRight);
  addMesh(placeholder.pectoralRight, materials.fin, pectoralRight);

  const ventral = new T.Group();
  ventral.position.fromArray(placeholder.pivots.ventral);
  body.add(ventral);
  addMesh(placeholder.ventral, materials.fin, ventral);

  let barbels: T.Group | undefined;
  if (placeholder.barbels && placeholder.pivots.barbels) {
    barbels = new T.Group();
    barbels.position.fromArray(placeholder.pivots.barbels);
    body.add(barbels);
    addMesh(placeholder.barbels, materials.fin, barbels);
  }

  const bounds = new T.Box3().setFromObject(body);
  body.position.copy(bounds.getCenter(new T.Vector3())).negate();
  return {
    root,
    size: bounds.getSize(new T.Vector3()),
    articulation: { rear, tail, dorsal, pectoralLeft, pectoralRight, ventral, barbels },
  };
}

function animateArticulation(articulation: Articulation, phase: number, amplitude: number, finAmplitude: number) {
  articulation.rear.rotation.y = Math.sin(phase - 0.65) * amplitude * 0.38;
  articulation.tail.rotation.y = Math.sin(phase) * amplitude;
  articulation.dorsal.rotation.y = Math.sin(phase * 0.5 + 0.8) * finAmplitude * 0.32;
  articulation.pectoralLeft.rotation.x = Math.sin(phase * 0.9 + 0.4) * finAmplitude * 0.55;
  articulation.pectoralRight.rotation.x = -Math.sin(phase * 0.9 + 0.4) * finAmplitude * 0.55;
  articulation.pectoralLeft.rotation.y = Math.sin(phase * 0.45) * finAmplitude * 0.24;
  articulation.pectoralRight.rotation.y = -Math.sin(phase * 0.45) * finAmplitude * 0.24;
  articulation.ventral.rotation.x = Math.sin(phase * 0.7 + 1.3) * finAmplitude * 0.28;
  if (articulation.barbels) {
    articulation.barbels.rotation.y = Math.sin(phase * 0.55 + 0.9) * finAmplitude * 0.3;
    articulation.barbels.rotation.x = Math.sin(phase * 0.4) * finAmplitude * 0.16;
  }
}

export function createFishSchool(options: FishSchoolOptions): FishSchool {
  const { fish, path, library, dissolve, quality } = options;
  const group = new T.Group();
  group.name = `am-fish-school-${options.entryId}`;
  options.parent.add(group);

  const swimAsset = fish.assetIds.swim ? assets[fish.assetIds.swim] : undefined;
  const hasSuppliedModel = Boolean(swimAsset?.path);
  const materials = hasSuppliedModel ? undefined : library.createFishMaterials(dissolve);
  const swimPlaceholderGeometry = hasSuppliedModel ? undefined : buildFishPlaceholder(fish.placeholder, "swim");
  let inspectPlaceholderGeometry: FishPlaceholder | undefined;
  let inspectionTemplate: PreparedModel | undefined;
  let disposed = false;

  const lapTime = Math.max(0.001, path.getLength()) / Math.max(0.001, fish.swim.speed);
  const guidedLapTime = options.guidedCycles ? options.duration / options.guidedCycles : lapTime;
  const mobileFactor = quality.isMobile ? 0.6 : 1;
  const count = Math.max(1, Math.round(fish.population * mobileFactor));
  const rng = makeRng(hashString(options.entryId));

  // Shared invisible proxy geometry used only for pointer picking.
  const proxyGeometry = new T.SphereGeometry(1, 8, 6);
  const proxyMaterial = new T.MeshBasicMaterial();
  const sizeProxy = (proxy: T.Mesh, size: T.Vector3) => proxy.scale.set(
    size.x * 0.55, Math.max(size.y * 0.6, 0.16), Math.max(size.z * 0.75, 0.16),
  );

  const instances: FishInstance[] = [];
  for (let index = 0; index < count; index++) {
    const root = new T.Group();
    root.userData.organism = options.entryId;
    root.userData.fishIndex = index;
    const sizeFactor = 1 + (rng() - 0.5) * 2 * fish.sizeVariation;
    root.scale.setScalar(options.modelScale * fish.scale * sizeFactor);
    group.add(root);

    const swimMount = new T.Group();
    const inspectMount = new T.Group();
    inspectMount.visible = false;
    root.add(swimMount, inspectMount);

    const placeholder = swimPlaceholderGeometry && materials
      ? buildPlaceholderGroup(swimPlaceholderGeometry, materials, quality.shadows)
      : undefined;
    if (placeholder) swimMount.add(placeholder.root);

    const hitProxy = new T.Mesh(proxyGeometry, proxyMaterial);
    hitProxy.visible = false; // Raycast directly; never submit this mesh to the renderer.
    sizeProxy(hitProxy, placeholder?.size ?? new T.Vector3(0.6, 0.25, 0.55));
    root.add(hitProxy);

    const phase = fish.swim.behaviour === "shoal"
      ? (index / count + (rng() - 0.5) * 0.025 + 1) % 1
      : (index / count + (rng() - 0.5) * 0.08 + 1) % 1;
    const speedVariation = fish.swim.behaviour === "shoal" ? 0.06 : 0.16;
    const speedFactor = 1 + (rng() - 0.5) * speedVariation;
    const lateral = fish.swim.behaviour === "shoal"
      ? ((index % 2 === 0 ? 1 : -1) * (0.25 + (index % 3) * 0.28) + (rng() - 0.5) * 0.16) * fish.swim.lateralSpread
      : (rng() - 0.5) * 2 * fish.swim.lateralSpread;
    const depthFactor = rng();
    const bobPhase = rng() * Math.PI * 2;
    const phaseSeconds = rng() * Math.PI * 2;

    instances.push({
      index,
      root,
      swimMount,
      inspectMount,
      placeholder,
      usesPlaceholder: Boolean(placeholder),
      swimSize: placeholder?.size ?? new T.Vector3(0.6, 0.25, 0.55),
      phase,
      phaseSeconds,
      speedFactor,
      lateral,
      depthFactor,
      bobPhase,
      animOffset: phase * lapTime + phaseSeconds * 0.15,
      clockOffset: 0,
      yaw: 0,
      pitch: 0,
      roll: 0,
      yawInitialized: false,
      inspectHold: false,
      inspectBaseTime: 0,
      inspectPhaseBase: 0,
      inspectPhaseStart: 0,
      hitProxy,
    });
  }

  function applyGLBToSwim(gltf: GLTF) {
    if (disposed) return;
    const prepared = prepareModel(gltf, fish);
    for (const instance of instances) {
      instance.swimAnimation = attachModel(instance.swimMount, prepared, options);
      if (instance.placeholder) instance.placeholder.root.visible = false;
      instance.usesPlaceholder = false;
      instance.swimSize = prepared.size;
      sizeProxy(instance.hitProxy, prepared.size);
    }
  }

  async function loadSwimAsset() {
    const assetKey = fish.assetIds.swim;
    const asset = assetKey ? assets[assetKey] : undefined;
    if (!asset?.path || (asset.format !== "glb" && asset.format !== "gltf")) return;
    try {
      const gltf = await options.loadGLTF(asset.path);
      applyGLBToSwim(gltf);
    } catch (error) {
      console.error(`Unable to load ${options.entryId} swim model`, error);
    }
  }

  const ready = loadSwimAsset();

  function buildInspectPlaceholder(instance: FishInstance): InspectionModel {
    if (!materials) throw new Error("No procedural inspection material for a supplied fauna model");
    inspectPlaceholderGeometry ??= buildFishPlaceholder(fish.placeholder, "inspect");
    const { root, articulation, size } = buildPlaceholderGroup(inspectPlaceholderGeometry, materials, false);
    instance.inspectMount.add(root);
    return { source: "temporary", articulation, radius: size.length() * 0.5 };
  }

  function applyGLBToInspection(instance: FishInstance, gltf: GLTF): InspectionModel {
    const prepared = inspectionTemplate ??= prepareModel(gltf, fish);
    const scale = fish.inspectionScale ?? 1;
    return {
      ...attachModel(instance.inspectMount, prepared, options, scale),
      source: "asset",
      radius: prepared.size.length() * 0.5 * scale,
    };
  }

  async function loadInspection(index: number) {
    const instance = instances[index];
    if (!instance || disposed) return;
    if (instance.inspectModel) {
      options.onInspectStatus?.(instance.inspectModel.source === "asset" ? "ready" : "temporary", index);
      return;
    }
    if (instance.inspectLoading) {
      await instance.inspectLoading;
      return;
    }
    options.onInspectStatus?.("loading", index);
    const task = (async () => {
      let model: InspectionModel | undefined;
      const assetKey = fish.assetIds.inspection;
      const asset = assetKey ? assets[assetKey] : undefined;
      if (asset?.path && (asset.format === "glb" || asset.format === "gltf")) {
        try {
          const gltf = await options.loadGLTF(asset.path);
          if (!disposed) model = applyGLBToInspection(instance, gltf);
        } catch (error) {
          console.error(`Unable to load ${options.entryId} inspection model`, error);
          model = undefined;
        }
      }
      if (disposed) return;
      if (!model && !hasSuppliedModel) model = buildInspectPlaceholder(instance);
      if (!model) {
        options.onInspectStatus?.("temporary", index);
        return;
      }
      instance.inspectModel = model;
      options.onInspectStatus?.(model.source === "asset" ? "ready" : "temporary", index);
    })();
    instance.inspectLoading = task;
    try {
      await task;
    } finally {
      if (instance.inspectLoading === task) instance.inspectLoading = undefined;
    }
  }

  const position = new T.Vector3();
  const tangent = new T.Vector3();
  const perpendicular = new T.Vector3();
  const world = new T.Vector3();
  const toLocal = new T.Matrix4();
  const worldScale = new T.Vector3();
  const feedDirection = new T.Vector3();
  const feedTargetPosition = new T.Vector3();
  const quaternionYaw = new T.Quaternion();
  const quaternionPitch = new T.Quaternion();
  const quaternionRoll = new T.Quaternion();
  const depthRange = Math.max(0.05, fish.swim.depth[1] - fish.swim.depth[0]);
  const rootClearings = [[0, 0, 1.5], [8.5, -10.5, 2.1]] as const;

  function update(context: FishUpdateContext) {
    if (disposed) return;
    group.visible = context.visible;
    if (!context.visible) return;
    const { time, inspectTime, dt, level, reducedMotion, soloIndex, guided, feeds, feed: legacyFeed } = context;
    options.parent.updateWorldMatrix(true, false);
    const toWorld = options.parent.matrixWorld;
    toLocal.copy(toWorld).invert();

    for (const instance of instances) {
      const inspectingThis = soloIndex === instance.index;
      const feed = feeds?.find(item => item.index === instance.index) ?? legacyFeed ?? null;
      if (guided) instance.clockOffset = 0;
      const effectiveTime = inspectingThis ? instance.inspectBaseTime : time - instance.clockOffset;
      const t = T.MathUtils.euclideanModulo(
        effectiveTime / (guided ? guidedLapTime : lapTime) * instance.speedFactor + instance.phase, 1,
      );
      path.getPointAt(t, position);
      path.getTangentAt(t, tangent);

      perpendicular.set(-tangent.z, 0, tangent.x);
      if (perpendicular.lengthSq() < 1e-5) perpendicular.set(0, 0, 1);
      perpendicular.normalize();
      position.addScaledVector(perpendicular, instance.lateral);

      world.copy(position).applyMatrix4(toWorld);
      const sizeScale = instance.root.scale.y * options.parent.scale.y;
      const verticalRadius = instance.swimSize.y * sizeScale * 0.5;
      const footprint = Math.max(instance.swimSize.x, instance.swimSize.z) * sizeScale * 0.42;
      for (const [x, z, clearance] of rootClearings) {
        const dx = world.x - x, dz = world.z - z;
        const distance = Math.hypot(dx, dz);
        const required = clearance + footprint;
        if (distance < required) {
          const correction = (required - distance) / Math.max(0.001, distance);
          world.x += dx * correction;
          world.z += dz * correction;
        }
      }
      const ground = Math.max(
        groundSurfaceHeight(world.x, world.z),
        groundSurfaceHeight(world.x + footprint, world.z),
        groundSurfaceHeight(world.x - footprint, world.z),
        groundSurfaceHeight(world.x, world.z + footprint),
        groundSurfaceHeight(world.x, world.z - footprint),
      );
      const floor = ground + verticalRadius + 0.015;
      const ceiling = level - Math.max(verticalRadius + 0.015, fish.swim.depth[0]);
      const bob = Math.sin(effectiveTime * 0.7 + instance.bobPhase) * fish.swim.bob;
      if (fish.swim.behaviour === "bottom-dweller") {
        const clearance = (fish.swim.bottomClearance ?? 0.16) + instance.depthFactor * 0.06;
        world.y = T.MathUtils.clamp(ground + clearance + bob, floor, Math.max(floor, ceiling));
      } else {
        const depthOffset = (instance.depthFactor - 0.5) * depthRange * 0.55;
        const desired = level + world.y + depthOffset + bob;
        const minHeight = Math.max(floor, Math.min(level - fish.swim.depth[1], ceiling));
        world.y = T.MathUtils.clamp(desired, minHeight, Math.max(minHeight, ceiling));
      }
      // A feeding fish eases toward a point just behind the food so its nose
      // reaches the fruit; strength is eased externally for natural transitions.
      if (feed && feed.strength > 0.001 && !inspectingThis) {
        const dx = feed.position.x - world.x;
        const dz = feed.position.z - world.z;
        const planar = Math.hypot(dx, dz);
        const dirX = planar > 1e-4 ? dx / planar : tangent.x;
        const dirZ = planar > 1e-4 ? dz / planar : tangent.z;
        const bodyLength = Math.max(instance.swimSize.x, instance.swimSize.z, 0.2) * sizeScale;
        const standoff = feed.standoff ?? Math.max(0.12, Math.min(0.58, bodyLength * 0.26));
        const feedMinY = Math.max(floor, level - fish.swim.depth[1] - 0.12);
        const feedMaxY = Math.max(ceiling, level - Math.max(0.04, verticalRadius * 0.45));
        feedTargetPosition.set(
          feed.position.x - dirX * standoff,
          T.MathUtils.clamp(feed.position.y, feedMinY, Math.max(feedMinY, feedMaxY)),
          feed.position.z - dirZ * standoff,
        );
        world.lerp(feedTargetPosition, feed.strength);
      }
      position.copy(world).applyMatrix4(toLocal);

      let targetYaw = Math.atan2(-tangent.z, tangent.x);
      let targetPitch = Math.asin(T.MathUtils.clamp(tangent.y, -1, 1));
      if (feed && feed.strength > 0.08 && !inspectingThis) {
        feedDirection.copy(feed.position).applyMatrix4(toLocal).sub(position);
        if (feedDirection.lengthSq() > 1e-5) {
          feedDirection.normalize();
          const feedYaw = Math.atan2(-feedDirection.z, feedDirection.x);
          const blend = T.MathUtils.clamp((feed.strength - 0.08) / 0.5, 0, 0.85);
          targetYaw = targetYaw + wrapAngle(feedYaw - targetYaw) * blend;
          targetPitch = T.MathUtils.lerp(targetPitch, Math.asin(T.MathUtils.clamp(feedDirection.y, -1, 1)), blend);
        }
      }

      if (!instance.yawInitialized) {
        instance.yaw = targetYaw;
        instance.pitch = targetPitch;
        instance.roll = 0;
        instance.yawInitialized = true;
      }
      const turn = inspectingThis || reducedMotion ? 1 : 1 - Math.exp(-fish.swim.turnRate * dt);
      const delta = wrapAngle(targetYaw - instance.yaw);
      instance.yaw = wrapAngle(instance.yaw + delta * turn);
      if (inspectingThis) {
        instance.pitch = T.MathUtils.lerp(instance.pitch, 0, turn);
        instance.roll = T.MathUtils.lerp(instance.roll, 0, turn);
      } else {
        instance.pitch = T.MathUtils.lerp(instance.pitch, targetPitch, turn);
        const targetRoll = T.MathUtils.clamp(-delta * 0.55, -0.22, 0.22);
        instance.roll = T.MathUtils.lerp(instance.roll, targetRoll, turn);
      }

      instance.root.position.copy(position);
      quaternionYaw.setFromAxisAngle(UP, instance.yaw);
      quaternionPitch.setFromAxisAngle(Z_AXIS, instance.pitch);
      quaternionRoll.setFromAxisAngle(X_AXIS, instance.roll);
      instance.root.quaternion.copy(quaternionYaw).multiply(quaternionPitch).multiply(quaternionRoll);

      // A shallow route may be exposed during low water. Keep it inspectable
      // through the organism list without drawing a fish through the terrain.
      instance.root.visible = (instance.usesPlaceholder || Boolean(instance.swimAnimation))
        && (inspectingThis || (soloIndex == null && floor <= ceiling));
      if (!instance.root.visible) continue;

      const frequency = fish.swim.tailFrequency * (0.88 + 0.24 * instance.speedFactor);
      const phase = inspectingThis
        ? instance.inspectPhaseBase + (inspectTime - instance.inspectPhaseStart) * Math.PI * 2 * frequency * fish.inspection.idleSpeed
        : effectiveTime * Math.PI * 2 * frequency + instance.phaseSeconds;

      if (instance.placeholder && instance.usesPlaceholder) {
        animateArticulation(instance.placeholder.articulation, phase, fish.swim.tailAmplitude, fish.swim.finAmplitude);
      }
      const inspectionElapsed = (inspectTime - instance.inspectPhaseStart) * fish.inspection.idleSpeed;
      const animationTime = effectiveTime + instance.animOffset + (inspectingThis ? inspectionElapsed : 0);
      instance.swimAnimation?.mixer?.setTime(animationTime);
      if (instance.swimAnimation?.bend) {
        instance.swimAnimation.bend.uFishPhase.value = phase;
        instance.swimAnimation.bend.uFishAmp.value = fish.swim.tailAmplitude;
        instance.swimAnimation.bend.uFinAmp.value = fish.swim.finAmplitude;
      }

      const inspectModel = instance.inspectModel;
      instance.swimMount.visible = !(inspectingThis && inspectModel);
      instance.inspectMount.visible = inspectingThis && !!inspectModel;
      if (inspectingThis && inspectModel) {
        if (inspectModel.articulation) {
          animateArticulation(inspectModel.articulation, phase, fish.swim.tailAmplitude * 0.85, fish.swim.finAmplitude * 0.8);
        }
        inspectModel.mixer?.setTime(animationTime);
        if (inspectModel.bend) {
          inspectModel.bend.uFishPhase.value = phase;
          inspectModel.bend.uFishAmp.value = fish.swim.tailAmplitude * 0.8;
          inspectModel.bend.uFinAmp.value = fish.swim.finAmplitude * 0.8;
        }
      }
    }
  }

  function inspectRadius(index: number) {
    const instance = instances[index];
    if (!instance) return 1;
    const scale = instance.root.getWorldScale(worldScale);
    const radius = instance.inspectModel?.radius ?? instance.swimSize.length() * 0.5;
    return radius * Math.max(scale.x, scale.y, scale.z) * 1.05;
  }

  function topOffset(index: number) {
    const instance = instances[index];
    if (!instance) return 0;
    const scale = instance.root.getWorldScale(worldScale);
    return instance.swimSize.y * scale.y * 0.5;
  }

  function beginInspect(index: number, time: number, inspectTime: number) {
    const instance = instances[index];
    if (!instance) return;
    const effectiveTime = time - instance.clockOffset;
    const frequency = fish.swim.tailFrequency * (0.88 + 0.24 * instance.speedFactor);
    instance.inspectHold = true;
    instance.inspectBaseTime = effectiveTime;
    instance.inspectPhaseBase = effectiveTime * Math.PI * 2 * frequency + instance.phaseSeconds;
    instance.inspectPhaseStart = inspectTime;
  }

  function endInspect(index: number, time: number) {
    const instance = instances[index];
    if (!instance) return;
    if (instance.inspectHold) {
      instance.clockOffset = time - instance.inspectBaseTime;
      instance.inspectHold = false;
    }
  }

  return {
    instances,
    ready,
    update,
    inspectRadius,
    topOffset,
    beginInspect,
    endInspect,
    loadInspection,
    dispose() {
      disposed = true;
      for (const instance of instances) {
        instance.swimAnimation?.mixer?.stopAllAction();
        instance.inspectModel?.mixer?.stopAllAction();
      }
    },
  };
}
