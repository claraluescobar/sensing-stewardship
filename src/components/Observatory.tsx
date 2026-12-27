"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LA_MILAGROSA, type Project } from "@/config/project";
import { CASE_STUDIES } from "@/config/caseStudies";
import GlobeCanvas, { type GlobeHandle, type ViewInfo } from "./GlobeCanvas";
import InterfaceOverlay from "./InterfaceOverlay";
import LoadingVeil from "./LoadingVeil";
import ProjectMarker from "./ProjectMarker";
import ViewportFrame from "./ViewportFrame";
import WebGLFallback from "./WebGLFallback";
import { useAmbientAudio } from "@/hooks/useAmbientAudio";

type ObservatoryStatus = "loading" | "ready" | "unsupported";

export default function Observatory() {
  const router = useRouter();
  const project = LA_MILAGROSA;
  const [status, setStatus] = useState<ObservatoryStatus>("loading");
  const [viewInfo, setViewInfo] = useState<ViewInfo | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [descending, setDescending] = useState(false);
  const globeRef = useRef<GlobeHandle>(null);
  const markerRef = useRef<HTMLDivElement>(null);
  const navigationTimerRef = useRef<number | null>(null);
  const descentTimerRef = useRef<number | null>(null);
  const transitionInProgress = useRef(false);
  const { soundOn, toggleSound } = useAmbientAudio();

  useEffect(() => {
    return () => {
      if (navigationTimerRef.current !== null) {
        window.clearTimeout(navigationTimerRef.current);
      }
      if (descentTimerRef.current !== null) {
        window.clearTimeout(descentTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!aboutOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAboutOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [aboutOpen]);

  const handleReady = useCallback(() => {
    setStatus((current) => (current === "unsupported" ? current : "ready"));
  }, []);

  const handleUnsupported = useCallback(() => {
    setStatus("unsupported");
  }, []);

  const handleViewInfo = useCallback((info: ViewInfo) => {
    setViewInfo(info);
  }, []);

  const handleResetView = useCallback(() => {
    if (transitionInProgress.current) return;
    setAboutOpen(false);
    void globeRef.current?.resetView();
  }, []);

  const leaveForProject = useCallback(
    (target: Project) => {
      setLeaving(true);
      if (navigationTimerRef.current !== null) {
        window.clearTimeout(navigationTimerRef.current);
      }
      navigationTimerRef.current = window.setTimeout(() => {
        router.push(`/projects/${target.slug}`);
      }, 1_450);
    },
    [router],
  );

  const handleSelectProject = useCallback(
    async (target: Project) => {
      if (transitionInProgress.current) {
        return;
      }
      transitionInProgress.current = true;
      setAboutOpen(false);
      router.prefetch(`/projects/${target.slug}`);

      if (status === "unsupported") {
        leaveForProject(target);
        return;
      }

      descentTimerRef.current = window.setTimeout(() => {
        setDescending(true);
      }, Math.max(0, target.camera.duration * 1000 - 1700));
      const focused = await globeRef.current?.focusProject(target);
      window.clearTimeout(descentTimerRef.current);
      if (!focused) {
        setDescending(false);
        transitionInProgress.current = false;
        return;
      }
      leaveForProject(target);
    },
    [leaveForProject, router, status],
  );

  return (
    <main
      className={`observatory ${status === "ready" ? "is-ready" : ""} ${
        leaving ? "is-leaving" : ""
      } ${aboutOpen ? "is-about-open" : ""}`}
    >
      <div className="viewport-grid-field" aria-hidden="true">
        <div className="viewport-grid" />
      </div>
      {status !== "unsupported" ? (
        <>
          <GlobeCanvas
            ref={globeRef}
            project={project}
            markerRef={markerRef}
            onReady={handleReady}
            onUnsupported={handleUnsupported}
            onViewInfo={handleViewInfo}
          />
          <ProjectMarker
            ref={markerRef}
            project={project}
            onSelect={handleSelectProject}
            disabled={leaving || descending}
          />
        </>
      ) : (
        <WebGLFallback project={project} onSelect={handleSelectProject} />
      )}

      <div
        className="mineral-surface"
        data-visible={status !== "loading"}
        aria-hidden="true"
      />
      <ViewportFrame viewInfo={viewInfo} />
      <InterfaceOverlay
        ready={status !== "loading"}
        aboutOpen={aboutOpen}
        soundOn={soundOn}
        caseStudies={CASE_STUDIES}
        onSelectProject={handleSelectProject}
        onToggleAbout={() => setAboutOpen((open) => !open)}
        onResetView={handleResetView}
        onToggleSound={() => {
          void toggleSound();
        }}
      />
      <LoadingVeil
        loading={status === "loading"}
        leaving={leaving || descending}
      />
    </main>
  );
}
