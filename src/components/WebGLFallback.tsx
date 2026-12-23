import type { Project } from "@/config/project";

type WebGLFallbackProps = {
  project: Project;
  onSelect: (project: Project) => void;
};

export default function WebGLFallback({
  project,
  onSelect,
}: WebGLFallbackProps) {
  return (
    <div className="fallback-stage">
      <div className="fallback-globe" aria-hidden="true">
        <svg viewBox="0 0 600 600" role="presentation">
          <defs>
            <radialGradient id="fallback-body" cx="38%" cy="32%" r="76%">
              <stop offset="0%" stopColor="#e4e5e1" stopOpacity="0.95" />
              <stop offset="40%" stopColor="#c0c2be" stopOpacity="0.9" />
              <stop offset="74%" stopColor="#969995" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#70736f" stopOpacity="0.96" />
            </radialGradient>
            <radialGradient id="fallback-halo" cx="50%" cy="50%" r="50%">
              <stop offset="55%" stopColor="#ecece8" stopOpacity="0.32" />
              <stop offset="78%" stopColor="#ecece8" stopOpacity="0.1" />
              <stop offset="100%" stopColor="#ecece8" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="fallback-shade" cx="30%" cy="24%" r="80%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.18" />
              <stop offset="55%" stopColor="#ffffff" stopOpacity="0" />
              <stop offset="100%" stopColor="#1c1e1c" stopOpacity="0.24" />
            </radialGradient>
          </defs>
          <circle cx="300" cy="300" r="285" fill="url(#fallback-halo)" />
          <circle cx="300" cy="300" r="222" fill="url(#fallback-body)" />
          <circle cx="300" cy="300" r="222" fill="url(#fallback-shade)" />
          <g
            fill="none"
            stroke="rgba(36,38,36,0.17)"
            strokeWidth="0.7"
          >
            <ellipse cx="300" cy="300" rx="222" ry="64" />
            <ellipse cx="300" cy="300" rx="222" ry="132" />
            <ellipse cx="300" cy="300" rx="222" ry="196" />
            <ellipse cx="300" cy="300" rx="72" ry="222" />
            <ellipse cx="300" cy="300" rx="140" ry="222" />
            <ellipse cx="300" cy="300" rx="200" ry="222" />
            <line x1="78" y1="300" x2="522" y2="300" />
            <line x1="300" y1="78" x2="300" y2="522" />
          </g>
        </svg>
        <div className="fallback-marker">
          <svg viewBox="0 0 48 48" aria-hidden="true">
            <path
              d="M24 1 C25.2 14.8 33.2 22.8 47 24 C33.2 25.2 25.2 33.2 24 47 C22.8 33.2 14.8 25.2 1 24 C14.8 22.8 22.8 14.8 24 1 Z"
              fill="#f2f2ee"
              stroke="rgba(36,38,36,0.2)"
              strokeWidth="0.7"
            />
          </svg>
          <div className="fallback-annotation">
            <span className="marker-kicker">{project.kicker}</span>
            <span className="marker-place">{project.location}</span>
          </div>
        </div>
      </div>

      <div className="fallback-message">
        <span className="fallback-kicker">Static observatory</span>
        <p>
          WebGL is unavailable in this browser, so the interactive globe cannot
          be rendered. The first case study remains accessible.
        </p>
        <button
          type="button"
          className="nav-link fallback-link"
          onClick={() => onSelect(project)}
        >
          Enter {project.name} ↗
        </button>
      </div>
    </div>
  );
}
