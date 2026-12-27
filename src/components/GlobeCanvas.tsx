"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type RefObject,
} from "react";
import type { Project } from "@/config/project";
import { DEFAULT_VIEW_HEIGHT, VISUALS } from "@/config/visuals";
import { flyToDefaultView, flyToProject, setDefaultView } from "@/lib/camera";
import { getGraticuleInterval, smoothstep } from "@/lib/geo";
import { addGlobePostProcess } from "@/lib/globePostProcess";
import { GraticuleManager } from "@/lib/graticule";

export type ViewInfo = {
  centerLat: number;
  centerLon: number;
  focalLat: number;
  focalLon: number;
  focalValid: boolean;
  height: number;
  interval: number;
  heading: number;
};

export type GlobeHandle = {
  focusProject: (project: Project) => Promise<boolean>;
  resetView: () => Promise<boolean>;
};

type GlobeCanvasProps = {
  project: Project;
  markerRef: RefObject<HTMLDivElement | null>;
  onReady: () => void;
  onUnsupported: () => void;
  onViewInfo: (info: ViewInfo) => void;
};

const EOX_TILES =
  "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg";

function supportsWebGL(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      canvas.getContext("webgl2") || canvas.getContext("webgl"),
    );
  } catch {
    return false;
  }
}

function readSecondaryFont(): string {
  if (typeof window === "undefined") {
    return "sans-serif";
  }
  const probe = document.createElement("span");
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  probe.style.fontFamily = "var(--font-display)";
  probe.textContent = "0";
  document.body.appendChild(probe);
  const value = getComputedStyle(probe).fontFamily.trim();
  probe.remove();
  return value || "sans-serif";
}

declare global {
  interface Window {
    CESIUM_BASE_URL?: string;
  }
}

