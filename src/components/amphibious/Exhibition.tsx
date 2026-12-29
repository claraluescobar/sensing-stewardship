"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { assets, soundLayers } from "@/config/amphibious/assets";
import { calendarMonths, exploreStartProgress, monthAt, phaseAt } from "@/config/amphibious/calendar";
import { exhibition, PROJECT_PATH } from "@/config/amphibious/content";
import { defaultScene, seasonalValue, type Vec3 } from "@/config/amphibious/scene";
import { createSound } from "@/lib/amphibious/sound";
import type { SpeciesAnnotation, WorldState } from "@/lib/amphibious/world";
import SceneEditor from "./SceneEditor";
import SatelliteView from "./SatelliteView";

const timelineMonths = Array.from({ length: 12 }, (_, index) => calendarMonths[monthAt(index / 12)]);
const GUIDED_SEASONAL_RATE = 3.9;
const GUIDED_CAMERA_RATE = 3;

const hydroWidth = 420;
const hydroHeight = 56;
const hydroPadding = 7;
const hydroSamples = Array.from({ length: 97 }, (_, index) => {
  const progress = index / 96;
  const level = seasonalValue(defaultScene.water.levels, progress);
  return `${(progress * hydroWidth).toFixed(2)},${(hydroHeight - hydroPadding - Math.max(0, Math.min(1, level)) * (hydroHeight - hydroPadding * 2)).toFixed(2)}`;
});
const hydroLine = `M${hydroSamples.join(" L")}`;
const hydroArea = `${hydroLine} L${hydroWidth},${hydroHeight} L0,${hydroHeight} Z`;

function TypedLine({ text, fraction }: { text: string; fraction: number }) {
  return <span className="am-typed">
    <span className="sr-only">{text}</span>
    <span aria-hidden="true">{Array.from(text).slice(0, Math.ceil(text.length * Math.max(0, fraction))).join("")}
      {fraction > 0 && fraction < 1 && <i />}
    </span>
  </span>;
}

type AnnotationNode = {
  root: HTMLDivElement;
  line: HTMLDivElement;
  label: HTMLDivElement;
  removeTimer?: number;
};

