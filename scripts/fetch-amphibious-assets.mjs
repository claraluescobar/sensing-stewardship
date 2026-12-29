import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const workRoot = process.argv[2];
if (!workRoot) {
  throw new Error("Usage: node scripts/fetch-amphibious-assets.mjs <temporary-source-directory>");
}

const projectRoot = process.cwd();
const publicTextures = path.join(
  projectRoot,
  "public/projects/amphibious-territories/textures",
);
const modelIds = [
  "jacaranda_tree",
  "fern_02",
  "anthurium_botany_01",
  "calathea_orbifolia_01",
  "pachira_aquatica_01",
];
const textureIds = ["bark_bluegum", "brown_mud_03", "brown_mud_rocks_01"];

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.json();
}

async function download(url, destination, expectedMd5) {
  await mkdir(path.dirname(destination), { recursive: true });
  if (expectedMd5) {
    try {
      const existing = await readFile(destination);
      if (createHash("md5").update(existing).digest("hex") === expectedMd5) {
        console.log(`Kept ${destination}`);
        return;
      }
    } catch {}
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (expectedMd5) {
    const actual = createHash("md5").update(bytes).digest("hex");
    if (actual !== expectedMd5) throw new Error(`MD5 mismatch for ${url}`);
  }
  await writeFile(destination, bytes);
  console.log(`${bytes.length.toLocaleString()} B  ${destination}`);
}

for (const id of modelIds) {
  const manifest = await fetchJson(`https://api.polyhaven.com/files/${id}`);
  const model = manifest.gltf?.["1k"]?.gltf;
  if (!model?.url) throw new Error(`No 1K glTF for ${id}`);
  await download(model.url, path.join(workRoot, id, `${id}_1k.gltf`), model.md5);
  for (const [relative, file] of Object.entries(model.include ?? {})) {
    await download(file.url, path.join(workRoot, id, relative), file.md5);
  }
}

for (const id of textureIds) {
  const manifest = await fetchJson(`https://api.polyhaven.com/files/${id}`);
  for (const [channel, target] of [["Diffuse", "color"], ["nor_gl", "normal"], ["arm", "arm"]]) {
    const file = manifest[channel]?.["1k"]?.jpg;
    if (!file?.url) throw new Error(`No 1K ${channel} JPG for ${id}`);
    const name = `${id}_${target}_1k.jpg`;
    await download(file.url, path.join(workRoot, id, name), file.md5);
    await download(file.url, path.join(publicTextures, name), file.md5);
  }
}

const receipt = {
  downloadedAt: new Date().toISOString(),
  source: "Poly Haven public files API",
  licence: "CC0 1.0",
  licenceUrl: "https://polyhaven.com/license",
  models: modelIds,
  textures: textureIds,
  resolution: "1K source packages; model optimisation is a separate step",
};
await writeFile(
  path.join(workRoot, "download-receipt.json"),
  `${JSON.stringify(receipt, null, 2)}\n`,
);
console.log("Accessible Poly Haven source packages are ready.");
