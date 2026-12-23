import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "node_modules", "cesium", "Build", "Cesium");
const destination = join(root, "public", "cesium");

if (!existsSync(source)) {
  console.warn("[cesium] Build assets not found; skipping copy.");
  process.exit(0);
}

mkdirSync(destination, { recursive: true });

for (const directory of ["Assets", "ThirdParty", "Widgets", "Workers"]) {
  cpSync(join(source, directory), join(destination, directory), {
    recursive: true,
  });
}

console.log("[cesium] Copied runtime assets to public/cesium");
