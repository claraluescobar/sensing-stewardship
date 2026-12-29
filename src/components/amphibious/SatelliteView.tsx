"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export default function SatelliteView({ src, onClose }: { src: string; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [paused, setPaused] = useState(true);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    element.currentTime = 0;
    // The analysis film is silent; muted playback also permits autoplay when
    // the overlay is opened from every browser/device.
    element.muted = true;
    void element.play().then(() => setPaused(false)).catch(() => setPaused(true));
  }, [src]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const toggle = useCallback(() => {
    const element = video.current;
    if (!element || failed) return;
    if (element.paused || element.ended) {
      if (element.ended) element.currentTime = 0;
      void element.play().then(() => setPaused(false)).catch(() => setPaused(true));
    } else {
      element.pause();
      setPaused(true);
    }
  }, [failed]);

  const seek = (ratio: number) => {
    const element = video.current;
    if (!element || !Number.isFinite(element.duration) || element.duration <= 0) return;
    const next = Math.max(0, Math.min(1, ratio)) * element.duration;
    element.currentTime = next;
    setCurrent(next);
  };

  const progress = duration > 0 ? Math.max(0, Math.min(1, current / duration)) : 0;
  const atEnd = duration > 0 && progress >= 0.999;
  const sliderStyle = { "--am-video-progress": `${(progress * 100).toFixed(3)}%` } as CSSProperties;

  return <section className="am-satellite-overlay" role="dialog" aria-modal="true" aria-label="Satellite view">
    <header className="am-satellite-overlay-header">
      <button type="button" className="am-satellite-return" onClick={onClose}>← Return to 3D</button>
      <span>Yahuarcaca · Satellite view</span>
      <span className="am-satellite-overlay-meta">Earth observation analysis</span>
    </header>
    <div className="am-satellite-overlay-stage">
      {failed
        ? <p className="am-satellite-error">Satellite analysis video is unavailable.</p>
        : <video
          ref={video}
          src={src}
          muted
          playsInline
          preload="metadata"
          onClick={toggle}
          onLoadedMetadata={event => setDuration(event.currentTarget.duration)}
          onDurationChange={event => setDuration(event.currentTarget.duration)}
          onTimeUpdate={event => setCurrent(event.currentTarget.currentTime)}
          onPlay={() => setPaused(false)}
          onPause={() => setPaused(true)}
          onEnded={() => setPaused(true)}
          onError={() => setFailed(true)}
          aria-label="Satellite analysis film of the Yahuarcaca sandbank and lakes"
        />}
    </div>
    <footer className="am-satellite-overlay-controls">
      <button type="button" className="am-satellite-play" onClick={toggle} disabled={failed}>
        {paused ? (atEnd ? "Replay" : "Play") : "Pause"}
      </button>
      <input
        className="am-satellite-range"
        type="range"
        min={0}
        max={1}
        step={0.001}
        value={progress}
        style={sliderStyle}
        onChange={event => seek(event.target.valueAsNumber)}
        aria-label="Satellite video progress"
        disabled={failed || duration <= 0}
      />
      <span className="am-satellite-time">{formatTime(current)} / {formatTime(duration)}</span>
    </footer>
  </section>;
}
