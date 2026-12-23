import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { Reflector } from "three/addons/objects/Reflector.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { PLYLoader } from "three/addons/loaders/PLYLoader.js";
import { assets } from "@/config/amphibious/assets";
import { seasonalValue, type SceneConfig, type SceneObject, type Vec3 } from "@/config/amphibious/scene";
import { cloud, procedural, sampleMesh } from "./particles";

export type WorldState = { progress: number; guided: boolean; paused: boolean; selected: string | null; editor: boolean; transform: "translate" | "rotate" | "scale" };
type Cloud = ReturnType<typeof cloud>;
type Stage = { from: number; node: T.Group; mixer?: T.AnimationMixer; duration?: number; update: (() => void)[] };
type Organism = {
  config: SceneObject; node: T.Group; placeholder: Cloud; clouds: Cloud[]; stages: Stage[];
  path?: T.CatmullRomCurve3; materials: Map<T.Material, T.Color>; anchor: T.Vector3;
};

function dispose(root: T.Object3D) {
  const textures = new Set<T.Texture>();
  root.traverse(object => {
    if (!(object instanceof T.Mesh || object instanceof T.Points)) return;
    object.geometry.dispose();
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      for (const value of Object.values(material)) if (value instanceof T.Texture) textures.add(value);
      material.dispose();
    }
  });
  textures.forEach(texture => texture.dispose());
}

