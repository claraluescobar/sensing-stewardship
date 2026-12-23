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
        <span className="readout-label">Centre</span>
        <span className="readout-value">
          {viewInfo
            ? `${formatLatitude(viewInfo.centerLat)}  ${formatLongitude(
                viewInfo.centerLon,
              )}`
            : "—"}
        </span>
      </div>

      <div className="viewport-readout viewport-readout-right">
        <span className="readout-item">
          <span className="readout-label">Alt</span>{" "}
          {viewInfo ? formatAltitude(viewInfo.height) : "—"}
        </span>
        <span className="readout-item">
          <span className="readout-label">Grid</span>{" "}
          {viewInfo ? `${viewInfo.interval}°` : "—"}
        </span>
        <span className="readout-item">
          <span className="readout-label">Hdg</span>{" "}
          {viewInfo ? formatHeading(viewInfo.heading) : "—"}
        </span>
      </div>
    </div>
  );
}
