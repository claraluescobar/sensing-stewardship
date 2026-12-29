import * as T from "three";
import { clone as cloneSkeleton } from "three/addons/utils/SkeletonUtils.js";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import type { SceneObject } from "@/config/amphibious/scene";
import { patchPerimeterFade } from "./boundary";
import { createTaperedTube, makeRng } from "./geometry";

const MOTH = "/projects/amphibious-territories/models/fauna/green-banded-urania-sunset-moth/urania.glb";
const BOA = "/projects/amphibious-territories/models/fauna/boa/boa_constrictor_runtime.glb";
// A limb of the large secondary banyan, well away from the fig tree and above
// the maximum seasonal water level. It shares the forest bark PBR material.
const BOA_BRANCH_POINTS = [
  new T.Vector3(8.5, 2.58, -10.5),
  new T.Vector3(7.75, 2.45, -9.65),
  new T.Vector3(6.95, 2.28, -8.85),
  new T.Vector3(6.05, 2.08, -8.0),
];
const BOA_BRANCH_CURVE = new T.CatmullRomCurve3(BOA_BRANCH_POINTS);
const BOA_PERCH_T = 0.47;
const BOA_PERCH_POSITION = BOA_BRANCH_CURVE.getPointAt(BOA_PERCH_T);
const BOA_PERCH_TANGENT = BOA_BRANCH_CURVE.getTangentAt(BOA_PERCH_T).normalize();
const BOA_PERCH_QUATERNION = new T.Quaternion().setFromUnitVectors(new T.Vector3(1, 0, 0), BOA_PERCH_TANGENT);

type Moth = {
  id: string; node: T.Group; mixer: T.AnimationMixer; path: T.CatmullRomCurve3;
  settle: T.Vector3; phase: number; centre: T.Vector3;
};

function mothMaterials(root: T.Object3D) {
  const materials = new Map<T.Material, T.MeshPhysicalMaterial>();
  root.traverse(object => {
    if (!(object instanceof T.Mesh)) return;
    const source = (Array.isArray(object.material) ? object.material[0] : object.material) as T.MeshStandardMaterial;
    const existing = materials.get(source);
    if (existing) {
      object.material = existing;
      return;
    }
    // Use the GLB's own embedded textures and UV orientation directly; the
    // supplied atlas is already laid out for glTF's non-flipped convention.
    const physical = new T.MeshPhysicalMaterial({
      color: new T.Color(0xffffff),
      map: source.map ?? null,
      normalMap: source.normalMap ?? null,
      normalScale: new T.Vector2(0.7, 0.7),
      roughness: 0.32,
      metalness: 0.16,
      envMapIntensity: 1.1,
      emissive: new T.Color("#a9c4a7"),
      emissiveMap: source.map ?? null,
      emissiveIntensity: 0.4,
      iridescence: 0.68,
      iridescenceIOR: 1.46,
      iridescenceThicknessMinimum: 180,
      iridescenceThicknessMaximum: 340,
      clearcoat: 0.18,
      clearcoatRoughness: 0.3,
      side: T.DoubleSide,
      alphaMap: source.alphaMap ?? null,
      alphaTest: 0.12,
    });
    materials.set(source, physical);
    object.material = physical;
    object.castShadow = true;
    object.receiveShadow = true;
    object.frustumCulled = false;
  });
}

/** Measure a rigged model from its evaluated skinning bounds. SkinnedMesh
 * bounding volumes depend on updated bone matrices, so a naive Box3 before
 * skeleton evaluation can mis-size the model by an order of magnitude. */
