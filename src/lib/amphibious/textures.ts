import * as T from "three";

type Ctx = CanvasRenderingContext2D;

function canvas(width: number, height: number) {
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  return { element, ctx: element.getContext("2d") as Ctx };
}

const clamp = (value: number, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function hash(x: number, y: number, seed: number) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function periodicNoise(x: number, y: number, period: number, seed: number) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const wrap = (value: number) => ((value % period) + period) % period;
  const a = hash(wrap(xi), wrap(yi), seed);
  const b = hash(wrap(xi + 1), wrap(yi), seed);
  const c = hash(wrap(xi), wrap(yi + 1), seed);
  const d = hash(wrap(xi + 1), wrap(yi + 1), seed);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

function fbm(x: number, y: number, period: number, octaves: number, seed: number) {
  let value = 0, amplitude = 0.5, total = 0, p = period;
  for (let i = 0; i < octaves; i++) {
    value += periodicNoise(x * p, y * p, p, seed + i * 17) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    p *= 2;
  }
  return value / total;
}

function texture(element: HTMLCanvasElement, options: { srgb?: boolean; repeat?: boolean } = {}) {
  const map = new T.CanvasTexture(element);
  if (options.repeat !== false) map.wrapS = map.wrapT = T.RepeatWrapping;
  if (options.srgb) map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

function makeBarkTextures() {
  const width = 256, height = 512;
  const albedo = canvas(width, height), bump = canvas(width, height), rough = canvas(width, height);
  const a = albedo.ctx.createImageData(width, height);
  const b = bump.ctx.createImageData(width, height);
  const r = rough.ctx.createImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / width, v = y / height;
      const streak = fbm(u, v, 8, 4, 11);
      const ridge = 1 - Math.abs(streak * 2 - 1);
      const fine = fbm(u * 3, v * 1.5, 24, 3, 29);
      const crack = smooth(0.38, 0.58, Math.abs(fbm(u * 2, v, 12, 3, 43) - 0.5) * 2);
      const heightValue = clamp(0.12 + Math.pow(ridge, 1.7) * 0.62 + fine * 0.24 - crack * 0.18);
      const moss = smooth(0.56, 0.78, fbm(u, v, 5, 3, 7));
      const lichen = smooth(0.8, 0.94, fbm(u * 2, v * 2, 16, 2, 61));
      let red = 38 + heightValue * 58 + moss * 8 + lichen * 22;
      let green = 37 + heightValue * 56 + moss * 7 + lichen * 22;
      let blue = 34 + heightValue * 52 + moss * 5 + lichen * 20;
      const wet = smooth(0.45, 0.95, v);
      red *= 1 - wet * 0.2;
      green *= 1 - wet * 0.18;
      blue *= 1 - wet * 0.14;
      const i = (y * width + x) * 4;
      a.data[i] = clamp(red, 0, 255);
      a.data[i + 1] = clamp(green, 0, 255);
      a.data[i + 2] = clamp(blue, 0, 255);
      a.data[i + 3] = 255;
      const heightByte = heightValue * 255;
      b.data[i] = b.data[i + 1] = b.data[i + 2] = heightByte;
      b.data[i + 3] = 255;
      const roughByte = clamp(0.72 + (1 - heightValue) * 0.24 + fine * 0.08) * 255;
      r.data[i] = r.data[i + 1] = r.data[i + 2] = roughByte;
      r.data[i + 3] = 255;
    }
  }
  albedo.ctx.putImageData(a, 0, 0);
  bump.ctx.putImageData(b, 0, 0);
  rough.ctx.putImageData(r, 0, 0);
  return {
    map: texture(albedo.element, { srgb: true }),
    bumpMap: texture(bump.element),
    roughnessMap: texture(rough.element),
  };
}

