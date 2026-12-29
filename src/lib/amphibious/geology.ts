import * as T from "three";
import { BOUNDARY_GLSL } from "./boundary";

const ROCK_GLSL = `
float rockHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.13, 0.71, 0.37));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float rockNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(rockHash(i), rockHash(i + vec3(1,0,0)), f.x),
    mix(rockHash(i + vec3(0,1,0)), rockHash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(rockHash(i + vec3(0,0,1)), rockHash(i + vec3(1,0,1)), f.x),
    mix(rockHash(i + vec3(0,1,1)), rockHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float rockFbm(vec3 p) {
  float value = 0.0;
  value += rockNoise(p) * 0.52; p = p * 2.07 + 13.1;
  value += rockNoise(p) * 0.27; p = p * 2.13 - 8.7;
  value += rockNoise(p) * 0.14; p *= 2.03;
  value += rockNoise(p) * 0.07;
  return value;
}
`;

// An irregular mineral fragment, not a rectangular stratigraphic slab.
// All detail is derived from world position so the inner and outer surfaces
// share the same material and do not expose UV seams during camera travel.
export function createGeologicalVolume(mobile: boolean) {
  const group = new T.Group();
  group.name = "Irregular wet-mineral geological fragment · illustrative";
  const segments = mobile ? 72 : 112, rows = mobile ? 26 : 38;
  const positions: number[] = [], indices: number[] = [];
  for (let row = 0; row <= rows; row++) {
    const t = row / rows;
    const y = -0.65 - t * 6.7;
    for (let segment = 0; segment <= segments; segment++) {
      const angle = segment / segments * Math.PI * 2;
      const fracture = Math.sin(angle * 7 + t * 13) * 0.4 + Math.sin(angle * 19 - t * 7) * 0.16;
      const profile = 1.02 - 0.3 * t + Math.sin(t * 8.3) * 0.045;
      const relief = Math.sin(angle * 3.1 + t * 9.7) * 1.1 + Math.sin(angle * 8.7 - t * 4.6) * 0.4 + fracture;
      const x = 1.5 + Math.cos(angle) * (22.2 * profile + relief);
      const z = -4 + Math.sin(angle) * (25.5 * profile + relief);
      const depth = Math.sin(angle * 5.0 + t * 7.1) * 0.45 * Math.sin(t * Math.PI);
      positions.push(x, y + depth, z);
      if (row < rows && segment < segments) {
        const a = row * (segments + 1) + segment, b = a + segments + 1;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new T.MeshPhysicalMaterial({
    color: "#777a78",
    roughness: 0.36,
    metalness: 0.08,
    clearcoat: 0.26,
    clearcoatRoughness: 0.24,
    envMapIntensity: 0.46,
    side: T.DoubleSide,
  });
  material.onBeforeCompile = shader => {
    shader.vertexShader = `varying vec3 vRockWorld;\n${ROCK_GLSL}\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", `
      vec3 rockP = (modelMatrix * vec4(position, 1.0)).xyz;
      float coarse = rockFbm(rockP * 0.48);
      float fractured = rockFbm(rockP * 2.9);
      vec3 transformed = position + normal * ((coarse - 0.48) * 0.82 + (fractured - 0.5) * 0.12);
      vRockWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
    `);
    shader.fragmentShader = `varying vec3 vRockWorld;\n${ROCK_GLSL}\n${BOUNDARY_GLSL}\n` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_maps>", `
      #include <normal_fragment_maps>
      float rockE = 0.027;
      float rockC = rockFbm(vRockWorld * 7.4);
      float rockX = rockFbm((vRockWorld + vec3(rockE,0,0)) * 7.4);
      float rockY = rockFbm((vRockWorld + vec3(0,rockE,0)) * 7.4);
      float rockZ = rockFbm((vRockWorld + vec3(0,0,rockE)) * 7.4);
      vec3 rockMicro = vec3(rockX-rockC, rockY-rockC, rockZ-rockC);
      normal = normalize(normal + mat3(viewMatrix) * rockMicro * 4.1);
    `);
    shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", `
      #include <color_fragment>
      float rockGrain = rockFbm(vRockWorld * 3.6);
      float rockVein = abs(rockFbm(vRockWorld * vec3(0.8, 2.6, 1.0)) - 0.49);
      float rockFissure = 1.0 - smoothstep(0.012, 0.05, rockVein);
      diffuseColor.rgb *= 0.085 + rockGrain * 0.18;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.014,0.016,0.015), rockFissure * 0.85);
    `);
    shader.fragmentShader = shader.fragmentShader.replace("#include <roughnessmap_fragment>", `
      #include <roughnessmap_fragment>
      float rockWetGrain = rockFbm(vRockWorld * 3.6);
      roughnessFactor = clamp(0.27 + rockWetGrain * 0.26, 0.16, 0.65);
    `);
    shader.fragmentShader = shader.fragmentShader.replace("#include <tonemapping_fragment>", `
      float rockFade = amPerimeterFade(vRockWorld);
      if (rockFade < 0.002) discard;
      gl_FragColor.rgb *= rockFade;
      #include <tonemapping_fragment>
    `);
  };
  const shell = new T.Mesh(geometry, material);
  shell.receiveShadow = true;
  group.add(shell);

  const floor = new T.Mesh(new T.CircleGeometry(16, mobile ? 64 : 96), material);
  floor.rotation.x = -Math.PI / 2;
  floor.scale.set(1, 1.14, 1);
  floor.position.set(1.5, -7.35, -4);
  group.add(floor);

  const key = new T.SpotLight(0xc8d0ca, 14, 25, 0.66, 0.65, 1.5);
  key.position.set(-3, 0.7, 8);
  key.target.position.set(1, -3.8, 0);
  const rim = new T.DirectionalLight(0xa7b4ae, 0.85);
  rim.position.set(7, -0.5, -9);
  const fill = new T.PointLight(0xb0b8b0, 5, 20, 1.7);
  fill.position.set(5, -2.2, 7);
  group.add(key, key.target, rim, fill);
  group.visible = false;
  return {
    group,
    update(amount: number) {
      group.visible = amount > 0.015;
      key.intensity = amount * 14;
      rim.intensity = amount * 0.85;
      fill.intensity = amount * 5;
    },
  };
}
