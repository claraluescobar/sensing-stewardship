import type { Camera } from "cesium";
import { DEFAULT_VIEW, type Project } from "@/config/project";

type CesiumModule = typeof import("cesium");

export function setDefaultView(Cesium: CesiumModule, camera: Camera): void {
  camera.setView({
    destination: Cesium.Cartesian3.fromDegrees(
      DEFAULT_VIEW.longitude,
      DEFAULT_VIEW.latitude,
      DEFAULT_VIEW.height,
    ),
    orientation: {
      heading: DEFAULT_VIEW.heading,
      pitch: DEFAULT_VIEW.pitch,
      roll: DEFAULT_VIEW.roll,
    },
  });
}

export function flyToDefaultView(
  Cesium: CesiumModule,
  camera: Camera,
  duration = 3.2,
): Promise<boolean> {
  return new Promise((resolve) => {
    camera.cancelFlight();
    camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(
        DEFAULT_VIEW.longitude,
        DEFAULT_VIEW.latitude,
        DEFAULT_VIEW.height,
      ),
      orientation: {
        heading: DEFAULT_VIEW.heading,
        pitch: DEFAULT_VIEW.pitch,
        roll: DEFAULT_VIEW.roll,
      },
      duration,
      easingFunction: Cesium.EasingFunction.QUADRATIC_IN_OUT,
      complete: () => resolve(true),
      cancel: () => resolve(false),
    });
  });
}

export function flyToProject(
  Cesium: CesiumModule,
  camera: Camera,
  project: Project,
): Promise<boolean> {
  return new Promise((resolve) => {
    const target = Cesium.Cartesian3.fromDegrees(
      project.longitude,
      project.latitude,
      0,
    );
    const sphere = new Cesium.BoundingSphere(target, 500);
    const offset = new Cesium.HeadingPitchRange(
      project.camera.heading,
      project.camera.pitch,
      project.camera.range,
    );

    camera.cancelFlight();
    camera.flyToBoundingSphere(sphere, {
      offset,
      duration: project.camera.duration,
      easingFunction: Cesium.EasingFunction.QUADRATIC_IN_OUT,
      complete: () => resolve(true),
      cancel: () => resolve(false),
    });
  });
}
