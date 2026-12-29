import * as T from "three";
import type { FishFeedTarget, FishSchool } from "./fish";
import { buildFruitGeometry, groundSurfaceHeight, makeRng } from "./geometry";
import type { MaterialLibrary, SharedUniforms } from "./materials";

/**
 * Illustrative fruit fall and frugivory in the flooded forest.
 *
 * The existing canopy Ficus is treated as a fruit-bearing fig tree during the
 * high-water flood stage. The local research catalogue records Renaco
 * (Ficus trigona) as a pepeadero whose small reddish fruits are eaten by fish
 * when available in flooded habitat, and records several locally named fish
 * consuming pepeadero fruits. Because the displayed fish model is
 * species-undetermined, the feeding individual is not assigned a local fish
 * name. Individual fruits vary in buoyancy, fall irregularly and only a single
 * fish forages at a time so feeding never becomes synchronised.
 */

const SEASON_START = 0.14; // late rising / early high-water flood stage
const SEASON_END = 0.60; // late high water / early falling water
const GRAVITY = 3.35;

// Branch and outer-canopy sites measured within the existing central Ficus
// silhouette, overhanging the flooded bank and fish corridor.
const RELEASE_SITES: readonly [number, number, number][] = [
  [2.9, 6.6, 4.5],
  [1.8, 6.9, 4.8],
  [0.5, 6.5, 4.6],
  [-0.9, 6.7, 4.5],
  [3.3, 5.9, 4.7],
  [1.4, 5.8, 4.9],
  [-0.2, 6.0, 4.8],
  [2.3, 6.2, 4.4],
];

type FruitPhase = "inactive" | "attached" | "falling" | "water" | "resting";

type Fruit = {
  state: FruitPhase;
  pos: T.Vector3;
  velocity: T.Vector3;
  axis: T.Vector3;
  quaternion: T.Quaternion;
  baseQuaternion: T.Quaternion;
  spin: number;
  spinSpeed: number;
  baseScale: number;
  currentScale: number;
  alpha: number;
  stateTime: number;
  waterAge: number;
  attachTime: number;
  buoyant: boolean;
  sinkSpeed: number;
  driftX: number;
  driftZ: number;
  bobPhase: number;
  held: boolean;
  consume: number;
  retiring: boolean;
  life: number;
};

type Ripple = {
  active: boolean;
  age: number;
  delay: number;
  life: number;
  x: number;
  z: number;
  maxRadius: number;
  opacity: number;
};

type FeedingEvent = {
  entryId: string;
  fishIndex: number;
  fruit: Fruit;
  phase: "approach" | "nibble" | "retreat";
  t: number;
  approach: number;
  nibble: number;
  retreat: number;
  retreatFrom: number;
  target: T.Vector3;
  strength: number;
};

