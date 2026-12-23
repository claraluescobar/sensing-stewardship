import type { Metadata } from "next";
import Exhibition from "@/components/amphibious/Exhibition";
import { exhibition } from "@/config/amphibious/content";

export const metadata: Metadata = {
  title: `${exhibition.title} (research prototype) — Sensing Stewardship`,
  description: `Research prototype. ${exhibition.introduction}`,
};

export default function AmphibiousPage() {
  return <Exhibition />;
}