export default function Exhibition({ editor = false }: { editor?: boolean }) {
  const [config, setConfig] = useState(defaultScene);
  const [stage, setStage] = useState<"intro" | "film" | "guided" | "explore">(editor ? "explore" : "intro");
  const [ready, setReady] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [paused, setPaused] = useState(editor);
  const [selected, setSelected] = useState<string | null>(null);
  const [transform, setTransform] = useState<WorldState["transform"]>("translate");
  const [progress, setProgress] = useState(0);
  const [intro, setIntro] = useState(0);
  const [filmFailed, setFilmFailed] = useState(false);
  const [filmNeedsUnmute, setFilmNeedsUnmute] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(.65);
  const [underwater, setUnderwater] = useState(false);
  const [underwaterInviteDismissed, setUnderwaterInviteDismissed] = useState(false);
  const [satelliteOpen, setSatelliteOpen] = useState(false);
  const [exploreHint, setExploreHint] = useState(false);
  const guidedAutoEnded = useRef(false);
  const host = useRef<HTMLDivElement>(null);
  const filmVideo = useRef<HTMLVideoElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const timelineDragging = useRef(false);
  const annotationHost = useRef<HTMLDivElement>(null);
  const annotationNodes = useRef<Map<string, AnnotationNode>>(new Map());
  const sound = useRef<ReturnType<typeof createSound>>(undefined);
  const lastAudio = useRef(0);
  const camera = useRef<{ position: Vec3; target: Vec3 }>(config.camera[0]);
  const progressRef = useRef(0);
  const cameraProgressRef = useRef(0);
  const introTime = useRef(0);
  const state = useRef<WorldState>({ progress: 0, cameraProgress: 0, guided: !editor, paused: editor, selected: null, editor, transform, inspect: false, underwater: false, botanicalMode: "mesh", satelliteOpen: false });
  const worldActive = editor || stage === "guided" || stage === "explore";
  const guidedEnded = stage === "guided" && progress >= 0.9995;
  const showSources = editor || stage === "explore";
  const hasFilm = Boolean(assets.documentary.path) && !filmFailed;
  const hasSound = soundLayers.some(layer => Boolean(assets[layer.asset]?.path));

  useEffect(() => {
    state.current = {
      progress: progressRef.current,
      cameraProgress: cameraProgressRef.current,
      guided: stage !== "explore",
      paused,
      selected: editor ? selected : null,
      editor,
      transform,
      inspect: false,
      underwater,
      botanicalMode: "mesh",
      satelliteOpen,
    };
  }, [stage, paused, selected, editor, transform, underwater, satelliteOpen]);

  useEffect(() => {
    let savedMuted = false;
    let savedVolume = 0.65;
    try {
      const saved = localStorage.getItem("amphibious-sound");
      if (saved) {
        const stored = JSON.parse(saved);
        if (typeof stored.muted === "boolean") savedMuted = stored.muted;
        if (Number.isFinite(stored.volume)) savedVolume = Math.max(0, Math.min(1, stored.volume));
      }
    } catch {}
    requestAnimationFrame(() => {
      setMuted(savedMuted);
      setVolume(savedVolume);
    });
    if (!hasSound) return;
    const instance = createSound();
    sound.current = instance;
    if (!instance) return;
    instance.setVolume(savedVolume, savedMuted);
    // Try to begin fading in immediately; if the browser holds the context
    // suspended, the first user gesture unlocks it without restarting sources.
    instance.play();
    const unlock = () => instance.unlock();
    window.addEventListener("pointerdown", unlock, { capture: true });
    window.addEventListener("keydown", unlock);
    window.addEventListener("touchstart", unlock, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", unlock, { capture: true });
      window.removeEventListener("keydown", unlock);
      window.removeEventListener("touchstart", unlock);
      sound.current?.destroy();
      sound.current = undefined;
    };
  }, [hasSound]);

  useEffect(() => {
    sound.current?.setUnderwater(underwater);
  }, [underwater]);

  useEffect(() => {
    if (stage !== "explore" || editor) return;
    const dismiss = () => setExploreHint(false);
    const timer = window.setTimeout(dismiss, 6000);
    window.addEventListener("pointerdown", dismiss, { capture: true, once: true });
    window.addEventListener("wheel", dismiss, { passive: true, once: true });
    window.addEventListener("touchstart", dismiss, { passive: true, once: true });
    window.addEventListener("keydown", dismiss, { once: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", dismiss, { capture: true });
      window.removeEventListener("wheel", dismiss);
      window.removeEventListener("touchstart", dismiss);
      window.removeEventListener("keydown", dismiss);
    };
  }, [stage, editor]);

  // Spatial taxonomic annotations are imperative DOM nodes updated every frame
  // from projected 3D anchors, so moving fish and moths stay attached without
  // re-rendering the React interface.
  const renderAnnotations = useCallback((items: SpeciesAnnotation[]) => {
    const container = annotationHost.current;
    if (!container) return;
    const nodes = annotationNodes.current;
    const seen = new Set<string>();
    for (const item of items) {
      seen.add(item.id);
      let node = nodes.get(item.id);
      if (!node) {
        const root = document.createElement("div");
        root.className = "am-annotation";
        const line = document.createElement("div");
        line.className = "am-annotation-line";
        const label = document.createElement("div");
        label.className = "am-annotation-label";
        label.textContent = item.scientificName;
        root.append(line, label);
        container.append(root);
        node = { root, line, label };
        nodes.set(item.id, node);
      }
      if (node.removeTimer !== undefined) {
        window.clearTimeout(node.removeTimer);
        node.removeTimer = undefined;
      }
      node.root.style.opacity = item.opacity.toFixed(3);
      node.line.style.transform = `translate3d(${item.x.toFixed(1)}px, ${item.topY.toFixed(1)}px, 0)`;
      node.line.style.height = `${Math.max(0, item.baseY - item.topY).toFixed(1)}px`;
      node.label.style.transform = `translate3d(${item.x.toFixed(1)}px, ${(item.topY - 5).toFixed(1)}px, 0) translate(-50%, -100%)`;
    }
    for (const [id, node] of nodes) {
      if (seen.has(id)) continue;
      node.root.style.opacity = "0";
      if (node.removeTimer === undefined) {
        node.removeTimer = window.setTimeout(() => {
          const current = nodes.get(id);
          if (current === node && current.root.style.opacity === "0") {
            current.root.remove();
            nodes.delete(id);
          }
        }, 480);
      }
    }
  }, []);

  useEffect(() => {
    if (stage === "explore" && !editor) return;
    for (const node of annotationNodes.current.values()) {
      if (node.removeTimer !== undefined) window.clearTimeout(node.removeTimer);
      node.root.remove();
    }
    annotationNodes.current.clear();
  }, [stage, editor]);

  useEffect(() => () => {
    for (const node of annotationNodes.current.values()) {
      if (node.removeTimer !== undefined) window.clearTimeout(node.removeTimer);
    }
    annotationNodes.current.clear();
  }, []);

  useEffect(() => {
    if (!worldActive) return;
    let cancelled = false;
    let world: Awaited<ReturnType<typeof import("@/lib/amphibious/world")["createWorld"]>> | undefined;
    const unavailable = () => {
      world?.destroy();
      world = undefined;
      if (!cancelled) { setFallback(true); setReady(true); }
    };
    void import("@/lib/amphibious/world").then(({ createWorld }) => {
      if (cancelled || !host.current) return;
      world = createWorld(host.current, config, () => state.current, {
        select: id => { if (editor) setSelected(id); },
        annotations: renderAnnotations,
        camera: (position, target) => {
          camera.current = { position, target };
          const now = performance.now();
          if (sound.current && now - lastAudio.current > 90) {
            lastAudio.current = now;
            sound.current.update(state.current.progress, position, target);
          }
        },
        initialCamera: editor ? camera.current : undefined,
        transform: (id, position, rotation, scale) => setConfig(current => ({
          ...current,
          objects: current.objects.map(object => object.id === id ? {
            ...object,
            position, rotation, scale,
          } : object),
        })),
        unavailable,
      });
      setReady(true);
    }).catch(unavailable);
    return () => { cancelled = true; world?.destroy(); };
  }, [config, editor, renderAnnotations, worldActive]);

  useEffect(() => {
    let frame = 0, last = performance.now(), lastUpdate = 0;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tick = (now: number) => {
      // rAF timestamps can be marginally earlier than performance.now() captured
      // when the effect mounts; clamp so seasonal progress never goes negative.
      const dt = Math.max(0, Math.min(.1, (now - last) / 1000));
      last = now;
      if (!paused) {
        if (stage === "intro") {
          introTime.current += dt;
          const completeAt = exhibition.introSeconds * 0.8;
          const exitAt = completeAt + exhibition.introHoldSeconds;
          if (introTime.current >= exitAt) {
            setIntro(1);
            setStage("film");
          } else if (now - lastUpdate > 32) {
            setIntro(Math.min(1, introTime.current / exhibition.introSeconds));
            lastUpdate = now;
          }
        } else if (stage === "guided" && ready) {
          // Stamp the monthly timeline at 3x seasonal speed; the camera follows
          // its shorter authored sequence in step, with smootherstep easing so
          // its slow movement settles on the final composition exactly as the
          // timeline fills. Animal/atmosphere clocks remain independent.
          let changed = false;
          if (progressRef.current < 1) {
            progressRef.current = Math.min(1, Math.max(0, progressRef.current + (dt * GUIDED_SEASONAL_RATE) / config.duration));
            state.current.progress = progressRef.current;
            changed = true;
          }
          if (cameraProgressRef.current < 1) {
            // Camera duration remains tied to 3x so its path speed is unchanged.
            const cameraDuration = Math.max(1, config.duration / GUIDED_CAMERA_RATE);
            cameraProgressRef.current = Math.min(1, Math.max(0, cameraProgressRef.current + dt / cameraDuration));
            state.current.cameraProgress = cameraProgressRef.current;
            changed = true;
          }
          if (changed && (now - lastUpdate > 45 || cameraProgressRef.current === 1 || progressRef.current === 1)) {
            setProgress(progressRef.current);
            lastUpdate = now;
          }
          // As soon as the monthly timeline is completely filled, hand off
          // immediately to Free exploration at the settled camera pose.
          if (progressRef.current === 1 && !guidedAutoEnded.current) {
            guidedAutoEnded.current = true;
            setPaused(true);
            setSelected(null);
            setUnderwater(false);
            setExploreHint(true);
            state.current.guided = false;
            state.current.paused = true;
            state.current.progress = 1;
            state.current.cameraProgress = cameraProgressRef.current;
            setProgress(1);
            setStage("explore");
          }
        }
      }
      if (reduced && stage === "intro") {
        setIntro(1);
        setStage("film");
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [stage, paused, ready, config.duration]);

  const seek = useCallback((value: number) => {
    const next = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
    progressRef.current = next;
    state.current.progress = next;
    setProgress(next);
  }, []);

  function preferences(nextMuted: boolean, nextVolume: number) {
    if (!hasSound) return;
    setMuted(nextMuted);
    setVolume(nextVolume);
    try { localStorage.setItem("amphibious-sound", JSON.stringify({ muted: nextMuted, volume: nextVolume })); } catch {}
    sound.current ??= createSound();
    sound.current?.play();
    sound.current?.unlock();
    sound.current?.setVolume(nextVolume, nextMuted);
  }

  const enter = useCallback((mode: "guided" | "explore", reset = false) => {
    setSelected(null);
    setSatelliteOpen(false);
    setExploreHint(mode === "explore");
    if (mode === "guided") {
      setUnderwater(false);
      guidedAutoEnded.current = false;
      if (reset) seek(0);
      cameraProgressRef.current = 0;
      state.current.cameraProgress = 0;
      setPaused(false);
    } else {
      // Free exploration always opens in May at high water and pauses the guided
      // clock. Camera controls, annotations and sources activate in this mode.
      setUnderwater(false);
      seek(exploreStartProgress);
      setPaused(true);
    }
    state.current.guided = mode === "guided";
    state.current.paused = mode === "explore";
    setStage(mode);
  }, [seek]);

  useEffect(() => {
    if (stage !== "film") return;
    const element = filmVideo.current;
    if (!element || !hasFilm) return;
    let cancelled = false;
    element.loop = false;
    element.currentTime = 0;
    element.muted = false;
    setFilmNeedsUnmute(false);
    const start = async () => {
      try {
        // Prefer immediate sound; if the browser requires a gesture, fall back
        // to muted autoplay and offer a discreet unmute action.
        await element.play();
      } catch {
        if (cancelled) return;
        element.muted = true;
        try {
          await element.play();
        } catch {
          // Even muted autoplay can be briefly deferred; the unmute action also
          // retries playback under the visitor's gesture.
        }
        if (!cancelled) setFilmNeedsUnmute(true);
      }
    };
    void start();
    return () => {
      cancelled = true;
      element.pause();
      element.muted = true;
    };
  }, [stage, hasFilm]);

  const unmuteFilm = () => {
    const element = filmVideo.current;
    if (!element) return;
    element.muted = false;
    void element.play().then(() => setFilmNeedsUnmute(false)).catch(() => {
      element.muted = true;
      setFilmNeedsUnmute(true);
    });
  };

  const index = phaseAt(progress);
  const phase = exhibition.phases[index];
  const activeMonth = monthAt(progress);
  const timelineStyle = { "--am-timeline-progress": `${(progress * 100).toFixed(3)}%` } as CSSProperties;
  const hydroLevel = Math.max(0, Math.min(1, seasonalValue(config.water.levels, progress)));
  const hydroX = progress * hydroWidth;
  const hydroY = hydroHeight - hydroPadding - hydroLevel * (hydroHeight - hydroPadding * 2);

  const seekFromTimeline = useCallback((clientX: number) => {
    const node = timelineRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    seek((clientX - rect.left) / Math.max(1, rect.width));
  }, [seek]);

  const onTimelinePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    timelineDragging.current = true;
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
    seekFromTimeline(event.clientX);
  };
  const onTimelinePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!timelineDragging.current) return;
    seekFromTimeline(event.clientX);
  };
  const finishTimelineDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    timelineDragging.current = false;
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch {}
  };

  return (
    <main className={`am-exhibition${underwater ? " is-underwater" : ""}`}>
      {worldActive && <div ref={host} className="am-world"><div className="am-inspection-frame" aria-hidden="true" /></div>}
      <div className="am-vignette" aria-hidden="true" />
      {stage === "explore" && !editor && <div ref={annotationHost} className="am-annotations" aria-hidden="true" />}
      <header className="am-header">
        <Link href="/">↖ <span>Observatory</span></Link>
        <span>{stage === "intro" ? "" : exhibition.title}</span>
        <Link
          href={`${PROJECT_PATH}/sources`}
          className={`am-sources-link${showSources ? " is-visible" : ""}`}
          aria-hidden={!showSources}
          tabIndex={showSources ? undefined : -1}
        >Knowledge &amp; sources ↗</Link>
      </header>
      <section className={`am-intro${stage !== "intro" ? " is-complete" : ""}`} aria-hidden={stage !== "intro"} inert={stage !== "intro"}>
        {assets.poster.path && (
          // eslint-disable-next-line @next/next/no-img-element -- exhibition media may be hosted externally
          <img src={assets.poster.path} alt="" />
        )}
        <div className="am-intro-copy">
          <h1><TypedLine text={exhibition.title.replace(" ", "\n")} fraction={(intro - .02) / .42} /></h1>
          <p className="am-subtitle"><TypedLine text={exhibition.introTitle} fraction={(intro - .48) / .32} /></p>
        </div>
        <p className="am-intro-disclosure">{exhibition.reconstructionNotice}</p>
      </section>
      <section
        className={`am-film${stage === "film" ? " is-active" : ""}`}
        aria-hidden={stage !== "film"}
        inert={stage !== "film"}
      >
        <div className="am-film-frame">
          {hasFilm ? <video
            ref={filmVideo}
            src={assets.documentary.path}
            playsInline
            preload="metadata"
            onEnded={() => enter("guided", true)}
            onError={() => setFilmFailed(true)}
            aria-label="Introduction film"
          >
            {assets.documentary.captions && (
              <track kind="subtitles" src={assets.documentary.captions} srcLang="en" label="English" default />
            )}
          </video> : <div className="am-film-placeholder" role="img" aria-label="Black placeholder for the forthcoming introduction film" />}
        </div>
        <div className="am-video-actions">
          {hasFilm && filmNeedsUnmute && (
            <button type="button" className="am-film-skip am-film-unmute" onClick={unmuteFilm}>Unmute sound</button>
          )}
          <button type="button" className="am-film-skip" onClick={() => enter("guided", true)}>Skip film ↗</button>
        </div>
      </section>
      {stage === "explore" && !editor && ready && !fallback && (
        <div className="am-explore-tools">
          <div className="am-view-modes" role="group" aria-label="Explore forest layers">
            <button
              type="button"
              className="am-view-mode"
              aria-pressed={!underwater}
              onClick={() => setUnderwater(false)}
            >Terrestrial view</button>
            <button
              type="button"
              className={`am-view-mode${!underwater && !underwaterInviteDismissed ? " is-invited" : ""}`}
              aria-pressed={underwater}
              onClick={() => {
                setUnderwaterInviteDismissed(true);
                setUnderwater(true);
              }}
            >Underwater view</button>
            {assets["satellite-analysis"].path && (
              <button
                type="button"
                className="am-view-mode"
                aria-pressed={satelliteOpen}
                onClick={() => setSatelliteOpen(true)}
              >Satellite view</button>
            )}
          </div>
        </div>
      )}
      {stage === "explore" && !editor && ready && !fallback && (
        <div className={`am-explore-hint${exploreHint ? " is-visible" : ""}`} aria-hidden="true">
          <svg className="am-hint-icon am-hint-desktop" viewBox="0 0 38 42" fill="none">
            <rect x="11.5" y="4.5" width="15" height="24" rx="7.5" stroke="currentColor" strokeWidth="1.1" />
            <path d="M19 9.5v6" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
            <path d="M6 27.5 2.8 24.3M6 27.5l-3.2 3.2M32 27.5l3.2-3.2M32 27.5l3.2 3.2" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
          </svg>
          <svg className="am-hint-icon am-hint-touch" viewBox="0 0 38 42" fill="none">
            <path d="M12 24.5V15a2.2 2.2 0 0 1 4.4 0v5.5-8.2a2.2 2.2 0 0 1 4.4 0v8.2-6.4a2.2 2.2 0 0 1 4.4 0v7.2-4.1a2.2 2.2 0 0 1 4.4 0v9.2c0 5.3-3.3 8.8-8.8 8.8h-2.5c-3.2 0-5.3-1.5-7.2-4.2l-4.4-6.6a2.1 2.1 0 0 1 3.3-2.6l2 2.1Z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
            <path d="M10.5 7.5 7.8 4.8M10.5 7.5 7.8 10.2M27.5 7.5l2.7-2.7M27.5 7.5l2.7 2.7" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
          </svg>
          <div className="am-hint-copy">
            <span className="am-hint-primary">Drag to explore</span>
            <span className="am-hint-secondary am-hint-secondary-desktop">Scroll to zoom</span>
            <span className="am-hint-secondary am-hint-secondary-touch">Pinch to zoom</span>
          </div>
        </div>
      )}
      {!editor && (stage === "intro" || stage === "guided" || stage === "explore") && <footer className="am-controls" aria-label="Exhibition controls">
        {(stage === "guided" || stage === "explore") && <section className="am-season" aria-live="polite">
          <div className="am-season-heading">
            <h2 className="am-phase-title">
              {exhibition.phases.map((item, i) => (
                <span
                  key={item.name}
                  className={`am-phase-name${i === index ? " is-active" : ""}`}
                  aria-hidden={i !== index}
                >{item.name}</span>
              ))}
            </h2>
            <p className="am-phase-month">
              {calendarMonths.map((month, i) => (
                <span
                  key={month}
                  className={i === activeMonth ? "is-active" : ""}
                  aria-hidden={i !== activeMonth}
                >{month}</span>
              ))}
            </p>
            {fallback && <p className="am-fallback">{exhibition.fallback}</p>}
          </div>
          <figure className="am-hydrograph" aria-label="Illustrative seasonal water level">
            <figcaption>Water level</figcaption>
            <svg viewBox={`0 0 ${hydroWidth} ${hydroHeight}`} aria-hidden="true" preserveAspectRatio="none">
              <path className="am-hydro-area" d={hydroArea} />
              <path className="am-hydro-line" d={hydroLine} />
              <circle className="am-hydro-marker" cx={hydroX} cy={hydroY} r="3" />
              <line className="am-hydro-stem" x1={hydroX} x2={hydroX} y1="0" y2={hydroHeight} />
            </svg>
          </figure>
        </section>}
        {(stage === "guided" || stage === "explore") && <div className="am-timeline">
          <label className="sr-only" htmlFor="am-season">Seasonal timeline</label>
          <input
            id="am-season"
            className="am-timeline-range"
            type="range"
            min="0"
            max="1"
            step=".001"
            value={progress}
            aria-valuetext={`${calendarMonths[activeMonth]} · ${phase.name}`}
            onChange={event => seek(event.target.valueAsNumber)}
          />
          <div
            ref={timelineRef}
            className="am-timeline-band"
            style={timelineStyle}
            aria-label="Community-informed approximate ecological calendar · November through October"
            onPointerDown={onTimelinePointerDown}
            onPointerMove={onTimelinePointerMove}
            onPointerUp={finishTimelineDrag}
            onPointerCancel={finishTimelineDrag}
          >
            <div className="am-timeline-fill" aria-hidden="true" />
            <div className="am-timeline-months">
              {timelineMonths.map((month, i) => (
                <button
                  type="button"
                  className="am-timeline-month"
                  key={month}
                  onPointerDown={event => event.stopPropagation()}
                  onClick={() => seek((i + 0.5) / 12)}
                >{month.slice(0, 3)}</button>
              ))}
            </div>
            <div className="am-timeline-lines" aria-hidden="true" />
          </div>
        </div>}
        <div className="am-actions">
          {stage === "intro" && <>
            <button type="button" onClick={() => setPaused(!paused)}>{paused ? "Play" : "Pause"}</button>
            <button type="button" onClick={() => setStage("film")}>Continue ↗</button>
          </>}
          {stage === "guided" && <>
            {!guidedEnded && <button type="button" onClick={() => setPaused(!paused)}>{paused ? "Resume" : "Pause"}</button>}
            <nav className="am-mode-switch" aria-label="Experience mode">
              <button type="button" className="am-mode-link is-active" aria-current="page">Guided experience</button>
              <button
                type="button"
                className={`am-mode-link${guidedEnded ? " is-ready" : ""}`}
                onClick={() => enter("explore")}
              >Free exploration</button>
            </nav>
            <button type="button" className="am-replay" onClick={() => enter("guided", true)}>Replay</button>
          </>}
          {stage === "explore" && <>
            <nav className="am-mode-switch" aria-label="Experience mode">
              <button type="button" className="am-mode-link" onClick={() => enter("guided")}>Guided experience</button>
              <button type="button" className="am-mode-link is-active" aria-current="page">Free exploration</button>
            </nav>
            <button type="button" className="am-replay" onClick={() => enter("guided", true)}>Replay</button>
          </>}
          {hasSound && <div className="am-sound">
            <button
              type="button"
              aria-pressed={!muted}
              aria-label={muted ? "Unmute jungle ambience" : "Mute jungle ambience"}
              onClick={() => preferences(!muted, volume)}
            >
              {muted ? "Unmute sound" : "Mute sound"}
            </button>
          </div>}
        </div>
      </footer>}
      {satelliteOpen && !editor && (
        <SatelliteView
          src={assets["satellite-analysis"].path}
          onClose={() => setSatelliteOpen(false)}
        />
      )}
      {process.env.NODE_ENV === "development" && editor && <SceneEditor config={config} selected={selected} select={id => setSelected(id || null)} change={setConfig} transform={transform} setTransform={setTransform} camera={() => camera.current} />}
    </main>
  );
}