function makeLeafTexture() {
  const size = 128;
  const { element, ctx } = canvas(size, size);
  const data = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const mottle = fbm(u, v, 6, 4, 17);
      const centre = Math.exp(-Math.pow((u - 0.5) / 0.04, 2));
      const sideVein = Math.pow(Math.max(0, Math.sin((v * 5.5 + Math.abs(u - 0.5) * 4.2) * Math.PI)), 18);
      const edge = smooth(0.0, 0.16, Math.min(u, 1 - u)) * smooth(0.0, 0.08, Math.min(v, 1 - v));
      let value = 0.72 + mottle * 0.24;
      value = lerp(value, 0.96, centre * 0.55);
      value = lerp(value, 0.94, sideVein * 0.3);
      value *= 0.78 + edge * 0.22;
      value = clamp(value, 0, 1);
      const i = (y * size + x) * 4;
      data.data[i] = value * 248;
      data.data[i + 1] = value * 252;
      data.data[i + 2] = value * 238;
      data.data[i + 3] = 255;
    }
  }
  ctx.putImageData(data, 0, 0);
  return texture(element, { srgb: true, repeat: false });
}

function makeScaleTextures() {
  const size = 256;
  const albedo = canvas(size, size), bump = canvas(size, size), rough = canvas(size, size);
  const a = albedo.ctx.createImageData(size, size);
  const b = bump.ctx.createImageData(size, size);
  const r = rough.ctx.createImageData(size, size);
  const columns = 8, rows = 10;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const sx = u * columns;
      const rowOffset = (Math.floor(sx) % 2) * 0.5;
      const sy = v * rows + rowOffset;
      const fx = sx - Math.floor(sx) - 0.5;
      const fy = sy - Math.floor(sy) - 0.5;
      const distance = Math.hypot(fx, (fy + 0.14) * 1.05);
      const body = smooth(0.56, 0.4, distance);
      const rim = smooth(0.56, 0.49, distance) * (1 - smooth(0.49, 0.4, distance));
      const grain = fbm(u, v, 12, 3, 71);
      const value = clamp(0.7 + body * 0.17 - rim * 0.1 + grain * 0.08);
      const i = (y * size + x) * 4;
      a.data[i] = value * 226;
      a.data[i + 1] = value * 236;
      a.data[i + 2] = value * 234;
      a.data[i + 3] = 255;
      const bumpValue = clamp(body * 0.7 + (1 - rim) * 0.3) * 255;
      b.data[i] = b.data[i + 1] = b.data[i + 2] = bumpValue;
      b.data[i + 3] = 255;
      const roughValue = clamp(0.34 + rim * 0.52 + grain * 0.12) * 255;
      r.data[i] = r.data[i + 1] = r.data[i + 2] = roughValue;
      r.data[i + 3] = 255;
    }
  }
  albedo.ctx.putImageData(a, 0, 0);
  bump.ctx.putImageData(b, 0, 0);
  rough.ctx.putImageData(r, 0, 0);
  return {
    map: texture(albedo.element, { srgb: true }),
    bumpMap: texture(bump.element),
    roughnessMap: texture(rough.element),
  };
}

function makeFruitTextures() {
  const size = 128;
  const albedo = canvas(size, size), bump = canvas(size, size);
  const a = albedo.ctx.createImageData(size, size);
  const b = bump.ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const mottle = fbm(u, v, 7, 4, 31);
      const speckle = smooth(0.76, 0.9, fbm(u * 2, v * 2, 18, 2, 53));
      const value = 0.62 + mottle * 0.32 - speckle * 0.22;
      const i = (y * size + x) * 4;
      a.data[i] = clamp(120 + value * 95 - speckle * 35);
      a.data[i + 1] = clamp(112 + value * 86 - speckle * 30);
      a.data[i + 2] = clamp(82 + value * 62 - speckle * 20);
      a.data[i + 3] = 255;
      const bumpValue = clamp(mottle * 0.7 + speckle * 0.2) * 255;
      b.data[i] = b.data[i + 1] = b.data[i + 2] = bumpValue;
      b.data[i + 3] = 255;
    }
  }
  albedo.ctx.putImageData(a, 0, 0);
  bump.ctx.putImageData(b, 0, 0);
  return { map: texture(albedo.element, { srgb: true }), bumpMap: texture(bump.element) };
}

