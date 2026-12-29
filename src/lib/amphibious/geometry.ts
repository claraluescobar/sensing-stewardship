import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Vec3 } from "@/config/amphibious/scene";

export type Rng = () => number;

export function makeRng(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export type LeafPlacement = {
  position: T.Vector3;
  quaternion: T.Quaternion;
  scale: T.Vector3;
  color: T.Color;
};

export type TreeResult = {
  bark: T.BufferGeometry | null;
  wet: T.BufferGeometry | null;
  leaves: LeafPlacement[];
};

export type TreeOptions = {
  seed: number;
  detail: "hero" | "mid" | "far";
  leafCount?: number;
  palette?: string[];
  hangingRoots?: number;
  branchCount?: number;
  reach?: number;
  height?: number;
};

const UP = new T.Vector3(0, 1, 0);

export function mergeAll(geometries: T.BufferGeometry[]) {
  if (!geometries.length) return null;
  const merged = mergeGeometries(geometries, false);
  geometries.forEach(geometry => geometry.dispose());
  return merged;
}

export function createTaperedTube(
  points: Vec3[],
  radiusStart: number,
  radiusEnd: number,
  tubularSegments: number,
  radialSegments: number,
  rng: Rng,
  wobble = 0.08,
  uvScale = 0.18,
) {
  const curve = new T.CatmullRomCurve3(points.map(point => new T.Vector3(...point)));
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const length = curve.getLength();
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const phase = rng() * Math.PI * 2;
  const wobblePhase = rng() * Math.PI * 2;
  const center = new T.Vector3();
  const vertex = new T.Vector3();
  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, center);
    const radius = (radiusStart + (radiusEnd - radiusStart) * Math.pow(t, 0.85)) * (1 + wobble * (rng() - 0.5));
    const normal = frames.normals[i];
    const binormal = frames.binormals[i];
    for (let j = 0; j <= radialSegments; j++) {
      const angle = (j / radialSegments) * Math.PI * 2;
      const organic = 1 + wobble * 0.22 * Math.sin(angle * 3 + phase + t * 7) + wobble * 0.1 * Math.sin(t * 23 + wobblePhase);
      const r = Math.max(0.001, radius * organic);
      vertex.copy(center)
        .addScaledVector(normal, Math.cos(angle) * r)
        .addScaledVector(binormal, Math.sin(angle) * r);
      positions.push(vertex.x, vertex.y, vertex.z);
      uvs.push(j / radialSegments, t * length * uvScale);
    }
  }
  const stride = radialSegments + 1;
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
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

let cachedLeaf: T.BufferGeometry | undefined;
export function leafGeometry() {
  if (cachedLeaf) return cachedLeaf;
  const columns = 4;
  const rows = 6;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= rows; row++) {
    const t = row / rows;
    const profile = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t * 0.95 + 0.025))), 0.72);
    const halfWidth = 0.27 * profile;
    const bend = Math.sin(Math.PI * t);
    for (let column = 0; column <= columns; column++) {
      const s = (column / columns) * 2 - 1;
      const x = s * halfWidth;
      const y = t;
      const z = (s * s) * 0.085 * bend - 0.028 * bend;
      positions.push(x, y, z);
      uvs.push(column / columns, t);
    }
  }
  const stride = columns + 1;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const a = row * stride + column;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, b, d, b, c, d);
    }
  }
  cachedLeaf = new T.BufferGeometry();
  cachedLeaf.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  cachedLeaf.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  cachedLeaf.setIndex(indices);
  cachedLeaf.computeVertexNormals();
  return cachedLeaf;
}

