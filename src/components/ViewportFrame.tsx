import type { ViewInfo } from "./GlobeCanvas";
import {
  formatAltitude,
  formatHeading,
  formatLatitude,
  formatLongitude,
} from "@/lib/geo";

type ViewportFrameProps = {
  viewInfo: ViewInfo | null;
};

export default function ViewportFrame({ viewInfo }: ViewportFrameProps) {
  return (
    <div className="viewport-frame" aria-hidden="true">
      <div className="viewport-grid" />

      <div className="viewport-readout viewport-readout-left">
        <span className="readout-heading">Focal point</span>
        <span className="readout-item">
          <span className="readout-label">Latitude</span>{" "}
          <span className="readout-value">
            {viewInfo?.focalValid ? formatLatitude(viewInfo.focalLat) : "—"}
          </span>
        </span>
        <span className="readout-item">
          <span className="readout-label">Longitude</span>{" "}
          <span className="readout-value">
            {viewInfo?.focalValid ? formatLongitude(viewInfo.focalLon) : "—"}
          </span>
        </span>
      </div>

      <div className="viewport-readout viewport-readout-right">
        <span className="readout-heading">Camera</span>
        <span className="readout-item">
          <span className="readout-label">Altitude</span>{" "}
          <span className="readout-value">
            {viewInfo ? formatAltitude(viewInfo.height) : "—"}
          </span>
        </span>
        <span className="readout-item">
          <span className="readout-label">Heading</span>{" "}
          <span className="readout-value">
            {viewInfo ? formatHeading(viewInfo.heading) : "—"}
          </span>
        </span>
        <span className="readout-item">
          <span className="readout-label">Grid interval</span>{" "}
          <span className="readout-value">
            {viewInfo ? `${viewInfo.interval}°` : "—"}
          </span>
        </span>
      </div>
    </div>
  );
}
