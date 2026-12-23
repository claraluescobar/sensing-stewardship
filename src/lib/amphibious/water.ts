import * as T from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import type { EnvironmentConfig } from "@/config/amphibious/environment";
import type { TextureSet } from "./textures";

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
        void main() {
          vec2 uvNoise = vSurface * 0.055;
          float n1 = texture2D(uNoise, uvNoise + vec2(uTime * 0.008, uTime * 0.006)).r;
          float n2 = texture2D(uNoise, uvNoise * 2.3 - vec2(uTime * 0.011, uTime * 0.004)).r;
          float n3 = texture2D(uNoise, uvNoise * 5.1 + vec2(uTime * 0.014, -uTime * 0.012)).r;
          float nx = (n2 - 0.5) * 2.0 + (n3 - 0.5) * 0.7;
          float nz = (n1 - 0.5) * 2.0 + (n2 - 0.5) * 0.8;
          float analytic = sin(vSurface.x * 1.9 + uTime * 0.7) * cos(vSurface.y * 1.5 - uTime * 0.55);
          vec3 N = normalize(vec3((nx * 0.45 + analytic * 0.2) * uRipple, 1.0, (nz * 0.45 + analytic * 0.16) * uRipple));
          vec3 V = normalize(cameraPosition - vWorldPos);
          if (!gl_FrontFacing) {
            // Viewed from below, the waterline transmits soft, rippled light.
            // The planar reflection is only rendered for the upper face.
            float transmission = smoothstep(0.0, 0.85, -dot(N, V));
            float ripple = pow(max(n3 + analytic * 0.1, 0.0), 3.0);
            vec3 underside = mix(uDeep * 1.6, vec3(0.09, 0.15, 0.13), transmission);
            underside += vec3(0.31, 0.39, 0.35) * ripple * transmission * uRipple * 0.25;
            gl_FragColor = vec4(underside, 0.7 * uOpacity);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            return;
          }
          float NdotV = max(dot(N, V), 0.0);
          float fresnel = 0.035 + 0.965 * pow(1.0 - NdotV, 4.5);
          vec2 uv = vMirrorUv.xy / max(vMirrorUv.w, 0.0001);
          vec2 distortion = N.xz * (0.018 + 0.025 * uRipple) * vec2(1.0, 1.35);
          vec3 reflected = texture2D(tDiffuse, uv + distortion).rgb * 0.55;
          reflected += texture2D(tDiffuse, uv + distortion * 1.6 + vec2(0.0, 0.006)).rgb * 0.25;
          reflected += texture2D(tDiffuse, uv + distortion * 0.55 - vec2(0.0, 0.004)).rgb * 0.2;
          vec3 L = normalize(vec3(-0.38, 0.82, -0.42));
          vec3 H = normalize(V + L);
          float spec = pow(max(dot(N, H), 0.0), 160.0);
          float sparkle = pow(max(n3 - 0.55, 0.0) / 0.45, 3.5) * pow(max(1.0 - NdotV, 0.0), 0.5);
          vec2 shaftXZ = vec2(-1.0, 1.5);
          float shaft = exp(-dot(vSurface - shaftXZ, vSurface - shaftXZ) / 42.0);
          vec3 deep = uDeep * (0.62 + 0.38 * n1);
          vec3 col = mix(deep, reflected * uReflection, clamp(fresnel * 0.9 + 0.16, 0.0, 1.0));
          col += vec3(0.82, 0.88, 0.84) * (spec * 2.2 + sparkle * 0.5 * (0.35 + shaft * 0.9));
          col += vec3(0.7, 0.78, 0.72) * shaft * 0.05 * (0.5 + n2);
          float shore = max(
            exp(-dot(vSurface, vSurface) / 34.0),
            exp(-dot(vSurface - vec2(-7.0, 4.0), vSurface - vec2(-7.0, 4.0)) / 18.0)
          );
          float shallow = clamp(shore, 0.0, 1.0);
          float alpha = mix(0.94, 0.62, shallow);
          alpha *= mix(0.72, 0.95, fresnel);
          alpha *= uOpacity;
          alpha *= 0.9 + 0.1 * n2;
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.98));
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
