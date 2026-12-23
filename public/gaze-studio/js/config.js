// Single source of truth for Gaze Overlay Studio v2.0.0 branding, presets, and defaults.
// Pure static module — relative paths only, no host or filesystem assumptions.

export const APP_VERSION =
  (typeof window !== 'undefined' && typeof window.__APP_VERSION__ === 'string' && window.__APP_VERSION__) ||
  '2.0.0';

export const APP_CONFIG = Object.freeze({
  name: 'Gaze Overlay Studio',
  version: APP_VERSION,
  repoUrl: 'https://github.com/HolyVibeCoding/gaze-overlay-studio',
  repoLabel: 'HolyVibeCoding/gaze-overlay-studio',
  storageKey: 'gaze-overlay-studio:signallab:v1',
  annotationsStorageKey: 'gaze-overlay-studio:annotations:v1',
  legacyStorageKeys: [
    'gaze-overlay-studio:settings:v3',
    'gaze-overlay-studio:settings:v2',
    'gaze-overlay-studio:settings:v1',
  ],
  defaultLang: 'uk',
  supportedLangs: ['en', 'uk', 'ru'],
  defaultFps: 30,
});

export const ACCENT_PRESETS = Object.freeze([
  {
    id: 'cyan',
    labelKey: 'accentCyan',
    hex: '#22d3ee',
    strong: '#06b6d4',
    dim: 'rgba(34, 211, 238, 0.14)',
    border: 'rgba(34, 211, 238, 0.36)',
    glow: 'rgba(34, 211, 238, 0.68)',
  },
  {
    id: 'ice',
    labelKey: 'accentIce',
    hex: '#7dd3fc',
    strong: '#38bdf8',
    dim: 'rgba(125, 211, 252, 0.14)',
    border: 'rgba(125, 211, 252, 0.38)',
    glow: 'rgba(125, 211, 252, 0.66)',
  },
  {
    id: 'blue',
    labelKey: 'accentBlue',
    hex: '#38bdf8',
    strong: '#0ea5e9',
    dim: 'rgba(56, 189, 248, 0.14)',
    border: 'rgba(56, 189, 248, 0.36)',
    glow: 'rgba(56, 189, 248, 0.68)',
  },
  {
    id: 'emerald',
    labelKey: 'accentEmerald',
    hex: '#10b981',
    strong: '#059669',
    dim: 'rgba(16, 185, 129, 0.14)',
    border: 'rgba(16, 185, 129, 0.36)',
    glow: 'rgba(16, 185, 129, 0.68)',
  },
  {
    id: 'amber',
    labelKey: 'accentAmber',
    hex: '#f59e0b',
    strong: '#d97706',
    dim: 'rgba(245, 158, 11, 0.14)',
    border: 'rgba(245, 158, 11, 0.38)',
    glow: 'rgba(245, 158, 11, 0.65)',
  },
  {
    id: 'violet',
    labelKey: 'accentViolet',
    hex: '#a78bfa',
    strong: '#7c3aed',
    dim: 'rgba(167, 139, 250, 0.14)',
    border: 'rgba(167, 139, 250, 0.38)',
    glow: 'rgba(167, 139, 250, 0.68)',
  },
  {
    id: 'ruby',
    labelKey: 'accentRuby',
    hex: '#fb7185',
    strong: '#e11d48',
    dim: 'rgba(251, 113, 133, 0.14)',
    border: 'rgba(251, 113, 133, 0.38)',
    glow: 'rgba(251, 113, 133, 0.68)',
  },
  {
    id: 'red',
    labelKey: 'accentRed',
    hex: '#ef4444',
    strong: '#dc2626',
    dim: 'rgba(239, 68, 68, 0.14)',
    border: 'rgba(239, 68, 68, 0.38)',
    glow: 'rgba(239, 68, 68, 0.68)',
  },
]);

