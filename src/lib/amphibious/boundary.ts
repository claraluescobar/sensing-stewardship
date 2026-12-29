import * as T from "three";

// One world-space boundary for meshes, imported plants and point clouds.
// Rectangular geometry can remain in the scene; no camera-facing mask is used.
export const BOUNDARY_GLSL = `
float amPerimeterFade(vec3 worldPosition) {
  float radial = length((worldPosition.xz - vec2(1.5, -4.0)) / vec2(34.0, 39.0));
  float rim = 1.0 - smoothstep(0.76, 1.0, radial);
  float lower = smoothstep(-13.0, -6.5, worldPosition.y);
  float crown = 1.0 - smoothstep(15.0, 25.0, worldPosition.y);
  return rim * lower * crown;
}
`;

const patchedMaterials = new WeakSet<T.Material>();

export function patchPerimeterFade(material: T.Material, variable = "vBoundaryWorld") {
  // Hot reload recreates this module's WeakSet while retaining Three materials.
  // Tag the compile callback itself so the shader patch cannot be stacked.
  const previous = material.onBeforeCompile as typeof material.onBeforeCompile & { amPerimeterPatched?: boolean };
  if (patchedMaterials.has(material) || previous.amPerimeterPatched) return material;
  patchedMaterials.add(material);
  const compile = previous;
  material.onBeforeCompile = function (shader, renderer) {
    const depthPass = material.type === "MeshDepthMaterial" || material.type === "MeshDistanceMaterial";
    compile.call(this, shader, renderer);
    if (shader.fragmentShader.includes("float amPerimeterFade(")) return;
    shader.fragmentShader = `${variable === "vBoundaryWorld" ? "varying vec3 vBoundaryWorld;\n" : ""}${BOUNDARY_GLSL}\n` + shader.fragmentShader;
    if (variable === "vBoundaryWorld" && !shader.vertexShader.includes("varying vec3 vBoundaryWorld")) {
      shader.vertexShader = `varying vec3 vBoundaryWorld;\n` + shader.vertexShader;
    }
    if (variable === "vBoundaryWorld" && !shader.vertexShader.includes("#include <project_vertex>")) {
      shader.vertexShader = shader.vertexShader.replace(
        "void main() {",
        `void main() {
         vec3 boundaryPosition = position;
         #ifdef USE_INSTANCING
           vBoundaryWorld = (modelMatrix * instanceMatrix * vec4(boundaryPosition, 1.0)).xyz;
         #else
           vBoundaryWorld = (modelMatrix * vec4(boundaryPosition, 1.0)).xyz;
         #endif`,
      );
    }
    if (variable === "vBoundaryWorld") {
      shader.vertexShader = shader.vertexShader.replace(
        "#include <project_vertex>",
        `#ifdef USE_INSTANCING
           vBoundaryWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
         #else
           vBoundaryWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
         #endif
         #include <project_vertex>`,
      );
    }
    if (depthPass) {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <alphatest_fragment>",
        `#include <alphatest_fragment>
         if (amPerimeterFade(${variable}) < 0.002) discard;`,
      );
    } else {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <tonemapping_fragment>",
        `float amBoundary = amPerimeterFade(${variable});
         if (amBoundary < 0.002) discard;
         gl_FragColor.a *= amBoundary;
         #include <tonemapping_fragment>`,
      );
    }
  };
  (material.onBeforeCompile as typeof previous).amPerimeterPatched = true;
  const key = material.customProgramCacheKey;
  material.customProgramCacheKey = function () {
    return `${key.call(this)}-world-perimeter-v1`;
  };
  return material;
}
