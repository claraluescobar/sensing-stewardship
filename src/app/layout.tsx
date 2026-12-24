import type { CSSProperties } from "react";
import type { Metadata } from "next";
import { Cormorant_Garamond, Tenor_Sans } from "next/font/google";
import { VISUALS } from "@/config/visuals";
import "./globals.css";

const sans = Tenor_Sans({
  variable: "--font-tenor-sans",
  subsets: ["latin"],
  weight: "400",
  display: "swap",
});

const titleFont = Cormorant_Garamond({
  weight: "300",
  style: "normal",
  subsets: ["latin"],
  variable: "--font-observatory-title",
  display: "swap",
});

const themeStyle = {
  "--backdrop": VISUALS.palette.backdrop,
  "--backdrop-deep": VISUALS.palette.backdropDeep,
  "--backdrop-light": VISUALS.palette.backdropLight,
  "--ink": VISUALS.palette.ink,
  "--ink-soft": VISUALS.palette.inkSoft,
  "--ink-muted": VISUALS.palette.inkMuted,
  "--ink-faint": VISUALS.palette.inkFaint,
  "--paper": VISUALS.palette.paper,
  "--star-light": VISUALS.palette.starLight,
  "--star-mid": VISUALS.palette.starMid,
  "--star-shade": VISUALS.palette.starShade,
  "--grid-major": `rgba(32, 39, 42, ${VISUALS.grid.screenMajorOpacity})`,
  "--grid-minor": `rgba(32, 39, 42, ${VISUALS.grid.screenMinorOpacity})`,
  "--grid-columns": VISUALS.grid.screenColumns,
  "--grid-rows": VISUALS.grid.screenRows,
  "--reticle-x": `${VISUALS.reticle.x * 100}%`,
  "--reticle-y": `${VISUALS.reticle.y * 100}%`,
} as CSSProperties;

export const metadata: Metadata = {
  title: "Sensing Stewardship — A planetary observatory of care",
  description:
    "An experimental planetary observatory exploring the relationship between human stewardship and ecosystem health.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${sans.variable} ${titleFont.variable}`}
      style={themeStyle}
      suppressHydrationWarning
    >
      <body>{children}</body>
    </html>
  );
}
