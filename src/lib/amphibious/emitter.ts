import * as T from "three";
import { MeshSurfaceSampler } from "three/addons/math/MeshSurfaceSampler.js";
import type { SharedUniforms } from "./materials";
import type { PreparedBotanical } from "./botanical";
import { makeRng } from "./geometry";

/**
 * A single GPU-resident emission field sampled from real plant surfaces.
 * Every particle is emitted from a leaf, branch or root point, then detaches,
 * drifts through world space and fades smoothly on its own cycle. The forest
 * geometry stays fully realistic; this layer is purely atmospheric.
 */
export type ForestEmitter = ReturnType<typeof createForestEmitter>;

export function createForestEmitter(shared: SharedUniforms, pixelRatio: number, capacity = 36000) {
  const positions = new Float32Array(capacity * 3);
  const normals = new Float32Array(capacity * 3);
  const seeds = new Float32Array(capacity);
  const rng = makeRng(11731);
  let count = 0;

  const geometry = new T.BufferGeometry();
  const positionAttribute = new T.BufferAttribute(positions, 3);
  const normalAttribute = new T.BufferAttribute(normals, 3);
  const seedAttribute = new T.BufferAttribute(seeds, 1);
  positionAttribute.setUsage(T.DynamicDrawUsage);
  normalAttribute.setUsage(T.DynamicDrawUsage);
  seedAttribute.setUsage(T.DynamicDrawUsage);
  geometry.setAttribute("position", positionAttribute);
  geometry.setAttribute("aDriftNormal", normalAttribute);
  geometry.setAttribute("aSeed", seedAttribute);
  geometry.setDrawRange(0, 0);

  const material = new T.ShaderMaterial({
    uniforms: {
      time: shared.uTime,
      uWaterLevel: shared.uWaterLevel,
      uPixelRatio: { value: pixelRatio },
      uOpacity: { value: 0.78 },
      uSize: { value: 1.12 },
    },
    vertexShader: `
      uniform float time;
      uniform float uWaterLevel;
      uniform float uPixelRatio;
      uniform float uOpacity;
      uniform float uSize;
      attribute vec3 aDriftNormal;
      attribute float aSeed;
      varying float vAlpha;
      varying vec3 vTint;
      void main() {
        float dirLen = length(aDriftNormal);
        vec3 outward = dirLen > 0.001 ? aDriftNormal / dirLen : vec3(0.0, 1.0, 0.0);
        vec3 tangent = normalize(cross(outward, vec3(0.13, 0.91, 0.37)) + vec3(0.0001));
        float period = 16.0 + aSeed * 15.0;
        float phase = fract(time / period + aSeed * 7.31);
        float ease = phase * phase * (3.0 - 2.0 * phase);
        float travel = ease * (0.55 + aSeed * 1.1);
        vec3 p = position;
        p += outward * travel;
        p += tangent * ((aSeed - 0.5) * 0.6 * ease + sin(time * 0.13 + aSeed * 21.0) * 0.22 * ease);
        p.y += (0.1 + aSeed * 0.36) * ease;
        p.x += sin(time * 0.05 + aSeed * 5.0) * 0.18 * ease;
        p.z += cos(time * 0.045 + aSeed * 8.0) * 0.18 * ease;
        vec4 world = modelMatrix * vec4(p, 1.0);
        vec4 mv = viewMatrix * world;
        float depth = max(1.2, -mv.z);
        float nearFade = smoothstep(0.45, 1.9, depth);
        float farFade = 1.0 - smoothstep(34.0, 54.0, depth);
        float underwater = smoothstep(0.0, 0.18, uWaterLevel - world.y);
        float fadeIn = smoothstep(0.0, 0.24, phase);
        float fadeOut = 1.0 - smoothstep(0.56, 1.0, phase);
        float life = fadeIn * fadeOut;
        float shaft = exp(-dot(world.xz - vec2(-4.0, -7.0), world.xz - vec2(-4.0, -7.0)) / 24.0) * smoothstep(1.0, 8.0, world.y);
        shaft += exp(-dot(world.xz - vec2(6.0, -2.0), world.xz - vec2(6.0, -2.0)) / 18.0) * smoothstep(1.0, 7.0, world.y) * 0.7;
        shaft += exp(-dot(world.xz - vec2(2.0, 5.0), world.xz - vec2(2.0, 5.0)) / 20.0) * 0.5;
        float glint = clamp(shaft * 0.55 + smoothstep(0.72, 1.0, aSeed) * 0.32, 0.0, 1.0);
        vAlpha = uOpacity * (0.32 + aSeed * 0.48 + glint * 0.2) * life * nearFade * farFade * mix(1.0, 0.86, underwater);
        vTint = mix(vec3(0.66, 0.72, 0.68), vec3(0.98, 0.99, 0.95), clamp(aSeed * 0.7 + glint * 0.35, 0.0, 1.0));
        gl_PointSize = clamp(uPixelRatio * uSize * (0.62 + aSeed * 0.72) * 21.0 / depth, 0.85, 2.8);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      varying vec3 vTint;
      void main() {
        float radius = length(gl_PointCoord - 0.5);
        float soft = 1.0 - smoothstep(0.08, 0.5, radius);
        gl_FragColor = vec4(vTint, soft * vAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: T.NormalBlending,
  });

  const points = new T.Points(geometry, material);
  points.name = "am-forest-emission-field";
  points.layers.set(2);
  points.frustumCulled = false;
  points.renderOrder = 4;

  function push(x: number, y: number, z: number, nx: number, ny: number, nz: number) {
    if (count >= capacity) return;
    const i = count * 3;
    positions[i] = x;
    positions[i + 1] = y;
    positions[i + 2] = z;
    normals[i] = nx;
    normals[i + 1] = ny;
    normals[i + 2] = nz;
    seeds[count] = rng();
    count++;
  }

  function commit() {
    geometry.setDrawRange(0, count);
    positionAttribute.needsUpdate = true;
    normalAttribute.needsUpdate = true;
    seedAttribute.needsUpdate = true;
  }

  function addPrepared(prepared: PreparedBotanical, sampleCount: number, worldMatrix: T.Matrix4) {
    if (count >= capacity) return;
    prepared.template.updateMatrixWorld(true);
    const meshes: { mesh: T.Mesh; transforms: T.Matrix4[] }[] = [];
    let drawCount = 0;
    prepared.template.traverse(object => {
      if (!(object instanceof T.Mesh)) return;
      const transforms: T.Matrix4[] = [];
      if (object instanceof T.InstancedMesh) {
        for (let index = 0; index < object.count; index++) {
          const instance = new T.Matrix4();
          object.getMatrixAt(index, instance);
          transforms.push(object.matrixWorld.clone().multiply(instance));
        }
      } else {
        transforms.push(object.matrixWorld.clone());
      }
      drawCount += transforms.length;
      meshes.push({ mesh: object, transforms });
    });
    const point = new T.Vector3();
    const normal = new T.Vector3();
    const transform = new T.Matrix4();
    const perMesh = Math.max(1, Math.round(sampleCount / Math.max(1, drawCount)));
    for (const { mesh, transforms } of meshes) {
      if (count >= capacity) break;
      const sampler = new MeshSurfaceSampler(mesh).build();
      for (const localTransform of transforms) {
        transform.multiplyMatrices(worldMatrix, localTransform);
        for (let index = 0; index < perMesh && count < capacity; index++) {
          sampler.sample(point, normal);
          point.applyMatrix4(transform);
          normal.transformDirection(transform).normalize();
          push(point.x, point.y, point.z, normal.x, normal.y, normal.z);
        }
      }
    }
    commit();
  }

  function addGeometry(source: T.BufferGeometry, sampleCount: number, worldMatrix?: T.Matrix4) {
    if (count >= capacity) return;
    const mesh = new T.Mesh(source);
    const sampler = new MeshSurfaceSampler(mesh).build();
    const point = new T.Vector3();
    const normal = new T.Vector3();
    const transform = worldMatrix ?? new T.Matrix4();
    for (let index = 0; index < sampleCount && count < capacity; index++) {
      sampler.sample(point, normal);
      point.applyMatrix4(transform);
      normal.transformDirection(transform).normalize();
      push(point.x, point.y, point.z, normal.x, normal.y, normal.z);
    }
    commit();
  }

  return { points, addPrepared, addGeometry, count: () => count };
}
