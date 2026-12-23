import type { Cartesian2, Cartesian3, Matrix4, Scene } from "cesium";
import { VISUALS } from "@/config/visuals";
import {
  angularDifference,
  clamp,
  formatGridLabel,
  formatLatitude,
  formatLongitude,
  getGraticuleInterval,
  getVisibleSpan,
} from "./geo";

type CesiumModule = typeof import("cesium");
type Label = { position: Cartesian3; text: string; longitude: boolean };
type LabelBounds = { left: number; right: number; top: number; bottom: number };
type GraticuleLayer = {
  interval: number;
  centerLon: number;
  centerLat: number;
  span: number;
  lines: Cartesian3[][];
  labels: Label[];
  opacity: number;
  targetOpacity: number;
};

const { grid } = VISUALS;

export class GraticuleManager {
  private readonly context: CanvasRenderingContext2D | null;
  private readonly viewMatrix: Matrix4;
  private readonly screenPoint: Cartesian2;
  private readonly groundPoint: Cartesian3;
  private readonly layers: GraticuleLayer[] = [];
  private needsDraw = true;
  private lastLens = 0;
  private lastCanvasWidth = 0;

  constructor(
    private readonly Cesium: CesiumModule,
    private readonly scene: Scene,
    private readonly canvas: HTMLCanvasElement,
    private readonly labelFont: string,
  ) {
    this.context = canvas.getContext("2d");
    this.viewMatrix = new Cesium.Matrix4();
    this.screenPoint = new Cesium.Cartesian2();
    this.groundPoint = new Cesium.Cartesian3();
  }

  update(height: number, centerLon: number, centerLat: number, dt: number): void {
    const interval = getGraticuleInterval(height);
    const horizon = getVisibleSpan(height);
    const span = Math.min(180, horizon * 1.25 + interval * 2.5);
    const fade = Math.min(1, dt * 4.2);
    for (let i = this.layers.length - 1; i >= 0; i -= 1) {
      const layer = this.layers[i];
      if (layer.opacity !== layer.targetOpacity) {
        layer.opacity += (layer.targetOpacity - layer.opacity) * fade;
        if (Math.abs(layer.targetOpacity - layer.opacity) < 0.003) {
          layer.opacity = layer.targetOpacity;
        }
        this.needsDraw = true;
      }
      if (layer.targetOpacity === 0 && layer.opacity <= 0.01) {
        this.layers.splice(i, 1);
      }
    }

    const active = this.layers.findLast((layer) => layer.targetOpacity > 0);
    if (!active || active.interval !== interval) {
      if (active) active.targetOpacity = 0;
      this.layers.push(this.createLayer(interval, centerLon, centerLat, span, 0));
      this.needsDraw = true;
      return;
    }

    const movementThreshold = Math.max(interval, active.span * 0.16);
    const movedLon = Math.abs(angularDifference(active.centerLon, centerLon));
    const movedLat = Math.abs(active.centerLat - centerLat);
    if (
      movedLon > movementThreshold ||
      movedLat > movementThreshold ||
      Math.abs(active.span - span) > active.span * 0.3
    ) {
      this.layers[this.layers.indexOf(active)] = this.createLayer(
        interval, centerLon, centerLat, span, active.opacity,
      );
      this.needsDraw = true;
    }
  }

