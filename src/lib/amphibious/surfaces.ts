import * as T from "three";
import type { MaterialLibrary, PhotographicSurface } from "./materials";

const ROOT = "/projects/amphibious-territories/textures";

export function loadPhotographicSurfaces(
  library: MaterialLibrary,
  pending: Promise<unknown>[],
) {
  const loader = new T.TextureLoader();
  const load = async (file: string, srgb = false) => {
    const texture = await loader.loadAsync(`${ROOT}/${file}`);
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.anisotropy = 4;
    if (srgb) texture.colorSpace = T.SRGBColorSpace;
    return texture;
  };
  const surface = async (id: string): Promise<PhotographicSurface> => {
    const [color, normal, arm] = await Promise.all([
      load(`${id}_color_1k.jpg`, true),
      load(`${id}_normal_1k.jpg`),
      load(`${id}_arm_1k.jpg`),
    ]);
    return { color, normal, arm };
  };

  pending.push((async () => {
    try {
      const [bark, ground] = await Promise.all([
        surface("bark_bluegum"),
        surface("brown_mud_03"),
      ]);
      library.usePhotographicSurfaces({ bark, ground });
    } catch {
      // Procedural PBR textures remain as the fallback.
    }
  })());
}
