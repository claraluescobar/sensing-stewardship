import * as T from "three";
import { createTaperedTube, mergeAll, makeRng, type LeafPlacement } from "./geometry";
import { patchPerimeterFade } from "./boundary";

// A morphological illustration of Myrciaria dubia, not a surveyed specimen.
// Its multiple basal stems, opposite lanceolate leaves and axillary berries
// distinguish this source from the two imported hero Ficus trees.
export function createCamuCamu(mobile: boolean) {
  const group = new T.Group();
  group.name = "Camu-camu · Myrciaria dubia · illustrative fruit source";
  const rng = makeRng(7032);
  const bark: T.BufferGeometry[] = [];
  const leaves: LeafPlacement[] = [];
  const fruit: T.Matrix4[] = [];
  const fruitColors: T.Color[] = [];
  const dummy = new T.Object3D();
  const up = new T.Vector3(0, 1, 0);
  const palette = ["#324d25", "#47652f", "#526d38", "#365a2a"].map(value => new T.Color(value));
  for (let stem = 0; stem < 7; stem++) {
    const angle = stem / 7 * Math.PI * 2 + (rng() - 0.5) * 0.6;
    const lean = 0.32 + rng() * 0.48;
    const height = 2.1 + rng() * 0.9;
    const trunk = [
      new T.Vector3(Math.cos(angle) * 0.16, 0, Math.sin(angle) * 0.16),
      new T.Vector3(Math.cos(angle) * lean * 0.45, height * 0.5, Math.sin(angle) * lean * 0.45),
      new T.Vector3(Math.cos(angle) * lean, height, Math.sin(angle) * lean),
    ];
    bark.push(createTaperedTube(trunk.map(v => v.toArray() as [number, number, number]), 0.044, 0.012, 10, 6, rng, 0.05));
    for (let node = 0; node < 7; node++) {
      const t = 0.36 + node / 7 * 0.6;
      const origin = new T.CatmullRomCurve3(trunk).getPoint(t);
      const yaw = angle + node * 2.4 + (rng() - 0.5) * 0.4;
      const reach = 0.4 + rng() * 0.45;
      const end = origin.clone().add(new T.Vector3(Math.cos(yaw) * reach, 0.18 + rng() * 0.2, Math.sin(yaw) * reach));
      const middle = origin.clone().lerp(end, 0.55).add(new T.Vector3(0, 0.08, 0));
      const branch = new T.CatmullRomCurve3([origin, middle, end]);
      bark.push(createTaperedTube([origin, middle, end].map(v => v.toArray() as [number, number, number]), 0.013, 0.003, 5, 4, rng, 0.04));
      // Paired leaves emerge from the same node on opposite sides of the twig.
      for (let pair = 0; pair < (mobile ? 3 : 5); pair++) {
        const p = branch.getPoint(0.25 + pair / (mobile ? 3 : 5) * 0.73);
        const azimuth = yaw + Math.PI * 0.5 + pair * 0.12;
        for (const side of [-1, 1]) {
          const length = 0.12 + rng() * 0.055;
          const direction = new T.Vector3(Math.cos(azimuth) * side, 0.24 + rng() * 0.35, Math.sin(azimuth) * side).normalize();
          const quaternion = new T.Quaternion().setFromUnitVectors(up, direction);
          leaves.push({
            position: p.clone(),
            quaternion,
            scale: new T.Vector3(length * (0.48 + rng() * 0.09), length, length),
            color: palette[Math.floor(rng() * palette.length)].clone().multiplyScalar(0.85 + rng() * 0.28),
          });
        }
      }
      if (node >= 2 && node <= 5) {
        const p = branch.getPoint(0.34 + rng() * 0.22);
        for (let berry = 0; berry < 2 + Math.floor(rng() * 3); berry++) {
          dummy.position.copy(p).add(new T.Vector3((rng() - 0.5) * 0.1, -0.025 - rng() * 0.055, (rng() - 0.5) * 0.1));
          dummy.rotation.set(rng(), rng(), rng());
          dummy.scale.setScalar(0.85 + rng() * 0.3);
          dummy.updateMatrix();
          fruit.push(dummy.matrix.clone());
          fruitColors.push(new T.Color().setHSL(0.95 + rng() * 0.055, 0.43 + rng() * 0.2, 0.15 + rng() * 0.13));
        }
      }
    }
  }

  const barkMaterial = new T.MeshStandardMaterial({ color: "#746e5f", roughness: 0.92 });
  patchPerimeterFade(barkMaterial);
  const barkGeometry = mergeAll(bark);
  if (barkGeometry) {
    const stems = new T.Mesh(barkGeometry, barkMaterial);
    stems.castShadow = true;
    stems.receiveShadow = true;
    group.add(stems);
  }
  const leafGeometry = new T.BufferGeometry();
  leafGeometry.setAttribute("position", new T.Float32BufferAttribute([
    0, 0, 0, -0.23, 0.3, 0.02, -0.27, 0.62, 0.055, 0, 1, -0.035,
    0.27, 0.62, 0.055, 0.23, 0.3, 0.02, 0, 0.46, 0.075,
  ], 3));
  leafGeometry.setAttribute("uv", new T.Float32BufferAttribute([0.5, 0, 0, 0.3, 0, 0.62, 0.5, 1, 1, 0.62, 1, 0.3, 0.5, 0.46], 2));
  leafGeometry.setIndex([0, 1, 6, 1, 2, 6, 2, 3, 6, 3, 4, 6, 4, 5, 6, 5, 0, 6]);
  leafGeometry.computeVertexNormals();
  const leafMaterial = new T.MeshStandardMaterial({ color: "#ffffff", roughness: 0.74, side: T.DoubleSide });
  patchPerimeterFade(leafMaterial);
  const leafMesh = new T.InstancedMesh(leafGeometry, leafMaterial, leaves.length);
  leaves.forEach((leaf, index) => {
    dummy.position.copy(leaf.position);
    dummy.quaternion.copy(leaf.quaternion);
    dummy.scale.copy(leaf.scale);
    dummy.updateMatrix();
    leafMesh.setMatrixAt(index, dummy.matrix);
    leafMesh.setColorAt(index, leaf.color);
  });
  leafMesh.castShadow = true;
  leafMesh.frustumCulled = false;
  group.add(leafMesh);

  const berryGeometry = new T.SphereGeometry(0.025, 12, 8);
  // A small persistent calyx scar breaks the otherwise spherical silhouette.
  const berryMaterial = new T.MeshStandardMaterial({ color: "#ffffff", roughness: 0.43, metalness: 0.01 });
  patchPerimeterFade(berryMaterial);
  const berries = new T.InstancedMesh(berryGeometry, berryMaterial, fruit.length);
  fruit.forEach((matrix, index) => {
    berries.setMatrixAt(index, matrix);
    berries.setColorAt(index, fruitColors[index]);
  });
  berries.frustumCulled = false;
  group.add(berries);
  group.position.set(2.4, -0.38, 1.4);
  return group;
}