const GlobeCanvas = forwardRef<GlobeHandle, GlobeCanvasProps>(
  function GlobeCanvas(
    { project, markerRef, onReady, onUnsupported, onViewInfo },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const cartographyRef = useRef<HTMLCanvasElement | null>(null);
    const viewerRef = useRef<import("cesium").Viewer | null>(null);
    const cesiumRef = useRef<typeof import("cesium") | null>(null);
    const isFlyingRef = useRef(false);
    const idleBlendRef = useRef(0);
    const lastInteractionRef = useRef(0);
    const projectRef = useRef(project);
    const onReadyRef = useRef(onReady);
    const onUnsupportedRef = useRef(onUnsupported);
    const onViewInfoRef = useRef(onViewInfo);

    projectRef.current = project;
    onReadyRef.current = onReady;
    onUnsupportedRef.current = onUnsupported;
    onViewInfoRef.current = onViewInfo;

    useImperativeHandle(
      ref,
      () => ({
        focusProject: async (targetProject: Project) => {
          const viewer = viewerRef.current;
          const Cesium = cesiumRef.current;
          if (!viewer || !Cesium || viewer.isDestroyed()) {
            return false;
          }
          isFlyingRef.current = true;
          idleBlendRef.current = 0;
          try {
            return await flyToProject(Cesium, viewer.camera, targetProject);
          } finally {
            isFlyingRef.current = false;
            lastInteractionRef.current = performance.now();
          }
        },
        resetView: async () => {
          const viewer = viewerRef.current;
          const Cesium = cesiumRef.current;
          if (!viewer || !Cesium || viewer.isDestroyed()) {
            return false;
          }
          isFlyingRef.current = true;
          idleBlendRef.current = 0;
          try {
            return await flyToDefaultView(Cesium, viewer.camera);
          } finally {
            isFlyingRef.current = false;
            lastInteractionRef.current = performance.now();
          }
        },
      }),
      [],
    );

    useEffect(() => {
      const container = containerRef.current;
      const cartography = cartographyRef.current;
      const viewport = container?.parentElement;
      if (!container || !viewport || !cartography) {
        return;
      }

      if (!supportsWebGL()) {
        onUnsupportedRef.current();
        return;
      }

      let disposed = false;
      let viewer: import("cesium").Viewer | null = null;
      let graticule: GraticuleManager | null = null;
      let removePreRender: (() => void) | null = null;
      let removePostRender: (() => void) | null = null;
      let removeCameraChanged: (() => void) | null = null;
      let removeTileProgress: (() => void) | null = null;
      let readyTimer: number | null = null;
      let readyCalled = false;
      let fallbackTimeout: number | null = null;
      const eventCleanups: Array<() => void> = [];

      const finishReady = () => {
        if (readyCalled || disposed) {
          return;
        }
        readyCalled = true;
        onReadyRef.current();
      };

      const init = async () => {
        window.CESIUM_BASE_URL = "/cesium";
        let Cesium: typeof import("cesium");

        try {
          Cesium = await import("cesium");
        } catch (error) {
          console.error("[observatory] Failed to load Cesium.", error);
          if (!disposed) {
            onUnsupportedRef.current();
          }
          return;
        }

        if (disposed) {
          return;
        }
        cesiumRef.current = Cesium;

        const creditContainer = document.createElement("div");
        creditContainer.style.display = "none";
        container.replaceChildren();

        viewer = new Cesium.Viewer(container, {
          animation: false,
          baseLayerPicker: false,
          baseLayer: false,
          fullscreenButton: false,
          geocoder: false,
          homeButton: false,
          infoBox: false,
          sceneModePicker: false,
          selectionIndicator: false,
          timeline: false,
          navigationHelpButton: false,
          navigationInstructionsInitiallyVisible: false,
          creditContainer,
          useBrowserRecommendedResolution: false,
          showRenderLoopErrors: false,
          contextOptions: {
            webgl: {
              alpha: true,
              antialias: true,
              preserveDrawingBuffer: false,
            },
          },
        });

        if (disposed) {
          viewer.destroy();
          viewer = null;
          return;
        }

        viewerRef.current = viewer;
        const scene = viewer.scene;
        const globe = scene.globe;
        const ellipsoid = globe.ellipsoid;

        scene.backgroundColor = Cesium.Color.TRANSPARENT;

        const removeRenderError = scene.renderError.addEventListener(
          (_scene, error) => {
            console.error("[observatory] Render loop error.", error);
            if (!disposed) {
              onUnsupportedRef.current();
            }
          },
        );
        eventCleanups.push(removeRenderError);

        if (scene.skyBox) {
          scene.skyBox.show = false;
        }
        if (scene.sun) {
          scene.sun.show = false;
        }
        if (scene.moon) {
          scene.moon.show = false;
        }
        if (scene.skyAtmosphere) {
          scene.skyAtmosphere.show = false;
        }
        scene.fog.enabled = false;
        scene.globe.showGroundAtmosphere = false;
        scene.globe.enableLighting = false;
        scene.globe.showSkirts = false;
        scene.globe.depthTestAgainstTerrain = false;
        scene.globe.maximumScreenSpaceError = 2;
        scene.globe.baseColor = Cesium.Color.fromCssColorString(
          VISUALS.palette.backdropDeep,
        );

        const controller = scene.screenSpaceCameraController;
        controller.enableRotate = true;
        controller.enableTranslate = true;
        controller.enableZoom = true;
        controller.enableTilt = true;
        controller.enableCollisionDetection = true;
        controller.inertiaSpin = 0.9;
        controller.inertiaTranslate = 0.88;
        controller.inertiaZoom = 0.82;
        controller.minimumZoomDistance = 1_500;
        controller.maximumZoomDistance = 80_000_000;

        // Local, public-domain Natural Earth II sits underneath as a fallback
        // if the high-resolution satellite mosaic is slow or unreachable.
        try {
          const naturalEarth =
            await Cesium.TileMapServiceImageryProvider.fromUrl(
              "/cesium/Assets/Textures/NaturalEarthII",
              { credit: "Natural Earth II (public domain)" },
            );
          if (disposed || !viewer) {
            return;
          }
          const fallbackLayer = viewer.imageryLayers.addImageryProvider(
            naturalEarth,
            0,
          );
          fallbackLayer.saturation = VISUALS.imagery.fallback.saturation;
          fallbackLayer.brightness = VISUALS.imagery.fallback.brightness;
          fallbackLayer.contrast = VISUALS.imagery.fallback.contrast;
          fallbackLayer.gamma = VISUALS.imagery.fallback.gamma;
        } catch {
          // The satellite layer below remains the primary imagery source.
        }

        if (disposed || !viewer) {
          return;
        }

        const satelliteProvider = new Cesium.UrlTemplateImageryProvider({
          url: EOX_TILES,
          maximumLevel: 14,
          credit:
            "Sentinel-2 cloudless 2020 by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2020), CC BY-NC-SA 4.0",
          hasAlphaChannel: false,
        });
        const satelliteLayer =
          viewer.imageryLayers.addImageryProvider(satelliteProvider);
        satelliteLayer.saturation = VISUALS.imagery.satellite.saturation;
        satelliteLayer.brightness = VISUALS.imagery.satellite.brightness;
        satelliteLayer.contrast = VISUALS.imagery.satellite.contrast;
        satelliteLayer.gamma = VISUALS.imagery.satellite.gamma;
        satelliteLayer.hue = 0.0;

        setDefaultView(Cesium, viewer.camera);
        const prefersReducedMotion = window.matchMedia(
          "(prefers-reduced-motion: reduce)",
        ).matches;
        const startingFrustum = viewer.camera.frustum;
        const defaultFov = (
          startingFrustum instanceof Cesium.PerspectiveFrustum
            ? startingFrustum.fov
            : undefined
        ) ?? Cesium.Math.PI_OVER_THREE;
        const globeRadius = ellipsoid.maximumRadius;
        const radiusTangent = Math.tan(
          Math.asin(globeRadius / (globeRadius + DEFAULT_VIEW_HEIGHT)),
        );
        const verticalTangentFloor = radiusTangent / VISUALS.globe.maxViewportDiameter;
        const portraitTangentFloor = Math.tan(
          Cesium.Math.toRadians(VISUALS.globe.portraitHorizontalFov) / 2,
        );
        let viewportWidth = 1;
        let viewportHeight = 1;
        let canvasWidth = 1;

        const optics = addGlobePostProcess(Cesium, scene, prefersReducedMotion);
        eventCleanups.push(optics.dispose);

        const labelFont = readSecondaryFont();
        const startGraticule = () => {
          if (disposed || !viewer || graticule) {
            return;
          }
          graticule = new GraticuleManager(Cesium, scene, cartography, labelFont);
        };

        Promise.race([
          document.fonts.ready,
          new Promise((resolve) => setTimeout(resolve, 1_400)),
        ])
          .then(startGraticule)
          .catch(startGraticule);

        const projectWorld = Cesium.Cartesian3.fromDegrees(
          projectRef.current.longitude,
          projectRef.current.latitude,
          0,
        );
        const scratchWin = new Cesium.Cartesian2();
        const scratchP = new Cesium.Cartesian3();
        const scratchC = new Cesium.Cartesian3();
        const inverseRadii = new Cesium.Cartesian3(
          1 / ellipsoid.radii.x,
          1 / ellipsoid.radii.y,
          1 / ellipsoid.radii.z,
        );
        const silhouetteCamera = new Cesium.Cartesian3();
        const silhouetteNormal = new Cesium.Cartesian3();
        const silhouetteRef = new Cesium.Cartesian3();
        const silhouetteU = new Cesium.Cartesian3();
        const silhouetteV = new Cesium.Cartesian3();
        const silhouettePoint = new Cesium.Cartesian3();
        const silhouetteWin = new Cesium.Cartesian2();
        const silhouette = {
          x: Number.NaN,
          y: Number.NaN,
          rx: Number.NaN,
          ry: Number.NaN,
        };
        let lastSilhouetteUpdate = -Infinity;
        let closeView = -1;

        // The editorial grid sits above the opaque photographic globe plate,
        // so cut its silhouette out of the grid to keep the grid behind the
        // globe visually. Sample the ellipsoid's projected limb in CSS pixels.
        const updateEditorialGridMask = (now: number) => {
          if (now - lastSilhouetteUpdate < 90) {
            return;
          }
          lastSilhouetteUpdate = now;
          Cesium.Cartesian3.multiplyComponents(
            scene.camera.positionWC,
            inverseRadii,
            silhouetteCamera,
          );
          const distance = Cesium.Cartesian3.magnitude(silhouetteCamera);
          if (!(distance > 1.0002)) {
            return;
          }
          const inverseDistance = 1 / distance;
          const ringRadius = Math.sqrt(
            Math.max(0, 1 - inverseDistance * inverseDistance),
          );
          Cesium.Cartesian3.normalize(silhouetteCamera, silhouetteNormal);
          if (Math.abs(silhouetteNormal.z) < 0.9) {
            silhouetteRef.x = 0;
            silhouetteRef.y = 0;
            silhouetteRef.z = 1;
          } else {
            silhouetteRef.x = 1;
            silhouetteRef.y = 0;
            silhouetteRef.z = 0;
          }
          Cesium.Cartesian3.cross(
            silhouetteNormal,
            silhouetteRef,
            silhouetteU,
          );
          Cesium.Cartesian3.normalize(silhouetteU, silhouetteU);
          Cesium.Cartesian3.cross(
            silhouetteNormal,
            silhouetteU,
            silhouetteV,
          );

          let minX = Infinity;
          let minY = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          let projected = 0;
          const samples = 32;
          for (let index = 0; index < samples; index += 1) {
            const angle = (index / samples) * Math.PI * 2;
            const cos = Math.cos(angle);
            const sin = Math.sin(angle);
            const px =
              silhouetteNormal.x * inverseDistance +
              (silhouetteU.x * cos + silhouetteV.x * sin) * ringRadius;
            const py =
              silhouetteNormal.y * inverseDistance +
              (silhouetteU.y * cos + silhouetteV.y * sin) * ringRadius;
            const pz =
              silhouetteNormal.z * inverseDistance +
              (silhouetteU.z * cos + silhouetteV.z * sin) * ringRadius;
            silhouettePoint.x = px * ellipsoid.radii.x;
            silhouettePoint.y = py * ellipsoid.radii.y;
            silhouettePoint.z = pz * ellipsoid.radii.z;
            const win = Cesium.SceneTransforms.worldToWindowCoordinates(
              scene,
              silhouettePoint,
              silhouetteWin,
            );
            if (!win || !Number.isFinite(win.x) || !Number.isFinite(win.y)) {
              continue;
            }
            projected += 1;
            minX = Math.min(minX, win.x);
            maxX = Math.max(maxX, win.x);
            minY = Math.min(minY, win.y);
            maxY = Math.max(maxY, win.y);
          }
          if (projected < 8) {
            return;
          }
          const next = {
            x: (minX + maxX) / 2,
            y: (minY + maxY) / 2,
            rx: Math.max(0, (maxX - minX) / 2),
            ry: Math.max(0, (maxY - minY) / 2),
          };
          if (
            Math.abs(next.x - silhouette.x) < 0.25 &&
            Math.abs(next.y - silhouette.y) < 0.25 &&
            Math.abs(next.rx - silhouette.rx) < 0.25 &&
            Math.abs(next.ry - silhouette.ry) < 0.25
          ) {
            return;
          }
          silhouette.x = next.x;
          silhouette.y = next.y;
          silhouette.rx = next.rx;
          silhouette.ry = next.ry;
          viewport.style.setProperty("--globe-x", `${next.x.toFixed(2)}px`);
          viewport.style.setProperty("--globe-y", `${next.y.toFixed(2)}px`);
          viewport.style.setProperty("--globe-rx", `${next.rx.toFixed(2)}px`);
          viewport.style.setProperty("--globe-ry", `${next.ry.toFixed(2)}px`);
        };

        const updateScreenState = () => {
          optics.update(viewportWidth, canvasWidth, viewportHeight);
          const camera = scene.camera;
          const nextCloseView = smoothstep(9_000_000, 3_800_000, camera.positionCartographic.height);
          if (Math.abs(closeView - nextCloseView) > 0.015) {
            closeView = nextCloseView;
            viewport.style.setProperty("--close-view", closeView.toFixed(3));
          }
          updateEditorialGridMask(performance.now());
        };

        const updateMarker = () => {
          const markerElement = markerRef.current;
          if (!markerElement) {
            return;
          }

          const win = Cesium.SceneTransforms.worldToWindowCoordinates(
            scene,
            projectWorld,
            scratchWin,
          );

          let visible = false;
          if (win) {
            const radii = ellipsoid.radii;
            scratchP.x = projectWorld.x / radii.x;
            scratchP.y = projectWorld.y / radii.y;
            scratchP.z = projectWorld.z / radii.z;
            scratchC.x = scene.camera.positionWC.x / radii.x;
            scratchC.y = scene.camera.positionWC.y / radii.y;
            scratchC.z = scene.camera.positionWC.z / radii.z;

            const facing = Cesium.Cartesian3.dot(scratchP, scratchC) > 1.0002;
            visible =
              facing &&
              win.x >= -32 &&
              win.x <= viewportWidth + 32 &&
              win.y >= -32 &&
              win.y <= viewportHeight + 32;

            if (visible) {
              markerElement.style.transform = `translate3d(${win.x.toFixed(
                2,
              )}px, ${win.y.toFixed(2)}px, 0)`;
              const { annotationWidth, previewWidth, edgeInset, previewClearance } = VISUALS.marker;
              const spaceToRight = viewportWidth - win.x - edgeInset;
              const spaceToLeft = win.x - edgeInset;
              const opensLeft = spaceToRight < annotationWidth && spaceToLeft > spaceToRight;
              const available = Math.max(1, opensLeft ? spaceToLeft : spaceToRight);
              markerElement.toggleAttribute("data-opens-left", opensLeft);
              markerElement.toggleAttribute("data-preview-above", viewportHeight - win.y < previewClearance && win.y > viewportHeight / 2);
              markerElement.style.setProperty("--marker-note-limit", `${Math.min(annotationWidth, Math.floor(available))}px`);
              markerElement.style.setProperty("--marker-preview-limit", `${Math.min(previewWidth, Math.floor(available))}px`);
            }
          }

          const wasVisible = markerElement.dataset.visible === "true";
          if (visible !== wasVisible) {
            markerElement.dataset.visible = String(visible);
            markerElement.style.opacity = visible ? "1" : "0";
            markerElement.style.visibility = visible ? "visible" : "hidden";
          }
        };

        lastInteractionRef.current = performance.now() - 2_400;
        idleBlendRef.current = 0;

        let lastFrame = performance.now();
        let lastGraticuleUpdate = lastFrame;
        let lastInfo = 0;

        const emitViewInfo = (now: number) => {
          if (now - lastInfo < 140) {
            return;
          }
          lastInfo = now;

          const camera = scene.camera;
          const canvas = scene.canvas;
          const center = camera.pickEllipsoid(
            new Cesium.Cartesian2(
              canvas.clientWidth / 2,
              canvas.clientHeight / 2,
            ),
            ellipsoid,
          );

          let centerLon: number;
          let centerLat: number;
          if (center) {
            const cartographic = ellipsoid.cartesianToCartographic(center);
            centerLon = Cesium.Math.toDegrees(cartographic.longitude);
            centerLat = Cesium.Math.toDegrees(cartographic.latitude);
          } else {
            centerLon = Cesium.Math.toDegrees(
              camera.positionCartographic.longitude,
            );
            centerLat = Cesium.Math.toDegrees(
              camera.positionCartographic.latitude,
            );
          }

          // The reticle is fixed in visible screen space; intersect its exact
          // viewing ray with the ellipsoid rather than reusing viewport centre.
          const focal = camera.pickEllipsoid(
            new Cesium.Cartesian2(
              viewportWidth * VISUALS.reticle.x,
              viewportHeight * VISUALS.reticle.y,
            ),
            ellipsoid,
          );
          let focalLon = 0;
          let focalLat = 0;
          let focalValid = false;
          if (focal) {
            const cartographic = ellipsoid.cartesianToCartographic(focal);
            focalLon = Cesium.Math.toDegrees(cartographic.longitude);
            focalLat = Cesium.Math.toDegrees(cartographic.latitude);
            focalValid = true;
          }

          const height = camera.positionCartographic.height;
          onViewInfoRef.current({
            centerLat,
            centerLon,
            focalLat,
            focalLon,
            focalValid,
            height,
            interval: getGraticuleInterval(height),
            heading: camera.heading,
          });
        };

        let isPointerDown = false;

        removePreRender = scene.preRender.addEventListener(() => {
          const now = performance.now();
          const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
          lastFrame = now;

          const camera = scene.camera;
          const idleFor = now - lastInteractionRef.current;
          const canIdleRotate =
            !isFlyingRef.current &&
            !isPointerDown &&
            !prefersReducedMotion &&
            !document.hidden &&
            idleFor > 3_200;

          const targetBlend = canIdleRotate ? 1 : 0;
          const blendSpeed = targetBlend > idleBlendRef.current ? 0.7 : 7;
          idleBlendRef.current +=
            (targetBlend - idleBlendRef.current) * Math.min(1, dt * blendSpeed);

          if (idleBlendRef.current > 0.001) {
            camera.rotate(
              Cesium.Cartesian3.UNIT_Z,
              -0.0031 * dt * idleBlendRef.current,
            );
          }

          updateScreenState();

          if (graticule) {
            const elapsed = Math.min(0.2, (now - lastGraticuleUpdate) / 1000);
            if (elapsed > 0.06) {
              lastGraticuleUpdate = now;
              const height = camera.positionCartographic.height;
              const center = camera.pickEllipsoid(
                new Cesium.Cartesian2(
                  scene.canvas.clientWidth / 2,
                  scene.canvas.clientHeight / 2,
                ),
                ellipsoid,
              );
              if (center) {
                const carto = ellipsoid.cartesianToCartographic(center);
                graticule.update(
                  height,
                  Cesium.Math.toDegrees(carto.longitude),
                  Cesium.Math.toDegrees(carto.latitude),
                  elapsed,
                );
              } else {
                graticule.update(
                  height,
                  Cesium.Math.toDegrees(camera.positionCartographic.longitude),
                  Cesium.Math.toDegrees(camera.positionCartographic.latitude),
                  elapsed,
                );
              }
            }
          }

          emitViewInfo(now);
        });

        removePostRender = scene.postRender.addEventListener(() => {
          updateMarker();
          const pixelRatio = scene.drawingBufferHeight / viewportHeight;
          graticule?.render(viewportWidth, viewportHeight, canvasWidth, pixelRatio);
        });

        removeCameraChanged = scene.camera.changed.addEventListener(() => {
          if (!isFlyingRef.current && idleBlendRef.current < 0.5) {
            lastInteractionRef.current = performance.now();
          }
        });

        const markInteraction = () => {
          lastInteractionRef.current = performance.now();
          idleBlendRef.current = 0;
        };

        const handlePointerDown = () => {
          isPointerDown = true;
          markInteraction();
        };
        const handlePointerUp = () => {
          isPointerDown = false;
          markInteraction();
        };
        const handleWheel = () => {
          markInteraction();
        };
        const handleKeyDown = () => {
          markInteraction();
        };
        const handleResize = () => {
          if (viewer && !viewer.isDestroyed()) {
            viewer.resolutionScale = Math.min(1, VISUALS.globe.maxPixelRatio / window.devicePixelRatio);
            viewer.resize();
            viewportWidth = Math.max(1, viewport.clientWidth);
            viewportHeight = Math.max(1, viewport.clientHeight);
            canvasWidth = Math.max(1, scene.canvas.clientWidth);
            const canvasAspect = canvasWidth / viewportHeight;
            const frustum = scene.camera.frustum;
            if (frustum instanceof Cesium.PerspectiveFrustum) {
              // Compose against the visible viewport, then widen the lens to
              // cover the extra canvas without changing the viewing position.
              const visibleAspect = viewportWidth / viewportHeight;
              const verticalTangent = Math.max(
                Math.tan(defaultFov / 2) / Math.max(1, visibleAspect),
                portraitTangentFloor / visibleAspect,
                verticalTangentFloor,
              );
              frustum.fov = 2 * Math.atan(verticalTangent * Math.max(1, canvasAspect));
            }
          }
        };
        const handleVisibility = () => {
          if (!document.hidden) {
            lastInteractionRef.current = performance.now();
            handleResize();
          }
        };

        const canvas = scene.canvas;
        canvas.addEventListener("pointerdown", handlePointerDown, {
          passive: true,
        });
        window.addEventListener("pointerup", handlePointerUp, { passive: true });
        window.addEventListener("pointercancel", handlePointerUp, {
          passive: true,
        });
        canvas.addEventListener("wheel", handleWheel, { passive: true });
        canvas.addEventListener("touchstart", markInteraction, {
          passive: true,
        });
        window.addEventListener("keydown", handleKeyDown, { passive: true });
        window.addEventListener("resize", handleResize);
        document.addEventListener("visibilitychange", handleVisibility);

        eventCleanups.push(() => {
          canvas.removeEventListener("pointerdown", handlePointerDown);
          window.removeEventListener("pointerup", handlePointerUp);
          window.removeEventListener("pointercancel", handlePointerUp);
          canvas.removeEventListener("wheel", handleWheel);
          canvas.removeEventListener("touchstart", markInteraction);
          window.removeEventListener("keydown", handleKeyDown);
          window.removeEventListener("resize", handleResize);
          document.removeEventListener("visibilitychange", handleVisibility);
        });

        const resizeObserver = new ResizeObserver(handleResize);
        resizeObserver.observe(container);
        eventCleanups.push(() => resizeObserver.disconnect());

        handleResize();

        removeTileProgress = scene.globe.tileLoadProgressEvent.addEventListener(
          (remaining) => {
            if (remaining === 0) {
              if (readyTimer !== null) {
                window.clearTimeout(readyTimer);
              }
              readyTimer = window.setTimeout(finishReady, 500);
            }
          },
        );

        fallbackTimeout = window.setTimeout(finishReady, 5_000);

        const handleContextLost = (event: Event) => {
          event.preventDefault();
          if (!disposed) {
            onUnsupportedRef.current();
          }
        };
        canvas.addEventListener("webglcontextlost", handleContextLost);
        eventCleanups.push(() =>
          canvas.removeEventListener("webglcontextlost", handleContextLost),
        );
      };

      init().catch((error) => {
        console.error("[observatory] Failed to initialize the globe.", error);
        if (!disposed) {
          onUnsupportedRef.current();
        }
      });

      return () => {
        disposed = true;
        if (readyTimer !== null) {
          window.clearTimeout(readyTimer);
        }
        if (fallbackTimeout !== null) {
          window.clearTimeout(fallbackTimeout);
        }
        removePreRender?.();
        removePostRender?.();
        removeCameraChanged?.();
        removeTileProgress?.();
        for (const cleanup of eventCleanups) {
          cleanup();
        }
        graticule?.destroy();
        graticule = null;
        if (viewer && !viewer.isDestroyed()) {
          viewer.destroy();
        }
        viewer = null;
        viewerRef.current = null;
        cesiumRef.current = null;
        container.replaceChildren();
      };
    }, [markerRef]);

    return (
      <>
        <div ref={containerRef} className="globe-canvas" aria-hidden="true" />
        <canvas ref={cartographyRef} className="cartographic-layer" aria-hidden="true" />
      </>
    );
  },
);

export default GlobeCanvas;
