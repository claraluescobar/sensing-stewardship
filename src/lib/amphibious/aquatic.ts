import * as T from "three";
import type { SharedUniforms } from "./materials";
import { groundSurfaceHeight, makeRng } from "./geometry";

export type AquaticSource = { id: string; x: number; y: number; z: number };

type TrailSlot = { life: number; size: number };
type BubbleSlot = { life: number; speed: number; seed: number };

const spawnCenters: [number, number, number][] = [
  // x, z, radius around flooded roots and submerged vegetation.
  [0.2, 2.6, 1.8],
  [-3.7, 3.0, 1.6],
  [5.4, 2.5, 1.6],
  [2.8, 4.8, 1.3],
  [-1.2, 4.6, 1.2],
  [0.0, 0.0, 1.4],
  [8.5, -10.5, 1.8],
  [-9.4, 4.0, 1.5],
  [11.7, 5.8, 1.5],
];

export function createAquaticParticles(shared: SharedUniforms, pixelRatio: number) {
  const group = new T.Group();
  group.name = "am-aquatic-particles";
  const rng = makeRng(8209);

  // ---------------------------------------------------------------------------
  // Sparse movement trails: particles are left at intervals along the actual
  // displacement of each fish/ray, then drift and fade in world space.
  // ---------------------------------------------------------------------------
  const maxTrails = 220;
  const trailPositions = new Float32Array(maxTrails * 3);
  const trailVelocities = new Float32Array(maxTrails * 3);
  const trailBirths = new Float32Array(maxTrails).fill(-1000);
  const trailSeeds = new Float32Array(maxTrails);
  const trailSlots: TrailSlot[] = Array.from({ length: maxTrails }, () => ({ life: 4, size: 1 }));
  const trailGeometry = new T.BufferGeometry();
  const trailPositionAttribute = new T.BufferAttribute(trailPositions, 3);
  const trailVelocityAttribute = new T.BufferAttribute(trailVelocities, 3);
  const trailBirthAttribute = new T.BufferAttribute(trailBirths, 1);
  const trailSeedAttribute = new T.BufferAttribute(trailSeeds, 1);
  trailGeometry.setAttribute("position", trailPositionAttribute);
  trailGeometry.setAttribute("aVelocity", trailVelocityAttribute);
  trailGeometry.setAttribute("aBirth", trailBirthAttribute);
  trailGeometry.setAttribute("aSeed", trailSeedAttribute);
  trailGeometry.setDrawRange(0, maxTrails);
  const trailMaterial = new T.ShaderMaterial({
    uniforms: {
      time: shared.uTime,
      uWaterLevel: shared.uWaterLevel,
      uPixelRatio: { value: pixelRatio },
    },
    vertexShader: `
      uniform float time;
      uniform float uWaterLevel;
      uniform float uPixelRatio;
      attribute vec3 aVelocity;
      attribute float aBirth;
      attribute float aSeed;
      varying float vAlpha;
      varying vec3 vTint;
      void main() {
        float age = time - aBirth;
        float life = 3.4 + aSeed * 2.6;
        if (age < 0.0 || age > life) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          vAlpha = 0.0;
          return;
        }
        float t = age / life;
        vec3 p = position;
        p += aVelocity * age * (0.55 + t * 0.45);
        p.x += sin(time * 0.32 + aSeed * 13.0 + position.y * 2.0) * 0.035 * t;
        p.y += sin(time * 0.24 + aSeed * 5.0) * 0.022 * t;
        p.z += cos(time * 0.29 + aSeed * 7.0 + position.x * 1.7) * 0.035 * t;
        vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
        float depth = max(1.4, -mv.z);
        float nearFade = smoothstep(0.45, 1.8, depth);
        float farFade = 1.0 - smoothstep(22.0, 34.0, depth);
        float surfaceFade = 1.0 - smoothstep(uWaterLevel - 0.22, uWaterLevel - 0.03, p.y);
        float lifeFade = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.4, 1.0, t));
        vAlpha = (0.22 + aSeed * 0.22) * nearFade * farFade * surfaceFade * lifeFade;
        vTint = mix(vec3(0.60, 0.71, 0.67), vec3(0.9, 0.95, 0.91), aSeed * 0.65);
        gl_PointSize = clamp(uPixelRatio * (1.0 + aSeed * 1.35) * 19.0 / depth, 0.9, 2.8);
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
  trailMaterial.depthTest = true;
  const trailPoints = new T.Points(trailGeometry, trailMaterial);
  trailPoints.layers.set(2);
  trailPoints.frustumCulled = false;
  trailPoints.renderOrder = 5;
  group.add(trailPoints);

  // ---------------------------------------------------------------------------
  // Occasional tiny translucent bubbles rising from submerged vegetation.
  // ---------------------------------------------------------------------------
  const maxBubbles = 16;
  const bubblePositions = new Float32Array(maxBubbles * 3);
  const bubbleBirths = new Float32Array(maxBubbles).fill(-1000);
  const bubbleSpeeds = new Float32Array(maxBubbles);
  const bubbleSeeds = new Float32Array(maxBubbles);
  const bubbleSlots: BubbleSlot[] = Array.from({ length: maxBubbles }, () => ({ life: 8, speed: 0.1, seed: 0 }));
  const bubbleGeometry = new T.BufferGeometry();
  const bubblePositionAttribute = new T.BufferAttribute(bubblePositions, 3);
  const bubbleBirthAttribute = new T.BufferAttribute(bubbleBirths, 1);
  const bubbleSpeedAttribute = new T.BufferAttribute(bubbleSpeeds, 1);
  const bubbleSeedAttribute = new T.BufferAttribute(bubbleSeeds, 1);
  bubbleGeometry.setAttribute("position", bubblePositionAttribute);
  bubbleGeometry.setAttribute("aBirth", bubbleBirthAttribute);
  bubbleGeometry.setAttribute("aSpeed", bubbleSpeedAttribute);
  bubbleGeometry.setAttribute("aSeed", bubbleSeedAttribute);
  const bubbleMaterial = new T.ShaderMaterial({
    uniforms: {
      time: shared.uTime,
      uWaterLevel: shared.uWaterLevel,
      uPixelRatio: { value: pixelRatio },
    },
    vertexShader: `
      uniform float time;
      uniform float uWaterLevel;
      uniform float uPixelRatio;
      attribute float aBirth;
      attribute float aSpeed;
      attribute float aSeed;
      varying float vAlpha;
      void main() {
        float age = time - aBirth;
        if (age < 0.0) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          vAlpha = 0.0;
          return;
        }
        vec3 p = position;
        p.y += age * aSpeed;
        p.x += sin(age * (2.2 + aSeed * 1.5) + aSeed * 9.0) * 0.055 * min(1.0, age * 0.5);
        p.z += cos(age * (1.8 + aSeed) + aSeed * 5.0) * 0.045 * min(1.0, age * 0.5);
        float depthLeft = uWaterLevel - p.y;
        if (depthLeft < 0.0) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          vAlpha = 0.0;
          return;
        }
        vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
        float depth = max(1.2, -mv.z);
        float nearFade = smoothstep(0.35, 1.4, depth);
        float farFade = 1.0 - smoothstep(18.0, 28.0, depth);
        float lifeFade = smoothstep(0.0, 0.35, age) * smoothstep(0.0, 0.18, depthLeft);
        vAlpha = (0.35 + aSeed * 0.2) * nearFade * farFade * lifeFade;
        gl_PointSize = clamp(uPixelRatio * (2.6 + aSeed * 2.6) * 20.0 / depth, 1.4, 4.2);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float radius = length(c);
        float ring = smoothstep(0.48, 0.38, radius) * smoothstep(0.18, 0.33, radius);
        float glint = smoothstep(0.16, 0.02, length(c - vec2(-0.14, -0.16)));
        vec3 color = mix(vec3(0.64, 0.74, 0.72), vec3(0.92, 0.96, 0.94), glint);
        gl_FragColor = vec4(color, (ring * 0.65 + glint * 0.75) * vAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: T.NormalBlending,
  });
  const bubblePoints = new T.Points(bubbleGeometry, bubbleMaterial);
  bubblePoints.layers.set(2);
  bubblePoints.frustumCulled = false;
  bubblePoints.renderOrder = 5;
  group.add(bubblePoints);

  let trailCursor = 0;
  let bubbleCursor = 0;
  let bubbleTimer = 1.2;
  const lastEmit = new Map<string, T.Vector3>();
  const scratch = new T.Vector3();

  function emitTrail(source: AquaticSource, position: T.Vector3) {
    const index = trailCursor;
    trailCursor = (trailCursor + 1) % maxTrails;
    const i = index * 3;
    trailPositions[i] = position.x + (rng() - 0.5) * 0.12;
    trailPositions[i + 1] = position.y + (rng() - 0.5) * 0.1;
    trailPositions[i + 2] = position.z + (rng() - 0.5) * 0.12;
    const speed = 0.025 + rng() * 0.07;
    const angle = rng() * Math.PI * 2;
    trailVelocities[i] = Math.cos(angle) * speed;
    trailVelocities[i + 1] = 0.008 + rng() * 0.025;
    trailVelocities[i + 2] = Math.sin(angle) * speed;
    trailBirths[index] = shared.uTime.value;
    trailSeeds[index] = rng();
    trailSlots[index].life = 3.4 + rng() * 2.4;
    trailSlots[index].size = 1;
    trailPositionAttribute.needsUpdate = true;
    trailVelocityAttribute.needsUpdate = true;
    trailBirthAttribute.needsUpdate = true;
    trailSeedAttribute.needsUpdate = true;
  }

  function spawnBubble(level: number) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const center = spawnCenters[Math.floor(rng() * spawnCenters.length)];
      const angle = rng() * Math.PI * 2;
      const radius = Math.sqrt(rng()) * center[2];
      const x = center[0] + Math.cos(angle) * radius;
      const z = center[1] + Math.sin(angle) * radius * 0.85;
      const ground = groundSurfaceHeight(x, z);
      if (level - ground < 0.4) continue;
      const index = bubbleCursor;
      bubbleCursor = (bubbleCursor + 1) % maxBubbles;
      const i = index * 3;
      bubblePositions[i] = x;
      bubblePositions[i + 1] = ground + 0.1 + rng() * Math.max(0.05, level - ground - 0.45);
      bubblePositions[i + 2] = z;
      bubbleBirths[index] = shared.uTime.value;
      bubbleSpeeds[index] = 0.075 + rng() * 0.095;
      bubbleSeeds[index] = rng();
      bubbleSlots[index].life = 8;
      bubbleSlots[index].speed = bubbleSpeeds[index];
      bubbleSlots[index].seed = bubbleSeeds[index];
      bubblePositionAttribute.needsUpdate = true;
      bubbleBirthAttribute.needsUpdate = true;
      bubbleSpeedAttribute.needsUpdate = true;
      bubbleSeedAttribute.needsUpdate = true;
      return;
    }
  }

  return {
    group,
    stats(level: number) {
      const time = shared.uTime.value;
      let trails = 0, bubbles = 0;
      for (let index = 0; index < maxTrails; index++) {
        const age = time - trailBirths[index];
        const life = trailSlots[index].life;
        if (age >= 0 && age <= life) trails++;
      }
      for (let index = 0; index < maxBubbles; index++) {
        const age = time - bubbleBirths[index];
        if (age < 0) continue;
        const y = bubblePositions[index * 3 + 1] + bubbleSlots[index].speed * age;
        if (y < level) bubbles++;
      }
      return { trails, bubbles };
    },
    update(dt: number, level: number, sources: AquaticSource[], visible: boolean, reducedMotion: boolean) {
      group.visible = visible;
      if (!visible) {
        lastEmit.clear();
        return;
      }
      const time = shared.uTime.value;
      for (const source of sources) {
        if (source.y > level - 0.06) continue;
        scratch.set(source.x, source.y, source.z);
        const previous = lastEmit.get(source.id);
        if (!previous) {
          lastEmit.set(source.id, scratch.clone());
          continue;
        }
        if (reducedMotion) {
          previous.copy(scratch);
          continue;
        }
        if (previous.distanceToSquared(scratch) < 0.17 * 0.17) continue;
        emitTrail(source, previous);
        previous.copy(scratch);
      }
      for (const id of [...lastEmit.keys()]) {
        if (!sources.some(source => source.id === id)) lastEmit.delete(id);
      }
      bubbleTimer -= dt;
      if (bubbleTimer <= 0) {
        spawnBubble(level);
        bubbleTimer = 1.5 + rng() * 1.8;
      }
      // Keep bubble ring slots accurate if the water level changes rapidly.
      for (let index = 0; index < maxBubbles; index++) {
        const age = time - bubbleBirths[index];
        if (age > 14 || bubblePositions[index * 3 + 1] + bubbleSlots[index].speed * age > level + 0.1) continue;
      }
    },
  };
}