export function createLeafMesh(placements: LeafPlacement[], material: T.Material, castShadow = false) {
  const mesh = new T.InstancedMesh(leafGeometry(), material, placements.length);
  const dummy = new T.Object3D();
  placements.forEach((placement, index) => {
    dummy.position.copy(placement.position);
    dummy.quaternion.copy(placement.quaternion);
    dummy.scale.copy(placement.scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
    mesh.setColorAt(index, placement.color);
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  return mesh;
}

function branchPoint(rng: Rng, origin: T.Vector3, azimuth: number, length: number, lift: number, droop: number) {
  const direction = new T.Vector3(Math.cos(azimuth), 0, Math.sin(azimuth));
  const side = new T.Vector3(-direction.z, 0, direction.x);
  const bend = (rng() - 0.5) * length * 0.28;
  return [
    origin.clone(),
    origin.clone().addScaledVector(direction, length * 0.24).addScaledVector(UP, lift * 0.55).addScaledVector(side, bend * 0.25),
    origin.clone().addScaledVector(direction, length * 0.58).addScaledVector(UP, lift).addScaledVector(side, bend * 0.7),
    origin.clone().addScaledVector(direction, length * 0.84).addScaledVector(UP, lift * 0.6 - droop * 0.4).addScaledVector(side, bend),
    origin.clone().addScaledVector(direction, length).addScaledVector(UP, lift * 0.2 - droop).addScaledVector(side, bend * 1.15),
  ];
}

function toVec3(vector: T.Vector3): Vec3 {
  return [vector.x, vector.y, vector.z];
}

export function buildTree(options: TreeOptions): TreeResult {
  const { seed, detail } = options;
  const rng = makeRng(seed);
  const hero = detail === "hero";
  const far = detail === "far";
  const height = options.height ?? (hero ? 13.2 : far ? 10.6 : 11.4);
  const reach = options.reach ?? (hero ? 1 : far ? 0.9 : 1);
  const leafCount = options.leafCount ?? (hero ? 5400 : far ? 280 : 780);
  const palette = (options.palette ?? [
    "#3f4d3a", "#475642", "#4b5a42", "#56654a", "#5d6a50",
    "#637157", "#6d7961", "#738069", "#808a75",
  ]).map(value => new T.Color(value));
  const bark: T.BufferGeometry[] = [];
  const wet: T.BufferGeometry[] = [];
  const leaves: LeafPlacement[] = [];
  const clusters: { center: T.Vector3; radii: T.Vector3; weight: number; leafScale: [number, number] }[] = [];
  const hangingSources: T.Vector3[] = [];

  const leanX = (rng() - 0.5) * (hero ? 2.4 : 1.6);
  const leanZ = (rng() - 0.5) * (hero ? 1.6 : 1.2);
  const trunkBase: Vec3[] = [
    [0, -1.25, 0],
    [leanX * 0.04, 1.4, leanZ * 0.04],
    [leanX * 0.22, 4.2, leanZ * 0.22],
    [leanX * 0.55, 7.4, leanZ * 0.55],
    [leanX * 0.85, 10.2, leanZ * 0.85],
    [leanX, height, leanZ],
  ];
  const trunkRadius = hero ? 1.18 : far ? 0.72 : 0.86;
  bark.push(createTaperedTube(
    trunkBase,
    trunkRadius,
    hero ? 0.25 : 0.18,
    far ? 7 : hero ? 16 : 11,
    far ? 6 : hero ? 11 : 8,
    rng,
    hero ? 0.12 : 0.09,
    0.15,
  ));
  const trunkCurve = new T.CatmullRomCurve3(trunkBase.map(point => new T.Vector3(...point)));

  // Flared buttress and stilt roots.
  const rootCount = hero ? 10 : far ? 0 : 5;
  for (let i = 0; i < rootCount; i++) {
    const angle = (i / rootCount) * Math.PI * 2 + (rng() - 0.5) * 0.55;
    const reachOut = (hero ? 2.3 : 1.5) + rng() * (hero ? 2.4 : 1.2);
    const startY = 0.6 + rng() * (hero ? 1.7 : 0.9);
    const dir = new T.Vector3(Math.cos(angle), 0, Math.sin(angle));
    const points: Vec3[] = [
      toVec3(dir.clone().multiplyScalar(0.35).setY(startY)),
      toVec3(dir.clone().multiplyScalar(reachOut * 0.42).setY(startY * 0.55 + rng() * 0.25)),
      toVec3(dir.clone().multiplyScalar(reachOut * 0.78).setY(-0.15 + rng() * 0.55)),
      toVec3(dir.clone().multiplyScalar(reachOut).setY(-1.2)),
    ];
    wet.push(createTaperedTube(points, hero ? 0.42 + rng() * 0.16 : 0.25, 0.045, far ? 4 : 8, far ? 5 : 7, rng, 0.16, 0.22));
  }

  // Sprawling horizontal branches with secondary limbs and twigs.
  const branchCount = options.branchCount ?? (hero ? 6 : far ? 3 : 4);
  const baseAngle = rng() * Math.PI * 2;
  for (let b = 0; b < branchCount; b++) {
    const azimuth = baseAngle + (b / branchCount) * Math.PI * 2 + (rng() - 0.5) * 0.5;
    const y = (hero ? 4.4 : 3.8) + (b / Math.max(1, branchCount - 1)) * (hero ? 4.8 : 3.4) + (rng() - 0.5) * 0.6;
    const origin = trunkCurve.getPointAt(Math.min(0.96, Math.max(0.28, y / height)));
    const length = ((hero ? 6.4 : far ? 4.8 : 5.4) + rng() * (hero ? 3.8 : 2.4)) * reach;
    const lift = (hero ? 0.5 : 0.4) + rng() * 0.7;
    const droop = (rng() < 0.34 ? 1.5 + rng() * 1.3 : 0.15 + rng() * 0.5);
    const points = branchPoint(rng, origin, azimuth, length, lift, droop);
    const radius = (hero ? 0.36 : 0.22) + rng() * (hero ? 0.2 : 0.1);
    bark.push(createTaperedTube(points.map(toVec3), radius, 0.045, far ? 5 : hero ? 10 : 7, far ? 5 : hero ? 8 : 6, rng, 0.13, 0.2));
    const mainCurve = new T.CatmullRomCurve3(points);
    for (const t of [0.42, 0.7, 0.92]) {
      if (rng() > (hero ? 0.92 : far ? 0.65 : 0.8)) continue;
      const point = mainCurve.getPoint(t);
      hangingSources.push(point.clone());
      clusters.push({
        center: point.clone(),
        radii: new T.Vector3(hero ? 1.5 : 1.35, hero ? 0.9 : 0.75, hero ? 1.5 : 1.35),
        weight: hero ? 1.25 : 0.9,
        leafScale: hero ? [0.28, 0.5] : far ? [0.58, 1.02] : [0.36, 0.64],
      });
    }
    const secondaryCount = far ? 1 : hero ? 3 : 2;
    for (let s = 0; s < secondaryCount; s++) {
      const t = 0.3 + (s / Math.max(1, secondaryCount)) * 0.55 + rng() * 0.1;
      const start = mainCurve.getPoint(Math.min(0.95, t));
      const sideAngle = azimuth + (rng() < 0.5 ? -1 : 1) * (0.45 + rng() * 0.75);
      const sideLength = (hero ? 2.0 : 1.5) + rng() * (hero ? 1.8 : 1.1);
      const sideLift = (rng() - 0.25) * 0.8;
      const sideDroop = rng() * 0.7;
      const sidePoints = branchPoint(rng, start, sideAngle, sideLength, sideLift, sideDroop);
      const sideCurve = new T.CatmullRomCurve3(sidePoints);
      bark.push(createTaperedTube(sidePoints.map(toVec3), (hero ? 0.14 : 0.09) + rng() * 0.05, 0.022, far ? 3 : 5, far ? 4 : 5, rng, 0.14, 0.24));
      const sideEnd = sideCurve.getPoint(1);
      hangingSources.push(sideEnd.clone());
      clusters.push({
        center: sideEnd.clone(),
        radii: new T.Vector3(hero ? 1.3 : 1.1, hero ? 0.8 : 0.65, hero ? 1.3 : 1.1),
        weight: hero ? 1 : 0.8,
        leafScale: hero ? [0.3, 0.52] : far ? [0.6, 1.05] : [0.36, 0.66],
      });
      if (!far) {
        const twigCount = hero ? 2 : 1;
        for (let w = 0; w < twigCount; w++) {
          const tt = 0.45 + w * 0.4;
          const twigStart = sideCurve.getPoint(Math.min(0.95, tt));
          const twigAngle = sideAngle + (rng() < 0.5 ? -1 : 1) * (0.5 + rng() * 0.6);
          const twigLength = (hero ? 1.1 : 0.9) + rng() * (hero ? 0.9 : 0.6);
          const twigPoints = branchPoint(rng, twigStart, twigAngle, twigLength, (rng() - 0.3) * 0.5, rng() * 0.5);
          bark.push(createTaperedTube(twigPoints.map(toVec3), 0.045, 0.01, 4, 4, rng, 0.12, 0.3));
          const twigEnd = twigPoints[twigPoints.length - 1].clone();
          hangingSources.push(twigEnd.clone());
          clusters.push({
            center: twigEnd.clone(),
            radii: new T.Vector3(hero ? 0.95 : 0.8, hero ? 0.6 : 0.5, hero ? 0.95 : 0.8),
            weight: hero ? 0.9 : 0.7,
            leafScale: hero ? [0.26, 0.46] : [0.34, 0.58],
          });
        }
      }
    }
  }

  // Hanging aerial roots, split into dry upper bark and wet lower root.
  const rootTotal = options.hangingRoots ?? (hero ? 30 : far ? 0 : 7);
  for (let i = 0; i < rootTotal && hangingSources.length; i++) {
    const source = hangingSources[Math.floor(rng() * hangingSources.length)].clone();
    if (source.y < 2.4) continue;
    const dropToWater = rng() < 0.62;
    const endY = dropToWater ? -0.75 + rng() * 0.7 : 0.8 + rng() * Math.max(1, source.y - 2.8);
    const length = source.y - endY;
    if (length < 1) continue;
    const swayX = (rng() - 0.5) * (hero ? 0.9 : 0.45);
    const swayZ = (rng() - 0.5) * (hero ? 0.9 : 0.45);
    const points = [
      new T.Vector3(source.x, source.y, source.z),
      new T.Vector3(source.x + swayX * 0.35, source.y - length * 0.3, source.z + swayZ * 0.35),
      new T.Vector3(source.x + swayX * 0.75, source.y - length * 0.62, source.z + swayZ * 0.75),
      new T.Vector3(source.x + swayX, endY, source.z + swayZ),
    ];
    const curve = new T.CatmullRomCurve3(points);
    const upperPoints: Vec3[] = [0, 0.2, 0.4, 0.58].map(t => toVec3(curve.getPoint(t)));
    const lowerPoints: Vec3[] = [0.58, 0.74, 0.88, 1].map(t => toVec3(curve.getPoint(t)));
    const thickness = (hero ? 0.052 : 0.032) + rng() * 0.028;
    bark.push(createTaperedTube(upperPoints, thickness, thickness * 0.62, 5, 4, rng, 0.12, 0.5));
    wet.push(createTaperedTube(lowerPoints, thickness * 0.62, 0.012, 5, 4, rng, 0.12, 0.5));
  }

  // Upper canopy masses to avoid a hollow crown.
  const crownY = height * 0.7;
  const crownRadius = hero ? 5.8 : far ? 4.2 : 4.8;
  for (let i = 0; i < (far ? 5 : 4); i++) {
    const angle = (i / 4) * Math.PI * 2 + rng();
    const distance = i === 0 ? 0 : crownRadius * (0.3 + rng() * 0.3);
    clusters.push({
      center: new T.Vector3(
        leanX * 0.6 + Math.cos(angle) * distance,
        crownY + (rng() - 0.5) * (hero ? 2.4 : 1.6),
        leanZ * 0.6 + Math.sin(angle) * distance,
      ),
      radii: new T.Vector3(crownRadius * 0.62, hero ? 2.1 : 1.8, crownRadius * 0.62),
      weight: far ? 2.6 : 2.1,
      leafScale: hero ? [0.26, 0.46] : far ? [0.62, 1.08] : [0.36, 0.64],
    });
  }
  if (hero) {
    clusters.push({
      center: new T.Vector3(leanX * 0.5, height * 0.82, leanZ * 0.5),
      radii: new T.Vector3(5.2, 2.4, 4.8),
      weight: 3.2,
      leafScale: [0.24, 0.44],
    });
  }

  const totalWeight = clusters.reduce((sum, cluster) => sum + cluster.weight, 0);
  const tilt = new T.Euler();
  for (let i = 0; i < leafCount; i++) {
    let pick = rng() * totalWeight;
    let cluster = clusters[0];
    for (const item of clusters) {
      pick -= item.weight;
      if (pick <= 0) { cluster = item; break; }
    }
    const angle = rng() * Math.PI * 2;
    const vertical = rng() * 2 - 1;
    const radial = Math.cbrt(rng());
    const ring = Math.sqrt(Math.max(0, 1 - vertical * vertical));
    const position = new T.Vector3(
      cluster.center.x + Math.cos(angle) * ring * radial * cluster.radii.x,
      cluster.center.y + vertical * radial * cluster.radii.y,
      cluster.center.z + Math.sin(angle) * ring * radial * cluster.radii.z,
    );
    if (detail === "hero" && position.y < 3.1) position.y = 3.1 + rng() * 1.4;
    if (detail !== "hero" && position.y < 2.7) position.y = 2.7 + rng() * 1.2;
    const length = cluster.leafScale[0] + rng() * (cluster.leafScale[1] - cluster.leafScale[0]);
    const widthScale = 0.72 + rng() * 0.55;
    const droop = rng() < 0.2 ? (rng() - 0.5) * 0.7 : (rng() < 0.5 ? 1 : -1) * (0.45 + rng() * 0.95);
    tilt.set(droop, rng() * Math.PI * 2, (rng() - 0.5) * 1.1, "YXZ");
    const quaternion = new T.Quaternion().setFromEuler(tilt);
    const base = palette[Math.floor(rng() * palette.length)].clone();
    const shade = 0.72 + rng() * 0.5;
    base.multiplyScalar(shade);
    if (rng() < 0.06) base.lerp(new T.Color("#9aa28c"), 0.35);
    leaves.push({
      position,
      quaternion,
      scale: new T.Vector3(length * widthScale, length, length),
      color: base,
    });
  }

  return { bark: mergeAll(bark), wet: mergeAll(wet), leaves };
}

export function transformTree(tree: TreeResult, matrix: T.Matrix4, colorTransform?: (color: T.Color) => void) {
  tree.bark?.applyMatrix4(matrix);
  tree.wet?.applyMatrix4(matrix);
  const position = new T.Vector3(), quaternion = new T.Quaternion(), scale = new T.Vector3();
  matrix.decompose(position, quaternion, scale);
  const uniformScale = (scale.x + scale.y + scale.z) / 3;
  for (const leaf of tree.leaves) {
    leaf.position.applyMatrix4(matrix);
    leaf.quaternion.premultiply(quaternion);
    leaf.scale.multiplyScalar(uniformScale);
    colorTransform?.(leaf.color);
  }
  return tree;
}

export function buildPlant(seed: number, palette: string[], leafCount = 260): TreeResult {
  const rng = makeRng(seed);
  const colors = palette.map(value => new T.Color(value));
  const bark: T.BufferGeometry[] = [];
  const wet: T.BufferGeometry[] = [];
  const leaves: LeafPlacement[] = [];
  const stems = 11;
  const stemCurves: T.CatmullRomCurve3[] = [];
  for (let i = 0; i < stems; i++) {
    const angle = rng() * Math.PI * 2;
    const length = 1.5 + rng() * 1.75;
    const lean = 0.25 + rng() * 0.9;
    const start = new T.Vector3((rng() - 0.5) * 0.7, -0.95, (rng() - 0.5) * 0.7);
    const points = [
      start,
      new T.Vector3(start.x + Math.cos(angle) * lean * 0.4, -0.45, start.z + Math.sin(angle) * lean * 0.4),
      new T.Vector3(start.x + Math.cos(angle) * lean, length * 0.45, start.z + Math.sin(angle) * lean),
      new T.Vector3(start.x + Math.cos(angle) * lean * 1.45, length, start.z + Math.sin(angle) * lean * 1.45),
    ];
    const curve = new T.CatmullRomCurve3(points);
    stemCurves.push(curve);
    bark.push(createTaperedTube(points.map(toVec3), 0.032 + rng() * 0.018, 0.007, 5, 4, rng, 0.1, 0.4));
    const leafTotal = Math.round(leafCount / stems);
    for (let j = 0; j < leafTotal; j++) {
      const t = 0.28 + rng() * 0.74;
      const point = curve.getPoint(Math.min(1, t));
      const side = rng() * Math.PI * 2;
      const spread = 0.1 + rng() * 0.42;
      const position = new T.Vector3(
        point.x + Math.cos(side) * spread,
        point.y + (rng() - 0.5) * 0.2,
        point.z + Math.sin(side) * spread,
      );
      const length = 0.36 + rng() * 0.46;
      const width = 0.62 + rng() * 0.6;
      const quaternion = new T.Quaternion().setFromEuler(new T.Euler(
        (rng() < 0.5 ? 1 : -1) * (0.35 + rng() * 1.0),
        rng() * Math.PI * 2,
        (rng() - 0.5) * 1.1,
        "YXZ",
      ));
      const color = colors[Math.floor(rng() * colors.length)].clone().multiplyScalar(0.7 + rng() * 0.45);
      leaves.push({ position, quaternion, scale: new T.Vector3(length * width, length, length), color });
    }
  }
  // Low wet foliage and grass blades around the base.
  for (let i = 0; i < 46; i++) {
    const angle = rng() * Math.PI * 2;
    const radius = 0.5 + rng() * 1.6;
    const position = new T.Vector3(Math.cos(angle) * radius, -0.9 + rng() * 0.15, Math.sin(angle) * radius);
    const length = 0.55 + rng() * 0.95;
    const quaternion = new T.Quaternion().setFromEuler(new T.Euler((rng() - 0.5) * 0.5, rng() * Math.PI * 2, (rng() - 0.5) * 0.5));
    const color = colors[Math.floor(rng() * colors.length)].clone().multiplyScalar(0.55 + rng() * 0.35);
    leaves.push({ position, quaternion, scale: new T.Vector3(length * 0.24, length, length * 0.6), color });
  }
  return { bark: mergeAll(bark), wet: mergeAll(wet), leaves };
}

function addTriangle(positions: number[], uvs: number[], a: T.Vector3, b: T.Vector3, c: T.Vector3) {
  positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  uvs.push(0, 0, 1, 0, 0.5, 1);
}

export function buildFishGeometry() {
  const rings = 22, radial = 12;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const x = -0.78 + t * 1.76;
    const halfHeight = 0.27 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.72)), 0.85) + 0.055 * (1 - t);
    const halfWidth = halfHeight * (0.56 + 0.08 * Math.sin(Math.PI * t));
    const yCenter = 0.025 * Math.sin(Math.PI * t) - 0.015;
    for (let j = 0; j <= radial; j++) {
      const angle = (j / radial) * Math.PI * 2;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      const belly = cos < 0 ? 1.06 : 1;
      positions.push(x, yCenter + cos * halfHeight * belly, sin * halfWidth);
      uvs.push(j / radial * 2, t * 3);
    }
  }
  const stride = radial + 1;
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * stride + j, b = a + stride, c = b + 1, d = a + 1;
      indices.push(a, b, d, b, c, d);
    }
  }
  const body = new T.BufferGeometry();
  body.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  body.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  body.setIndex(indices);
  body.computeVertexNormals();

  const finPositions: number[] = [];
  const finUvs: number[] = [];
  const addFin = (points: [number, number, number][]) => {
    const vectors = points.map(point => new T.Vector3(...point));
    for (let i = 1; i < vectors.length - 1; i++) addTriangle(finPositions, finUvs, vectors[0], vectors[i], vectors[i + 1]);
  };
  // Forked tail fin.
  addFin([[-0.74, 0.07, 0], [-1.36, 0.38, 0.02], [-1.06, 0.02, 0]]);
  addFin([[-0.74, -0.07, 0], [-1.06, 0.02, 0], [-1.36, -0.38, -0.02]]);
  addFin([[-0.74, 0.07, 0], [-0.74, -0.07, 0], [-1.06, 0.02, 0]]);
  // Dorsal and adipose fins.
  addFin([[-0.16, 0.25, 0], [0.12, 0.53, 0], [0.4, 0.25, 0]]);
  addFin([[-0.52, 0.16, 0], [-0.4, 0.3, 0], [-0.26, 0.18, 0]]);
  // Pectoral fins.
  addFin([[0.3, -0.05, 0.13], [0.06, -0.24, 0.42], [0.2, 0.02, 0.36]]);
  addFin([[0.3, -0.05, -0.13], [0.2, 0.02, -0.36], [0.06, -0.24, -0.42]]);
  // Ventral fins.
  addFin([[0.12, -0.22, 0], [-0.1, -0.46, 0.08], [-0.12, -0.2, 0]]);
  addFin([[0.12, -0.22, 0], [-0.12, -0.2, 0], [-0.1, -0.46, -0.08]]);
  const fins = new T.BufferGeometry();
  fins.setAttribute("position", new T.Float32BufferAttribute(finPositions, 3));
  fins.setAttribute("uv", new T.Float32BufferAttribute(finUvs, 2));
  fins.computeVertexNormals();

  const eyeGeos: T.BufferGeometry[] = [];
  for (const side of [1, -1]) {
    const eye = new T.SphereGeometry(0.05, 12, 9);
    eye.translate(0.64, 0.085, side * 0.155);
    eyeGeos.push(eye);
  }
  const eyes = mergeAll(eyeGeos);

  return { body, fins, eyes };
}