  private createLayer(
    interval: number,
    centerLon: number,
    centerLat: number,
    span: number,
    opacity: number,
  ): GraticuleLayer {
    const { Cartesian3 } = this.Cesium;
    const ellipsoid = this.scene.globe.ellipsoid;
    const point = (lon: number, lat: number) => Cartesian3.fromDegrees(lon, lat, 0, ellipsoid);
    const full = span >= 100;
    const latMin = full ? -85 : Math.max(-85, centerLat - span);
    const latMax = full ? 85 : Math.min(85, centerLat + span);
    const lonMin = full ? -180 : centerLon - span;
    const lonMax = full ? 180 : centerLon + span;
    const meridianStep = full ? 2 : clamp(interval / 2, 0.125, 1);
    const parallelStep = full ? 2 : clamp(interval / 2, 0.125, 2);
    const lines: Cartesian3[][] = [];
    const longitudes: number[] = [];
    const latitudes: number[] = [];

    for (let lon = -180; lon < 180; lon += interval) {
      if (!full && Math.abs(angularDifference(lon, centerLon)) > span) continue;
      const line: Cartesian3[] = [];
      for (let lat = latMin; lat < latMax; lat += meridianStep) line.push(point(lon, lat));
      line.push(point(lon, latMax));
      lines.push(line);
      longitudes.push(lon);
    }
    for (let lat = -90 + interval; lat < 90; lat += interval) {
      if (lat < latMin || lat > latMax) continue;
      const line: Cartesian3[] = [];
      for (let lon = lonMin; lon < lonMax; lon += parallelStep) line.push(point(lon, lat));
      line.push(point(lonMax, lat));
      lines.push(line);
      latitudes.push(lat);
    }

    const latitudeAnchor = clamp(Math.round(centerLat / interval) * interval, latMin, latMax);
    const longitudeAnchor = clamp(Math.round(centerLon / interval) * interval, lonMin, lonMax);
    const lonStride = Math.max(1, Math.ceil(longitudes.length / grid.maxLongitudeLabels));
    const latStride = Math.max(1, Math.ceil(latitudes.length / grid.maxLatitudeLabels));
    const labels: Label[] = [
      ...longitudes.filter((_, index) => index % lonStride === 0).map((lon) => ({
        position: point(lon, latitudeAnchor), text: formatGridLabel(lon, "longitude"), longitude: true,
      })),
      ...latitudes.filter((_, index) => index % latStride === 0).map((lat) => ({
        position: point(longitudeAnchor, lat), text: formatGridLabel(lat, "latitude"), longitude: false,
      })),
    ];
    return { interval, centerLon, centerLat, span, lines, labels, opacity, targetOpacity: 1 };
  }

  render(width: number, height: number, cameraWidth: number, pixelRatio: number): void {
    const context = this.context;
    const { Cesium, scene, canvas, screenPoint } = this;
    const { camera } = scene;
    const frustum = camera.frustum;
    if (!context || !(frustum instanceof Cesium.PerspectiveFrustum)) return;

    const rasterWidth = Math.max(1, Math.round(width * pixelRatio));
    const rasterHeight = Math.max(1, Math.round(height * pixelRatio));
    if (canvas.width !== rasterWidth || canvas.height !== rasterHeight) {
      canvas.width = rasterWidth;
      canvas.height = rasterHeight;
      this.needsDraw = true;
    }
    const lens = frustum.fovy ?? Cesium.Math.PI_OVER_THREE;
    if (
      !this.needsDraw && lens === this.lastLens && cameraWidth === this.lastCanvasWidth &&
      Cesium.Matrix4.equals(this.viewMatrix, camera.viewMatrix)
    ) return;
    Cesium.Matrix4.clone(camera.viewMatrix, this.viewMatrix);
    this.lastLens = lens;
    this.lastCanvasWidth = cameraWidth;
    this.needsDraw = false;

    const centerX = cameraWidth * 0.5;
    const centerY = height * 0.5;
    const focalLength = centerY / Math.tan(lens * 0.5);
    const { positionWC: eye, directionWC: forward, rightWC: right, upWC: up } = camera;
    const ellipsoid = scene.globe.ellipsoid;
    const inverseRadiiSquared = ellipsoid.oneOverRadiiSquared;
    const horizonX = eye.x * inverseRadiiSquared.x;
    const horizonY = eye.y * inverseRadiiSquared.y;
    const horizonZ = eye.z * inverseRadiiSquared.z;
    const near = frustum.near ?? 1;
    const labelMargin = Math.min(0.29, (camera.positionCartographic.height / ellipsoid.maximumRadius) * 0.13);

    // Same 3D perspective as the Cesium canvas, including its right overscan.
    // The scaled ellipsoid facing test hides the back side without reading a
    // GPU depth buffer or allowing the print passes to soften these graphics.
    const project = (point: Cartesian3, margin: number) => {
      if (point.x * horizonX + point.y * horizonY + point.z * horizonZ <= 1 + margin) return false;
      const x = point.x - eye.x;
      const y = point.y - eye.y;
      const z = point.z - eye.z;
      const depth = x * forward.x + y * forward.y + z * forward.z;
      if (depth <= near) return false;
      screenPoint.x = centerX + focalLength * (x * right.x + y * right.y + z * right.z) / depth;
      screenPoint.y = centerY - focalLength * (x * up.x + y * up.y + z * up.z) / depth;
      return true;
    };

    context.setTransform(rasterWidth / width, 0, 0, rasterHeight / height, 0, 0);
    context.clearRect(0, 0, width, height);
    context.lineJoin = "round";
    for (const layer of this.layers) {
      if (layer.opacity <= 0.008) continue;
      context.beginPath();
      for (const line of layer.lines) {
        let connected = false;
        for (const point of line) {
          if (!project(point, 0)) {
            connected = false;
            continue;
          }
          if (connected) context.lineTo(screenPoint.x, screenPoint.y);
          else context.moveTo(screenPoint.x, screenPoint.y);
          connected = true;
        }
      }
      context.lineWidth = grid.lineWidth + 0.42;
      context.strokeStyle = grid.labelOutlineColor;
      context.globalAlpha = layer.opacity * 0.19;
      context.stroke();
      context.lineWidth = grid.lineWidth;
      context.strokeStyle = grid.lineColor;
      context.globalAlpha = layer.opacity * grid.lineOpacity;
      context.stroke();
    }

    const occupied: LabelBounds[] = [];
    const layersByVisibility = [...this.layers].sort((a, b) => b.opacity - a.opacity);
    for (const layer of layersByVisibility) {
      if (layer.opacity < 0.08) continue;
      for (const label of layer.labels) {
        if (!project(label.position, labelMargin)) continue;
        const direction = label.longitude ? 1 : -1;
        const x = screenPoint.x + direction * 6;
        const y = screenPoint.y - direction * 4;
        this.drawLabel(context, label.text, x, y, width, height, occupied, {
          size: grid.labelSize,
          opacity: layer.opacity,
          rightAligned: !label.longitude,
          below: !label.longitude,
        });
      }
    }

    // These ticks report the ellipsoid intersection at the marked crossing
    // of the secondary *screen* grid, rather than implying its axes are meridians.
    if (width >= 600) {
      for (const [column, row] of grid.screenSamples) {
        const x = width * column / grid.screenColumns;
        const y = height * row / grid.screenRows;
        screenPoint.x = x;
        screenPoint.y = y;
        const ground = camera.pickEllipsoid(screenPoint, ellipsoid, this.groundPoint);
        if (!ground) continue;
        const location = ellipsoid.cartesianToCartographic(ground);
        const label = `${formatLatitude(Cesium.Math.toDegrees(location.latitude))} ${formatLongitude(Cesium.Math.toDegrees(location.longitude))}`;
        if (this.drawLabel(context, label, x + 7, y - 5, width, height, occupied, {
          size: grid.screenLabelSize, opacity: 0.67, rightAligned: false, below: false,
        })) {
          context.beginPath();
          context.moveTo(x - 3, y);
          context.lineTo(x + 3, y);
          context.moveTo(x, y - 3);
          context.lineTo(x, y + 3);
          context.strokeStyle = grid.lineColor;
          context.lineWidth = 0.6;
          context.globalAlpha = 0.66;
          context.stroke();
        }
      }
    }
    context.globalAlpha = 1;
  }

