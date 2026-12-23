// Rebuild with: node scripts/build-ocean-mask.mjs <ne_10m_ocean.geojson>
// Source: Natural Earth 1:10m Ocean, v5.1.2 (public domain).
import { readFile } from "node:fs/promises";
import sharp from "sharp";

const input = process.argv[2];
if (!input) {
  throw new Error("Pass a copy of Natural Earth's ne_10m_ocean.geojson.");
}

const width = 4096;
const height = 2048;
const ocean = JSON.parse(await readFile(input, "utf8"));
const polygons = ocean.features.flatMap(({ geometry }) => {
  if (geometry.type === "Polygon") return [geometry.coordinates];
  if (geometry.type === "MultiPolygon") return geometry.coordinates;
  return [];
});
if (!polygons.length) throw new Error("The file contains no ocean polygons.");

const paths = polygons.map((polygon) => {
  const shape = polygon.map((ring) => {
    const points = ring.map(([lon, lat]) => {
      const x = (lon + 180) * width / 360;
      const y = (90 - lat) * height / 180;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    });
    return `M${points.join("L")}Z`;
  }).join("");
  return `<path d="${shape}"/>`;
}).join("");

const source = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="black"/>
    <g fill="white" fill-rule="evenodd">${paths}</g>
  </svg>`,
);
const raster = await sharp(source).greyscale().raw().toBuffer();
const inset = Buffer.alloc(raster.length);

// Keep reflections slightly offshore. Give islands and coastlines a matte
// safety margin, then feather that margin only towards the ocean.
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const index = y * width + x;
    if (raster[index] < 250) continue;
    const north = Math.max(0, y - 1) * width;
    const south = Math.min(height - 1, y + 1) * width;
    const west = (x + width - 1) % width;
    const east = (x + 1) % width;
    inset[index] = Math.min(
      raster[north + west], raster[north + x], raster[north + east],
      raster[y * width + west], raster[y * width + east],
      raster[south + west], raster[south + x], raster[south + east],
    );
  }
}

const feather = await sharp(inset, { raw: { width, height, channels: 1 } })
  .blur(1.18).greyscale().raw().toBuffer();
const atlas = Buffer.alloc(raster.length * 3);
for (let i = 0; i < raster.length; i++) {
  atlas[i * 3] = raster[i];
  atlas[i * 3 + 1] = Math.min(feather[i], raster[i]);
}

await sharp(atlas, { raw: { width, height, channels: 3 } })
  .png({ compressionLevel: 9 })
  .toFile("public/observatory/ocean-mask.png");
