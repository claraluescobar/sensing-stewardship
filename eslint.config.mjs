import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "public/cesium/**",
    "node_modules.icloud-backup/**",
    "assets/**",
    "documents/**",
    "scripts/satellite/.venv/**",
    "scripts/satellite/.cache/**",
    "scripts/satellite/__pycache__/**",
  ]),
]);

export default eslintConfig;
