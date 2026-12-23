import type { Scene } from "cesium";
import { VISUALS } from "@/config/visuals";
import { smoothstep } from "./geo";
import { OPTICAL_PLATE } from "./globeOptics/opticalPlate";
import { HALATION_PASS, PRINT_PASS } from "./globeOptics/print";

type CesiumModule = typeof import("cesium");

export function addGlobePostProcess(
  Cesium: CesiumModule,
  scene: Scene,
  reducedMotion: boolean,
) {
  const { backplate, land, ocean, atmosphere, print } = VISUALS;
  const { Cartesian2, Cartesian3, Cartesian4 } = Cesium;
  const color = (hex: string) => {
    const { red, green, blue } = Cesium.Color.fromCssColorString(hex);
    return new Cartesian3(red, green, blue);
  };
  const directionAt = (longitude: number, latitude: number) =>
    Cartesian3.fromDegrees(longitude, latitude, 0, Cesium.Ellipsoid.UNIT_SPHERE);

  const radii = scene.globe.ellipsoid.radii;
  const inverseRadii = scene.globe.ellipsoid.oneOverRadii;
  const ellipsoidScale = new Cartesian3(1, radii.x / radii.y, radii.x / radii.z);
  const screenPixel = new Cartesian2(1, 1);
  const eye = new Cartesian3();
  const rayForward = new Cartesian3();
  const rayRight = new Cartesian3();
  const rayUp = new Cartesian3();
  let visibleFraction = 1;
  let pixelRatio = 1;
  let oceanWeight = 0;
  const startTime = performance.now();
  const elapsed = () => reducedMotion ? 0 : (performance.now() - startTime) / 1000;

  // The ocean atlas is loaded by Cesium as a stage texture URL. Swapping a
  // texture uniform after the stage is built leaves Cesium's sampler bound to
  // a stale texture on the next frame, so loading is tracked via `ready`.
  const plate = new Cesium.PostProcessStage({
    name: "observatory-optical-plate",
    fragmentShader: OPTICAL_PLATE,
    sampleMode: Cesium.PostProcessStageSampleMode.LINEAR,
    uniforms: {
      u_oceanAtlas: ocean.mask,
      u_screenPixel: screenPixel,
      u_visibleFraction: () => visibleFraction,
      u_eye: eye,
      u_ellipsoidScale: ellipsoidScale,
      u_forward: rayForward,
      u_right: rayRight,
      u_up: rayUp,
      u_oceanWeight: () => oceanWeight,
      u_waterTime: () => elapsed() * ocean.driftRate,
      u_graphite: color(backplate.graphite),
      u_silver: color(backplate.silver),
      u_pearl: color(backplate.pearl),
      u_pearlWindow: new Cartesian2(...backplate.pearlWindow),
      u_silverWindow: new Cartesian2(...backplate.silverWindow),
      u_graphitePocket: new Cartesian2(...backplate.graphitePocket),
      u_leakPosition: new Cartesian2(...backplate.leakPosition),
      u_leakIntensity: backplate.leakIntensity,
      u_mottling: backplate.emulsionMottling,
      u_landTone: new Cartesian4(land.shadow, land.highlight, land.gamma, land.chroma),
      u_landDetail: new Cartesian4(land.fineRadius, land.broadRadius, land.fineDetail, land.broadDetail),
      u_landLight: directionAt(...land.lightLonLat),
      u_landExposure: new Cartesian2(land.fill, land.key),
      u_seaGraphite: color(ocean.graphite),
      u_seaSilver: color(ocean.silver),
      u_seaLight: directionAt(...ocean.lightLonLat),
      u_reflection: new Cartesian4(ocean.shoulder, ocean.glint, ocean.lobePower, ocean.roughness),
      u_swells: new Cartesian2(ocean.swell, ocean.rippleFrequency),
      u_hazeTint: color(atmosphere.tint),
      u_haze: new Cartesian4(
        atmosphere.shellThickness,
        atmosphere.scaleHeight,
        atmosphere.density,
        atmosphere.lightScattering,
      ),
      u_diffusion: new Cartesian2(atmosphere.densityVariation, atmosphere.diffusion),
    },
  });
  const halation = new Cesium.PostProcessStage({
    name: "observatory-silver-scatter",
    fragmentShader: HALATION_PASS,
    textureScale: 0.25,
    sampleMode: Cesium.PostProcessStageSampleMode.LINEAR,
    uniforms: {
      u_screenPixel: screenPixel,
      u_radius: print.halationRadius,
      u_threshold: print.highlightThreshold,
    },
  });
  const emulsion = new Cesium.PostProcessStage({
    name: "observatory-print",
    fragmentShader: PRINT_PASS,
    sampleMode: Cesium.PostProcessStageSampleMode.LINEAR,
    uniforms: {
      u_plate: plate.name,
      u_screenPixel: screenPixel,
      u_halationTint: color(print.halationTint),
      u_halationIntensity: print.halationIntensity,
      u_highlightSoftness: print.highlightSoftness,
      u_grainAmount: print.grain,
      u_grainSize: () => print.grainSize * pixelRatio,
      u_grainFrame: () => Math.floor(elapsed() * print.grainFrameRate),
    },
  });
  scene.postProcessStages.add(new Cesium.PostProcessStageComposite({
    name: "observatory-photographic-composite",
    stages: [plate, halation, emulsion],
  }));

  let atlasLoadedAt: number | undefined;

  return {
    update(visibleWidth: number, canvasWidth: number, canvasHeight: number) {
      const { camera } = scene;
      const frustum = camera.frustum;
      if (!(frustum instanceof Cesium.PerspectiveFrustum)) return;
      if (plate.ready && atlasLoadedAt === undefined) {
        atlasLoadedAt = performance.now();
      }
      const tangent = Math.tan((frustum.fovy ?? Cesium.Math.PI_OVER_THREE) * 0.5);

      // Cesium and the optical plate share the same rays and WGS84 ellipsoid.
      // Scaled coordinates keep intersections stable at orbital altitudes.
      Cartesian3.multiplyComponents(camera.positionWC, inverseRadii, eye);
      Cartesian3.multiplyComponents(camera.directionWC, ellipsoidScale, rayForward);
      Cartesian3.multiplyComponents(camera.rightWC, ellipsoidScale, rayRight);
      Cartesian3.multiplyComponents(camera.upWC, ellipsoidScale, rayUp);
      Cartesian3.multiplyByScalar(rayRight, tangent * (canvasWidth / canvasHeight), rayRight);
      Cartesian3.multiplyByScalar(rayUp, tangent, rayUp);

      screenPixel.x = 1 / canvasWidth;
      screenPixel.y = 1 / canvasHeight;
      visibleFraction = visibleWidth / canvasWidth;
      pixelRatio = Math.max(1, scene.drawingBufferHeight / canvasHeight);
      const atlasFade = atlasLoadedAt === undefined
        ? 0
        : reducedMotion ? 1 : smoothstep(0, 600, performance.now() - atlasLoadedAt);
      oceanWeight = atlasFade * smoothstep(...ocean.fadeAltitude, camera.positionCartographic.height);
    },
    dispose() {
      atlasLoadedAt = undefined;
    },
  };
}
