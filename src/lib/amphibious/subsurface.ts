import * as T from "three";
import { groundSurfaceHeight, makeRng } from "./geometry";
import type { MaterialLibrary } from "./materials";

// Illustrative floodplain section, not measured stratigraphy or mapped roots.
const LEFT = -11, RIGHT = 21, FRONT = 7, BACK = -19;
const SOIL_DEPTH = 5.1;
const ROOT_SECTION_CENTRE = new T.Vector3(4, -2, -2);
const LAYERS = [
  { top: 0, bottom: 0.47, color: "#756a56" },
  { top: 0.47, bottom: 1.52, color: "#777064" },
  { top: 1.52, bottom: 3.05, color: "#626b67" },
  { top: 3.05, bottom: SOIL_DEPTH, color: "#505c59" },
] as const;

type TubeBatch = { positions: number[]; colors: number[]; indices: number[] };
type RootNode = { x: number; y: number; z: number };
const noise = (x: number, z: number, phase: number) =>
  Math.sin(x * 0.52 + phase) * 0.13 + Math.sin(z * 0.37 - phase * 1.3) * 0.11
  + Math.sin(x * 0.18 + z * 0.24 + phase * 0.6) * 0.16;

function boundary(x: number, z: number, depth: number, phase: number) {
  return groundSurfaceHeight(x, z) - depth - (depth ? noise(x, z, phase) : 0);
}

