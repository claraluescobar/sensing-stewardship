import Link from "next/link";
import { assetProvenanceLabels, assets } from "@/config/amphibious/assets";
import { exhibition, PROJECT_PATH, sources } from "@/config/amphibious/content";

export const metadata = { title: "Knowledge, contributors & sources — Amphibious Territories" };

export default function SourcesPage() {
  return <main className="am-sources">
    <nav><Link href={PROJECT_PATH}>← Return to the exhibition</Link></nav>
    <p className="am-index">{exhibition.index}</p>
    <h1>Knowledge, contributors &amp; sources</h1>
    <p>{exhibition.location}</p>
    <p className="am-sources-method">
      <strong>Method and limits.</strong> {exhibition.reconstructionNotice}. The 3D forest, animal movements, seasonal water cycle and organism models are illustrative reconstructions, not field observations or measurements at Yahuarcaca. Organism placements and the simulated water cycle do not establish local occurrence, abundance or exact timing; the ecological calendar and cited sources describe approximate seasonal patterns that vary between years.
    </p>
    {sources.map(group => {
      const entries = group.title === "3D asset creators and licences"
        ? [...group.entries, ...Object.values(assets)
          .filter(asset => asset.path && ["glb", "gltf", "ply", "image"].includes(asset.format))
          .map(asset => ({
            id: asset.id,
            title: asset.creator || asset.id,
            note: [asset.licence || "Licence pending confirmation.", asset.provenance && assetProvenanceLabels[asset.provenance], asset.note]
              .filter(Boolean).join(" · "),
          }))]
        : group.entries;
      if (entries.length === 0 && !group.description) return null;
      return <section key={group.title}>
        <h2>{group.title}</h2>
        {group.description && <p>{group.description}</p>}
        {entries.map(source => <article id={source.id} key={source.id}>
          {"portrait" in source && source.portrait && (
            // eslint-disable-next-line @next/next/no-img-element -- approved portraits may be hosted externally
            <img src={source.portrait} alt={source.title} loading="lazy" />
          )}
          {source.title && <h3>{"href" in source && source.href && !("publicationTitle" in source && source.publicationTitle) ? <a href={source.href}>{source.title} ↗</a> : source.title}</h3>}
          {"publicationTitle" in source && source.publicationTitle && <p><em>{source.publicationTitle}</em></p>}
          {"supplementaryTitle" in source && source.supplementaryTitle && <p>Supplementary material: <em>{source.supplementaryTitle}</em></p>}
          {"citation" in source && source.citation && <p>{source.citation}</p>}
          {"affiliation" in source && source.affiliation && <p>{source.affiliation}</p>}
          {"biography" in source && source.biography && <p>{source.biography}</p>}
          {"approvedQuote" in source && source.approvedQuote && <blockquote>{source.approvedQuote}</blockquote>}
          {source.note && <p>{source.note}</p>}
          {"publicationTitle" in source && source.publicationTitle && source.href && <p><a href={source.href}>{source.linkLabel ?? "View source"} ↗</a></p>}
        </article>)}
      </section>;
    })}
  </main>;
}