function makeMudTextures() {
  const size = 256;
  const albedo = canvas(size, size), bump = canvas(size, size), rough = canvas(size, size);
  const a = albedo.ctx.createImageData(size, size);
  const b = bump.ctx.createImageData(size, size);
  const r = rough.ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const mottle = fbm(u, v, 5, 4, 19);
      const litter = smooth(0.68, 0.82, fbm(u * 2, v * 2, 22, 2, 37));
      const i = (y * size + x) * 4;
      a.data[i] = clamp(38 + mottle * 38 + litter * 30, 0, 255);
      a.data[i + 1] = clamp(36 + mottle * 36 + litter * 27, 0, 255);
      a.data[i + 2] = clamp(32 + mottle * 33 + litter * 23, 0, 255);
      a.data[i + 3] = 255;
      const bumpValue = clamp(mottle * 0.7 + litter * 0.3) * 255;
      b.data[i] = b.data[i + 1] = b.data[i + 2] = bumpValue;
      b.data[i + 3] = 255;
      const roughValue = clamp(0.58 + mottle * 0.28 + litter * 0.1) * 255;
      r.data[i] = r.data[i + 1] = r.data[i + 2] = roughValue;
      r.data[i + 3] = 255;
    }
  }
  albedo.ctx.putImageData(a, 0, 0);
  bump.ctx.putImageData(b, 0, 0);
  rough.ctx.putImageData(r, 0, 0);
  return {
    map: texture(albedo.element, { srgb: true }),
    bumpMap: texture(bump.element),
    roughnessMap: texture(rough.element),
  };
}

function makeNoiseTexture() {
  const size = 256;
  const { element, ctx } = canvas(size, size);
  const data = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const value = fbm(u, v, 6, 5, 91);
      const i = (y * size + x) * 4;
      data.data[i] = data.data[i + 1] = data.data[i + 2] = value * 255;
      data.data[i + 3] = 255;
    }
  }
  ctx.putImageData(data, 0, 0);
  return texture(element, { repeat: true });
}

function makeGlowTexture() {
  const size = 128;
  const { element, ctx } = canvas(size, size);
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(255,255,250,1)");
  gradient.addColorStop(0.18, "rgba(246,250,238,0.82)");
  gradient.addColorStop(0.46, "rgba(224,236,214,0.28)");
  gradient.addColorStop(1, "rgba(210,224,200,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return texture(element, { srgb: true, repeat: false });
}

function makeMistTexture() {
  const size = 256;
  const { element, ctx } = canvas(size, size);
  const data = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const dx = u - 0.5, dy = v - 0.5;
      const radial = clamp(1 - Math.hypot(dx, dy) * 2.05);
      const cloudNoise = fbm(u, v, 4, 4, 101);
      const alpha = Math.pow(radial, 1.4) * smooth(0.2, 0.75, cloudNoise) * 0.85;
      const i = (y * size + x) * 4;
      data.data[i] = data.data[i + 1] = data.data[i + 2] = 232;
      data.data[i + 3] = alpha * 255;
    }
  }
  ctx.putImageData(data, 0, 0);
  return texture(element, { srgb: true, repeat: false });
}

export type TextureSet = ReturnType<typeof createTextures>;

export function createTextures() {
  const bark = makeBarkTextures();
  const leaf = makeLeafTexture();
  const scales = makeScaleTextures();
  const fruit = makeFruitTextures();
  const mud = makeMudTextures();
  const noise = makeNoiseTexture();
  const glow = makeGlowTexture();
  const mist = makeMistTexture();
  const all: T.Texture[] = [
    bark.map, bark.bumpMap, bark.roughnessMap,
    leaf,
    scales.map, scales.bumpMap, scales.roughnessMap,
    fruit.map, fruit.bumpMap,
    mud.map, mud.bumpMap, mud.roughnessMap,
    noise, glow, mist,
  ];
  return { bark, leaf, scales, fruit, mud, noise, glow, mist, dispose: () => all.forEach(item => item.dispose()) };
}
