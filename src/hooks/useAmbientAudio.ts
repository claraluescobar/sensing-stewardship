"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type AudioGraph = {
  context: AudioContext;
  master: GainNode;
  nodes: AudioNode[];
  sources: AudioScheduledSourceNode[];
  suspendTimer: number | null;
};

const TARGET_VOLUME = 0.11;

export function useAmbientAudio() {
  const [soundOn, setSoundOn] = useState(false);
  const graphRef = useRef<AudioGraph | null>(null);

  const buildGraph = useCallback((): AudioGraph | null => {
    const AudioContextClass =
      window.AudioContext ??
      (
        window as unknown as {
          webkitAudioContext?: typeof AudioContext;
        }
      ).webkitAudioContext;

    if (!AudioContextClass) {
      return null;
    }

    const context = new AudioContextClass();
    const master = context.createGain();
    master.gain.value = 0;
    master.connect(context.destination);

    const nodes: AudioNode[] = [];
    const sources: AudioScheduledSourceNode[] = [];

    // Low, slowly breathing drone.
    const droneFilter = context.createBiquadFilter();
    droneFilter.type = "lowpass";
    droneFilter.frequency.value = 260;
    droneFilter.Q.value = 0.4;
    droneFilter.connect(master);
    nodes.push(droneFilter);

    const droneGain = context.createGain();
    droneGain.gain.value = 0.28;
    droneGain.connect(droneFilter);
    nodes.push(droneGain);

    const lfo = context.createOscillator();
    lfo.type = "sine";
    lfo.frequency.value = 0.045;
    const lfoGain = context.createGain();
    lfoGain.gain.value = 0.12;
    lfo.connect(lfoGain);
    lfoGain.connect(droneGain.gain);
    lfo.start();
    sources.push(lfo);
    nodes.push(lfoGain);

    const frequencies = [55, 82.5, 110.2];
    const gains = [0.5, 0.24, 0.1];
    frequencies.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      const oscillatorGain = context.createGain();
      oscillatorGain.gain.value = gains[index];
      oscillator.connect(oscillatorGain);
      oscillatorGain.connect(droneGain);
      oscillator.start();
      sources.push(oscillator);
      nodes.push(oscillatorGain);
    });

    // Airy filtered noise, like a distant room tone.
    const noiseLength = context.sampleRate * 4;
    const noiseBuffer = context.createBuffer(1, noiseLength, context.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < noiseLength; i += 1) {
      const white = Math.random() * 2 - 1;
      last = last * 0.985 + white * 0.015;
      data[i] = last * 3.2;
    }

    const noise = context.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;
    const noiseFilter = context.createBiquadFilter();
    noiseFilter.type = "bandpass";
    noiseFilter.frequency.value = 420;
    noiseFilter.Q.value = 0.6;
    const noiseGain = context.createGain();
    noiseGain.gain.value = 0.07;
    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(master);
    noise.start();
    sources.push(noise);
    nodes.push(noiseFilter, noiseGain);

    return { context, master, nodes, sources, suspendTimer: null };
  }, []);

  const toggleSound = useCallback(async () => {
    const current = graphRef.current;

    if (soundOn && current) {
      const now = current.context.currentTime;
      current.master.gain.cancelScheduledValues(now);
      current.master.gain.setValueAtTime(current.master.gain.value, now);
      current.master.gain.linearRampToValueAtTime(0, now + 0.9);
      if (current.suspendTimer !== null) {
        window.clearTimeout(current.suspendTimer);
      }
      current.suspendTimer = window.setTimeout(() => {
        if (graphRef.current === current) {
          void current.context.suspend();
        }
      }, 1_000);
      setSoundOn(false);
      return;
    }

    const graph = current ?? buildGraph();
    if (!graph) {
      return;
    }
    graphRef.current = graph;

    if (graph.suspendTimer !== null) {
      window.clearTimeout(graph.suspendTimer);
      graph.suspendTimer = null;
    }

    try {
      if (graph.context.state !== "running") {
        await graph.context.resume();
      }
    } catch {
      return;
    }

    const now = graph.context.currentTime;
    graph.master.gain.cancelScheduledValues(now);
    graph.master.gain.setValueAtTime(graph.master.gain.value, now);
    graph.master.gain.linearRampToValueAtTime(TARGET_VOLUME, now + 2.4);
    setSoundOn(true);
  }, [buildGraph, soundOn]);

  useEffect(() => {
    return () => {
      const graph = graphRef.current;
      graphRef.current = null;
      if (!graph) {
        return;
      }
      if (graph.suspendTimer !== null) {
        window.clearTimeout(graph.suspendTimer);
      }
      for (const source of graph.sources) {
        try {
          source.stop();
        } catch {
          // Source may already have stopped.
        }
      }
      for (const node of graph.nodes) {
        try {
          node.disconnect();
        } catch {
          // Ignore already disconnected nodes.
        }
      }
      void graph.context.close();
    };
  }, []);

  return { soundOn, toggleSound };
}
