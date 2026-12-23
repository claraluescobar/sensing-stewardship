export const FILM_NOISE = /* glsl */ `
  float hashGrain(vec2 point) {
    vec3 p = fract(vec3(point.xyx) * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float opticalNoise(vec2 point) {
    vec2 cell = floor(point);
    vec2 offset = fract(point);
    vec2 blend = offset * offset * (3.0 - 2.0 * offset);
    return mix(
      mix(hashGrain(cell), hashGrain(cell + vec2(1.0, 0.0)), blend.x),
      mix(hashGrain(cell + vec2(0.0, 1.0)), hashGrain(cell + 1.0), blend.x),
      blend.y
    );
  }

  const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
`;

export const OPTICAL_PLATE = /* glsl */ `
  uniform sampler2D colorTexture;
  uniform sampler2D u_oceanAtlas;
  uniform vec2 u_screenPixel;
  uniform float u_visibleFraction;
  uniform vec3 u_eye;
  uniform vec3 u_ellipsoidScale;
  uniform vec3 u_forward;
  uniform vec3 u_right;
  uniform vec3 u_up;
  uniform float u_oceanWeight;
  uniform float u_waterTime;

  uniform vec3 u_graphite;
  uniform vec3 u_silver;
  uniform vec3 u_pearl;
  uniform vec2 u_pearlWindow;
  uniform vec2 u_silverWindow;
  uniform vec2 u_graphitePocket;
  uniform vec2 u_leakPosition;
  uniform float u_leakIntensity;
  uniform float u_mottling;

  uniform vec4 u_landTone;        // shadow, highlight, gamma, residual chroma
  uniform vec4 u_landDetail;      // fine & broad radius, fine & broad gain
  uniform vec3 u_landLight;
  uniform vec2 u_landExposure;    // fill, key
  uniform vec3 u_seaGraphite;
  uniform vec3 u_seaSilver;
  uniform vec3 u_seaLight;
  uniform vec4 u_reflection;      // shoulder, glint, lobe power, normal variation
  uniform vec2 u_swells;          // broad variation, ripple frequency

  uniform vec3 u_hazeTint;
  uniform vec4 u_haze;            // shell thickness, scale height, density, light scatter
  uniform vec2 u_diffusion;       // density variation, light diffusion
  in vec2 v_textureCoordinates;

  ${FILM_NOISE}

  float exposurePool(vec2 p, vec2 center, vec2 axes, mat2 orientation) {
    vec2 phase = (orientation * (p - center)) / axes;
    return exp(-dot(phase, phase));
  }

  vec3 backplate(vec2 uv) {
    // Overlapping exposures run on different axes. A little low-frequency
    // emulsion variation displaces their boundaries without drawing a halo.
    vec2 field = vec2(uv.x / u_visibleFraction, uv.y);
    vec2 warp = vec2(
      opticalNoise(field * 3.2 + vec2(13.7, 4.8)),
      opticalNoise(field * 3.4 + vec2(7.1, 21.6))
    ) - 0.5;
    vec2 p = field + warp * 0.075;
    mat2 slant = mat2(0.844, -0.536, 0.536, 0.844);
    mat2 crossSlant = mat2(0.897, 0.441, -0.441, 0.897);
    float pearl = exposurePool(p, u_pearlWindow, vec2(0.33, 0.77), slant);
    float silver = exposurePool(p, u_silverWindow, vec2(0.56, 0.26), crossSlant);
    float graphite = exposurePool(p, u_graphitePocket, vec2(0.48, 0.27), slant);
    float leak = exposurePool(p, u_leakPosition, vec2(0.92, 0.135), crossSlant);
    vec3 fieldTone = mix(u_graphite, u_silver, 0.46 + 0.45 * silver - 0.27 * graphite);
    fieldTone = mix(fieldTone, u_pearl, 0.75 * pearl);
    fieldTone = mix(fieldTone, u_pearl, leak * u_leakIntensity * (0.65 + 0.35 * warp.x));
    fieldTone += (0.62 * warp.x + 0.38 * (opticalNoise(field * 7.5) - 0.5)) * u_mottling;
    return fieldTone;
  }

  float imageLuma(vec2 uv) {
    return dot(texture(colorTexture, uv).rgb, LUMA);
  }

  float crossAverage(vec2 uv, vec2 horizontal, vec2 vertical) {
    return 0.25 * (
      imageLuma(uv + horizontal) + imageLuma(uv - horizontal) +
      imageLuma(uv + vertical) + imageLuma(uv - vertical)
    );
  }

  vec3 landMaterial(vec2 uv, vec3 imagery, vec3 normal, float coverage) {
    float luma = dot(imagery, LUMA);
    float nearScale = u_landDetail.x;
    float farScale = u_landDetail.y;
    float nearLuma = crossAverage(uv, vec2(u_screenPixel.x * nearScale, 0.0),
      vec2(0.0, u_screenPixel.y * nearScale));
    float broaderLuma = crossAverage(uv, u_screenPixel * vec2(farScale, farScale * 0.64),
      u_screenPixel * vec2(farScale * -0.64, farScale));
    float fine = clamp(luma - nearLuma, -0.075, 0.075);
    float structure = clamp(nearLuma - broaderLuma, -0.1, 0.1);
    // Attenuate the filter at the silhouette and across hard source edges,
    // where sharpening would otherwise produce a bright coastline outline.
    float detailWeight = coverage * (1.0 - 0.8 * smoothstep(0.10, 0.27, abs(luma - broaderLuma)));
    float printLuma = clamp(luma + detailWeight * dot(vec2(fine, structure), u_landDetail.zw), 0.0, 1.0);
    float tone = pow(printLuma, u_landTone.z);
    tone = mix(tone, smoothstep(0.0, 1.0, tone), 0.30);
    vec3 matte = vec3(mix(u_landTone.x, u_landTone.y, tone));
    matte += (imagery - luma) * u_landTone.w;
    matte *= mix(vec3(0.943, 0.973, 0.994), vec3(1.0, 0.994, 0.965), tone);
    float illumination = smoothstep(-0.74, 0.87, dot(normal, u_landLight));
    return matte * mix(u_landExposure.x, u_landExposure.y, illumination);
  }

  vec2 waterMask(vec3 normal) {
    vec2 coords = vec2(
      atan(normal.y, normal.x) / 6.28318530718 + 0.5,
      asin(clamp(normal.z, -1.0, 1.0)) / 3.14159265359 + 0.5
    );
    // R is the ocean polygon coverage. G is the conservative offshore ramp.
    return texture(u_oceanAtlas, coords).rg * u_oceanWeight;
  }

  vec3 oceanMaterial(vec3 imagery, vec3 normal, vec3 toEye, float offshore, out float glint) {
    vec3 waveSpace = normal * u_swells.y;
    // Use Earth-fixed coordinates for ripples, avoiding a texture seam at
    // ±180°. The sunward highlights change with the camera-to-surface vector.
    vec2 grainPlane = waveSpace.xy + waveSpace.z * vec2(0.37, -0.64);
    vec2 drift = u_waterTime * vec2(0.16, -0.24);
    vec2 warp = vec2(
      opticalNoise(grainPlane * 0.087 + vec2(8.3, 12.4)),
      opticalNoise(grainPlane * 0.096 + vec2(17.4, 6.2))
    ) - 0.5;
    float billows = opticalNoise(grainPlane * 0.051 + warp * 1.35);
    mat2 tilt = mat2(0.843, -0.538, 0.538, 0.843);
    vec2 waterField = tilt * (grainPlane + warp * 5.2);
    float wave1 = opticalNoise(waterField * vec2(0.46, 1.35) + drift * 2.0);
    float wave2 = opticalNoise(tilt * waterField * vec2(1.64, 0.78) - drift * 1.24);
    float wave3 = opticalNoise(waterField * vec2(2.16, 2.47) + warp * 9.1 + drift);
    vec3 flutter = vec3(
      (wave1 - 0.5) + 0.58 * (wave3 - 0.5),
      (wave2 - 0.5) - 0.43 * (wave3 - 0.5),
      0.65 * (wave1 - wave2)
    );
    float roughness = u_reflection.w * (0.52 + 0.68 * billows);
    vec3 waterNormal = normalize(normal + flutter * roughness);
    vec3 halfVector = normalize(u_seaLight + toEye);
    float aligned = max(0.0, dot(waterNormal, halfVector));
    float facingLight = smoothstep(-0.12, 0.19, dot(normal, u_seaLight));
    float brightImage = dot(imagery, LUMA);
    float reflectionLimit = offshore * facingLight * (1.0 - 0.55 * smoothstep(0.43, 0.85, brightImage));
    float broken = mix(0.39, 1.14, smoothstep(0.26, 0.78, 0.42 * wave1 + 0.38 * wave2 + 0.20 * wave3));
    float shoulder = u_reflection.x * pow(aligned, u_reflection.z * 0.20);
    glint = u_reflection.y * pow(aligned, u_reflection.z) * broken * reflectionLimit;
    float brokenShoulder = shoulder * (0.82 + 0.32 * wave1 + 0.12 * wave2);
    vec3 base = u_seaGraphite + vec3(brightImage * 0.32 + u_swells.x * (billows - 0.20));
    return base + u_seaSilver * (brokenShoulder * reflectionLimit + glint);
  }

  float airDensity(vec3 point) {
    float altitude = max(length(point) - 1.0, 0.0);
    float tail = 1.0 - smoothstep(u_haze.x * 0.54, u_haze.x, altitude);
    return exp(-altitude / u_haze.y) * tail;
  }

  vec3 diffuseAtmosphere(vec3 plate, vec3 ray, float nearAir, float farAir, out float scatter) {
    // Integrate density through the actual shell depth. The same layer can
    // cross the front of the globe and extend past its geometric silhouette.
    float span = max(0.0, farAir - nearAir);
    float stepSize = span * 0.25;
    float depth = 0.0;
    for (int i = 0; i < 4; i++) {
      depth += airDensity(u_eye + ray * (nearAir + (float(i) + 0.5) * stepSize));
    }
    vec3 midpoint = u_eye + ray * (nearAir + span * 0.5);
    vec3 direction = normalize(midpoint);
    float clouding = opticalNoise(midpoint.xy * 7.2 + midpoint.z * vec2(2.8, -3.4));
    float weather = mix(1.0 - u_diffusion.x, 1.0 + u_diffusion.x, clouding);
    float lit = smoothstep(-0.42, 0.89, dot(direction, u_landLight));
    float scatterWeight = mix(1.0 - u_haze.w, 1.0, lit);
    float alpha = (1.0 - exp(-depth * stepSize * weather * u_haze.z)) * scatterWeight;
    vec3 mist = mix(u_hazeTint * 0.81, u_hazeTint, lit);
    scatter = alpha * lit;
    return mix(plate, mist, alpha);
  }

  void main() {
    vec2 uv = v_textureCoordinates;
    vec2 windowPoint = uv * 2.0 - 1.0;
    vec3 ray = normalize(u_forward + u_right * windowPoint.x + u_up * windowPoint.y);
    float site = -dot(u_eye, ray);
    vec3 crossRay = cross(u_eye, ray);
    float impactSquared = dot(crossRay, crossRay);
    float ground = 1.0 - impactSquared;
    float shell = (1.0 + u_haze.x) * (1.0 + u_haze.x) - impactSquared;

    vec3 background = backplate(uv);
    vec3 plate = background;
    float highlight = 0.0;
    float edgeWidth = max(0.00002, fwidth(ground));
    float coverage = smoothstep(-0.36 * edgeWidth, 0.64 * edgeWidth, ground);
    if (site > 0.0 && coverage > 0.0) {
      float surfaceDistance = site - sqrt(max(ground, 0.0));
      vec3 worldPoint = u_eye + ray * surfaceDistance;
      vec3 normal = normalize(worldPoint * u_ellipsoidScale);
      vec3 imagery = texture(colorTexture, uv).rgb;
      vec2 mask = waterMask(normal);
      vec3 matte;
      if (mask.r > 0.003) {
        vec3 toEye = normalize(-ray / u_ellipsoidScale);
        float glint;
        vec3 sea = oceanMaterial(imagery, normal, toEye, mask.g, glint);
        matte = mask.r > 0.997
          ? sea
          : mix(landMaterial(uv, imagery, normal, coverage), sea, mask.r);
        highlight += glint * 1.5;
      } else {
        matte = landMaterial(uv, imagery, normal, coverage);
      }
      plate = mix(background, matte, coverage);
      highlight += smoothstep(0.64, 0.91, dot(matte, LUMA)) * coverage * 0.47;
    }

    if (shell > 0.0 && site + sqrt(shell) > 0.0) {
      float nearAir = max(0.0, site - sqrt(shell));
      float farAir = site + sqrt(shell);
      float scatter;
      if (coverage >= 0.999 && site > 0.0) {
        plate = diffuseAtmosphere(plate, ray, nearAir, site - sqrt(max(ground, 0.0)), scatter);
      } else {
        vec3 across = diffuseAtmosphere(plate, ray, nearAir, farAir, scatter);
        if (ground > 0.0 && site > 0.0) {
          float frontScatter;
          vec3 inFront = diffuseAtmosphere(plate, ray, nearAir, site - sqrt(ground), frontScatter);
          across = mix(across, inFront, coverage);
          scatter = mix(scatter, frontScatter, coverage);
        }
        plate = across;
      }
      highlight += scatter * u_diffusion.y;
    }

    // Negative shoulder; only the brightest silver rolls towards paper white.
    plate -= max(plate - vec3(0.83), 0.0) * 0.34;
    out_FragColor = vec4(clamp(plate, 0.0, 1.0), clamp(highlight, 0.0, 1.0));
  }
`;
