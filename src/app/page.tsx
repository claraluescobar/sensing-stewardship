import type { CSSProperties } from "react";
import { Geist } from "next/font/google";
import Observatory from "@/components/Observatory";
import { VISUALS } from "@/config/visuals";

const titleFont = Geist({
  weight: "200",
  subsets: ["latin"],
  variable: "--font-observatory-title",
  display: "swap",
});

const artDirection = {
  "--identity-font": VISUALS.typography.titleFamily,
  "--identity-weight": VISUALS.typography.titleWeight,
  "--identity-size": VISUALS.typography.titleSize,
  "--identity-leading": VISUALS.typography.titleLeading,
  "--identity-gap": VISUALS.typography.titleColumnGap,
  "--globe-overscan": VISUALS.globe.overscan,
  "--globe-portrait-overscan": VISUALS.globe.portraitOverscan,
  "--marker-leader-length": VISUALS.marker.leaderLength,
  "--marker-leader-opacity": VISUALS.marker.leaderOpacity,
} as CSSProperties;

export default function Home() {
  return (
    <div className={titleFont.variable} style={artDirection}>
      <Observatory />
    </div>
  );
}
