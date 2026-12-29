"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { assets } from "@/config/amphibious/assets";
import { PROJECT_PATH } from "@/config/amphibious/content";
import { satelliteManifestPath, satelliteRoot, type SatelliteFrame } from "@/config/amphibious/satellite";

const FRAME_SECONDS = 2;
const exportPath = `${satelliteRoot}/metadata/export.json`;
const verifiedPreview = `${satelliteRoot}/previews/yahuarcaca-lakes-2025-2026.mp4`;

type FocusedFrame = SatelliteFrame & {
  crop_valid_pixel_fraction?: number;
  files: { rgb?: string; mono?: string; water?: string };
};

export default function SatelliteChapter({ onDone }: { onDone: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const elapsed = useRef(0);
  const [frames, setFrames] = useState<FocusedFrame[]>([]);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [view, setView] = useState<"rgb" | "mono" | "water">("rgb");
  const [videoFailed, setVideoFailed] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const preview = assets["satellite-timelapse"].path;
  const playVideo = Boolean(preview) && !videoFailed;
  const datesApply = !playVideo || preview === verifiedPreview;

  useEffect(() => {
    if (!playVideo && loadFailed) onDone();
  }, [loadFailed, playVideo, onDone]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      fetch(satelliteManifestPath).then(response => {
        if (!response.ok) throw new Error("Observation manifest unavailable");
        return response.json() as Promise<{ frames: SatelliteFrame[] }>;
      }),
      fetch(exportPath).then(response => {
        if (!response.ok) throw new Error("Focused export metadata unavailable");
        return response.json() as Promise<{ frames: FocusedFrame[] }>;
      }),
    ]).then(([manifest, focused]) => {
      if (!active) return;
      const byMonth = new Map(focused.frames.map(frame => [frame.month, frame]));
      setFrames(manifest.frames.map(frame => {
        const crop = byMonth.get(frame.month);
        return crop ? { ...frame, files: crop.files, crop_valid_pixel_fraction: crop.crop_valid_pixel_fraction } : frame;
      }));
    }).catch(() => {
      if (active) setLoadFailed(true);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (playVideo) {
      const element = video.current;
      if (element) {
        element.muted = true;
        void element.play().catch(() => setPaused(true));
      }
      return;
    }
    if (!frames.length || paused) return;
    let handle = 0;
    const start = performance.now() - elapsed.current;
    const tick = (now: number) => {
      const next = Math.min(frames.length, Math.floor((now - start) / (FRAME_SECONDS * 1000)));
      if (next >= frames.length) { onDone(); return; }
      elapsed.current = now - start;
      setIndex(next);
      handle = requestAnimationFrame(tick);
    };
    handle = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(handle);
  }, [frames.length, paused, playVideo, onDone]);

  const frame = frames[index];
  const file = frame?.files[view];
  const toggle = () => {
    if (playVideo && video.current) {
      if (video.current.paused) void video.current.play().then(() => setPaused(false)).catch(() => setPaused(true));
      else { video.current.pause(); setPaused(true); }
    } else setPaused(current => !current);
  };

  return <section className="am-satellite-chapter" aria-label="Yahuarcaca Earth observation sequence">
    <div className="am-satellite-stage">
      {playVideo
        ? <video
          ref={video}
          src={preview}
          muted
          playsInline
          preload="metadata"
          onTimeUpdate={event => {
            const duration = event.currentTarget.duration;
            if (datesApply && frames.length && Number.isFinite(duration) && duration > 0) {
              setIndex(Math.min(frames.length - 1, Math.floor(event.currentTarget.currentTime / duration * frames.length)));
            }
          }}
          onEnded={onDone}
          onError={() => { setVideoFailed(true); setPaused(false); }}
          aria-label="Chronologically ordered monthly satellite observations of the Yahuarcaca lakes"
        />
        : file
          // eslint-disable-next-line @next/next/no-img-element -- pixel-exact raster sequence, no image optimisation
          ? <img src={`${satelliteRoot}/${file}`} alt={`Satellite ${view} composite · ${frame.label}`} />
          : <p className="am-satellite-gap">{loadFailed ? "Earth observation sequence unavailable." : "Loading dated observations…"}</p>}
    </div>
    <div className="am-satellite-caption">
      <p className="am-index">Earth observation · Yahuarcaca lakes · November 2025–October 2026</p>
      {datesApply && frame && <>
        <h2>{frame.label}</h2>
        <p>Acquired {frame.dates_used_in_composite.join(", ") || "No clear observations"}</p>
        <p>{Math.round((frame.crop_valid_pixel_fraction ?? frame.valid_pixel_fraction ?? 0) * 100)}% observed in crop · hatched areas are missing data.</p>
      </>}
      {datesApply
        ? <p>Open-water classification is not forest inundation or measured depth. Monthly frames are held, not interpolated.</p>
        : <p>Replacement film · confirm its observation dates and source before publication.</p>}
      <Link href={`${PROJECT_PATH}/sources#sentinel-2-yahuarcaca`}>Modified Copernicus Sentinel-2 L2A · sources ↗</Link>
      {!playVideo && <div className="am-satellite-variants" aria-label="Satellite image variant">
        {(["rgb", "mono", "water"] as const).map(variant =>
          <button key={variant} type="button" aria-pressed={view === variant} onClick={() => setView(variant)}>
            {variant === "rgb" ? "True colour" : variant === "mono" ? "Monochrome" : "Open water"}
          </button>)}
      </div>}
      <div className="am-satellite-actions">
        <button type="button" onClick={toggle}>{paused ? "Play" : "Pause"}</button>
        <button type="button" onClick={onDone}>Skip to seasonal visualization ↗</button>
      </div>
    </div>
  </section>;
}
