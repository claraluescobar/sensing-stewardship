import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { CaseStudyNavigationItem } from "@/config/caseStudies";
import type { Project } from "@/config/project";

const TITLE_COLUMNS = [
  { word: "SENSING" },
  { word: "STEWARDSHIP" },
] as const;

const ABOUT_TITLE_COLUMNS = ["A PLANETARY", "OBSERVATORY OF CARE"].map((line) =>
  Array.from(line),
);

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
  ready: boolean;
  aboutOpen: boolean;
  soundOn: boolean;
  caseStudies: CaseStudyNavigationItem[];
  onSelectProject: (project: Project) => void;
  onToggleAbout: () => void;
  onResetView: () => void;
  onToggleSound: () => void;
};

export default function InterfaceOverlay({
  ready,
  aboutOpen,
  caseStudies,
  onSelectProject,
  onToggleAbout,
  onResetView,
}: InterfaceOverlayProps) {
  const [casesOpen, setCasesOpen] = useState(false);
  const [aboutScroll, setAboutScroll] = useState({
    scrollable: false,
    fadeTop: false,
    fadeBottom: false,
  });
  const caseMenuRef = useRef<HTMLDivElement>(null);
  const aboutCopyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aboutOpen) return;
    const element = aboutCopyRef.current;
    if (!element) return;
    element.scrollTop = 0;
    let frame = 0;
    const measure = () => {
      const scrollable = element.scrollHeight > element.clientHeight + 1;
      const atTop = element.scrollTop <= 1;
      const atBottom =
        element.scrollTop + element.clientHeight >= element.scrollHeight - 1;
      const next = {
        scrollable,
        fadeTop: scrollable && !atTop,
        fadeBottom: scrollable && !atBottom,
      };
      setAboutScroll((previous) =>
        previous.scrollable === next.scrollable &&
        previous.fadeTop === next.fadeTop &&
        previous.fadeBottom === next.fadeBottom
          ? previous
          : next,
      );
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    schedule();
    element.addEventListener("scroll", schedule, { passive: true });
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    window.addEventListener("resize", schedule);
    void document.fonts?.ready.then(schedule).catch(() => {});
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener("scroll", schedule);
      observer.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, [aboutOpen]);

  useEffect(() => {
    if (!casesOpen) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (
        caseMenuRef.current &&
        !caseMenuRef.current.contains(event.target as Node)
      ) {
        setCasesOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setCasesOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [casesOpen]);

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
        <button
          type="button"
          className="nav-link"
          onClick={() => {
            setCasesOpen(false);
            onResetView();
          }}
        >
          Observatory
        </button>
        <div className="nav-case-studies" ref={caseMenuRef}>
          <button
            type="button"
            className="nav-link"
            onClick={() => setCasesOpen((open) => !open)}
            aria-expanded={casesOpen}
            aria-controls="case-studies-menu"
          >
            Case Studies
          </button>
          <div
            id="case-studies-menu"
            className={`case-menu ${casesOpen ? "is-open" : ""}`}
            role="menu"
            aria-label="Case studies"
            aria-hidden={!casesOpen}
          >
            {caseStudies.map((item) => (
              <button
                key={item.id}
                type="button"
                className="case-menu-item"
                role="menuitem"
                tabIndex={casesOpen ? 0 : -1}
                onClick={() => {
                  setCasesOpen(false);
                  onSelectProject(item.project);
                }}
              >
                <span className="case-menu-title">{item.title}</span>
                <span className="case-menu-location">{item.location}</span>
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          className="nav-link"
          onClick={() => {
            setCasesOpen(false);
            onToggleAbout();
          }}
          aria-expanded={aboutOpen}
          aria-controls="about-panel"
        >
          About
        </button>
      </nav>

      <p className="globe-attribution">
        <a href="https://cloudless.eox.at" target="_blank" rel="noreferrer">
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
        <button
          type="button"
          className="about-close nav-link"
          onClick={onToggleAbout}
          aria-label="Close about"
        >
          Close
        </button>
        <div className="about-scroll">
          <div className="about-grid">
            <header className="about-lead">
              <h2 className="about-title">
                <span className="sr-only">
                  A planetary observatory of care
                </span>
                <span className="about-title-stack" aria-hidden="true">
                  {ABOUT_TITLE_COLUMNS.map((letters, columnIndex) => (
                    <span className="about-title-column" key={columnIndex}>
                      {letters.map((letter, index) =>
                        letter === " " ? (
                          <span
                            className="about-title-space"
                            key={`space-${index}`}
                          />
                        ) : (
                          <span className="about-title-letter" key={index}>
                            {letter}
                          </span>
                        ),
                      )}
                    </span>
                  ))}
                </span>
              </h2>
            </header>
            <div
              ref={aboutCopyRef}
              className={`about-copy${aboutScroll.scrollable ? " is-scrollable" : ""}${aboutScroll.fadeTop ? " has-fade-top" : ""}${aboutScroll.fadeBottom ? " has-fade-bottom" : ""}`}
              tabIndex={aboutOpen ? 0 : -1}
            >
              <p className="about-body">
                Beneath the global ecological crisis lies a more fundamental
                problem: the separation of culture from ecology.
              </p>
              <p className="about-body">
                Ecological stewardship recognises humanity’s capacity and
                responsibility to sustain and regenerate ecosystems. Indigenous
                Peoples represent approximately 6% of humanity but manage or
                hold rights over more than a quarter of global land, overlapping
                with around 40% of terrestrial protected areas and ecologically
                intact landscapes.
              </p>
              <p className="about-body">
                Sensing Stewardship is an open-source planetary observatory
                investigating relationships between human stewardship and
                ecosystem health.
              </p>
              <p className="about-body">
                Through selected case studies, the project investigates
                stewardship practices spatially, quantitatively and temporally,
                integrating Earth observation, environmental datasets and
                situated knowledge into interactive, multiscale visualisations.
              </p>
              <p className="about-body">
                Experimental three-dimensional environments reveal the spatial
                intelligence, living processes and beauty of landscapes shaped
                by ecological stewardship. Spatially contextualised interviews
                and participatory annotation connect scientific observations
                with community-authorised knowledge, exposing sensing
                limitations, uncertainties and alternative interpretations.
              </p>
              <p className="about-body">
                By investigating ecological performance, limitations and
                adaptability, the observatory seeks to inform conservation
                policies, environmental management and regenerative landscape
                design, while providing evidence to support biocultural rights,
                Indigenous territorial rights and the rights of nature.
              </p>
              <p className="about-body">
                Conceived as a collectively expandable body of knowledge, the
                observatory seeks to translate generations of ecological
                intelligence into new forms of stewardship adapted to an
                increasingly urbanised planet.
              </p>
              <div className="about-meta">
                <span>
                  Imagery —{" "}
                  <a
                    href="https://cloudless.eox.at"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Sentinel-2 cloudless 2020 © EOX IT Services GmbH
                  </a>{" "}
                  (contains modified Copernicus Sentinel data 2020), CC BY-NC-SA
                  4.0;{" "}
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
                  Globe — CesiumJS (Apache-2.0); exhibition scenes — Three.js
                  (MIT)
                </span>
                <span>
                  Typefaces — Cormorant Garamond and Tenor Sans (SIL OFL 1.1)
                </span>
              </div>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
