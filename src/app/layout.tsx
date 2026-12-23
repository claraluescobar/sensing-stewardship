import type { CSSProperties } from "react";
import type { Metadata } from "next";
import { IBM_Plex_Mono, Space_Grotesk } from "next/font/google";
import { VISUALS } from "@/config/visuals";
import "./globals.css";

const sans = Space_Grotesk({
  variable: "--font-grotesk",
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
});

const mono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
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
  "--grid-major": `rgba(36, 38, 36, ${VISUALS.grid.screenMajorOpacity})`,
  "--grid-minor": `rgba(36, 38, 36, ${VISUALS.grid.screenMinorOpacity})`,
  "--grid-columns": VISUALS.grid.screenColumns,
  "--grid-rows": VISUALS.grid.screenRows,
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
      className={`${sans.variable} ${mono.variable}`}
      style={themeStyle}
      suppressHydrationWarning
    >
      <body>{children}</body>
    </html>
  );
}