function smootherstep(edge0: number, edge1: number, value: number) {
  const t = Math.max(0, Math.min(1, (value - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function createFruitDispersal(options: {
  parent: T.Object3D;
  library: MaterialLibrary;
  shared: SharedUniforms;
  mobile: boolean;
  shadows: boolean;
  fish: { entryId: string; school: FishSchool }[];
}) {
  const rng = makeRng(6037);
  const group = new T.Group();
  group.name = "am-fruit-dispersal";
  options.parent.add(group);

  const maxFruits = options.mobile ? 7 : 14;
  const maxRipples = options.mobile ? 7 : 14;

  // -------------------------------------------------------------------------
  // Fruit instances: reuse the established fruit geometry and PBR material.
  // -------------------------------------------------------------------------
  const fruitMaterial = options.library.createFruitMaterial({ value: 0 });
  fruitMaterial.color.set("#ffffff");
  // A whisper of warm subsurface colour keeps the small figs legible in the
  // dark, turbid underwater view without making them appear luminous.
  fruitMaterial.emissive.set("#2c120c");
  fruitMaterial.emissiveIntensity = 0.32;
  const fruitMesh = new T.InstancedMesh(buildFruitGeometry(), fruitMaterial, maxFruits);
  fruitMesh.name = "am-canopy-fruits";
  fruitMesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  fruitMesh.frustumCulled = false;
  fruitMesh.castShadow = false;
  fruitMesh.receiveShadow = false;
  fruitMesh.layers.set(2);
  group.add(fruitMesh);

  const fruits: Fruit[] = [];
  const hiddenMatrix = new T.Matrix4().makeScale(0, 0, 0);
  const tempObject = new T.Object3D();
  const tempQuaternion = new T.Quaternion();
  const color = new T.Color();
  for (let index = 0; index < maxFruits; index++) {
    const fruit: Fruit = {
      state: "inactive",
      pos: new T.Vector3(),
      velocity: new T.Vector3(),
      axis: new T.Vector3(1, 0, 0),
      quaternion: new T.Quaternion(),
      baseQuaternion: new T.Quaternion(),
      spin: 0,
      spinSpeed: 0,
      baseScale: 0.5,
      currentScale: 0,
      alpha: 0,
      stateTime: 0,
      waterAge: 0,
      attachTime: 1,
      buoyant: true,
      sinkSpeed: 0.12,
      driftX: 0,
      driftZ: 0,
      bobPhase: 0,
      held: false,
      consume: 0,
      retiring: false,
      life: 28,
    };
    fruits.push(fruit);
    fruitMesh.setMatrixAt(index, hiddenMatrix);
    // Ripe fig variation: warm muted reds and russet tones.
    color.setHSL(0.018 + rng() * 0.045, 0.5 + rng() * 0.12, 0.34 + rng() * 0.12);
    fruitMesh.setColorAt(index, color);
  }
  if (fruitMesh.instanceColor) fruitMesh.instanceColor.needsUpdate = true;
  fruitMesh.instanceMatrix.needsUpdate = true;

  // -------------------------------------------------------------------------
  // Surface ripple rings: one instanced draw call, two soft rings per impact.
  // -------------------------------------------------------------------------
  const rippleCenters = new Float32Array(maxRipples * 3);
  const rippleRadii = new Float32Array(maxRipples);
  const rippleOpacities = new Float32Array(maxRipples);
  const rippleGeometry = new T.InstancedBufferGeometry();
  rippleGeometry.setAttribute("position", new T.Float32BufferAttribute([
    -1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1,
  ], 3));
  rippleGeometry.setAttribute("uv", new T.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  rippleGeometry.setIndex([0, 2, 1, 0, 3, 2]);
  rippleGeometry.setAttribute("aCenter", new T.InstancedBufferAttribute(rippleCenters, 3));
  const rippleRadiusAttribute = new T.InstancedBufferAttribute(rippleRadii, 1);
  const rippleOpacityAttribute = new T.InstancedBufferAttribute(rippleOpacities, 1);
  rippleGeometry.setAttribute("aRadius", rippleRadiusAttribute);
  rippleGeometry.setAttribute("aOpacity", rippleOpacityAttribute);
  rippleGeometry.instanceCount = maxRipples;

  const rippleMaterial = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: T.DoubleSide,
    blending: T.NormalBlending,
    vertexShader: `
      attribute vec3 aCenter;
      attribute float aRadius;
      attribute float aOpacity;
      varying vec2 vUv;
      varying float vOpacity;
      void main() {
        vUv = uv;
        vOpacity = aOpacity;
        vec3 p = vec3(aCenter.x + position.x * aRadius, aCenter.y, aCenter.z + position.z * aRadius);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying float vOpacity;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float outer = smoothstep(0.62, 0.84, d) * (1.0 - smoothstep(0.9, 1.0, d));
        float inner = smoothstep(0.28, 0.4, d) * (1.0 - smoothstep(0.46, 0.6, d)) * 0.34;
        float alpha = (outer + inner) * vOpacity;
        if (alpha < 0.002) discard;
        gl_FragColor = vec4(0.82, 0.88, 0.84, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const rippleMesh = new T.Mesh(rippleGeometry, rippleMaterial);
  rippleMesh.name = "am-fruit-ripples";
  rippleMesh.frustumCulled = false;
  rippleMesh.renderOrder = 6;
  rippleMesh.layers.set(2);
  group.add(rippleMesh);
  const ripples: Ripple[] = Array.from({ length: maxRipples }, () => ({
    active: false, age: 0, delay: 0, life: 1, x: 0, z: 0, maxRadius: 1, opacity: 0,
  }));

  function spawnRipple(x: number, z: number, maxRadius: number, opacity: number, delay = 0) {
    let slot = ripples.find(ripple => !ripple.active);
    if (!slot) {
      // Reuse the most advanced ripple if the pool is saturated.
      slot = ripples.reduce((oldest, ripple) => ripple.age / ripple.life > oldest.age / oldest.life ? ripple : oldest);
    }
    slot.active = true;
    slot.age = -delay;
    slot.delay = delay;
    slot.life = 2.3 + rng() * 0.9;
    slot.x = x;
    slot.z = z;
    slot.maxRadius = maxRadius;
    slot.opacity = opacity;
  }

  let simTime = 0;
  let seasonActive = false;
  let releaseTimer = 0.8;
  let feedTimer = 3.2;
  let feeding: FeedingEvent | null = null;
  let consumedTotal = 0;
  let ripplesSpawnedTotal = 0;
  const lastFishIndex = new Map<string, number>();

  const feedOutput: FishFeedTarget = { index: 0, position: new T.Vector3(), strength: 0 };
  const feedResult = [feedOutput];
  const emptyFeeds: FishFeedTarget[] = [];

  function spawnFruit() {
    const fruit = fruits.find(item => item.state === "inactive" && !item.retiring);
    if (!fruit) return false;
    const site = RELEASE_SITES[Math.floor(rng() * RELEASE_SITES.length)];
    fruit.state = "attached";
    fruit.pos.set(
      site[0] + (rng() - 0.5) * 0.55,
      site[1] + (rng() - 0.5) * 0.35,
      site[2] + (rng() - 0.5) * 0.45,
    );
    fruit.velocity.set(0, 0, 0);
    fruit.axis.set(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize();
    fruit.baseQuaternion.setFromEuler(new T.Euler(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI));
    fruit.quaternion.copy(fruit.baseQuaternion);
    fruit.spin = 0;
    fruit.spinSpeed = 1.3 + rng() * 1.9;
    fruit.baseScale = 0.58 + rng() * 0.18;
    fruit.currentScale = 0;
    fruit.alpha = 1;
    fruit.stateTime = 0;
    fruit.waterAge = 0;
    fruit.attachTime = 0.65 + rng() * 1.8;
    fruit.buoyant = rng() < 0.68;
    fruit.sinkSpeed = 0.09 + rng() * 0.08;
    // A gentle current carries floating fruit out from the flooded bank toward
    // the fish corridor, with irregular individual drift headings.
    const heading = 0.22 + (rng() - 0.5) * 0.55;
    const speed = fruit.buoyant ? 0.18 + rng() * 0.12 : 0.025 + rng() * 0.035;
    fruit.driftX = Math.sin(heading) * speed;
    fruit.driftZ = Math.cos(heading) * speed;
    fruit.bobPhase = rng() * Math.PI * 2;
    fruit.held = false;
    fruit.consume = 0;
    fruit.retiring = false;
    fruit.life = 25 + rng() * 9;
    return true;
  }

  function chooseFruit(level: number) {
    const candidates = fruits.filter(fruit =>
      fruit.state === "water" &&
      !fruit.retiring &&
      !fruit.held &&
      fruit.waterAge > 2.1 &&
      fruit.pos.y > level - 0.42,
    );
    if (!candidates.length) return null;
    const floaters = candidates.filter(fruit => fruit.buoyant);
    const pool = floaters.length && rng() < 0.82 ? floaters : candidates;
    return pool[Math.floor(rng() * pool.length)];
  }

  function startFeeding(level: number) {
    if (!options.fish.length || feeding) return false;
    const fruit = chooseFruit(level);
    if (!fruit) return false;
    const candidate = options.fish[Math.floor(rng() * options.fish.length)];
    const count = candidate.school.instances.length;
    if (count < 1) return false;
    let fishIndex = Math.floor(rng() * count);
    if (count > 1 && fishIndex === lastFishIndex.get(candidate.entryId)) {
      fishIndex = (fishIndex + 1 + Math.floor(rng() * Math.max(1, count - 1))) % count;
    }
    lastFishIndex.set(candidate.entryId, fishIndex);
    fruit.held = true;
    fruit.consume = 0;
    feeding = {
      entryId: candidate.entryId,
      fishIndex,
      fruit,
      phase: "approach",
      t: 0,
      approach: 4.4 + rng() * 1.8,
      nibble: 1.4 + rng() * 1.1,
      retreat: 3.9 + rng() * 1.6,
      retreatFrom: 0,
      target: fruit.pos.clone(),
      strength: 0,
    };
    return true;
  }

  function updateFruit(fruit: Fruit, dt: number, level: number) {
    if (fruit.state === "inactive") return;
    if (fruit.retiring) {
      fruit.alpha = Math.max(0, fruit.alpha - dt / 0.9);
      if (fruit.alpha <= 0) {
        fruit.state = "inactive";
        fruit.currentScale = 0;
        return;
      }
    }
    const radius = 0.13 * fruit.baseScale;
    if (fruit.state === "attached") {
      fruit.stateTime += dt;
      fruit.currentScale = fruit.baseScale * Math.min(1, fruit.stateTime / 0.35) * (1 - fruit.consume) * fruit.alpha;
      // Tiny pre-release sway before detaching.
      fruit.quaternion.copy(fruit.baseQuaternion);
      tempQuaternion.setFromAxisAngle(fruit.axis, Math.sin(fruit.stateTime * 2.2 + fruit.bobPhase) * 0.12);
      fruit.quaternion.multiply(tempQuaternion);
      if (fruit.stateTime >= fruit.attachTime) {
        fruit.state = "falling";
        fruit.stateTime = 0;
        fruit.velocity.set((rng() - 0.5) * 0.05, -0.08, (rng() - 0.5) * 0.05);
        fruit.spin = 0;
      }
      return;
    }
    if (fruit.state === "falling") {
      fruit.stateTime += dt;
      fruit.velocity.y -= GRAVITY * dt;
      fruit.velocity.x += Math.sin(simTime * 1.7 + fruit.bobPhase) * 0.015 * dt;
      fruit.velocity.z += Math.cos(simTime * 1.3 + fruit.bobPhase) * 0.015 * dt;
      fruit.pos.addScaledVector(fruit.velocity, dt);
      fruit.spin += fruit.spinSpeed * dt;
      fruit.quaternion.copy(fruit.baseQuaternion);
      tempQuaternion.setFromAxisAngle(fruit.axis, fruit.spin);
      fruit.quaternion.premultiply(tempQuaternion);
      fruit.currentScale = fruit.baseScale * (1 - fruit.consume) * fruit.alpha;
      if (fruit.pos.y <= level) {
        fruit.state = "water";
        fruit.stateTime = 0;
        fruit.waterAge = 0;
        fruit.pos.y = level - radius * 0.16;
        fruit.velocity.set(0, 0, 0);
        fruit.spinSpeed *= 0.28;
        spawnRipple(fruit.pos.x, fruit.pos.z, 0.62 + rng() * 0.32, 0.3 + rng() * 0.08);
        spawnRipple(fruit.pos.x, fruit.pos.z, 0.34 + rng() * 0.16, 0.17, 0.15 + rng() * 0.08);
        ripplesSpawnedTotal += 2;
      }
      return;
    }
    if (fruit.state === "water") {
      fruit.waterAge += dt;
      const bob = Math.sin(simTime * 0.86 + fruit.bobPhase) * 0.013;
      if (!fruit.held) {
        if (fruit.buoyant) {
          fruit.pos.x = T.MathUtils.clamp(fruit.pos.x + fruit.driftX * dt, -2.8, 4.8);
          fruit.pos.z = T.MathUtils.clamp(fruit.pos.z + fruit.driftZ * dt, 3.5, 8.6);
          const surfaceY = level - radius * 0.16 + bob;
          fruit.pos.y += (surfaceY - fruit.pos.y) * (1 - Math.exp(-3.5 * dt));
          // Gentle rocking on the surface.
          fruit.quaternion.copy(fruit.baseQuaternion);
          tempQuaternion.setFromAxisAngle(fruit.axis, Math.sin(simTime * 0.6 + fruit.bobPhase) * 0.24);
          fruit.quaternion.multiply(tempQuaternion);
        } else {
          fruit.pos.x = T.MathUtils.clamp(fruit.pos.x + fruit.driftX * dt, -2.8, 4.8);
          fruit.pos.z = T.MathUtils.clamp(fruit.pos.z + fruit.driftZ * dt, 3.5, 8.6);
          fruit.pos.y -= fruit.sinkSpeed * dt;
          fruit.spin += fruit.spinSpeed * 0.34 * dt;
          fruit.quaternion.copy(fruit.baseQuaternion);
          tempQuaternion.setFromAxisAngle(fruit.axis, fruit.spin);
          fruit.quaternion.premultiply(tempQuaternion);
          const bed = groundSurfaceHeight(fruit.pos.x, fruit.pos.z);
          if (fruit.pos.y <= bed + radius * 0.72) {
            fruit.pos.y = bed + radius * 0.66;
            fruit.state = "resting";
            fruit.stateTime = 0;
          }
        }
      } else {
        // Held gently during feeding; still bobs a little on the water.
        if (fruit.buoyant) fruit.pos.y += ((level - radius * 0.16 + bob) - fruit.pos.y) * (1 - Math.exp(-3.5 * dt));
      }
      fruit.currentScale = fruit.baseScale * (1 - fruit.consume) * fruit.alpha;
      if (!fruit.held && fruit.waterAge > fruit.life) fruit.retiring = true;
      return;
    }
    if (fruit.state === "resting") {
      fruit.stateTime += dt;
      fruit.currentScale = fruit.baseScale * (1 - fruit.consume) * fruit.alpha;
      if (!fruit.held && fruit.stateTime > 17) fruit.retiring = true;
    }
  }

  function updateFeeding(dt: number, level: number) {
    if (!feeding) return;
    const event = feeding;
    event.t += dt;
    if (event.phase === "approach") {
      event.strength = smootherstep(0, event.approach, event.t);
      event.target.copy(event.fruit.pos);
      if (event.t >= event.approach) {
        event.phase = "nibble";
        event.t = 0;
        event.strength = 1;
      }
    } else if (event.phase === "nibble") {
      const progress = Math.min(1, event.t / event.nibble);
      event.target.copy(event.fruit.pos);
      event.target.x += Math.sin(event.t * 5.3) * 0.013;
      event.target.y += Math.sin(event.t * 4.2) * 0.008;
      event.strength = 1 - 0.025 * Math.pow(Math.sin(progress * Math.PI * 3), 2);
      event.fruit.consume = smootherstep(0.18, 0.86, progress);
      if (event.t >= event.nibble) {
        event.target.copy(event.fruit.pos);
        event.fruit.state = "inactive";
        event.fruit.currentScale = 0;
        event.fruit.alpha = 0;
        event.fruit.consume = 0;
        event.fruit.held = false;
        event.fruit.retiring = false;
        consumedTotal++;
        if (event.target.y > level - 0.5) {
          spawnRipple(event.target.x, event.target.z, 0.3 + rng() * 0.16, 0.16, 0.04);
          ripplesSpawnedTotal++;
        }
        event.phase = "retreat";
        event.t = 0;
        event.retreatFrom = 1;
        event.strength = 1;
      }
    } else {
      const progress = Math.min(1, event.t / event.retreat);
      event.strength = event.retreatFrom * (1 - smootherstep(0, 1, progress));
      if (event.t >= event.retreat) {
        event.fruit.held = false;
        feeding = null;
        feedTimer = 5.5 + rng() * 5.5;
      }
    }
  }

  function updateRipples(dt: number, level: number) {
    for (let index = 0; index < maxRipples; index++) {
      const ripple = ripples[index];
      if (ripple.active) {
        ripple.age += dt;
        if (ripple.age > ripple.life) ripple.active = false;
      }
      if (ripple.active) {
        const t = Math.max(0, ripple.age / ripple.life);
        rippleCenters[index * 3] = ripple.x;
        rippleCenters[index * 3 + 1] = level + 0.024;
        rippleCenters[index * 3 + 2] = ripple.z;
        rippleRadii[index] = ripple.maxRadius * (0.25 + 0.75 * Math.sqrt(t));
        rippleOpacities[index] = ripple.opacity * Math.pow(1 - t, 1.65) * smootherstep(0, 0.08, t);
      } else {
        rippleOpacities[index] = 0;
        rippleRadii[index] = 0;
      }
    }
    (rippleGeometry.getAttribute("aCenter") as T.InstancedBufferAttribute).needsUpdate = true;
    rippleRadiusAttribute.needsUpdate = true;
    rippleOpacityAttribute.needsUpdate = true;
  }

  function update(optionsUpdate: {
    dt: number;
    progress: number;
    level: number;
    visible: boolean;
    enabled: boolean;
  }) {
    const { dt, progress, level, visible, enabled } = optionsUpdate;
    group.visible = visible && enabled;
    if (!enabled) return;
    const step = Math.min(0.1, Math.max(0, dt));
    simTime += step;
    const inSeason = progress >= SEASON_START && progress <= SEASON_END;

    if (!inSeason) {
      if (seasonActive) {
        seasonActive = false;
        for (const fruit of fruits) {
          if (fruit.state !== "inactive" && !(feeding && feeding.fruit === fruit)) fruit.retiring = true;
        }
        if (feeding && feeding.phase !== "retreat") {
          feeding.target.copy(feeding.fruit.pos);
          feeding.retreatFrom = feeding.strength;
          feeding.phase = "retreat";
          feeding.t = 0;
          feeding.retreat = Math.min(feeding.retreat, 2.2);
          feeding.fruit.held = false;
          feeding.fruit.retiring = true;
        }
      }
    } else {
      if (!seasonActive) {
        seasonActive = true;
        releaseTimer = 0.55 + rng() * 0.7;
        feedTimer = 3.2 + rng() * 1.4;
      }
      releaseTimer -= step;
      if (releaseTimer <= 0) {
        releaseTimer = spawnFruit() ? 2.0 + rng() * 2.8 : 0.8;
      }
      if (!feeding) {
        feedTimer -= step;
        if (feedTimer <= 0 && !startFeeding(level)) {
          feedTimer = 1.6 + rng() * 1.8;
        }
      }
    }

    for (const fruit of fruits) updateFruit(fruit, step, level);
    updateFeeding(step, level);
    updateRipples(step, level);

    let anyFruit = false;
    for (let index = 0; index < maxFruits; index++) {
      const fruit = fruits[index];
      if (fruit.state === "inactive" || fruit.currentScale <= 0.0001) {
        fruitMesh.setMatrixAt(index, hiddenMatrix);
        continue;
      }
      anyFruit = true;
      tempObject.position.copy(fruit.pos);
      tempObject.quaternion.copy(fruit.quaternion);
      tempObject.scale.setScalar(fruit.currentScale);
      tempObject.updateMatrix();
      fruitMesh.setMatrixAt(index, tempObject.matrix);
    }
    fruitMesh.visible = anyFruit;
    fruitMesh.instanceMatrix.needsUpdate = true;

    if (feeding && feeding.strength > 0.0005) {
      feedOutput.index = feeding.fishIndex;
      feedOutput.position.copy(feeding.target);
      feedOutput.strength = feeding.strength;
    } else {
      feedOutput.strength = 0;
    }
  }

  function feedsFor(entryId: string) {
    if (!feeding || feeding.entryId !== entryId || feeding.strength <= 0.0005) return emptyFeeds;
    return feedResult;
  }

  function stats() {
    let attached = 0, falling = 0, floating = 0, sinking = 0, resting = 0, activeRipples = 0;
    for (const fruit of fruits) {
      if (fruit.state === "attached") attached++;
      else if (fruit.state === "falling") falling++;
      else if (fruit.state === "water") {
        if (fruit.buoyant) floating++;
        else sinking++;
      } else if (fruit.state === "resting") resting++;
    }
    for (const ripple of ripples) if (ripple.active) activeRipples++;
    return {
      seasonActive,
      attached,
      falling,
      floating,
      sinking,
      resting,
      activeFruits: attached + falling + floating + sinking + resting,
      ripples: activeRipples,
      ripplesSpawned: ripplesSpawnedTotal,
      consumed: consumedTotal,
      items: fruits
        .map((fruit, index) => ({ index, state: fruit.state, position: fruit.pos.toArray().map(value => Number(value.toFixed(2))), buoyant: fruit.buoyant, scale: Number(fruit.currentScale.toFixed(2)), held: fruit.held }))
        .filter(item => item.state !== "inactive"),
      feeding: feeding ? {
        entryId: feeding.entryId,
        fishIndex: feeding.fishIndex,
        phase: feeding.phase,
        strength: Number(feeding.strength.toFixed(2)),
        target: feeding.target.toArray().map(value => Number(value.toFixed(2))),
      } : null,
    };
  }

  return { group, update, feedsFor, stats };
}