function measureRigBox(model: T.Object3D) {
  model.updateMatrixWorld(true);
  const box = new T.Box3();
  model.traverse(object => {
    if (object instanceof T.SkinnedMesh) {
      object.skeleton.update();
      object.boundingBox = null;
      object.computeBoundingBox();
      const boundingBox = object.boundingBox as T.Box3 | null;
      if (boundingBox) {
        const bounds = boundingBox.clone().applyMatrix4(object.matrixWorld);
        box.union(bounds);
      }
      return;
    }
    if (!(object instanceof T.Mesh)) return;
    const geometry = object.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (!geometry.boundingBox) return;
    const bounds = geometry.boundingBox.clone().applyMatrix4(object.matrixWorld);
    box.union(bounds);
  });
  return box;
}

const MOTH_FLIGHT_RATE = 0.053;
const MOTH_WINGBEAT_RATE = 1.6;

function placeMoth(item: Moth, seconds: number) {
  const cycle = (seconds * MOTH_FLIGHT_RATE + item.phase) % 1;
  const settled = cycle > 0.82;
  if (settled) {
    item.node.position.copy(item.settle);
    item.node.rotation.set(-0.12, item.phase * 8, 0.06);
    item.mixer.setTime(0);
    return;
  }
  const t = cycle / 0.82;
  if (t > 0.86) {
    const blend = T.MathUtils.smoothstep(t, 0.86, 1);
    item.node.position.copy(item.path.getPointAt(t)).lerp(item.settle, blend);
    item.node.rotation.y = item.phase * 8;
    item.mixer.setTime(seconds * MOTH_WINGBEAT_RATE * (1 - blend));
    return;
  }
  item.path.getPointAt(t, item.node.position);
  const tangent = item.path.getTangentAt(t);
  item.node.rotation.set(0.08 + Math.sin(seconds * 1.6 + item.phase * 8) * 0.08,
    Math.atan2(tangent.x, tangent.z), Math.sin(seconds * 2.1 + item.phase * 7) * 0.23);
  item.mixer.setTime(seconds * MOTH_WINGBEAT_RATE + item.phase * 2);
}

function deformBoa(material: T.MeshPhysicalMaterial, root: T.Object3D, origin: T.Vector3, length: number, uniform: { value: number }) {
  patchPerimeterFade(material, "vBoundaryWorld");
  root.updateMatrixWorld(true);
  const toBoa = root.matrixWorld.clone().invert();
  root.traverse(object => {
    if (!(object instanceof T.Mesh)) return;
    const meshToBoa = toBoa.clone().multiply(object.matrixWorld);
    const boaToMesh = meshToBoa.clone().invert();
    material.onBeforeCompile = shader => {
      shader.uniforms.uBoaMesh = { value: meshToBoa };
      shader.uniforms.uBoaInverse = { value: boaToMesh };
      shader.uniforms.uBoaOrigin = { value: origin };
      shader.uniforms.uBoaLength = { value: length };
      shader.uniforms.uBoaTime = uniform;
      shader.vertexShader = `uniform mat4 uBoaMesh, uBoaInverse;
        uniform vec3 uBoaOrigin; uniform float uBoaLength, uBoaTime;
        varying vec3 vBoundaryWorld;\n` + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace("#include <project_vertex>", `
        vec3 boaPoint = (uBoaMesh * vec4(transformed, 1.0)).xyz - uBoaOrigin;
        float along = clamp(boaPoint.x / uBoaLength + 0.5, 0.0, 1.0);
        float envelope = sin(along * 3.14159265);
        boaPoint.z += sin(along * 22.0 - uBoaTime * 1.15) * 0.17 * envelope;
        boaPoint.x += sin(along * 5.0 + uBoaTime * 0.15) * 0.12;
        boaPoint.y += sin(along * 11.0 - uBoaTime * 0.7) * 0.035 * envelope;
        transformed = (uBoaInverse * vec4(boaPoint + uBoaOrigin, 1.0)).xyz;
        vBoundaryWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #include <project_vertex>
      `);
    };
    material.customProgramCacheKey = () => "am-boa-supplied-scan-serpentine-v1";
  });
}