export type FishPlaceholderVariant = "cruiser" | "shoal" | "benthic";
export type FishPlaceholderDetail = "swim" | "inspect";

export type FishPlaceholder = {
  variant: FishPlaceholderVariant;
  front: T.BufferGeometry;
  rear: T.BufferGeometry;
  tail: T.BufferGeometry;
  dorsal: T.BufferGeometry;
  pectoralLeft: T.BufferGeometry;
  pectoralRight: T.BufferGeometry;
  ventral: T.BufferGeometry;
  eyes: T.BufferGeometry;
  barbels?: T.BufferGeometry;
  scutes?: T.BufferGeometry;
  pivots: {
    split: Vec3;
    tail: Vec3;
    dorsal: Vec3;
    pectoralLeft: Vec3;
    pectoralRight: Vec3;
    ventral: Vec3;
    barbels?: Vec3;
  };
};

type FishProfile = {
  xStart: number;
  xEnd: number;
  tailReach: number;
  tailSpread: number;
  tailFork: number;
  halfHeight: (t: number) => number;
  halfWidth: (t: number) => number;
  yCenter: (t: number) => number;
  belly?: number;
};

function fishProfile(variant: FishPlaceholderVariant): FishProfile {
  if (variant === "shoal") {
    return {
      xStart: -0.8, xEnd: 1.0, tailReach: 0.58, tailSpread: 0.32, tailFork: 0.26,
      halfHeight: t => 0.19 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(t, 0.76))), 0.9) + 0.04 * (1 - t) + 0.008,
      halfWidth: t => (0.19 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(t, 0.76))), 0.9) + 0.04 * (1 - t) + 0.008) * (0.46 + 0.08 * Math.sin(Math.PI * t)),
      yCenter: t => 0.02 * Math.sin(Math.PI * t) - 0.01,
      belly: 1.04,
    };
  }
  if (variant === "benthic") {
    const halfHeight = (t: number) => 0.2 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(t, 0.6))), 0.78) + 0.05 * (1 - t) + 0.012;
    return {
      xStart: -0.85, xEnd: 1.04, tailReach: 0.46, tailSpread: 0.24, tailFork: 0.06,
      halfHeight,
      halfWidth: t => halfHeight(t) * (0.78 + 0.26 * (1 - t) + 0.06 * Math.sin(Math.PI * t)),
      yCenter: t => -0.03 * Math.sin(Math.PI * t) - 0.02,
      belly: 0.94,
    };
  }
  const halfHeight = (t: number) => 0.27 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(t, 0.72))), 0.85) + 0.055 * (1 - t) + 0.008;
  return {
    xStart: -0.78, xEnd: 0.98, tailReach: 0.62, tailSpread: 0.4, tailFork: 0.28,
    halfHeight,
    halfWidth: t => halfHeight(t) * (0.54 + 0.08 * Math.sin(Math.PI * t)),
    yCenter: t => 0.025 * Math.sin(Math.PI * t) - 0.015,
    belly: 1.06,
  };
}