function soilFace(
  sample: (index: number) => [number, number],
  count: number,
  top: number,
  bottom: number,
  phase: number,
) {
  const positions: number[] = [], colors: number[] = [], uvs: number[] = [], indices: number[] = [];
  const rng = makeRng(391 + Math.round(top * 100));
  const base = new T.Color(LAYERS.find(layer => layer.top === top)?.color ?? "#44443e");
  for (let i = 0; i <= count; i++) {
    const [x, z] = sample(i);
    for (let row = 0; row <= 5; row++) {
      const t = row / 5;
      const y = T.MathUtils.lerp(boundary(x, z, top, phase), boundary(x, z, bottom, phase + 1.8), t);
      positions.push(x, y, z);
      const grain = 0.82 + rng() * 0.32 + Math.sin(x * 2.8 + z * 3.1 + row) * 0.045;
      const color = base.clone().multiplyScalar(grain);
      if (rng() < 0.055) color.lerp(new T.Color("#92918a"), 0.16);
      colors.push(color.r, color.g, color.b);
      uvs.push((x + z) * 0.23, (y + 6) * 0.7);
      if (i < count && row < 5) {
        const a = i * 6 + row, b = a + 6;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function addTube(batch: TubeBatch, nodes: RootNode[], startRadius: number, endRadius: number, shade: T.Color) {
  const curve = new T.CatmullRomCurve3(nodes.map(node => new T.Vector3(node.x, node.y, node.z)));
  const segments = nodes.length === 3 ? 6 : 11;
  const sides = startRadius < 0.022 ? 3 : startRadius < 0.065 ? 4 : 6;
  const base = batch.positions.length / 3;
  const axis = new T.Vector3(0, 0, 1);
  const point = new T.Vector3(), tangent = new T.Vector3();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPoint(t, point);
    curve.getTangent(t, tangent);
    const normal = new T.Vector3().crossVectors(tangent, axis).normalize();
    if (normal.lengthSq() < 0.1) normal.set(0, 1, 0);
    const binormal = new T.Vector3().crossVectors(tangent, normal).normalize();
    const radius = Math.max(0.001, T.MathUtils.lerp(startRadius, endRadius, t) * (1 + Math.sin(t * 16) * 0.055));
    for (let j = 0; j <= sides; j++) {
      const angle = j / sides * Math.PI * 2;
      const vertex = point.clone().addScaledVector(normal, Math.cos(angle) * radius)
        .addScaledVector(binormal, Math.sin(angle) * radius);
      batch.positions.push(vertex.x, vertex.y, vertex.z);
      const variation = 0.86 + 0.14 * Math.sin(angle * 2 + t * 19);
      batch.colors.push(shade.r * variation, shade.g * variation, shade.b * variation);
      if (i < segments && j < sides) {
        const a = base + i * (sides + 1) + j, b = a + sides + 1;
        batch.indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
}

function rootGeometry(batch: TubeBatch) {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(batch.positions, 3));
  geometry.setAttribute("color", new T.Float32BufferAttribute(batch.colors, 3));
  geometry.setIndex(batch.indices);
  geometry.computeVertexNormals();
  return geometry;
}

function growRoots(x: number, z: number, seed: number) {
  const rng = makeRng(seed);
  const batches: TubeBatch[] = Array.from({ length: 3 }, () => ({ positions: [], colors: [], indices: [] }));
  const colors = [new T.Color("#9b9990"), new T.Color("#858a86"), new T.Color("#a6aaa5")];
  const branch = (start: RootNode, angle: number, length: number, radius: number, order: number, depth: number) => {
    const nodes: RootNode[] = [start];
    const bend = (rng() - 0.5) * 0.76;
    for (let i = 1; i <= (order === 3 ? 2 : 4); i++) {
      const t = i / (order === 3 ? 2 : 4);
      const theta = angle + bend * t + Math.sin(t * 5 + seed) * 0.13;
      const nx = start.x + Math.cos(theta) * length * t;
      const nz = start.z + Math.sin(theta) * length * t;
      const targetDepth = depth + t * (order === 0 ? 0.3 : order === 1 ? 0.26 : 0.14);
      const ny = Math.min(start.y - t * (0.1 + rng() * 0.15), groundSurfaceHeight(nx, nz) - targetDepth);
      nodes.push({ x: nx, y: ny, z: nz });
    }
    const tint = colors[order < 2 ? 0 : order === 2 ? 1 : 2].clone().multiplyScalar(0.84 + rng() * 0.28);
    addTube(batches[Math.min(order, 2)], nodes, radius, radius * (order === 3 ? 0.14 : 0.26), tint);
    if (order === 3) return;
    const children = order === 0 ? 3 : order === 1 ? 3 : 3 + Math.floor(rng() * 2);
    for (let child = 0; child < children; child++) {
      const source = nodes[Math.min(nodes.length - 2, 1 + Math.floor(rng() * (nodes.length - 1)))];
      const turn = (rng() < 0.5 ? -1 : 1) * (0.28 + rng() * 0.9);
      const sink = order === 0 && child === 0 && rng() < 0.7 ? 1.65 : 0;
      branch(source, angle + turn, length * (0.42 + rng() * 0.24), radius * (0.38 + rng() * 0.11),
        order + 1, depth + sink);
    }
  };
  for (let i = 0; i < 12; i++) {
    const angle = i / 12 * Math.PI * 2 + (rng() - 0.5) * 0.67;
    const distance = 0.2 + rng() * 0.34;
    const nx = x + Math.cos(angle) * distance, nz = z + Math.sin(angle) * distance;
    branch({ x: nx, z: nz, y: groundSurfaceHeight(nx, nz) - 0.07 },
      angle, 3.7 + rng() * 3.9, 0.13 + rng() * 0.14, 0, 0.12);
    if (i === 2 || i === 7) {
      branch({ x: nx, z: nz, y: groundSurfaceHeight(nx, nz) - 0.12 },
        angle + 0.42, 2.1 + rng() * 1.4, 0.11, 0, 1.5);
    }
  }
  return batches.map(rootGeometry);
}

export function createSubsurface(library: MaterialLibrary, mobile: boolean) {
  const group = new T.Group();
  group.name = "Illustrative soil stratigraphy and ficus root architecture";
  const fill = new T.PointLight(0xd4d0c1, 7, 27, 1.8);
  fill.position.set(4, -1.1, 8);
  const bounce = new T.DirectionalLight(0xaeb9b2, 0.95);
  bounce.position.set(-7, -1, 4);
  group.add(fill, bounce);
  const strata: T.Mesh[] = [];
  for (const layer of LAYERS) {
    const faces = [
      soilFace(i => [LEFT + (RIGHT - LEFT) * i / 80, FRONT + Math.sin(i * 0.18) * 0.16], 80, layer.top, layer.bottom, 2.2),
      soilFace(i => [LEFT, FRONT + (BACK - FRONT) * i / 48], 48, layer.top, layer.bottom, 2.2),
      soilFace(i => [RIGHT, FRONT + (BACK - FRONT) * i / 48], 48, layer.top, layer.bottom, 2.2),
      soilFace(i => [LEFT + (RIGHT - LEFT) * i / 80, BACK], 80, layer.top, layer.bottom, 2.2),
    ];
    for (const geometry of faces) {
      const material = new T.MeshStandardMaterial({
        color: 0xffffff, vertexColors: true, roughness: 0.98,
        transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide,
      });
      const mesh = new T.Mesh(geometry, material);
      mesh.renderOrder = 2;
      group.add(mesh);
      strata.push(mesh);
    }
  }
  // Share the already-loaded photographic mud surface with the organic horizon.
  const setPhotographicSurface = () => {
    const map = library.ground.map;
    if (!map || strata[0].material instanceof T.MeshStandardMaterial && strata[0].material.map === map) return;
    for (const mesh of strata.slice(0, 4)) {
      const material = mesh.material as T.MeshStandardMaterial;
      material.map = map;
      material.needsUpdate = true;
    }
  };

  const rootMeshes: T.Mesh[] = [];
  for (const [x, z, seed] of [[0, 0, 7821], [8.5, -10.5, 3264]]) {
    const geometry = growRoots(x, z, seed);
    for (const [index, shape] of geometry.entries()) {
      const mesh = new T.Mesh(shape, new T.MeshStandardMaterial({
        vertexColors: true, roughness: 0.82, metalness: 0.06,
        transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide,
      }));
      mesh.renderOrder = 4;
      mesh.name = `Illustrative ficus ${x === 0 ? "central" : "secondary"} roots · ${index}`;
      group.add(mesh);
      rootMeshes.push(mesh);
    }
  }
  const rng = makeRng(99872), particles: number[] = [], colors: number[] = [];
  const mineral = [new T.Color("#77786f"), new T.Color("#474c46"), new T.Color("#8a8478")];
  for (let i = 0; i < (mobile ? 2200 : 6000); i++) {
    const x = LEFT + rng() * (RIGHT - LEFT);
    const z = BACK + rng() * (FRONT - BACK);
    const y = boundary(x, z, 0, 0) - rng() * SOIL_DEPTH;
    particles.push(x, y, z);
    const color = mineral[Math.floor(rng() * mineral.length)].clone().multiplyScalar(0.6 + rng() * 0.65);
    colors.push(color.r, color.g, color.b);
  }
  const pointsGeometry = new T.BufferGeometry();
  pointsGeometry.setAttribute("position", new T.Float32BufferAttribute(particles, 3));
  pointsGeometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  const points = new T.Points(pointsGeometry, new T.PointsMaterial({
    size: mobile ? 0.024 : 0.018, vertexColors: true, transparent: true,
    opacity: 0, depthWrite: false, sizeAttenuation: true,
  }));
  points.renderOrder = 3;
  group.add(points);
  group.visible = false;
  return {
    group,
    update(amount: number, camera: T.Vector3) {
      group.visible = amount > 0.003;
      if (!group.visible) return;
      setPhotographicSurface();
      const nearby = camera.distanceTo(ROOT_SECTION_CENTRE) < 30;
      for (const [index, mesh] of strata.entries()) {
        const material = mesh.material as T.MeshStandardMaterial;
        // A translucent section face yields gradually to the exposed roots.
        // The irregular mineral shell below carries the visible geology;
        // retain the earlier section only as a very faint sediment transition.
        material.opacity = amount * (index % 4 === 0 ? 0.035 : 0.06);
      }
      for (const [index, mesh] of rootMeshes.entries()) {
        mesh.visible = nearby || index % 3 === 0;
        (mesh.material as T.MeshStandardMaterial).opacity = amount * (index % 3 === 2 ? 0.7 : 1);
      }
      (points.material as T.PointsMaterial).opacity = amount * 0.24;
      points.visible = nearby;
    },
  };
}
