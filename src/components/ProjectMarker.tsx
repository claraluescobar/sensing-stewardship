"use client";

import { forwardRef } from "react";
import type { Project } from "@/config/project";

type ProjectMarkerProps = {
  project: Project;
  onSelect: (project: Project) => void;
  disabled?: boolean;
};

const ProjectMarker = forwardRef<HTMLDivElement, ProjectMarkerProps>(
  function ProjectMarker({ project, onSelect, disabled = false }, ref) {
    return (
      <div
        ref={ref}
        className="project-marker"
        data-visible="false"
      >
        <button
          type="button"
          className="marker-star"
          aria-label={`${project.name} — ${project.location}. Enter project.`}
          onClick={() => onSelect(project)}
          disabled={disabled}
        >
          <svg
            className="marker-glyph"
            viewBox="0 0 48 48"
            aria-hidden="true"
            focusable="false"
          >
            <defs>
              <linearGradient id="star-silver" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="var(--star-light)" />
                <stop offset="48%" stopColor="var(--star-mid)" />
                <stop offset="100%" stopColor="var(--star-shade)" />
              </linearGradient>
            </defs>
            <path
              d="M24 1 C25.2 14.8 33.2 22.8 47 24 C33.2 25.2 25.2 33.2 24 47 C22.8 33.2 14.8 25.2 1 24 C14.8 22.8 22.8 14.8 24 1 Z"
              fill="url(#star-silver)"
            />
          </svg>
        </button>

        <div className="marker-annotation">
          <span className="marker-leader" aria-hidden="true" />
          <div className="marker-annotation-text">
            <span className="marker-kicker">{project.kicker}</span>
            <span className="marker-place">{project.location}</span>
          </div>
        </div>

        <div className="marker-preview" aria-hidden="true">
          <span className="preview-meta">Case study 01 · Research prototype</span>
          <h2 className="preview-title">{project.name}</h2>
          <p className="preview-body">{project.preview}</p>
          <span className="preview-enter">
            Enter project <span aria-hidden="true">↗</span>
          </span>
        </div>
      </div>
    );
  },
);

export default ProjectMarker;
