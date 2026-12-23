import Link from "next/link";
import { assetProvenanceLabels, assets } from "@/config/amphibious/assets";
import { exhibition, PROJECT_PATH, sources } from "@/config/amphibious/content";

export const metadata = { title: "Knowledge, contributors & sources (research prototype) — Amphibious Territories" };

export default function SourcesPage() {
  return <main className="am-sources">
    <nav><Link href={PROJECT_PATH}>← Return to the exhibition</Link></nav>
    <p className="am-index">{exhibition.index} · {exhibition.prototypeNotice}</p>
    <h1>Knowledge, contributors &amp; sources</h1>
    <p>{exhibition.location}</p>
    <p className="am-prototype-notice">{exhibition.sourcesNotice}</p>
    {sources.map(group => {
      const entries = group.title === "3D asset creators and licences"
        ? [...group.entries, ...Object.values(assets)
          .filter(asset => asset.path && ["glb", "gltf", "ply"].includes(asset.format))
          .map(asset => ({
            id: asset.id,
            title: asset.creator || asset.id,
            note: [asset.licence || "Licence pending confirmation.", asset.provenance && assetProvenanceLabels[asset.provenance], asset.note]
              .filter(Boolean).join(" · "),
          }))]
        : group.entries;
      return <section key={group.title}>
        <h2>{group.title}</h2>
        {entries.length === 0 && <p>Documentation forthcoming.</p>}
        {entries.map(source => <article id={source.id} key={source.id}>
          {"portrait" in source && source.portrait && (
            // eslint-disable-next-line @next/next/no-img-element -- approved portraits may be hosted externally
            <img src={source.portrait} alt={source.title} loading="lazy" />
          )}
          <h3>{"href" in source && source.href ? <a href={source.href}>{source.title} ↗</a> : source.title}</h3>
          {"affiliation" in source && source.affiliation && <p>{source.affiliation}</p>}
          {"biography" in source && source.biography && <p>{source.biography}</p>}
          {"approvedQuote" in source && source.approvedQuote && <blockquote>{source.approvedQuote}</blockquote>}
          {source.note && <p>{source.note}</p>}
        </article>)}
      </section>;
    })}
  </main>;
}