function makeWater() {
  const water = new Reflector(new T.PlaneGeometry(93, 93, 72, 72), {
    textureWidth: 512, textureHeight: 384, multisample: 0,
    shader: {
      uniforms: {
        color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null },
        time: { value: 0 }, wave: { value: .08 },
      },
      vertexShader: `
        uniform mat4 textureMatrix;
        uniform float time,wave;
        varying vec4 mirrorUv;
        varying vec3 surface;
        void main(){
          surface=position;
          mirrorUv=textureMatrix*vec4(position,1.);
          vec3 p=position;
          p.z+=wave*(sin(p.x*1.8+time*.85)+sin(p.y*2.1-time*.6))*.45;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        }`,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float time,wave;
        varying vec4 mirrorUv;
        varying vec3 surface;
        void main(){
          vec2 uv=mirrorUv.xy/mirrorUv.w;
          uv+=wave*.135*vec2(sin(surface.y*2.+time*.8),cos(surface.x*1.6-time*.55));
          vec3 reflected=texture2D(tDiffuse,uv).rgb;
          float ripple=.5+.25*sin(surface.x*6.+sin(surface.y*2.-time)*2.+time)
            +.25*sin(surface.y*3.5+surface.x*2.3-time*.7);
          float edge=1.-smoothstep(10.,34.,length(surface.xy));
          vec3 ink=vec3(.013,.019,.018)*(.78+ripple*.43)+reflected*.32;
          gl_FragColor=vec4(ink,edge*.77);
          #include <colorspace_fragment>
        }`,
    },
  });
  water.rotation.x = -Math.PI / 2;
  const material = water.material as T.ShaderMaterial;
  material.transparent = true;
  material.depthWrite = false;
  water.renderOrder = 2;
  return { water, waterUniforms: material.uniforms };
}

export function createWorld(
  host: HTMLElement, configuration: SceneConfig, state: () => WorldState,
  callbacks: {
    select: (id: string | null) => void;
    anchor: (x: number, y: number, visible: boolean) => void;
    camera: (position: Vec3, target: Vec3) => void;
    transform: (id: string, position: Vec3, rotation: Vec3, scale: number) => void;
    unavailable: () => void;
    initialCamera?: { position: Vec3; target: Vec3 };
  },
) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.65));
  renderer.setClearColor(0x030504);
  renderer.domElement.setAttribute("aria-label", "Interactive illustration of a flooded forest");
  host.append(renderer.domElement);
  const scene = new T.Scene();
  scene.add(new T.HemisphereLight(0xc6d0c5, 0x38352b, 2.4));
  const light = new T.DirectionalLight(0xd6ddd7, 2.1);
  light.position.set(-8, 15, 6);
  scene.add(light);
  const camera = new T.PerspectiveCamera(42, 1, .08, 120);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.minDistance = 2;
  controls.maxDistance = 55;
  controls.maxPolarAngle = Math.PI * .61;
  const transform = new TransformControls(camera, renderer.domElement);
  transform.setSize(.8);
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
      const rotation: Vec3 = [node.rotation.x - dragRotation.x + config.rotation[0], node.rotation.y - dragRotation.y + config.rotation[1], node.rotation.z - dragRotation.z + config.rotation[2]];
      const scale = Math.max(.05, (node.scale.x + node.scale.y + node.scale.z) / 3);
      callbacks.transform(config.id, position, rotation, scale);
    }
  });
  const initialCamera = callbacks.initialCamera ?? configuration.camera[0];
  camera.position.fromArray(initialCamera.position);
  controls.target.fromArray(initialCamera.target);
  controls.update();
  const { water, waterUniforms } = makeWater();
  scene.add(water);
  const entries = new Map<string, Organism>();
  let disposed = false;
  const pending: Promise<void>[] = [];

  for (const config of configuration.objects) {
    const node = new T.Group();
    node.userData.organism = config.id;
    scene.add(node);
    const placeholder = cloud(procedural(config.kind), config.particles);
    node.add(placeholder);
    const entry: Organism = {
      config, node, placeholder, clouds: [placeholder], stages: [], materials: new Map(),
      anchor: new T.Vector3(0, config.kind === "tree" ? 5.2 : config.kind === "plant" ? 1.1 : .12, 0),
      path: config.swim && config.swim.path.length > 1
        ? new T.CatmullRomCurve3(config.swim.path.map(point => new T.Vector3(...point)), true)
        : undefined,
    };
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
            const gltf = await new GLTFLoader().loadAsync(assetFile.path);
            stage.node.add(gltf.scene);
            if (gltf.animations.length) {
              stage.mixer = new T.AnimationMixer(gltf.scene);
              stage.mixer.clipAction(gltf.animations[0]).play();
              stage.duration = gltf.animations[0].duration;
            }
            const meshes: T.Mesh[] = [];
            gltf.scene.traverse(child => { if (child instanceof T.Mesh) meshes.push(child); });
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
                for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
                  const color = (material as T.MeshStandardMaterial).color;
                  if (color) entry.materials.set(material, color.clone());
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
  const resize = new ResizeObserver(() => {
    const width = Math.max(1, host.clientWidth), height = Math.max(1, host.clientHeight);
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  });
  resize.observe(host);

  const ray = new T.Raycaster();
  ray.params.Points = { threshold: .16 };
  let down: [number, number] = [0, 0];
  const pointerDown = (event: PointerEvent) => { down = [event.clientX, event.clientY]; };
  const pointerUp = (event: PointerEvent) => {
    if (state().guided || transform.dragging || transform.axis || Math.hypot(event.clientX - down[0], event.clientY - down[1]) > 6) return;
    const rect = host.getBoundingClientRect();
    ray.setFromCamera(new T.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2), camera);
    for (const hit of ray.intersectObjects([...entries.values()].map(entry => entry.node))) {
      let subject: T.Object3D | null = hit.object;
      while (subject?.visible && !subject.userData.organism) subject = subject.parent;
      if (subject?.visible && subject.userData.organism) {
        callbacks.select(subject.userData.organism);
        return;
      }
    }
  };
  renderer.domElement.addEventListener("pointerdown", pointerDown);
  renderer.domElement.addEventListener("pointerup", pointerUp);
  renderer.domElement.addEventListener("webglcontextlost", callbacks.unavailable);
  const position = new T.Vector3(), target = new T.Vector3(), tangent = new T.Vector3();
  const focusOffset = new T.Vector3();
  let previous: string | null = null, focusing = false;
  const stopFocus = () => { focusing = false; };
  controls.addEventListener("start", stopFocus);
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const created = performance.now();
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
      origin.y = waterLevel(progress) + (fall.mode === "sink" ? -Math.min(1.6, drift * .38) : Math.sin(progress * configuration.duration * 2) * .045);
      origin.x += drift * fall.drift[0];
      origin.z += drift * fall.drift[1];
    }
    return origin;
  }

  renderer.setAnimationLoop(() => {
    const current = state(), p = current.progress;
    const time = p * configuration.duration;
    const level = waterLevel(p);
    water.position.y = level;
    waterUniforms.time.value = time;
    waterUniforms.wave.value = reducedMotion ? 0 : configuration.water.wave * (.55 + seasonalValue(configuration.water.levels, p) * .45);
    const start = Math.min((performance.now() - created) / 850, 1);
    for (const entry of entries.values()) {
      const { config, node } = entry;
      const editing = current.editor && transform.object === node && transform.dragging;
      if (!editing) {
        node.position.fromArray(config.position);
        node.rotation.set(...config.rotation);
        node.scale.setScalar(config.scale);
      }
      node.visible = true;
      if (!editing && entry.path && config.swim) {
        const t = ((p * config.swim.cycles) % 1 + 1) % 1;
        entry.path.getPointAt(t, position);
        entry.path.getTangentAt(t, tangent);
        const { depth, feedingAt, feedingTarget } = config.swim;
        const food = feedingTarget ? entries.get(feedingTarget) : undefined;
        if (food?.config.fall && p >= food.config.fall.appear && p < (food.config.fall.consumedAt ?? 1) && feedingAt !== undefined) {
          const strength = Math.max(0, 1 - Math.abs(p - feedingAt) / .035);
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
        node.visible = p >= fall.appear && (fall.mode !== "consume" || !fall.consumer || !entries.has(fall.consumer) || p < (fall.consumedAt ?? 1));
        node.position.copy(fallingPosition(config, p));
      }
      const stage = entry.stages.findLast(item => item.from <= p);
      entry.placeholder.visible = !stage;
      for (const item of entry.stages) item.node.visible = item === stage;
      if (stage?.mixer) {
        stage.mixer.setTime(time % Math.max(.001, stage.duration ?? 1));
        stage.node.updateMatrixWorld(true);
        stage.update.forEach(update => update());
      }
      const emphasis = current.selected && current.selected !== config.id ? .42 : 1;
      for (const points of entry.clouds) {
        const uniforms = points.material.uniforms;
        uniforms.time.value = reducedMotion ? 0 : time;
        uniforms.emphasis.value = T.MathUtils.lerp(uniforms.emphasis.value, emphasis, .09);
        uniforms.foliage.value = config.foliage ? seasonalValue(config.foliage, p) : 1;
        uniforms.foliageScale.value = config.kind === "plant" ? 4 : 1;
        uniforms.canopyGrowth.value = config.canopyGrowth ? seasonalValue(config.canopyGrowth, p) : 1;
        uniforms.swim.value = config.kind === "fish" && points === entry.placeholder && !reducedMotion ? .13 : 0;
        uniforms.bloom.value = Number(!!config.flowering && p >= config.flowering[0] && p <= config.flowering[1]);
        uniforms.scatter.value = reducedMotion ? 0 : config.particles.scatter * ((1 - start) * 4 + Math.pow(Math.sin(p * Math.PI * 2), 2));
      }
      for (const [material, color] of entry.materials) {
        (material as T.MeshStandardMaterial).color.copy(color).multiplyScalar(emphasis);
      }
    }
    const selected = current.selected ? entries.get(current.selected) : undefined;
      if (current.editor && selected && selected.node.visible) {
      if (transform.object !== selected.node) transform.attach(selected.node);
      transform.enabled = true;
      transform.setMode(current.transform);
    } else if (transform.object) {
      transform.detach();
      transform.enabled = false;
    }
    controls.enabled = !current.guided && !transform.dragging;
    if (current.guided) {
      const interpolate = (key: "position" | "target", vector: T.Vector3) => {
        vector.set(...([0, 1, 2].map(axis => seasonalValue(configuration.camera.map(frame => frame[key][axis]), p)) as Vec3));
      };
      interpolate("position", camera.position);
      interpolate("target", controls.target);
    } else if (selected && !current.editor) {
      selected.node.localToWorld(target.copy(selected.anchor));
      if (previous !== current.selected) {
        focusOffset.copy(camera.position).sub(controls.target).normalize().multiplyScalar(selected.config.kind === "tree" ? 14 : 4.5);
        focusing = true;
      }
      if (focusing && selected.node.visible) {
        controls.target.lerp(target, reducedMotion ? 1 : .065);
        camera.position.lerp(position.copy(target).add(focusOffset), reducedMotion ? 1 : .065);
      }
    } else {
      focusing = false;
    }
    previous = current.selected;
    controls.update();
    if (selected?.node.visible && !current.guided && !current.editor) {
      position.copy(selected.anchor);
      selected.node.localToWorld(position).project(camera);
      callbacks.anchor((position.x + 1) * host.clientWidth / 2, (1 - position.y) * host.clientHeight / 2, position.z > -1 && position.z < 1 && Math.abs(position.x) <= 1 && Math.abs(position.y) <= 1);
    }
    callbacks.camera(camera.position.toArray(), controls.target.toArray());
    renderer.render(scene, camera);
  });
  return {
    ready: Promise.allSettled(pending),
    destroy() {
      disposed = true;
      resize.disconnect();
      renderer.setAnimationLoop(null);
      renderer.domElement.removeEventListener("pointerdown", pointerDown);
      renderer.domElement.removeEventListener("pointerup", pointerUp);
      renderer.domElement.removeEventListener("webglcontextlost", callbacks.unavailable);
      controls.dispose();
      transform.dispose();
      water.dispose();
      dispose(scene);
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
