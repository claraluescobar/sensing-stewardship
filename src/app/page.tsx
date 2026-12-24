import type { CSSProperties } from "react";
import Observatory from "@/components/Observatory";
import { VISUALS } from "@/config/visuals";

const artDirection = {
  "--identity-font": VISUALS.typography.titleFamily,
  "--identity-weight": VISUALS.typography.titleWeight,
  "--identity-size": VISUALS.typography.titleSize,
  "--identity-leading": VISUALS.typography.titleLeading,
  "--identity-gap": VISUALS.typography.titleColumnGap,
  "--identity-row-gap": VISUALS.typography.titleRowGap,
  "--identity-column-width": VISUALS.typography.titleColumnWidth,
  "--identity-inset": VISUALS.typography.titleVerticalInset,
  "--globe-overscan": VISUALS.globe.overscan,
  "--globe-portrait-overscan": VISUALS.globe.portraitOverscan,
  "--marker-leader-length": VISUALS.marker.leaderLength,
  "--marker-leader-opacity": VISUALS.marker.leaderOpacity,
} as CSSProperties;

export default function Home() {
  return (
    <div style={artDirection}>
      <Observatory />
    </div>
  );
}
