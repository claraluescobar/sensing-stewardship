// Run after: npx gltfpack -i assets/amphibious-source/big-banyan-tree-3d-model-free/source/azx2.glb -o public/projects/amphibious-territories/models/big-banyan.glb -c -km -mi
// Keep every original texture except the 8K bark at its source dimensions.
import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

const destination = "public/projects/amphibious-territories/models/big-banyan.glb";
const bytes = await readFile(destination);
const jsonLength = bytes.readUInt32LE(12);
const json = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString());
if (json.images.every(image => image.mimeType === "image/webp")) {
  console.log("Banyan textures already optimised");
  process.exit(0);
}
const binStart = 28 + jsonLength;
const imageViews = new Set(json.images.map(image => image.bufferView));
const firstGeometryOffset = Math.min(...json.bufferViews
  .filter((view, index) => !imageViews.has(index))
  .map(view => view.extensions?.EXT_meshopt_compression?.byteOffset ?? view.byteOffset ?? Infinity));
const converted = [];
let offset = 0;
for (const image of json.images) {
  if (image.bufferView === undefined) throw new Error("Expected embedded textures");
  const view = json.bufferViews[image.bufferView];
  if ((view.byteOffset ?? 0) + view.byteLength > firstGeometryOffset) {
    throw new Error("Texture data overlaps geometry; cannot repack safely");
  }
  const original = bytes.subarray(binStart + (view.byteOffset ?? 0), binStart + (view.byteOffset ?? 0) + view.byteLength);
  const metadata = await sharp(original).metadata();
  const bark = image.name === "Image_0";
  if (bark && (metadata.width !== 8192 || metadata.height !== 8192)) {
    throw new Error("Unexpected bark atlas dimensions");
  }
  const webp = await sharp(original)
    .resize({ width: bark ? 4096 : metadata.width, withoutEnlargement: true })
    .webp({ quality: bark ? 82 : 88, effort: 6 })
    .toBuffer();
  view.byteOffset = offset;
  view.byteLength = webp.length;
  image.mimeType = "image/webp";
  converted.push(webp);
  offset += (webp.length + 3) & ~3;
}
const delta = offset - firstGeometryOffset;
for (const [index, view] of json.bufferViews.entries()) {
  const compressed = view.extensions?.EXT_meshopt_compression;
  if (compressed) compressed.byteOffset += delta;
  else if (!imageViews.has(index)) view.byteOffset = (view.byteOffset ?? 0) + delta;
}
for (const [index, texture] of json.textures.entries()) {
  if (texture.source === undefined) throw new Error(`Texture ${index} is missing its source`);
  texture.extensions = { ...texture.extensions, EXT_texture_webp: { source: texture.source } };
}
json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), "EXT_texture_webp"])];
json.extensionsRequired = [...new Set([...(json.extensionsRequired ?? []), "EXT_texture_webp"])];
const bin = Buffer.concat([
  ...converted.flatMap(image => [image, Buffer.alloc(((image.length + 3) & ~3) - image.length)]),
  bytes.subarray(binStart + firstGeometryOffset),
]);
json.buffers[0].byteLength = bin.length;
const text = Buffer.from(JSON.stringify(json));
const jsonPadded = (text.length + 3) & ~3;
const output = Buffer.alloc(28 + jsonPadded + bin.length);
output.writeUInt32LE(0x46546c67, 0);
output.writeUInt32LE(2, 4);
output.writeUInt32LE(output.length, 8);
output.writeUInt32LE(jsonPadded, 12);
output.writeUInt32LE(0x4e4f534a, 16);
text.copy(output, 20);
output.fill(0x20, 20 + text.length, 20 + jsonPadded);
output.writeUInt32LE(bin.length, 20 + jsonPadded);
output.writeUInt32LE(0x004e4942, 24 + jsonPadded);
bin.copy(output, 28 + jsonPadded);
await writeFile(destination, output);
console.log(`Banyan ${(bytes.length / 1048576).toFixed(1)} → ${(output.length / 1048576).toFixed(1)} MiB; only the 8K bark atlas resized to 4K`);
