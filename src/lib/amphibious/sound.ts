import { assets, soundLayers } from "@/config/amphibious/assets";
import { seasonalValue, type Vec3 } from "@/config/amphibious/scene";

export function createSound() {
  if (!soundLayers.some(layer => assets[layer.asset]?.path) || !window.AudioContext) return;
  const audio = new AudioContext();
  const master = audio.createGain();
  master.gain.value = 0;
  master.connect(audio.destination);
  const layers = soundLayers.flatMap(layer => {
    const path = assets[layer.asset]?.path;
    if (!path) return [];
    const media = new Audio();
    media.crossOrigin = "anonymous";
    media.src = path;
    media.loop = true;
    const input = audio.createMediaElementSource(media);
    const gain = audio.createGain();
    input.connect(gain);
    if (layer.position) {
      const panner = audio.createPanner();
      [panner.positionX.value, panner.positionY.value, panner.positionZ.value] = layer.position;
      panner.refDistance = 8;
      gain.connect(panner).connect(master);
    } else {
      gain.connect(master);
    }
    return [{ layer, media, gain }];
  });
  return {
    play() {
      void audio.resume().catch(() => {});
      layers.forEach(({ media }) => void media.play().catch(() => {}));
    },
    setVolume(value: number) { master.gain.setTargetAtTime(value, audio.currentTime, .12); },
    update(progress: number, camera: Vec3, target: Vec3) {
      const { listener } = audio;
      [listener.positionX.value, listener.positionY.value, listener.positionZ.value] = camera;
      listener.forwardX.value = target[0] - camera[0];
      listener.forwardY.value = target[1] - camera[1];
      listener.forwardZ.value = target[2] - camera[2];
      layers.forEach(({ layer, gain }) => {
        gain.gain.setTargetAtTime(seasonalValue(layer.gain, progress), audio.currentTime, .15);
      });
    },
    destroy() {
      layers.forEach(({ media }) => { media.pause(); media.removeAttribute("src"); media.load(); });
      void audio.close();
    },
  };
}
