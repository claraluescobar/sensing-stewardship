const EARTH_RADIUS_METERS = 6_371_000;
const BASE_VIEW_HEIGHT = 16_800_000;

/**
 * Centralised visual parameters for the observatory.
 * Tweak these values to refine the atmosphere, imagery grade, grain, grid
 * weight and initial framing without touching rendering code.
 */
export const VISUALS = {
  palette: {
    backdrop: "#bfc2bc",
    backdropDeep: "#929893",
    backdropLight: "#eeeee6",
    ink: "#242624",
    inkSoft: "rgba(36, 38, 36, 0.68)",
    inkMuted: "rgba(36, 38, 36, 0.5)",
    inkFaint: "rgba(36, 38, 36, 0.34)",
    paper: "#f1f1ed",
    starLight: "#f5f5f1",
    starMid: "#d3d5d1",
    starShade: "#9ea19d",
  },
  typography: {
    titleFamily: "var(--font-observatory-title), var(--font-display)",
    titleWeight: 200,
    titleSize: "clamp(16px, min(3.35vw, 4.6svh), 42px)",
    titleLeading: 1.04,
    titleColumnGap: "clamp(8px, 1.1vw, 19px)",
  },
  globe: {
    /** Apparent radius multiplier relative to the original default view. */
    initialScale: 1.36,
    baseViewHeight: BASE_VIEW_HEIGHT,
    // Extra canvas to the right keeps picking and projection in the same space.
    overscan: "11%",
    portraitOverscan: "9%",
    portraitHorizontalFov: 50,
    maxViewportDiameter: 0.88,
    maxPixelRatio: 1.8,
  },
  imagery: {
    satellite: {
      saturation: 0.88,
      contrast: 1,
      brightness: 1,
      gamma: 1,
    },
    fallback: {
      saturation: 0.74,
      contrast: 1,
      brightness: 1,
      gamma: 1,
    },
  },
  backplate: {
    graphite: "#686e71",
    silver: "#c7caca",
    pearl: "#f4f2e9",
    // Screen-space positions are measured from the lower-left.
    pearlWindow: [0.18, 0.57],
    silverWindow: [0.88, 0.77],
    graphitePocket: [0.81, 0.19],
    leakPosition: [0.22, 0.32],
    leakIntensity: 0.36,
    emulsionMottling: 0.048,
  },
  land: {
    shadow: 0.30,
    highlight: 0.92,
    gamma: 0.76,
    chroma: 0.14,
    fineRadius: 1.3,
    broadRadius: 6.8,
    fineDetail: 0.42,
    broadDetail: 0.68,
    lightLonLat: [-101, 40],
    fill: 0.83,
    key: 1.15,
  },
  ocean: {
    mask: "/observatory/ocean-mask.png",
    graphite: "#33393c",
    silver: "#eeeae1",
    lightLonLat: [-11, 37],
    shoulder: 0.23,
    glint: 0.50,
    lobePower: 47,
    roughness: 0.102,
    swell: 0.085,
    rippleFrequency: 119,
    driftRate: 0.34,
    // The generalized offshore mask isn't a local shoreline or river dataset.
    fadeAltitude: [1_600_000, 5_000_000],
  },
  atmosphere: {
    tint: "#e9ece9",
    shellThickness: 0.107,
    scaleHeight: 0.031,
    density: 3.7,
    lightScattering: 0.73,
    densityVariation: 0.44,
    diffusion: 0.32,
  },
  print: {
    grain: 0.071,
    grainSize: 0.85,
    grainFrameRate: 4,
    halationTint: "#f7eee1",
    halationRadius: 13,
    halationIntensity: 0.30,
    highlightThreshold: 0.69,
    highlightSoftness: 0.19,
  },
  grid: {
    screenMajorOpacity: 0.069,
    screenMinorOpacity: 0.018,
    screenColumns: 8,
    screenRows: 6,
    screenSamples: [[3, 2], [6, 4]],
    screenLabelSize: 8.5,
    /** Silver linework reads against the darker graphite-toned imagery. */
    lineColor: "#f3f4f0",
    lineOpacity: 0.54,
    lineWidth: 0.56,
    labelColor: "#f4f4f0",
    labelOutlineColor: "#151715",
    labelOpacity: 0.95,
    labelOutlineOpacity: 0.66,
    labelOutlineWidth: 1.5,
    labelSize: 10,
    labelClearance: 5,
    maxLongitudeLabels: 7,
    maxLatitudeLabels: 5,
  },
  marker: {
    annotationWidth: 246,
    previewWidth: 224,
    previewClearance: 206,
    edgeInset: 14,
    leaderLength: "clamp(16px, 2.6vw, 34px)",
    leaderOpacity: 0.83,
  },
} as const;

export const DEFAULT_VIEW_HEIGHT =
  (EARTH_RADIUS_METERS + VISUALS.globe.baseViewHeight) /
    VISUALS.globe.initialScale -
  EARTH_RADIUS_METERS;
