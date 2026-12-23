"use client";

import { useRef } from "react";
import type { SceneConfig, SceneObject, Vec3 } from "@/config/amphibious/scene";
import type { WorldState } from "@/lib/amphibious/world";

type Props = {
  config: SceneConfig; selected: string | null; select: (id: string) => void;
  change: (config: SceneConfig) => void;
  transform: WorldState["transform"];
  setTransform: (mode: WorldState["transform"]) => void;
  camera: () => { position: Vec3; target: Vec3 };
};

export default function SceneEditor({ config, selected, select, change, transform, setTransform, camera }: Props) {
  const message = useRef<HTMLParagraphElement>(null);
  const object = config.objects.find(item => item.id === selected);
  const replace = (next: SceneObject) => change({ ...config, objects: config.objects.map(item => item.id === next.id ? next : item) });
  const exportConfig = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(config, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "scene.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <aside className="am-editor" aria-label="Development scene editor">
      <h2>Scene editor</h2>
      <label>Object <select value={selected ?? ""} onChange={event => select(event.target.value)}>
        <option value="">Select an object</option>
        {config.objects.map(item => <option key={item.id}>{item.id}</option>)}
      </select></label>
      {object && <>
        <label>Transform <select value={transform} onChange={event => setTransform(event.target.value as Props["transform"])}>
          <option value="translate">Move</option><option value="rotate">Rotate</option><option value="scale">Scale</option>
        </select></label>
        <button onClick={() => {
          const copy = structuredClone(object);
          copy.id = `${object.id}-${Date.now().toString(36)}`;
          copy.position[0] += 1;
          change({ ...config, objects: [...config.objects, copy] });
          select(copy.id);
        }}>Duplicate</button>
        {(["size", "density", "scatter"] as const).map(key => <label key={key}>
          Particle {key}
          <input type="number" min={key === "size" ? .25 : 0} max={key === "density" ? 1 : 10} step=".05" value={object.particles[key]} onChange={event => {
            const value = event.target.valueAsNumber;
            if (Number.isFinite(value)) replace({ ...object, particles: { ...object.particles, [key]: Math.max(0, Math.min(key === "density" ? 1 : 10, value)) } });
          }} />
        </label>)}
        <label>Particle colour <input type="color" value={object.particles.color} onChange={event => replace({ ...object, particles: { ...object.particles, color: event.target.value } })} /></label>
        {(object.fall || object.swim) && <label key={object.id}>
          {object.fall ? "Fruit or seed attachment [x, y, z]" : "Swimming path [[x, y, z], …]"}
          <textarea defaultValue={JSON.stringify(object.fall?.attachment ?? object.swim?.path)} onBlur={event => {
            try {
              const value: unknown = JSON.parse(event.target.value);
              const vector = (point: unknown): point is Vec3 => Array.isArray(point) && point.length === 3 && point.every(Number.isFinite);
              if (object.fall && vector(value)) replace({ ...object, fall: { ...object.fall, attachment: value } });
              else if (object.swim && Array.isArray(value) && value.length > 1 && value.every(vector)) replace({ ...object, swim: { ...object.swim, path: value } });
              else throw new Error();
              if (message.current) message.current.textContent = "";
            } catch {
              if (message.current) message.current.textContent = "Enter valid coordinates before exporting.";
            }
          }} />
        </label>}
      </>}
      {(["min", "max"] as const).map(key => <label key={key}>Water {key}
        <input type="number" step=".05" value={config.water[key]} onChange={event => {
          const value = event.target.valueAsNumber;
          if (Number.isFinite(value) && (key === "min" ? value < config.water.max : value > config.water.min)) change({ ...config, water: { ...config.water, [key]: value } });
        }} />
      </label>)}
      <label>Camera keyframe <select id="am-camera-frame">
        {config.camera.map((_, index) => <option key={index} value={index}>{index + 1}</option>)}
      </select></label>
      <button onClick={() => {
        const field = document.getElementById("am-camera-frame") as HTMLSelectElement;
        const frame = camera();
        change({ ...config, camera: config.camera.map((item, index) => index === Number(field.value) ? frame : item) });
      }}>Save current view to keyframe</button>
      <p ref={message} role="status" />
      <button onClick={exportConfig}>Export scene.json</button>
    </aside>
  );
}