function fishTopAt(profile: FishProfile, x: number) {
  const t = Math.max(0, Math.min(1, (x - profile.xStart) / (profile.xEnd - profile.xStart)));
  return profile.yCenter(t) + profile.halfHeight(t);
}

function fishFinGeometry(outline: Vec3[], center: Vec3) {
  const positions: number[] = [];
  const uvs: number[] = [];
  const push = (point: Vec3) => {
    positions.push(point[0], point[1], point[2]);
    uvs.push(point[2] * 2 + 0.5, point[1] * 2 + 0.5);
  };
  for (let i = 0; i < outline.length - 1; i++) {
    push(center);
    push(outline[i]);
    push(outline[i + 1]);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

function buildFishBodySegment(profile: FishProfile, detail: FishPlaceholderDetail, t0: number, t1: number, pivotX: number, radial: number) {
  const baseRings = detail === "inspect" ? 40 : 16;
  const rings = Math.max(2, Math.round(baseRings * (t1 - t0)));
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = t0 + (t1 - t0) * (i / rings);
    const x = profile.xStart + (profile.xEnd - profile.xStart) * t;
    const hh = Math.max(0.012, profile.halfHeight(t));
    const hw = Math.max(0.01, profile.halfWidth(t));
    const yc = profile.yCenter(t);
    for (let j = 0; j <= radial; j++) {
      const angle = (j / radial) * Math.PI * 2;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      const belly = profile.belly && cos < 0 ? profile.belly : 1;
      positions.push(x - pivotX, yc + cos * hh * belly, sin * hw);
      uvs.push(j / radial * 2, t * 3);
    }
  }
  const stride = radial + 1;
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * stride + j, b = a + stride, c = b + 1, d = a + 1;
      indices.push(a, d, b, b, d, c);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Temporary articulated fish geometry. Every variant is generated in code and
 * must be presented as a placeholder until a verified species mesh is supplied.
 */
export function buildFishPlaceholder(variant: FishPlaceholderVariant, detail: FishPlaceholderDetail): FishPlaceholder {
  const profile = fishProfile(variant);
  const radial = detail === "inspect" ? 26 : 10;
  const length = profile.xEnd - profile.xStart;
  const splitT = 0.34;
  const splitX = profile.xStart + length * splitT;
  const front = buildFishBodySegment(profile, detail, splitT, 1, 0, radial);
  const rear = buildFishBodySegment(profile, detail, 0, splitT + 0.015, splitX, radial);

  // Tail fin, articulated around the tail peduncle.
  const tailPivotX = profile.xStart + 0.045;
  const tailBaseX = 0.02;
  const tailOutline: Vec3[] = [];
  if (variant === "benthic") {
    const segments = detail === "inspect" ? 12 : 7;
    for (let i = 0; i <= segments; i++) {
      const angle = -1.05 + (i / segments) * 2.1;
      tailOutline.push([
        tailBaseX - Math.cos(angle) * profile.tailReach * (0.9 + 0.1 * Math.cos(angle)),
        Math.sin(angle) * profile.tailSpread * 1.25,
        0,
      ]);
    }
  } else {
    const notch: Vec3 = [tailBaseX - (profile.tailReach - profile.tailFork), 0, 0];
    const upperTip: Vec3 = [tailBaseX - profile.tailReach, profile.tailSpread, 0.012];
    const lowerTip: Vec3 = [tailBaseX - profile.tailReach, -profile.tailSpread, -0.012];
    const upperMid: Vec3 = [
      (upperTip[0] + notch[0]) / 2 + 0.045,
      (upperTip[1] + notch[1]) / 2 + 0.03,
      0.006,
    ];
    const lowerMid: Vec3 = [
      (lowerTip[0] + notch[0]) / 2 + 0.045,
      (lowerTip[1] + notch[1]) / 2 - 0.03,
      -0.006,
    ];
    tailOutline.push(
      [tailBaseX, 0.06, 0],
      upperTip,
      upperMid,
      notch,
      lowerMid,
      lowerTip,
      [tailBaseX, -0.06, 0],
    );
  }
  const tail = fishFinGeometry(tailOutline, [tailBaseX, 0, 0]);

  // Dorsal fin (plus a small adipose fin on the cruiser morphotype).
  const dorsalSpec = variant === "cruiser"
    ? { x0: -0.18, x1: 0.44, peakX: 0.06, height: 0.34, basePoints: 5 }
    : variant === "shoal"
      ? { x0: -0.06, x1: 0.48, peakX: 0.18, height: 0.27, basePoints: 5 }
      : { x0: -0.04, x1: 0.34, peakX: 0.12, height: 0.15, basePoints: 4 };
  const dorsalBaseX = dorsalSpec.x0 + (dorsalSpec.x1 - dorsalSpec.x0) * 0.4;
  const dorsalPivot: Vec3 = [dorsalBaseX, fishTopAt(profile, dorsalBaseX) - 0.012, 0];
  const dorsalPoints: Vec3[] = [];
  const dorsalCount = detail === "inspect" ? dorsalSpec.basePoints + 2 : dorsalSpec.basePoints;
  for (let i = 0; i < dorsalCount; i++) {
    const x = dorsalSpec.x0 + (dorsalSpec.x1 - dorsalSpec.x0) * (i / (dorsalCount - 1));
    dorsalPoints.push([x - dorsalPivot[0], fishTopAt(profile, x) - dorsalPivot[1] - 0.01, 0]);
  }
  const dorsalPeak: Vec3 = [
    dorsalSpec.peakX - dorsalPivot[0],
    fishTopAt(profile, dorsalSpec.peakX) + dorsalSpec.height - dorsalPivot[1],
    0,
  ];
  const dorsalOutline: Vec3[] = [...dorsalPoints, [dorsalPoints[dorsalPoints.length - 1][0], -0.02, 0], [dorsalPoints[0][0], -0.02, 0]];
  const dorsalParts = [fishFinGeometry(dorsalOutline, dorsalPeak)];
  if (variant === "cruiser") {
    const adiposeX = -0.52;
    const adiposeBase = fishTopAt(profile, adiposeX) - dorsalPivot[1];
    const adipose = fishFinGeometry(
      [[adiposeX - 0.05 - dorsalPivot[0], adiposeBase, 0], [adiposeX + 0.03 - dorsalPivot[0], adiposeBase, 0], [adiposeX - 0.04 - dorsalPivot[0], adiposeBase + 0.09, 0]],
      [adiposeX - dorsalPivot[0], adiposeBase + 0.01, 0],
    );
    dorsalParts.push(adipose);
  }
  const dorsal = mergeAll(dorsalParts) as T.BufferGeometry;

  // Pectoral fins, one per side, pivoting at the shoulder.
  const pectoralT = variant === "benthic" ? 0.62 : 0.66;
  const pectoralX = profile.xStart + length * pectoralT;
  const pectoralY = profile.yCenter(pectoralT) - profile.halfHeight(pectoralT) * (variant === "benthic" ? 0.5 : 0.34);
  const pectoralZ = profile.halfWidth(pectoralT) * 0.9;
  const pectoralLeftPivot: Vec3 = [pectoralX, pectoralY, pectoralZ];
  const pectoralRightPivot: Vec3 = [pectoralX, pectoralY, -pectoralZ];
  const pectoralSpan = variant === "benthic" ? 0.24 : 0.32;
  const pectoralDrop = variant === "benthic" ? 0.16 : 0.2;
  const buildPectoral = (side: number) => fishFinGeometry(
    [[0, 0, 0], [-pectoralSpan, -pectoralDrop, side * 0.22], [0.03, -pectoralDrop * 0.55, side * 0.15]],
    [0.01, -pectoralDrop * 0.3, side * 0.06],
  );
  const pectoralLeft = buildPectoral(1);
  const pectoralRight = buildPectoral(-1);

  // Ventral / anal fin.
  const ventralT = variant === "benthic" ? 0.5 : 0.44;
  const ventralX = profile.xStart + length * ventralT;
  const ventralPivot: Vec3 = [ventralX, profile.yCenter(ventralT) - profile.halfHeight(ventralT) + 0.01, 0];
  const ventralSpan = variant === "benthic" ? 0.15 : 0.22;
  const ventral = fishFinGeometry(
    [[-0.09, 0, 0], [-0.02 - ventralSpan * 0.7, -ventralSpan, 0], [0.08, -0.01, 0]],
    [-0.02, -0.01, 0],
  );

  // Eyes.
  const eyeT = variant === "benthic" ? 0.86 : 0.84;
  const eyeX = profile.xStart + length * eyeT;
  const eyeY = profile.yCenter(eyeT) + profile.halfHeight(eyeT) * (variant === "benthic" ? 0.42 : 0.32);
  const eyeZ = profile.halfWidth(eyeT) * (variant === "benthic" ? 0.72 : 0.78);
  const eyeRadius = variant === "benthic" ? 0.028 : 0.045;
  const eyeGeos: T.BufferGeometry[] = [];
  const eyeSegments = detail === "inspect" ? 18 : 10;
  for (const side of [1, -1]) {
    const eye = new T.SphereGeometry(eyeRadius, eyeSegments, Math.max(6, Math.round(eyeSegments * 0.75)));
    eye.translate(eyeX, eyeY, side * eyeZ);
    eyeGeos.push(eye);
  }
  const eyes = mergeAll(eyeGeos) as T.BufferGeometry;

  // Barbels for the benthic morphotype.
  let barbels: T.BufferGeometry | undefined;
  let barbelsPivot: Vec3 | undefined;
  if (variant === "benthic") {
    const pivotX = profile.xEnd - 0.08;
    const pivotY = profile.yCenter(0.9) - 0.02;
    barbelsPivot = [pivotX, pivotY, 0];
    const parts: T.BufferGeometry[] = [];
    for (const side of [1, -1]) {
      const whisker = (points: Vec3[], radius: number, seedOffset: number) => createTaperedTube(
        points.map(([x, y, z]) => [x, y, z * side]),
        0.011 * radius, 0.003 * radius,
        detail === "inspect" ? 10 : 6, 4, makeRng(910 + seedOffset + (side > 0 ? 0 : 17)), 0.02,
      );
      // Points are expressed relative to the barbel pivot.
      parts.push(whisker([[0.02, 0.02, 0.07], [0.18, -0.01, 0.15], [0.4, -0.12, 0.2]], 1, 1));
      parts.push(whisker([[0.03, -0.05, 0.05], [0.14, -0.09, 0.1], [0.25, -0.18, 0.13]], 0.72, 2));
    }
    barbels = mergeAll(parts) as T.BufferGeometry;
  }

  // Dermal armour / scutes and dorsal spines.
  const scuteGeos: T.BufferGeometry[] = [];
  const scuteCount = detail === "inspect" ? 16 : 8;
  if (variant === "cruiser" || variant === "shoal") {
    for (const side of [1, -1]) {
      for (let i = 0; i < scuteCount; i++) {
        const t = 0.42 + (i / (scuteCount - 1)) * 0.34;
        const x = profile.xStart + length * t;
        const scute = new T.BoxGeometry(variant === "shoal" ? 0.045 : 0.06, 0.034, 0.016);
        scute.translate(x, profile.yCenter(t) - 0.005, side * profile.halfWidth(t) * 0.97);
        scuteGeos.push(scute);
      }
    }
  }
  if (variant === "shoal") {
    const spineCount = detail === "inspect" ? 11 : 6;
    for (let i = 0; i < spineCount; i++) {
      const x = profile.xStart + length * (0.38 + (i / (spineCount - 1)) * 0.3);
      const height = 0.065 + 0.025 * Math.sin((i / (spineCount - 1)) * Math.PI);
      const spine = new T.ConeGeometry(0.014, height, 4);
      spine.translate(x, fishTopAt(profile, x) + height * 0.42, 0);
      scuteGeos.push(spine);
    }
  }
  if (variant === "benthic") {
    const plateCount = detail === "inspect" ? 8 : 4;
    for (const side of [1, -1]) {
      for (let i = 0; i < plateCount; i++) {
        const t = 0.62 + (i / (plateCount - 1)) * 0.18;
        const x = profile.xStart + length * t;
        const plate = new T.BoxGeometry(0.055, 0.022, 0.018);
        plate.translate(x, profile.yCenter(t) + profile.halfHeight(t) * 0.22, side * profile.halfWidth(t) * 0.95);
        scuteGeos.push(plate);
      }
    }
  }
  const scutes = scuteGeos.length ? (mergeAll(scuteGeos) as T.BufferGeometry) : undefined;

  return {
    variant,
    front,
    rear,
    tail,
    dorsal,
    pectoralLeft,
    pectoralRight,
    ventral,
    eyes,
    barbels,
    scutes,
    pivots: {
      split: [splitX, 0, 0],
      tail: [tailPivotX, 0, 0],
      dorsal: dorsalPivot,
      pectoralLeft: pectoralLeftPivot,
      pectoralRight: pectoralRightPivot,
      ventral: ventralPivot,
      barbels: barbelsPivot,
    },
  };
}

export function buildFruitGeometry() {
  // Camu-camu: a globose, slightly irregular berry, ~2–3 cm across.
  // Falling specimens use the established enlarged illustrative scale.
  const geometry = new T.SphereGeometry(0.13, 20, 14);
  const position = geometry.getAttribute("position") as T.BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const wobble = 1 + 0.016 * Math.sin(x * 32 + y * 24) + 0.012 * Math.sin(z * 29);
    position.setXYZ(i, x * wobble, y * wobble * 0.96, z * wobble);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function buildSeedGeometry() {
  const geometry = new T.SphereGeometry(0.1, 16, 12);
  geometry.scale(0.82, 1.35, 0.68);
  return geometry;
}

const smoothstep = (value: number, min: number, max: number) => {
  const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
  return t * t * (3 - 2 * t);
};

/** Curved shoreline of the alluvial bank in scene coordinates. */
export function riverbankShoreZ(x: number) {
  return 4.35 + 0.72 * Math.sin(x * 0.17 + 0.6) + 0.28 * Math.sin(x * 0.43 - 1.1)
    + 0.1 * Math.sin(x * 0.9 + 0.4);
}

function groundHeight(x: number, z: number) {
  const undulation = 0.05 * Math.sin(x * 0.22 + z * 0.13) + 0.03 * Math.sin(x * 0.41 - z * 0.33);
  // A low floodplain terrace gives way to an eroded bank and riverbed.
  // The profile is continuous, so there are no horizontal sediment slabs.
  const terrace = -0.18 + undulation * 0.55 + 0.035 * Math.sin(z * 0.27 - x * 0.17);
  const channel = -1.38 + 0.075 * Math.sin(x * 0.55 + z * 0.4)
    + 0.05 * Math.cos(x * 1.15 - z * 0.75) + 0.035 * Math.sin(x * 2.1 + z * 1.7);
  const d = z - riverbankShoreZ(x);
  const bank = smoothstep(d, -1.25, 2.1);
  let height = terrace * (1 - bank) + channel * bank;
  // Eroded flutes, sediment shelves and small undercut notches along the face.
  const face = 4 * bank * (1 - bank);
  height += face * (
    0.085 * Math.sin(x * 2.4 + z * 1.2)
    + 0.05 * Math.sin(x * 5.1 - z * 2.4 + 1.1)
    + 0.03 * Math.sin(x * 9.3 + z * 4.7)
    + 0.02 * Math.sin(x * 15 - z * 8)
  );
  const cut = Math.exp(-((d - 0.35) ** 2) / 0.2);
  height -= cut * 0.11 * (0.55 + 0.45 * Math.sin(x * 1.9 + 0.7));
  // Subtle root mounds on the terrace around the principal trees.
  const mounds = 0.2 * Math.exp(-((x + 0.4) ** 2 + (z + 0.3) ** 2) / 7.5)
    + 0.16 * Math.exp(-((x - 8.5) ** 2 + (z + 10.5) ** 2) / 8)
    + 0.16 * Math.exp(-((x + 7) ** 2 + (z + 4) ** 2) / 7)
    + 0.16 * Math.exp(-((x - 6) ** 2 + (z + 5) ** 2) / 8);
  height += mounds * (1 - bank) * 0.85;
  height += bank * (0.035 * Math.sin(x * 2.9 + z * 1.3) + 0.022 * Math.sin(x * 5.7 - z * 3.1));

  // Lightweight 3D terrain relief: irregular depressions, sediment ridges along
  // the eroded bank, and subtle root-flare ripples around the mature trees.
  const micro = 0.04 * Math.sin(x * 1.21 + z * 0.73 + 0.4) * Math.cos(x * 0.51 - z * 1.17 + 1.2)
    + 0.025 * Math.sin(x * 2.07 - z * 1.63 + 0.8)
    + 0.014 * Math.sin(x * 3.05 + z * 2.41);
  height += micro * (0.55 + 0.45 * (1 - bank));
  const hollow = (cx: number, cz: number, depth: number, spread: number) => {
    const dx = x - cx, dz = z - cz;
    return depth * Math.exp(-(dx * dx + dz * dz) / spread);
  };
  height -= hollow(-3.6, -2.4, 0.09, 5.5);
  height -= hollow(4.7, -7.1, 0.085, 5.0);
  height -= hollow(-1.4, 3.4, 0.055, 4.2);
  height -= hollow(7.9, 0.9, 0.07, 4.0);
  height -= hollow(-7.8, 1.2, 0.06, 4.4);
  const ridgeCenter = 0.92 + 0.24 * Math.sin(x * 0.82 + 0.5) + 0.12 * Math.sin(x * 1.9);
  const ridgeA = Math.exp(-((d - ridgeCenter) ** 2) / 0.085);
  const ridgeB = Math.exp(-((d - ridgeCenter - 0.62 - 0.14 * Math.sin(x * 1.37)) ** 2) / 0.06);
  const ridgeMask = 0.5 + 0.5 * Math.sin(x * 1.13 + 2.1);
  height += (ridgeA * 0.075 + ridgeB * 0.045) * (0.35 + 0.65 * ridgeMask);
  const rootRipples = (cx: number, cz: number, spread: number, amplitude: number) => {
    const dx = x - cx, dz = z - cz;
    const r = Math.hypot(dx, dz);
    const angle = Math.atan2(dz, dx);
    return amplitude * Math.exp(-(r * r) / spread)
      * (0.58 + 0.42 * Math.sin(r * 7.4 + angle * 2.0));
  };
  height += rootRipples(0, 0, 7.5, 0.105);
  height += rootRipples(8.5, -10.5, 9.0, 0.115);
  height += rootRipples(-7, -4, 5.5, 0.06);
  height += rootRipples(6, -5, 5.5, 0.06);
  return height;
}

export function buildGroundGeometry(mobile = false) {
  const size = 116;
  const segments = mobile ? 104 : 176;
  const geometry = new T.PlaneGeometry(size, size, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.getAttribute("position") as T.BufferAttribute;
  const uv = geometry.getAttribute("uv") as T.BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i);
    position.setY(i, groundHeight(x, z));
    uv.setXY(i, x * 0.13, z * 0.13);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function groundSurfaceHeight(x: number, z: number) {
  return groundHeight(x, z);
}
