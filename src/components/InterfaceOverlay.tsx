import type { CSSProperties } from "react";
import type { Project } from "@/config/project";
import type { ViewInfo } from "./GlobeCanvas";

const TITLE_COLUMNS = [
  { word: "SENSING" },
  { word: "STEWARDSHIP" },
] as const;

const HORIZONTAL_GUIDES = [
  { count: 7, rows: [0, 3, 6] },
  { count: 11, rows: [0, 4, 7, 10] },
].flatMap(({ count, rows }) => rows.map((row) => ({ count, row })));

const VERTICAL_GUIDES: CSSProperties[] = [
  { left: 0 },
  { left: "calc(var(--identity-column-width) / 2)" },
  { left: "calc(50% - var(--identity-gap) / 2)" },
  { left: "calc(100% - var(--identity-column-width) / 2)" },
  { right: 0 },
];

type InterfaceOverlayProps = {
  project: Project;
  viewInfo: ViewInfo | null;
  ready: boolean;
  aboutOpen: boolean;
  soundOn: boolean;
  onToggleAbout: () => void;
  onResetView: () => void;
  onToggleSound: () => void;
};

export default function InterfaceOverlay({
  project,
  viewInfo,
  ready,
  aboutOpen,
  onToggleAbout,
  onResetView,
}: InterfaceOverlayProps) {
  return (
    <div className={`interface-overlay ${ready ? "is-ready" : ""}`}>
      <header className="identity">
        <h1 className="identity-title">
          <span className="sr-only">Sensing Stewardship</span>
          <span className="identity-columns" aria-hidden="true">
            {TITLE_COLUMNS.map(({ word }) => (
              <span
                className="identity-column"
                key={word}
                style={{ "--letter-count": word.length } as CSSProperties}
              >
                {Array.from(word, (letter, index) => (
                  <span className="identity-letter" key={index}>
                    {letter}
                  </span>
                ))}
              </span>
            ))}
          </span>
          <span className="identity-construction" aria-hidden="true">
            {HORIZONTAL_GUIDES.map(({ count, row }) => (
              <span
                className="title-guide title-guide-horizontal"
                key={`h-${count}-${row}`}
                style={{ gridRow: row + 1 }}
              />
            ))}
            {VERTICAL_GUIDES.map((position, index) => (
              <span
                className="title-guide title-guide-vertical"
                key={`v-${index}`}
                style={position}
              />
            ))}
          </span>
        </h1>
        <p className="identity-subtitle">
          <span className="identity-subtitle-rule" aria-hidden="true" />
          A planetary observatory of care
        </p>
      </header>

      <nav className="primary-nav" aria-label="Primary">
        <button type="button" className="nav-link" onClick={onResetView}>
          Observatory
        </button>
        <button
          type="button"
          className="nav-link"
          onClick={onToggleAbout}
          aria-expanded={aboutOpen}
          aria-controls="about-panel"
        >
          About
        </button>
      </nav>

      <p className="globe-attribution">
        <a
          href="https://cloudless.eox.at"
          target="_blank"
          rel="noreferrer"
        >
          Sentinel-2 cloudless 2020 © EOX IT Services GmbH
        </a>{" "}
        · CC BY-NC-SA 4.0 ·{" "}
        <a
          href="https://www.naturalearthdata.com/"
          target="_blank"
          rel="noreferrer"
        >
          Natural Earth
        </a>
      </p>

      <aside
        id="about-panel"
        className={`about-panel ${aboutOpen ? "is-open" : ""}`}
        aria-hidden={!aboutOpen}
        aria-label="About Sensing Stewardship"
      >
        <span className="about-kicker">About the observatory</span>
        <h2 className="about-title">A planetary observatory of care</h2>
        <p className="about-body">
          Sensing Stewardship is an experimental observatory tracing the
          relationship between human stewardship and ecosystem health. It
          gathers situated field practices as coordinates on a living globe —
          not a dashboard, but a place to look closely.
        </p>
        <p className="about-body">
          The first case study, {project.name}, is located near Leticia in the
          Colombian Amazon, within the floodplain territories of Yahuarcaca.
          The observatory and its Amphibious Territories exhibition are
          research prototypes; reflections, reconstructions and seasonal
          notes are illustrative until verified sources are published.
        </p>
        <div className="about-meta">
          <span>Case study 01 — {project.name}</span>
          <span>{project.kicker}</span>
          <span>{project.location}</span>
          <span>
            Coordinates approximate ·{" "}
            {viewInfo
              ? `${viewInfo.interval}° graticule active`
              : "configurable"}
          </span>
          <span>
            Imagery —{" "}
            <a
              href="https://cloudless.eox.at"
              target="_blank"
              rel="noreferrer"
            >
              Sentinel-2 cloudless 2020 © EOX IT Services GmbH
            </a>{" "}
            (contains modified Copernicus Sentinel data 2020), CC BY-NC-SA 4.0;{" "}
            <a
              href="https://www.naturalearthdata.com/"
              target="_blank"
              rel="noreferrer"
            >
              Natural Earth II
            </a>{" "}
            (public domain)
          </span>
          <span>
            Ocean mask — Natural Earth (public domain); reflections are
            illustrative
          </span>
          <span>
            Globe — CesiumJS (Apache-2.0); exhibition scenes — Three.js (MIT)
          </span>
          <span>
            Typefaces — Cormorant Garamond and Tenor Sans (SIL OFL 1.1)
          </span>
        </div>
        <button
          type="button"
          className="about-close nav-link"
          onClick={onToggleAbout}
        >
          Close
        </button>
      </aside>
    </div>
  );
}
