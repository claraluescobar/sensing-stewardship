import * as T from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import type { EnvironmentConfig } from "@/config/amphibious/environment";
import type { TextureSet } from "./textures";
import { BOUNDARY_GLSL } from "./boundary";

export function createWater(environment: EnvironmentConfig, textures: TextureSet, quality: { reflectionWidth: number; reflectionHeight: number }) {
  const geometry = new T.PlaneGeometry(120, 120, 128, 128);
  const water = new Reflector(geometry, {
    textureWidth: quality.reflectionWidth,
    textureHeight: quality.reflectionHeight,
    multisample: 0,
    shader: {
      name: "AmphibiousWater",
      uniforms: {
        color: { value: null },
        tDiffuse: { value: null },
        textureMatrix: { value: null },
        uTime: { value: 0 },
        uWave: { value: 0.08 },
        uOpacity: { value: environment.water.opacity },
        uReflection: { value: environment.water.reflection },
        uRipple: { value: environment.water.ripple },
        uDeep: { value: new T.Color(environment.water.tint) },
        uNoise: { value: textures.noise },
      },
      vertexShader: `
        uniform mat4 textureMatrix;
        uniform float uTime;
        uniform float uWave;
        varying vec4 vMirrorUv;
        varying vec3 vWorldPos;
        varying vec2 vSurface;
        void main() {
          vec3 p = position;
          float wave = sin(p.x * 0.48 + uTime * 0.5) * 0.06
            + sin(p.y * 0.37 - uTime * 0.34) * 0.05
            + sin((p.x + p.y) * 1.35 + uTime * 0.8) * 0.02;
          p.z += uWave * wave;
          vec4 world = modelMatrix * vec4(p, 1.0);
          vWorldPos = world.xyz;
          vSurface = vec2(p.x, -p.y);
          vMirrorUv = textureMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform sampler2D uNoise;
        uniform float uTime;
        uniform float uWave;
        uniform float uOpacity;
        uniform float uReflection;
        uniform float uRipple;
        uniform vec3 uDeep;
        varying vec4 vMirrorUv;
        varying vec3 vWorldPos;
        varying vec2 vSurface;
        ${BOUNDARY_GLSL}
        void main() {
          float perimeter = amPerimeterFade(vWorldPos);
          if (perimeter < 0.002) discard;
          vec2 uvNoise = vSurface * 0.055;
          float n1 = texture2D(uNoise, uvNoise + vec2(uTime * 0.004, uTime * 0.003)).r;
          float n2 = texture2D(uNoise, uvNoise * 2.3 - vec2(uTime * 0.005, uTime * 0.003)).r;
          float n3 = texture2D(uNoise, uvNoise * 5.1 + vec2(uTime * 0.007, -uTime * 0.006)).r;
          float nx = (n2 - 0.5) * 2.0 + (n3 - 0.5) * 0.7;
          float nz = (n1 - 0.5) * 2.0 + (n2 - 0.5) * 0.8;
          float analytic = sin(vSurface.x * 1.9 + uTime * 0.7) * cos(vSurface.y * 1.5 - uTime * 0.55);
          vec3 N = normalize(vec3((nx * 0.23 + analytic * 0.11) * uRipple, 1.0, (nz * 0.23 + analytic * 0.1) * uRipple));
          vec3 V = normalize(cameraPosition - vWorldPos);
          if (!gl_FrontFacing) {
            // Viewed from below, the waterline transmits soft, rippled light
            // that attenuates with water depth and view distance. Keeping the
            // palette dark and sediment-toned avoids turquoise tropical water.
            float surfaceDepth = max(0.0, vWorldPos.y - cameraPosition.y);
            float viewDistance = length(vWorldPos - cameraPosition);
            float depthScatter = exp(-surfaceDepth * 0.5) * exp(-viewDistance * 0.055);
            float transmission = smoothstep(0.0, 0.85, -dot(N, V));
            float ripple = pow(max(n3 + analytic * 0.1, 0.0), 3.0);
            vec3 underside = mix(uDeep * 1.1, uDeep * 2.0 + vec3(0.032, 0.048, 0.038), transmission * depthScatter);
            underside += vec3(0.25, 0.32, 0.28) * ripple * transmission * depthScatter * uRipple * 0.2;
            float underAlpha = (0.64 + 0.18 * depthScatter) * uOpacity * perimeter;
            gl_FragColor = vec4(underside, underAlpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            return;
          }
          float NdotV = max(dot(N, V), 0.0);
          float fresnel = 0.025 + 0.975 * pow(1.0 - NdotV, 5.0);
          vec2 uv = vMirrorUv.xy / max(vMirrorUv.w, 0.0001);
          vec2 distortion = N.xz * (0.007 + 0.01 * uRipple);
          // Soft multi-tap mirror sampling gives a restrained roughness cue
          // and avoids three obvious drifting copies of the canopy.
          vec3 reflected = texture2D(tDiffuse, uv + distortion).rgb * 0.58;
          reflected += texture2D(tDiffuse, uv - distortion * 0.55).rgb * 0.26;
          reflected += texture2D(tDiffuse, uv + vec2(-distortion.y, distortion.x) * 0.85).rgb * 0.16;
          float reflLuma = dot(reflected, vec3(0.2126, 0.7152, 0.0722));
          reflected = mix(reflected, vec3(reflLuma) * vec3(0.91, 0.95, 0.88), 0.2);
          vec3 L = normalize(vec3(-0.38, 0.82, -0.42));
          vec3 H = normalize(V + L);
          vec3 Nfine = normalize(N + vec3((n3 - 0.5) * 0.34 * uRipple, 0.0, (n2 - 0.5) * 0.3 * uRipple));
          float spec = pow(max(dot(N, H), 0.0), 130.0);
          float specSoft = pow(max(dot(Nfine, H), 0.0), 26.0);
          float glint = pow(max(dot(Nfine, H), 0.0), 320.0);
          float sparkle = pow(max(n3 - 0.66, 0.0) / 0.34, 4.0) * pow(max(1.0 - NdotV, 0.0), 0.68);
          vec2 shaftXZ = vec2(-1.0, 1.5);
          float shaft = exp(-dot(vSurface - shaftXZ, vSurface - shaftXZ) / 42.0);
          vec3 deep = uDeep * (0.6 + 0.4 * n1);
          vec3 col = mix(deep, reflected * uReflection * 0.76, clamp(fresnel * 0.86 + 0.09, 0.0, 1.0));
          col += vec3(0.82, 0.88, 0.84) * (spec * 0.9 + specSoft * 0.1 + glint * 0.42
            + sparkle * 0.17 * (0.35 + shaft * 0.8));
          col += vec3(0.7, 0.78, 0.72) * shaft * 0.024 * (0.5 + n2);
          float shore = max(
            exp(-dot(vSurface, vSurface) / 34.0),
            exp(-dot(vSurface - vec2(-7.0, 4.0), vSurface - vec2(-7.0, 4.0)) / 18.0)
          );
          float shallow = clamp(shore, 0.0, 1.0);
          float alpha = mix(0.94, 0.62, shallow);
          alpha *= mix(0.72, 0.95, fresnel);
          alpha *= uOpacity;
          alpha *= 0.9 + 0.1 * n2;
          gl_FragColor = vec4(col, clamp(alpha * perimeter, 0.0, 0.98));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    },
  });
  water.rotation.x = -Math.PI / 2;
  const material = water.material as T.ShaderMaterial;
  material.side = T.DoubleSide;
  material.transparent = true;
  material.forceSinglePass = true;
  material.depthWrite = false;
  water.renderOrder = 2;
  return {
    water,
    uniforms: material.uniforms as {
      uTime: { value: number };
      uWave: { value: number };
      uOpacity: { value: number };
      uReflection: { value: number };
      uRipple: { value: number };
      uDeep: { value: T.Color };
    },
  };
}
