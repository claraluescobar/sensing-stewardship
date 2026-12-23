import { notFound } from "next/navigation";
import Exhibition from "@/components/amphibious/Exhibition";

export default function EditorPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Exhibition editor />;
}