export function hexToRgb(hex) {
  if (typeof hex !== 'string') return { r: 34, g: 211, b: 238 };
  let clean = hex.trim().replace('#', '');
  if (clean.length === 3) {
    clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
  }
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return { r: 34, g: 211, b: 238 };
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

export function normalizeHex(hex, fallback = '#22d3ee') {
  if (typeof hex !== 'string') return fallback;
  let clean = hex.trim().replace('#', '');
  if (clean.length === 3 && /^[0-9a-fA-F]{3}$/.test(clean)) {
    clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
  }
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return `#${clean.toLowerCase()}`;
}

export function buildCustomAccentPreset(hex) {
  const safeHex = normalizeHex(hex, '#22d3ee');
  const { r, g, b } = hexToRgb(safeHex);
  const darken = (v) => Math.max(0, Math.round(v * 0.78));
  const strong = `#${[darken(r), darken(g), darken(b)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  return {
    id: 'custom',
    labelKey: 'accentCustom',
    hex: safeHex,
    strong,
    dim: `rgba(${r}, ${g}, ${b}, 0.14)`,
    border: `rgba(${r}, ${g}, ${b}, 0.38)`,
    glow: `rgba(${r}, ${g}, ${b}, 0.68)`,
  };
}

export function getAccentPreset(id, customHex = '#22d3ee') {
  if (id === 'custom') return buildCustomAccentPreset(customHex);
  return ACCENT_PRESETS.find((p) => p.id === id) || ACCENT_PRESETS[0];
}

export const PERF_PRESETS = Object.freeze({
  low: { analysisRes: 160, intervalMs: 33, minIntervalMs: 16, maxIntervalMs: 66, targetBudgetMs: 26, labelKey: 'perfShortLow' },
  balanced: { analysisRes: 192, intervalMs: 16, minIntervalMs: 16, maxIntervalMs: 40, targetBudgetMs: 22, labelKey: 'perfShortBalanced' },
  high: { analysisRes: 256, intervalMs: 16, minIntervalMs: 16, maxIntervalMs: 33, targetBudgetMs: 18, labelKey: 'perfShortHigh' },
});

export const DEFAULT_SETTINGS = Object.freeze({
  lang: 'uk',
  accentColor: 'custom',
  customAccentHex: '#ffffff',
  perfMode: 'balanced',
  trackingMode: 'auto',
  eyeView: 'both',
  filterType: 'one-euro', // 'kalman' | 'one-euro' | 'ema'
  gainX: 2.2,
  gainY: 2.2,
  deadzone: 0.012,
  smoothing: 0.38,
  tremorComp: 0.35,
  driftComp: 0.0,
  invertY: false,
  calOffsetDX: 0,
  calOffsetDY: 0,
  calScaleX: 1,
  calScaleY: 1,
  skipPausedRedraw: true,
  showFps: true,
  // Overlay layer toggles
  showVector: true,
  showLabel: true,
  showReticles: true,
  showLandmarks: false,
  showFaceMesh: false,
  showEyelids: true,
  showIpAxis: true,
  showHeatmap: false,
  showScanpath: true,
  showAoi: true,
  // Per-element colors & styling
  lineThickness: 1.8,
  pointSize: 3.0,
  overlayOpacity: 0.92,
  colorLeftEye: '#ffffff',
  colorRightEye: '#d4d4d4',
  colorLandmarks: '#a3a3a3',
  colorVector: '#ffffff',
  burnTelemetry: true,
  captureAudio: false,
  autoLoadRecording: true,
  recordSource: 'composite', // 'composite' | 'camera'
  cameraResolution: '720p', // '720p' | '1080p'
  cameraCaptureMode: 'clean', // 'clean' | 'overlay' | '3d'
  cameraFacing: 'user', // 'user' | 'environment'
  glow: 0.65,
  reticleScale: 1.0,
  eyeZoom: 3.0,
  interpolation: 'smooth',
  activeTab: 'tracking',
  consoleOpen: false,
  models3dOpen: true,
});
