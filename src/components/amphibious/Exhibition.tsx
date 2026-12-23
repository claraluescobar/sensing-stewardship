"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { assetProvenanceLabels, assets, soundLayers } from "@/config/amphibious/assets";
import { exhibition, PROJECT_PATH, sources } from "@/config/amphibious/content";
import { defaultScene, type Vec3 } from "@/config/amphibious/scene";
import { inspectionFields, species, speciesFields, temporaryFishProvenance } from "@/config/amphibious/species";
import type { InspectStatus } from "@/lib/amphibious/fish";
import { createSound } from "@/lib/amphibious/sound";
import type { WorldState } from "@/lib/amphibious/world";
import SceneEditor from "./SceneEditor";

function TypedLine({ text, fraction }: { text: string; fraction: number }) {
  return <span className="am-typed">
    <span className="sr-only">{text}</span>
    <span aria-hidden="true">{Array.from(text).slice(0, Math.ceil(text.length * Math.max(0, fraction))).join("")}
      {fraction > 0 && fraction < 1 && <i />}
    </span>
  </span>;
}

export default function Exhibition({ editor = false }: { editor?: boolean }) {
  const [config, setConfig] = useState(defaultScene);
  const [stage, setStage] = useState<"intro" | "guided" | "explore">(editor ? "explore" : "intro");
  const [ready, setReady] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [paused, setPaused] = useState(editor);
  const [selected, setSelected] = useState<string | null>(null);
  const [transform, setTransform] = useState<WorldState["transform"]>("translate");
  const [progress, setProgress] = useState(0);
  const [intro, setIntro] = useState(0);
  const [typing, setTyping] = useState(1);
  const [videoFailed, setVideoFailed] = useState(false);
  const [muted, setMuted] = useState(true);
  const [volume, setVolume] = useState(.65);
  const [soundOpen, setSoundOpen] = useState(false);
  const [underwater, setUnderwater] = useState(false);
  const [inspectStatus, setInspectStatus] = useState<InspectStatus>("idle");
  const [hover, setHover] = useState<{ label: string; x: number; y: number } | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const connector = useRef<SVGLineElement>(null);
  const panel = useRef<HTMLElement>(null);
  const organismMenu = useRef<HTMLSelectElement>(null);
  const returnButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const sound = useRef<ReturnType<typeof createSound>>(undefined);
  const lastAudio = useRef(0);
  const camera = useRef<{ position: Vec3; target: Vec3 }>(config.camera[0]);
  const progressRef = useRef(0);
  const introTime = useRef(0);
  const state = useRef<WorldState>({ progress: 0, guided: !editor, paused: editor, selected: null, editor, transform, inspect: false, underwater: false });
  const [selectedBase, individual] = selected?.split("#") ?? [];
  const object = config.objects.find(item => item.id === selectedBase);
  const inspecting = stage === "explore" && !editor && object?.kind === "fish" && individual !== undefined;
  const organism = (object?.species ? species[object.species] : undefined) ?? (object?.kind === "fish" ? species.fish : undefined);
  const hasVideo = !!assets.documentary.path && !videoFailed;
  const hasSound = soundLayers.some(layer => Boolean(assets[layer.asset]?.path));

  function selectSubject(id: string | null) {
    setHover(null);
    setSelected(id);
    setTyping(0);
    setInspectStatus(id?.includes("#") ? "loading" : "idle");
  }

  useEffect(() => {
    state.current = { progress: progressRef.current, guided: stage !== "explore", paused, selected, editor, transform, inspect: inspecting, underwater };
  }, [stage, paused, selected, editor, transform, inspecting, underwater]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("amphibious-sound");
      if (saved) {
        const preferences = JSON.parse(saved);
        requestAnimationFrame(() => {
          if (typeof preferences.muted === "boolean") setMuted(preferences.muted);
          if (Number.isFinite(preferences.volume)) setVolume(Math.max(0, Math.min(1, preferences.volume)));
        });
      }
    } catch {}
    return () => sound.current?.destroy();
  }, []);

  useEffect(() => {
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
        select: id => { selectSubject(id); },
        anchor: (x, y, visible) => {
          const line = connector.current, note = panel.current;
          if (!line || !note) return;
          const box = note.getBoundingClientRect();
          line.setAttribute("visibility", visible ? "visible" : "hidden");
          line.setAttribute("x1", String(x));
          line.setAttribute("y1", String(y));
          line.setAttribute("x2", String(box.left));
          line.setAttribute("y2", String(box.top + 18));
        },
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
        hover: (label, x, y) => setHover(label ? { label, x, y } : null),
        inspectStatus: status => setInspectStatus(status),
        unavailable,
      });
      setReady(true);
    }).catch(unavailable);
    return () => { cancelled = true; world?.destroy(); };
  }, [config, editor]);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (paused || stage !== "intro") element.pause();
    else void element.play().catch(() => setVideoFailed(true));
  }, [stage, paused, hasVideo]);

  useEffect(() => {
    let frame = 0, last = performance.now(), lastUpdate = 0, stalled = 0, mediaTime = -1;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tick = (now: number) => {
      // rAF timestamps can be marginally earlier than performance.now() captured
      // when the effect mounts; clamp so seasonal progress never goes negative.
      const dt = Math.max(0, Math.min(.1, (now - last) / 1000));
      last = now;
      if (!paused && !inspecting) {
        if (stage === "intro") {
          const element = video.current;
          introTime.current += dt;
          if (element && mediaTime === element.currentTime) stalled += dt;
          else stalled = 0;
          mediaTime = element?.currentTime ?? -1;
          if (stalled > 5) {
            introTime.current = (element && element.duration > 0 ? element.currentTime / element.duration : 0) * exhibition.introSeconds;
            setVideoFailed(true);
          }
          const fraction = element && Number.isFinite(element.duration) && element.duration > 0
            ? element.currentTime / element.duration : introTime.current / exhibition.introSeconds;
          if (now - lastUpdate > 32) { setIntro(Math.min(1, fraction)); lastUpdate = now; }
          if (fraction >= 1 && ready) setStage("guided");
        } else {
          progressRef.current = Math.min(1, Math.max(0, progressRef.current + dt / config.duration));
          state.current.progress = progressRef.current;
          if (now - lastUpdate > 45 || progressRef.current === 1) { setProgress(progressRef.current); lastUpdate = now; }
          if (progressRef.current === 1) {
            setPaused(true);
            if (stage === "guided") setStage("explore");
          }
        }
      }
      if (reduced && stage === "intro" && !hasVideo && ready) {
        setIntro(1);
        setPaused(true);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [stage, paused, ready, config.duration, hasVideo, inspecting]);

  useEffect(() => {
    if (!selected) return;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const next = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : Math.min(1, (now - start) / 750);
      setTyping(next);
      if (next < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [selected]);

  useEffect(() => {
    if (!inspecting) {
      if (restoreFocus.current) organismMenu.current?.focus({ preventScroll: true });
      restoreFocus.current = false;
      return;
    }
    restoreFocus.current = true;
    const focusFrame = requestAnimationFrame(() => returnButton.current?.focus({ preventScroll: true }));
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") selectSubject(null);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(focusFrame);
      window.removeEventListener("keydown", onKey);
    };
  }, [inspecting]);

  function seek(value: number) {
    const next = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
    progressRef.current = next;
    state.current.progress = next;
    setProgress(next);
  }
  function preferences(nextMuted: boolean, nextVolume: number) {
    if (!hasSound) return;
    setMuted(nextMuted);
    setVolume(nextVolume);
    try { localStorage.setItem("amphibious-sound", JSON.stringify({ muted: nextMuted, volume: nextVolume })); } catch {}
    if (!nextMuted) {
      sound.current ??= createSound();
      sound.current?.play();
    }
    sound.current?.setVolume(nextMuted ? 0 : nextVolume);
  }
  function enter(mode: "guided" | "explore") {
    selectSubject(null);
    setUnderwater(false);
    if (mode === "guided") seek(0);
    setStage(mode);
    setPaused(mode === "explore");
  }
  const phaseCount = exhibition.phases.length;
  const index = Math.max(0, Math.min(phaseCount - 1, Math.floor(progress * phaseCount)));
  const phase = exhibition.phases[index];
  const citationIds = [...(organism?.references ?? []), ...(organism?.contributors ?? [])];
  const citations = sources.flatMap(group => group.entries).filter(source => citationIds.includes(source.id));
  const modelId = organism?.fish?.assetIds.inspection;
  const inspectionAsset = modelId ? assets[modelId] : undefined;
  const loadedAsset = inspectStatus === "ready" && !fallback ? inspectionAsset : undefined;

  function selectOrganism(id: string) {
    if (!id) { selectSubject(null); return; }
    const item = config.objects.find(entry => entry.id === id);
    if (item?.kind === "fish") selectSubject(`${id}#0`);
    else selectSubject(id);
  }

  return (
    <main className={`am-exhibition${inspecting ? " is-inspecting" : ""}`}>
      <div ref={host} className="am-world"><div className="am-inspection-frame" aria-hidden="true" /></div>
      <div className="am-vignette" aria-hidden="true" />
      <header className="am-header">
        <Link href="/">↖ <span>Observatory</span></Link>
        <span>{stage === "intro" ? exhibition.index : exhibition.title}</span>
        <Link href={`${PROJECT_PATH}/sources`}>Knowledge &amp; sources ↗</Link>
      </header>
      <section className={`am-intro${stage !== "intro" ? " is-complete" : ""}`} aria-hidden={stage !== "intro"} inert={stage !== "intro"}>
        {hasVideo && <video ref={video} src={assets.documentary.path} poster={assets.poster.path || undefined} autoPlay muted playsInline preload="auto" onError={() => setVideoFailed(true)} onEnded={() => ready && enter("guided")} aria-label={exhibition.title} />}
        {!hasVideo && assets.poster.path && (
          // eslint-disable-next-line @next/next/no-img-element -- exhibition media may be hosted externally
          <img src={assets.poster.path} alt="" />
        )}
        <div className="am-intro-copy">
          <p className="am-index">{exhibition.index} · {exhibition.prototypeNotice}</p>
          <h1><TypedLine text={exhibition.title} fraction={(intro - .06) / .19} /></h1>
          <p className="am-subtitle"><TypedLine text={exhibition.subtitle} fraction={(intro - .3) / .14} /></p>
          <p className="am-location"><TypedLine text={exhibition.location} fraction={(intro - .49) / .12} /></p>
          <p className={`am-narrative${intro > .64 ? " is-visible" : ""}`}>{exhibition.introduction}</p>
        </div>
        {stage === "intro" && <p className="am-media-note">{hasVideo ? exhibition.prototypeNotice : exhibition.mediaNotice}</p>}
      </section>
      {stage !== "intro" && !inspecting && <>
        <section className="am-phase" aria-live="polite">
          <p className="am-index">0{index + 1} / 04</p>
          <h2>{phase.name}</h2>
          <p lang="es">{phase.local}</p>
          <p className="am-phase-note" key={index}>{phase.note}</p>
          {fallback && <p>{exhibition.fallback}</p>}
        </section>
        <p className="am-media-note am-reconstruction">{exhibition.reconstructionNotice}</p>
      </>}
      {stage === "explore" && !editor && !inspecting && <div className="am-organisms">
        <label>Organisms <select ref={organismMenu} value={selectedBase ?? ""} onChange={event => selectOrganism(event.target.value)}>
          <option value="">Select</option>
          {config.objects.map(item => {
            const record = (item.species ? species[item.species] : undefined) ?? (item.kind === "fish" ? species.fish : undefined);
            return record && <option key={item.id} value={item.id}>{record.label} · {item.id}</option>;
          })}
        </select></label>
        {ready && !fallback && <button className="am-underwater" aria-pressed={underwater} onClick={() => {
          selectSubject(null);
          setUnderwater(!underwater);
        }}>Underwater view</button>}
        {underwater && <p className="am-ecosystem-hint">
          {index === 1 ? "Click or tap a fish to inspect it." : "Choose High waters to see more fish."}
        </p>}
      </div>}
      {organism && inspecting && (
        <aside className="am-inspection" aria-label="Species inspection">
          <div className="am-inspection-top">
            <button ref={returnButton} className="am-return" onClick={() => selectSubject(null)}>← Return to ecosystem</button>
            <span className="am-index">{organism.evidence} · {organism.status}</span>
          </div>
          <h2><TypedLine text={organism.scientificName ?? organism.label} fraction={typing} /></h2>
          {!organism.scientificName && <p className="am-pending">Scientific name not yet documented — pending verification.</p>}
          <p className="am-inspection-individual">Individual {Number(individual) + 1} · {object.id}</p>
          {!fallback && <p className="am-inspect-hint">Drag to rotate · Scroll or pinch to zoom · Esc to return</p>}
          <section className="am-provenance" aria-label="Model provenance">
            <p className="am-index">Model provenance</p>
            {loadedAsset ? <>
              <p><strong>{assetProvenanceLabels[loadedAsset.provenance ?? "pending"]}</strong></p>
              {loadedAsset.note && <p>{loadedAsset.note}</p>}
              <Link href={`${PROJECT_PATH}/sources#${loadedAsset.id}`}>
                {loadedAsset.creator ?? loadedAsset.id} · {loadedAsset.licence ?? "Licence pending confirmation"} ↗
              </Link>
            </> : null}
            {fallback ? <p>{exhibition.fallback}</p> : <div className="am-inspect-status" role="status">
              {inspectStatus === "loading" && <p>Loading high-resolution inspection model…</p>}
              {inspectStatus === "temporary" && <>
                <p><strong>{temporaryFishProvenance.kind}</strong></p>
                <p>{inspectionAsset?.path && "The configured inspection model could not be loaded. "}{temporaryFishProvenance.note}</p>
              </>}
              {loadedAsset && <p>High-resolution inspection model loaded.</p>}
            </div>}
          </section>
          <dl>
            {inspectionFields.map(({ key, pending }) => <div key={key}>
              <dt>{speciesFields[key]}</dt>
              <dd className={organism[key] ? undefined : "is-pending"}>{organism[key] ?? pending}</dd>
            </div>)}
            {(["morphology", "dimensions", "feeding", "reproduction", "relationships", "seasonalBehaviour"] as const).map(key => organism[key]
              ? <div key={key}><dt>{speciesFields[key]}</dt><dd>{organism[key]}</dd></div>
              : null)}
          </dl>
          {citations.map(source => <Link key={source.id} href={`${PROJECT_PATH}/sources#${source.id}`}>{source.title} ↗</Link>)}
        </aside>
      )}
      {stage === "explore" && organism && !editor && !inspecting && <>
        <svg className="am-connector" aria-hidden="true"><line ref={connector} visibility="hidden" /></svg>
        <aside ref={panel} className="am-specimen" aria-label="Organism information">
          <button className="am-close" onClick={() => selectSubject(null)} aria-label="Close organism information">×</button>
          <p className="am-index">{organism.evidence} · {organism.status}</p>
          <h2><TypedLine text={organism.scientificName ?? organism.label} fraction={typing} /></h2>
          {!organism.scientificName && <p>Identification and ecological details pending verification.</p>}
          <dl>{(Object.keys(speciesFields) as (keyof typeof speciesFields)[]).map(key => organism[key] && <div key={key}><dt>{speciesFields[key]}</dt><dd>{organism[key]}</dd></div>)}</dl>
          {citations.map(source => <Link key={source.id} href={`${PROJECT_PATH}/sources#${source.id}`}>{source.title} ↗</Link>)}
        </aside>
      </>}
      {stage === "explore" && !editor && !inspecting && hover && <div className="am-hover" style={{
        left: `clamp(8px, ${hover.x + 14}px, calc(100% - 200px))`,
        top: `min(${hover.y + 14}px, calc(100% - 54px))`,
      }} aria-hidden="true">
        <span>{hover.label}</span>
        <em>Click to inspect</em>
      </div>}
      {!inspecting && <footer className="am-controls" aria-label="Exhibition controls">
        {stage !== "intro" && <div className="am-timeline">
          <label className="sr-only" htmlFor="am-season">Seasonal timeline</label>
          <input id="am-season" type="range" min="0" max="1" step=".001" value={progress} aria-valuetext={phase.name} onChange={event => seek(event.target.valueAsNumber)} />
          <div>{exhibition.phases.map((item, i) => <button key={item.name} aria-current={index === i ? "step" : undefined} onClick={() => seek(i / 4)}>{item.name}</button>)}</div>
        </div>}
        <div className="am-actions">
          <button onClick={() => {
            if (stage !== "intro" && progressRef.current >= 1) seek(0);
            if (stage === "intro" && intro >= 1) enter("guided");
            else setPaused(!paused);
          }}>{paused ? (progress >= 1 ? "Replay" : "Play") : "Pause"}</button>
          {stage !== "explore" && <button onClick={() => enter("explore")}>Skip to exploration ↗</button>}
          {stage === "intro" && <button onClick={() => enter("guided")}>Skip film</button>}
          {stage === "explore" && !editor && <button onClick={() => enter("guided")}>Guided experience</button>}
          {stage !== "intro" && <span className="am-mode">{stage === "guided" ? "Guided" : "Free exploration"}</span>}
          <div className="am-sound">
            <button
              aria-expanded={soundOpen}
              disabled={!hasSound}
              title={hasSound ? undefined : "Environmental recordings are pending"}
              onClick={() => setSoundOpen(!soundOpen)}
            >
              Sound {hasSound ? (muted ? "off" : "on") : "unavailable"}
            </button>
            {hasSound && soundOpen && <div className="am-volume">
              <button onClick={() => preferences(!muted, volume)}>{muted ? "Unmute" : "Mute"}</button>
              <label>Volume <input type="range" min="0" max="1" step=".01" value={volume} onChange={event => preferences(muted, event.target.valueAsNumber)} /></label>
            </div>}
          </div>
        </div>
      </footer>}
      {process.env.NODE_ENV === "development" && editor && <SceneEditor config={config} selected={selectedBase ?? null} select={id => setSelected(id || null)} change={setConfig} transform={transform} setTransform={setTransform} camera={() => camera.current} />}
    </main>
  );
}