export function createNewFauna(options: {
  parent: T.Object3D; loadGLTF: (url: string) => Promise<GLTF>;
  pending: Promise<unknown>[]; mobile: boolean; barkMaterial: T.Material;
}) {
  const group = new T.Group();
  options.parent.add(group);
  const moths: Moth[] = [];
  let snake: T.Group | undefined;
  const snakeTime = { value: 0 };
  // The resting limb uses the same bark PBR as the surrounding trees.
  const branchRng = makeRng(9157);
  const branchGeometry = createTaperedTube(
    BOA_BRANCH_POINTS.map(point => point.toArray() as [number, number, number]),
    0.34, 0.1, 14, 8, branchRng, 0.1, 0.45,
  );
  const branchMesh = new T.Mesh(branchGeometry, options.barkMaterial);
  branchMesh.castShadow = true;
  branchMesh.receiveShadow = true;
  branchMesh.name = "am-boa-resting-branch";
  group.add(branchMesh);
  const mothReady = options.loadGLTF(MOTH).then(gltf => {
    const count = options.mobile ? 2 : 3;
    for (let index = 0; index < count; index++) {
      const id = `urania-${String.fromCharCode(97 + index)}`;
      const model = cloneSkeleton(gltf.scene);
      mothMaterials(model);
      const box = measureRigBox(model);
      const size = box.getSize(new T.Vector3());
      const factor = (0.14 + index * 0.008) / Math.max(size.x, size.y, size.z, 1e-6);
      model.scale.multiplyScalar(factor);
      const centre = box.getCenter(new T.Vector3()).multiplyScalar(factor);
      const node = new T.Group();
      node.add(model);
      model.position.sub(centre);
      node.userData.organism = id;
      group.add(node);
      // Short, irregular loops between nearby vegetation, kept above the
      // maximum seasonal water surface so resting individuals stay dry.
      const paths = [
        // The annotated individual sweeps a broad loop through the open light
        // near the camera, always above the maximum seasonal water surface.
        [[5.2, 1.82, 2.9], [3.7, 2.78, 4.4], [2.9, 2.08, 6.6], [3.4, 2.7, 8.8], [5.2, 2.14, 10.1], [7.3, 2.78, 8.7], [7.6, 2.22, 6.2], [6.4, 2.55, 4.1]],
        [[5.3, 1.92, 4.9], [7.2, 2.82, 2.4], [9.5, 1.96, 4.4], [8.1, 2.72, 7.1], [5.2, 1.95, 6.5], [4.2, 2.48, 5.2]],
        [[-2.9, 2.04, -0.8], [-1.2, 2.86, -2.0], [1.4, 2.12, -0.8], [2.4, 2.74, 1.1], [0.8, 2.04, 2.7], [-1.6, 2.62, 2.2], [-3.0, 2.06, 0.7]],
      ];
      const path = new T.CatmullRomCurve3(
        paths[index].map(point => new T.Vector3(...(point as [number, number, number]))),
        true, "catmullrom", 0.62,
      );
      const settle = [
        new T.Vector3(5.0, 1.72, 3.7),
        new T.Vector3(7.0, 1.72, 4.2),
        new T.Vector3(-0.8, 1.85, 0.2),
      ][index];
      const phase = index * 0.317;
      moths.push({ id, node, mixer: new T.AnimationMixer(model), path, settle, phase, centre: new T.Vector3() });
      const item = moths.at(-1)!;
      const fly = gltf.animations.find(clip => clip.name === "fly") ?? gltf.animations[0];
      if (fly) item.mixer.clipAction(fly).play();
      placeMoth(item, 0);
    }
  });
  const boaReady = options.loadGLTF(BOA).then(gltf => {
    const model = gltf.scene;
    const box = new T.Box3().setFromObject(model), size = box.getSize(new T.Vector3());
    const factor = 1.8 / Math.max(size.x, size.y, size.z);
    model.scale.multiplyScalar(factor);
    model.updateMatrixWorld(true);
    const bounds = new T.Box3().setFromObject(model), centre = bounds.getCenter(new T.Vector3());
    model.position.sub(centre);
    const material = new T.MeshPhysicalMaterial({
      color: 0xb7aa9a, roughness: 0.74, metalness: 0.02,
      clearcoat: 0.04, clearcoatRoughness: 0.62,
      side: T.DoubleSide, envMapIntensity: 0.42,
    });
    model.traverse(object => {
      if (!(object instanceof T.Mesh)) return;
      const source = Array.isArray(object.material) ? object.material[0] : object.material;
      material.map = (source as T.MeshStandardMaterial).map;
      object.material = material;
      object.castShadow = true;
      object.receiveShadow = true;
      object.frustumCulled = false;
    });
    snake = new T.Group();
    snake.userData.organism = "boa-a";
    snake.add(model);
    group.add(snake);
    deformBoa(material, model, centre, Math.max(size.x, size.y, size.z) * factor, snakeTime);
  });
  options.pending.push(mothReady, boaReady);

  const configs: SceneObject[] = [0, 1, 2].slice(0, options.mobile ? 2 : 3).map(index => ({
    id: `urania-${String.fromCharCode(97 + index)}`, kind: "moth", species: "urania", position: [0, 0, 0],
    rotation: [0, 0, 0], scale: 1, particles: { size: 1, density: 0, color: "#000000", scatter: 0 },
  }));
  configs.push({ id: "boa-a", kind: "snake", species: "boa", position: BOA_PERCH_POSITION.toArray() as [number, number, number], rotation: [0, 0, 0], scale: 1,
    particles: { size: 1, density: 0, color: "#000000", scatter: 0 } });
  return {
    group, configs,
    pickRoots() {
      return [group];
    },
    anchorSnapshot() {
      if (!snake) return null;
      const snakeWorld = snake.getWorldPosition(new T.Vector3());
      return {
        perch: BOA_PERCH_POSITION.toArray(),
        snake: snakeWorld.toArray(),
        relative: BOA_PERCH_POSITION.clone().sub(snakeWorld).toArray(),
        deformationTime: snakeTime.value,
      };
    },
    getMothPosition(id: string, target: T.Vector3) {
      const moth = moths.find(item => item.id === id);
      if (!moth || !moth.node.visible) return false;
      moth.node.getWorldPosition(target);
      return true;
    },
    mothPositions() {
      return moths.map(moth => {
        moth.node.updateWorldMatrix(true, true);
        const box = new T.Box3().setFromObject(moth.node);
        const size = box.getSize(new T.Vector3());
        const center = box.getCenter(new T.Vector3());
        let meshes = 0, visibleMeshes = 0, skinned = 0;
        moth.node.traverse(object => {
          if (!(object instanceof T.Mesh)) return;
          meshes++;
          if (object.visible) visibleMeshes++;
          if (object instanceof T.SkinnedMesh) skinned++;
        });
        return {
          id: moth.id,
          position: moth.node.getWorldPosition(new T.Vector3()).toArray(),
          visible: moth.node.visible,
          size: size.toArray(),
          center: center.toArray(),
          meshes, visibleMeshes, skinned,
        };
      });
    },
    getSnakePosition(target: T.Vector3) {
      if (!snake || !snake.visible) return false;
      snake.getWorldPosition(target);
      return true;
    },
    pick(target: T.Object3D) {
      let id: string | undefined;
      target.traverseAncestors(object => { if (object.userData.organism) id = object.userData.organism; });
      return id;
    },
    update(time: number, inspectId: string | null) {
      for (const moth of moths) {
        placeMoth(moth, time);
        moth.node.visible = !inspectId || inspectId === moth.id;
        moth.node.getWorldPosition(moth.centre);
      }
      if (!snake) return;
      snake.visible = !inspectId || inspectId === "boa-a";
      snakeTime.value = time;
      snake.position.copy(BOA_PERCH_POSITION);
      snake.quaternion.copy(BOA_PERCH_QUATERNION);
    },
  };
}