  private drawLabel(
    context: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    viewportWidth: number,
    viewportHeight: number,
    occupied: LabelBounds[],
    options: { size: number; opacity: number; rightAligned: boolean; below: boolean },
  ): boolean {
    const { size, opacity, rightAligned, below } = options;
    // Allow room beyond IBM Plex Mono's 0.6 em advance for the outline.
    const width = text.length * size * 0.66;
    const height = size * 1.25;
    const left = rightAligned ? x - width : x;
    const top = below ? y : y - height;
    const gap = grid.labelClearance;
    const bounds = {
      left: left - gap, right: left + width + gap,
      top: top - gap, bottom: top + height + gap,
    };
    if (
      bounds.left < 0 || bounds.right > viewportWidth ||
      bounds.top < 0 || bounds.bottom > viewportHeight ||
      occupied.some((other) => other.left < bounds.right && other.right > bounds.left &&
        other.top < bounds.bottom && other.bottom > bounds.top)
    ) return false;

    occupied.push(bounds);
    context.font = `500 ${size}px ${this.labelFont}`;
    context.textAlign = rightAligned ? "right" : "left";
    context.textBaseline = below ? "top" : "bottom";
    context.lineWidth = grid.labelOutlineWidth;
    context.strokeStyle = grid.labelOutlineColor;
    context.globalAlpha = grid.labelOutlineOpacity * opacity;
    context.strokeText(text, x, y);
    context.fillStyle = grid.labelColor;
    context.globalAlpha = grid.labelOpacity * opacity;
    context.fillText(text, x, y);
    return true;
  }

  destroy(): void {
    this.canvas.width = this.canvas.height = 1;
    this.layers.length = 0;
  }
}
