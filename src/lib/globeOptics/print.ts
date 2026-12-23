import { FILM_NOISE } from "./opticalPlate";

export const HALATION_PASS = /* glsl */ `
  uniform sampler2D colorTexture;
  uniform vec2 u_screenPixel;
  uniform float u_radius;
  uniform float u_threshold;
  in vec2 v_textureCoordinates;

  float exposedSilver(vec2 uv) {
    vec4 plate = texture(colorTexture, uv);
    float luminance = dot(plate.rgb, vec3(0.2126, 0.7152, 0.0722));
    return max(luminance - u_threshold, 0.0) * plate.a;
  }

  void main() {
    vec2 uv = v_textureCoordinates;
    vec2 stepSize = u_screenPixel * u_radius;
    vec2 sweep = stepSize * vec2(0.87, 0.37);
    vec2 crossSweep = stepSize * vec2(-0.39, 0.78);
    // This pass is quarter-resolution and never convolves midtones.
    float scatter =
      0.24 * exposedSilver(uv) +
      0.13 * (exposedSilver(uv + sweep) + exposedSilver(uv - sweep)) +
      0.13 * (exposedSilver(uv + crossSweep) + exposedSilver(uv - crossSweep)) +
      0.06 * (exposedSilver(uv + 1.7 * sweep) + exposedSilver(uv - 1.7 * sweep)) +
      0.06 * (exposedSilver(uv + 1.7 * crossSweep) + exposedSilver(uv - 1.7 * crossSweep));
    out_FragColor = vec4(vec3(scatter), 1.0);
  }
`;

export const PRINT_PASS = /* glsl */ `
  uniform sampler2D colorTexture;
  uniform sampler2D u_plate;
  uniform vec2 u_screenPixel;
  uniform vec3 u_halationTint;
  uniform float u_halationIntensity;
  uniform float u_highlightSoftness;
  uniform float u_grainAmount;
  uniform float u_grainSize;
  uniform float u_grainFrame;
  in vec2 v_textureCoordinates;

  ${FILM_NOISE}

  void main() {
    vec2 uv = v_textureCoordinates;
    vec4 plate = texture(u_plate, uv);
    float glow = texture(colorTexture, uv).r;
    vec3 color = plate.rgb;
    // Only exposed silver scatters across adjacent pixels.
    float softness = smoothstep(0.06, 0.54, plate.a) * u_highlightSoftness;
    if (softness > 0.005) {
      vec2 offset = u_screenPixel * vec2(1.22, 0.61);
      vec3 silver = (texture(u_plate, uv - offset).rgb + texture(u_plate, uv + offset).rgb) * 0.5;
      color = mix(color, silver, softness);
    }
    color += glow * u_halationIntensity * u_halationTint;

    mat2 tilt = mat2(0.79, -0.61, 0.61, 0.79);
    vec2 emulsion = tilt * gl_FragCoord.xy / u_grainSize;
    float crystals = hashGrain(emulsion) + hashGrain(emulsion * 1.81 + 18.3) - 1.0;
    float clumps = opticalNoise(emulsion * 0.59 + 3.1) - 0.5;
    vec2 shift = vec2(13.17, 31.81) * u_grainFrame;
    float liveGrain = hashGrain(emulsion * 1.12 + shift) - 0.5;
    float density = mix(0.60, 1.0, 1.0 - abs(2.0 * dot(color, LUMA) - 1.0));
    color += (0.55 * crystals + 0.37 * clumps + 0.15 * liveGrain) * u_grainAmount * density;
    out_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
  }
`;
