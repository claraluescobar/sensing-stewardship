import { assets, soundLayers } from "@/config/amphibious/assets";
import { seasonalValue, type Vec3 } from "@/config/amphibious/scene";

type Layer = {
  layer: (typeof soundLayers)[number];
  gain: GainNode;
  buffer?: AudioBuffer;
  source?: AudioBufferSourceNode;
  media?: HTMLAudioElement;
};

export function createSound() {
  if (!soundLayers.some(layer => assets[layer.asset]?.path) || !window.AudioContext) return;
  const audio = new AudioContext();
  const master = audio.createGain();
  master.gain.value = 0;
  const lowpass = audio.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.value = 18000;
  lowpass.Q.value = 0.7;
  lowpass.connect(master).connect(audio.destination);

  const layers: Layer[] = soundLayers.flatMap(layer => {
    const path = assets[layer.asset]?.path;
    if (!path) return [];
    const gain = audio.createGain();
    gain.gain.value = 0;
    if (layer.position) {
      const panner = audio.createPanner();
      [panner.positionX.value, panner.positionY.value, panner.positionZ.value] = layer.position;
      panner.refDistance = 8;
      gain.connect(panner).connect(lowpass);
    } else {
      gain.connect(lowpass);
    }
    const entry: Layer = { layer, gain };
    // Decode into an AudioBuffer for sample-accurate seamless looping. If a
    // browser cannot decode, fall back to a looping HTMLAudioElement.
    void fetch(path).then(response => response.arrayBuffer()).then(data => audio.decodeAudioData(data)).then(buffer => {
      entry.buffer = buffer;
      if (started) startLayer(entry);
    }).catch(() => {
      const media = new Audio();
      media.crossOrigin = "anonymous";
      media.src = path;
      media.loop = true;
      media.preload = "auto";
      entry.media = media;
      const input = audio.createMediaElementSource(media);
      input.connect(gain);
      if (started) void media.play().catch(() => {});
    });
    return [entry];
  });

  let started = false;
  let volume = 0.65;
  let muted = false;
  let underwater = false;
  let fadeTimer: number | undefined;

  function startLayer(entry: Layer) {
    if (entry.source) return;
    if (entry.buffer) {
      const source = audio.createBufferSource();
      source.buffer = entry.buffer;
      source.loop = true;
      source.loopStart = 0;
      source.loopEnd = entry.buffer.duration;
      source.connect(entry.gain);
      source.start(0);
      entry.source = source;
    } else if (entry.media) {
      void entry.media.play().catch(() => {});
    }
  }

  function fadeIn() {
    const target = muted ? 0 : volume;
    const now = audio.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), now);
    master.gain.linearRampToValueAtTime(target, now + 4);
  }

  function syncUnderwater() {
    const target = underwater ? 520 : 18000;
    lowpass.frequency.setTargetAtTime(target, audio.currentTime, 0.45);
  }

  function startPlayback() {
    if (started) return;
    started = true;
    layers.forEach(startLayer);
    if (audio.state === "running") fadeIn();
    else void audio.resume().then(() => fadeIn()).catch(() => {});
  }

  const sound = {
    play() {
      startPlayback();
      void audio.resume().then(() => {
        if (!started) startPlayback();
        else syncUnderwater();
      }).catch(() => {});
    },
    /** Call from the first user gesture to satisfy autoplay restrictions. */
    unlock() {
      startPlayback();
      void audio.resume().then(() => {
        syncUnderwater();
        if (master.gain.value < 0.001) fadeIn();
      }).catch(() => {});
    },
    setVolume(value: number, nextMuted = muted) {
      volume = Math.max(0, Math.min(1, value));
      muted = nextMuted;
      if (!started) return;
      const target = muted ? 0 : volume;
      const now = audio.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), now);
      master.gain.setTargetAtTime(target, now, 0.16);
    },
    setUnderwater(next: boolean) {
      underwater = next;
      syncUnderwater();
    },
    update(progress: number, camera: Vec3, target: Vec3) {
      const { listener } = audio;
      [listener.positionX.value, listener.positionY.value, listener.positionZ.value] = camera;
      listener.forwardX.value = target[0] - camera[0];
      listener.forwardY.value = target[1] - camera[1];
      listener.forwardZ.value = target[2] - camera[2];
      layers.forEach(({ layer, gain }) => {
        gain.gain.setTargetAtTime(seasonalValue(layer.gain, progress), audio.currentTime, 0.15);
      });
    },
    destroy() {
      if (fadeTimer !== undefined) window.clearTimeout(fadeTimer);
      layers.forEach(({ source, media }) => {
        source?.stop();
        source?.disconnect();
        if (media) {
          media.pause();
          media.removeAttribute("src");
          media.load();
        }
      });
      void audio.close();
    },
  };

  if (process.env.NODE_ENV === "development") {
    (window as Window & { __amSound?: unknown }).__amSound = {
      state: () => ({
        context: audio.state,
        started,
        muted,
        underwater,
        masterGain: master.gain.value,
        lowpass: lowpass.frequency.value,
        layers: layers.length,
        duration: layers[0]?.buffer?.duration ?? null,
      }),
    };
  }
  return sound;
}
