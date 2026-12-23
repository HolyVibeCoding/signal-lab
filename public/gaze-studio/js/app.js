// Gaze Overlay Studio — main application orchestrator.
// Delegates persistence (storage.js), annotations/3D raycast (annotations.js),
// recording/exports (recording.js), and DOM helpers (ui.js).

import {
  APP_CONFIG,
  PERF_PRESETS,
  DEFAULT_SETTINGS,
  normalizeHex,
} from './config.js';
import { KeyframeStore } from './keyframes.js';
import { drawGazeOverlay, GazeHeatmap } from './overlay.js';
import { AutoGazeTracker } from './tracker.js';
import { EyeDetailRenderer, MovementChartRenderer } from './telemetry.js';
import { Face3DRenderer, Eye3DRenderer } from './models3d.js';
import { DebugConsole } from './debugConsole.js';
import { CanvasRecorder, triggerDownload } from './exporter.js';
import { DemoScenePlayer, seedDemoKeyframes, DEMO_WIDTH, DEMO_HEIGHT } from './demo.js';
import { createTranslator } from './i18n.js';
import { createPWAController } from './pwa.js';
import { ScanpathTracker, AoiManager, FatigueMonitor, TelemetryCsvLogger } from './analytics.js';
import { loadSettings, saveSettings, clearSettings } from './storage.js';
import {
  serializeAnnotations,
  persistAnnotations,
  applyAnnotationsObject,
  hydrateAnnotations,
  resolveAnnotationsForFrame,
  pushAnnotUndo,
  popAnnotUndo,
  clearAllAnnotations,
  handleAnnot2DTap,
  handleAnnot3DClick,
} from './annotations.js';
import {
  renderCompositeRecordFrame,
  exportPngSnapshot,
  exportFaceMeshOBJ,
  updateCodecMeta,
  toggleRecording as runToggleRecording,
  closeRecPreviewModal,
} from './recording.js';
import {
  VALID_TABS,
  collectElements,
  formatTime,
  showToast as showToastUI,
  buildAccentPicker,
  applyAccentColor as applyAccentColorUI,
  setModels3dOpen as setModels3dOpenUI,
  setFace3dExpanded as setFace3dExpandedUI,
  setConsoleOpen as setConsoleOpenUI,
  setActiveTab as setActiveTabUI,
  setDrawerOpen as setDrawerOpenUI,
  syncCameraOptionButtons,
  syncTimelineUI,
  updateKeyframeUI as updateKeyframeUIHelper,
  updateAnnotButtons as updateAnnotButtonsUI,
  updateAudioMeta as updateAudioMetaUI,
  updatePwaStatusUI as updatePwaStatusHelper,
  updateStatusPill as updateStatusPillUI,
  updateDiagnosticsUI as updateDiagnosticsHelper,
  applyTranslationsDOM,
} from './ui.js';

const FRAME_STEP = 1 / APP_CONFIG.defaultFps;
const VALID_MODES = new Set(['auto', 'manual', 'keyframes']);
const VALID_EYE_VIEWS = new Set(['both', 'left', 'right']);
const VALID_INTERP = new Set(['smooth', 'linear', 'step']);
const VALID_REC_SOURCES = new Set(['composite', 'camera']);
const VALID_CAM_RES = new Set(['720p', '1080p']);
const VALID_CAM_MODES = new Set(['clean', 'overlay', '3d']);
const VALID_CAM_FACING = new Set(['user', 'environment']);
const VALID_FILTERS = new Set(['one-euro', 'kalman', 'ema']);

const CAL_POINTS = [
  { x: 0.5, y: 0.5 },
  { x: 0.16, y: 0.2 },
  { x: 0.84, y: 0.2 },
  { x: 0.16, y: 0.8 },
  { x: 0.84, y: 0.8 },
];

const initialSettings = loadSettings();
const i18n = createTranslator(initialSettings.lang);
const { t } = i18n;
const el = collectElements();

const overlayCtx = el.overlayCanvas.getContext('2d');
const keyframes = new KeyframeStore();
const tracker = new AutoGazeTracker();
const recorder = new CanvasRecorder();
const demoPlayer = new DemoScenePlayer();

const eyeDetail = new EyeDetailRenderer(el.eyeDetailCanvas, el.eyeCoordOverlay, el.eyeEngineTag);
const chart = new MovementChartRenderer(
  el.movementChartCanvas,
  el.valH,
  el.valV,
  el.chartScaleTag,
  (u) => {
    if (!state.hasMedia) return;
    seekTo(u * getDuration());
  }
);

const face3d = new Face3DRenderer(el.face3dCanvas, el.face3dReadout);
const eye3d = new Eye3DRenderer(el.eye3dCanvas, el.eye3dReadout);
const heatmap = new GazeHeatmap(96, 54);
const scanpath = new ScanpathTracker({ maxAgeMs: 2600 });
const aoiManager = new AoiManager();
const fatigueMonitor = new FatigueMonitor();
const csvLogger = new TelemetryCsvLogger();
const debugConsole = new DebugConsole(el.debugConsoleList);
let lastAoiDomSyncMs = 0;
let lastModels3dRenderMs = 0;
let lastDetectLoopTs = 0;

const state = {
  hasMedia: false,
  sourceType: 'none', // 'none' | 'video' | 'demo'
  sourceName: 'None',
  videoUrl: null,
  trackingMode: 'auto',
  perfMode: 'balanced',
  eyeView: 'both',
  tapTarget: 'eye',
  activeTab: 'tracking',
  accentColor: 'cyan',
  customAccentHex: '#22d3ee',
  accentHex: '#22d3ee',
  skipPausedRedraw: true,
  showFps: true,
  captureAudio: false,
  autoLoadRecording: true,
  recordSource: 'composite',
  cameraResolution: '720p',
  cameraCaptureMode: 'clean',
  cameraFacing: 'user',
  cameraStream: null,
  cameraLastDetectTs: 0,
  cameraLastVideoTime: -1,
  cameraFrameSeq: 0,
  pwaInstalled: false,
  pwaOnline: true,
  consoleOpen: false,
  models3dOpen: true,
  face3dExpanded: false,
  calStep: -1,
  calSamples: [],
  isCameraRecording: false,
  isScreenSharing: false,
  screenStream: null,
  manualEye: { x: 0.45, y: 0.42 },
  manualTarget: { x: 0.62, y: 0.46 },
  autoTargetOverride: null,
  annotations: { visible: true, points: [], lines: [], nextId: 1 },
  pendingLinePointId: null,
  draggingAnnotPointId: null,
  annotHistory: [],
  isPointerDown: false,
  isTimelineScrubbing: false,
  lastTracking: null,
  displayTracking: null,
  lastRenderTs: performance.now(),
  cameraLastDetectSeq: -1,
  lastTimeRendered: -1,
  lastDetectTime: -1,
  rawFrameTime: -1,
  needsFrameSync: false,
  forceRender: true,
  lastDragSeedTs: 0,
  detectTimer: null,
  // Adaptive detection frequency state
  adaptiveIntervalMs: PERF_PRESETS.balanced.intervalMs,
  avgDetectLatencyMs: 0,
  fpsFrames: 0,
  fpsLastTs: performance.now(),
  trackFrames: 0,
  trackFpsLastTs: performance.now(),
  lastTrackFpsStr: '—',
  toastTimer: null,
  recordedBlob: null,
  recordedUrl: null,
  recordedFilename: 'gaze-overlay.webm',
};

const rawFrameCanvas = document.createElement('canvas');
const rawFrameCtx = rawFrameCanvas.getContext('2d');
const recordCanvas = document.createElement('canvas');
const recordCtx = recordCanvas.getContext('2d');

// Convenience wrappers binding local singletons
const showToast = (msg, ms = 3000) => showToastUI(el, state, msg, ms);
const updateAnnotButtons = () => updateAnnotButtonsUI(el, state);
const updateAudioMeta = () => updateAudioMetaUI(el, state, t);
const updatePwaStatusUI = () => updatePwaStatusHelper(el, state, t);
const updateStatusPill = (kind, text, engineText) => updateStatusPillUI(el, tracker, kind, text, engineText);
const updateDiagnosticsUI = () => updateDiagnosticsHelper({ el, state, tracker, recorder, t });
const updateKeyframeUI = () => updateKeyframeUIHelper(el, keyframes, getDuration());
const setStartScreenVisible = (visible) => {
  el.startScreen.hidden = !visible;
};
const setActiveTab = (tab, persist = true) => setActiveTabUI(state, tab, persist);
const setDrawerOpen = (open, tab = null) => setDrawerOpenUI(el, state, open, tab);
const setModels3dOpen = (open, persist = true) => setModels3dOpenUI(el, state, open, persist);
const setFace3dExpanded = (expanded) => setFace3dExpandedUI(el, state, face3d, t, expanded);
const setConsoleOpen = (open, persist = true) => setConsoleOpenUI(el, state, open, persist);
const applyAccentColor = (id, persist = false, customHex = null) =>
  applyAccentColorUI({ el, state, eyeDetail, chart, face3d, eye3d, id, persist, customHex });

const pwa = createPWAController({
  appVersion: APP_CONFIG.version,
  onInstallChange: ({ isInstalled }) => {
    state.pwaInstalled = isInstalled;
    updatePwaStatusUI();
  },
  onUpdateReady: (ready) => {
    if (el.pwaUpdateBanner) el.pwaUpdateBanner.hidden = !ready;
  },
  onOnlineChange: (online) => {
    state.pwaOnline = online;
    updatePwaStatusUI();
  },
  onCacheVersion: (ver) => {
    if (el.pwaCacheVal) el.pwaCacheVal.textContent = ver;
  },
});

// Adaptive detection scheduler adjusting interval inside the preset's [min, max] bounds
function resetAdaptiveDetection(mode = state.perfMode) {
  const preset = PERF_PRESETS[mode] || PERF_PRESETS.balanced;
  state.adaptiveIntervalMs = preset.intervalMs;
  state.avgDetectLatencyMs = 0;
  updateAdaptiveReadout();
}

function updateAdaptiveDetection(latencyMs, preset) {
  const lat = Number.isFinite(latencyMs) && latencyMs > 0 ? latencyMs : 0;
  state.avgDetectLatencyMs = state.avgDetectLatencyMs > 0
    ? state.avgDetectLatencyMs * 0.72 + lat * 0.28
    : lat;

  const minMs = preset.minIntervalMs ?? Math.round(preset.intervalMs * 0.75);
  const maxMs = preset.maxIntervalMs ?? Math.round(preset.intervalMs * 2.0);
  const budget = preset.targetBudgetMs ?? 20;

  if (state.avgDetectLatencyMs > budget * 1.28) {
    state.adaptiveIntervalMs = Math.min(maxMs, state.adaptiveIntervalMs * 1.08 + 1);
  } else if (state.avgDetectLatencyMs < budget * 0.85) {
    state.adaptiveIntervalMs = Math.max(minMs, state.adaptiveIntervalMs * 0.85);
  }
  updateAdaptiveReadout();
}

function updateAdaptiveReadout() {
  if (!el.diagAdaptInterval) return;
  const ms = Math.max(1, Math.round(state.adaptiveIntervalMs));
  const hz = Math.round(1000 / ms);
  el.diagAdaptInterval.textContent = `${hz} Hz · ${ms}ms`;
}

function setShowHeatmap(enabled, persist = true) {
  const on = Boolean(enabled);
  if (el.chkShowHeatmap) el.chkShowHeatmap.checked = on;
  if (el.btnHeatmapQuick) {
    el.btnHeatmapQuick.classList.toggle('active', on);
    el.btnHeatmapQuick.setAttribute('aria-pressed', String(on));
  }
  if (persist) saveSettings({ showHeatmap: on });
  state.forceRender = true;
}

function setCameraResolution(res) {
  state.cameraResolution = VALID_CAM_RES.has(res) ? res : '720p';
  saveSettings({ cameraResolution: state.cameraResolution });
  syncCameraOptionButtons(state);
}

function setCameraCaptureMode(mode) {
  state.cameraCaptureMode = VALID_CAM_MODES.has(mode) ? mode : 'clean';
  saveSettings({ cameraCaptureMode: state.cameraCaptureMode });
  syncCameraOptionButtons(state);
}

function setCameraFacing(facing) {
  state.cameraFacing = VALID_CAM_FACING.has(facing) ? facing : 'user';
  saveSettings({ cameraFacing: state.cameraFacing });
  syncCameraOptionButtons(state);
}

function applySettingsToUI(settings) {
  state.perfMode = PERF_PRESETS[settings.perfMode] ? settings.perfMode : DEFAULT_SETTINGS.perfMode;
  state.trackingMode = VALID_MODES.has(settings.trackingMode) ? settings.trackingMode : DEFAULT_SETTINGS.trackingMode;
  state.eyeView = VALID_EYE_VIEWS.has(settings.eyeView) ? settings.eyeView : DEFAULT_SETTINGS.eyeView;
  state.skipPausedRedraw = Boolean(settings.skipPausedRedraw);
  state.showFps = Boolean(settings.showFps);
  state.captureAudio = Boolean(settings.captureAudio);
  state.autoLoadRecording = Boolean(settings.autoLoadRecording);
  state.recordSource = VALID_REC_SOURCES.has(settings.recordSource) ? settings.recordSource : DEFAULT_SETTINGS.recordSource;
  state.cameraResolution = VALID_CAM_RES.has(settings.cameraResolution) ? settings.cameraResolution : DEFAULT_SETTINGS.cameraResolution;
  state.cameraCaptureMode = VALID_CAM_MODES.has(settings.cameraCaptureMode) ? settings.cameraCaptureMode : DEFAULT_SETTINGS.cameraCaptureMode;
  state.cameraFacing = VALID_CAM_FACING.has(settings.cameraFacing) ? settings.cameraFacing : DEFAULT_SETTINGS.cameraFacing;
  state.activeTab = VALID_TABS.has(settings.activeTab) ? settings.activeTab : DEFAULT_SETTINGS.activeTab;

  resetAdaptiveDetection(state.perfMode);

  el.colLeftEye.value = normalizeHex(settings.colorLeftEye, DEFAULT_SETTINGS.colorLeftEye);
  el.colRightEye.value = normalizeHex(settings.colorRightEye, DEFAULT_SETTINGS.colorRightEye);
  el.colLandmarks.value = normalizeHex(settings.colorLandmarks, DEFAULT_SETTINGS.colorLandmarks);
  el.colVector.value = normalizeHex(settings.colorVector, DEFAULT_SETTINGS.colorVector);

  applyAccentColor(
    settings.accentColor || DEFAULT_SETTINGS.accentColor,
    false,
    settings.customAccentHex || DEFAULT_SETTINGS.customAccentHex
  );

  el.perfModeSelect.value = state.perfMode;
  el.chkSkipPaused.checked = state.skipPausedRedraw;
  el.chkShowFps.checked = state.showFps;
  el.statusPill.hidden = !state.showFps;

  const filterType = VALID_FILTERS.has(settings.filterType) ? settings.filterType : DEFAULT_SETTINGS.filterType;
  el.filterTypeSelect.value = filterType;
  tracker.setFilterType(filterType);

  const legacyGain = Number.isFinite(Number(settings.gain)) ? Number(settings.gain) : DEFAULT_SETTINGS.gainX;
  const gainX = Number.isFinite(Number(settings.gainX)) ? Number(settings.gainX) : legacyGain;
  const gainY = Number.isFinite(Number(settings.gainY)) ? Number(settings.gainY) : legacyGain;
  const deadzone = Number.isFinite(Number(settings.deadzone)) ? Number(settings.deadzone) : DEFAULT_SETTINGS.deadzone;
  const smooth = Number.isFinite(Number(settings.smoothing)) ? Number(settings.smoothing) : DEFAULT_SETTINGS.smoothing;
  const tremor = Number.isFinite(Number(settings.tremorComp)) ? Number(settings.tremorComp) : DEFAULT_SETTINGS.tremorComp;
  const drift = Number.isFinite(Number(settings.driftComp)) ? Number(settings.driftComp) : DEFAULT_SETTINGS.driftComp;
  const invertY = Boolean(settings.invertY);

  el.gainXRange.value = String(gainX);
  el.gainYRange.value = String(gainY);
  el.deadzoneRange.value = String(deadzone);
  el.smoothRange.value = String(smooth);
  el.tremorRange.value = String(tremor);
  el.driftRange.value = String(drift);
  el.chkInvertY.checked = invertY;

  tracker.setGainX(gainX);
  tracker.setGainY(gainY);
  tracker.setDeadzone(deadzone);
  tracker.setSmoothing(smooth);
  tracker.setTremorComp(tremor);
  tracker.setDriftComp(drift);
  tracker.setInvertY(invertY);
  tracker.setCalibration(
    settings.calOffsetDX || 0,
    settings.calOffsetDY || 0,
    settings.calScaleX || 1,
    settings.calScaleY || 1
  );

  el.gainXReadout.textContent = `${gainX.toFixed(1)}×`;
  el.gainYReadout.textContent = `${gainY.toFixed(1)}×`;
  el.deadzoneReadout.textContent = deadzone.toFixed(3);
  el.smoothReadout.textContent = smooth.toFixed(2);
  el.tremorReadout.textContent = tremor.toFixed(2);
  el.driftReadout.textContent = drift.toFixed(2);

  el.chkShowVector.checked = Boolean(settings.showVector);
  el.chkShowLabel.checked = Boolean(settings.showLabel);
  el.chkShowReticles.checked = Boolean(settings.showReticles);
  el.chkShowIpAxis.checked = settings.showIpAxis !== false;
  el.chkShowEyelids.checked = settings.showEyelids !== false;
  el.chkShowLandmarks.checked = Boolean(settings.showLandmarks);
  el.chkShowFaceMesh.checked = Boolean(settings.showFaceMesh);
  setShowHeatmap(Boolean(settings.showHeatmap), false);
  setShowScanpath(settings.showScanpath !== false, false);
  if (el.chkShowAoi) el.chkShowAoi.checked = settings.showAoi !== false;
  renderAoiStatsUI();

  const lineThickness = Number.isFinite(Number(settings.lineThickness)) ? Number(settings.lineThickness) : DEFAULT_SETTINGS.lineThickness;
  const pointSize = Number.isFinite(Number(settings.pointSize)) ? Number(settings.pointSize) : DEFAULT_SETTINGS.pointSize;
  const overlayOpacity = Number.isFinite(Number(settings.overlayOpacity)) ? Number(settings.overlayOpacity) : DEFAULT_SETTINGS.overlayOpacity;

  el.lineThicknessRange.value = String(lineThickness);
  el.pointSizeRange.value = String(pointSize);
  el.overlayOpacityRange.value = String(overlayOpacity);
  el.lineThicknessReadout.textContent = lineThickness.toFixed(1);
  el.pointSizeReadout.textContent = pointSize.toFixed(1);
  el.overlayOpacityReadout.textContent = `${Math.round(overlayOpacity * 100)}%`;

  el.recSourceSelect.value = state.recordSource;
  el.chkAutoLoadRec.checked = state.autoLoadRecording;
  el.chkBurnTelemetry.checked = Boolean(settings.burnTelemetry);
  el.chkCaptureAudio.checked = state.captureAudio;
  el.video.muted = !state.captureAudio;

  const glow = Number.isFinite(Number(settings.glow)) ? Number(settings.glow) : DEFAULT_SETTINGS.glow;
  const reticleScale = Number.isFinite(Number(settings.reticleScale)) ? Number(settings.reticleScale) : DEFAULT_SETTINGS.reticleScale;
  const eyeZoom = Number.isFinite(Number(settings.eyeZoom)) ? Number(settings.eyeZoom) : DEFAULT_SETTINGS.eyeZoom;

  el.glowRange.value = String(glow);
  el.reticleScaleRange.value = String(reticleScale);
  el.zoomRange.value = String(eyeZoom);
  eyeDetail.setZoom(eyeZoom);
  el.zoomReadout.textContent = `${eyeZoom.toFixed(2).replace(/\.00$/, '.0')}×`;

  const interp = VALID_INTERP.has(settings.interpolation) ? settings.interpolation : DEFAULT_SETTINGS.interpolation;
  keyframes.interpolation = interp;
  el.interpSelect.value = interp;

  setModels3dOpen(settings.models3dOpen !== false, false);
  setConsoleOpen(Boolean(settings.consoleOpen), false);
  setEyeView(state.eyeView, false);
  setActiveTab(state.activeTab, false);
  syncCameraOptionButtons(state);
  updateCodecMeta(el);
  updateAudioMeta();
  updateModeUI();
}

function applyTranslations() {
  applyTranslationsDOM({ el, i18n, t, eyeDetail, chart, recorder });
  updateCodecMeta(el);
  updatePwaStatusUI();
  updateAudioMeta();
  updateModeUI();
  updateDiagnosticsUI();
  renderAoiStatsUI();
  state.forceRender = true;
}

function setShowScanpath(enabled, persist = true) {
  const on = Boolean(enabled);
  if (el.chkShowScanpath) el.chkShowScanpath.checked = on;
  if (el.btnScanpathQuick) {
    el.btnScanpathQuick.classList.toggle('active', on);
    el.btnScanpathQuick.setAttribute('aria-pressed', String(on));
  }
  if (persist) saveSettings({ showScanpath: on });
  state.forceRender = true;
}

function renderAoiStatsUI() {
  if (!el.aoiStatsList) return;
  const stats = aoiManager.getStats();
  if (stats.length === 0) {
    el.aoiStatsList.innerHTML = `<div class="aoi-empty">${t('aoiEmpty')}</div>`;
    return;
  }
  el.aoiStatsList.innerHTML = '';
  for (const s of stats) {
    const row = document.createElement('div');
    row.className = `aoi-stat-row${s.active ? ' is-active' : ''}`;

    const top = document.createElement('div');
    top.className = 'aoi-stat-top';
    const dot = document.createElement('span');
    dot.className = 'aoi-color-dot';
    dot.style.background = s.color;
    const lbl = document.createElement('span');
    lbl.className = 'aoi-stat-label';
    lbl.textContent = s.label;
    const metrics = document.createElement('span');
    metrics.className = 'aoi-stat-metrics';
    metrics.textContent = `${Math.round(s.pct)}% · ${s.hits}× · ${s.dwellSec.toFixed(1)}s`;
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'aoi-del-btn';
    del.textContent = '✕';
    del.setAttribute('aria-label', `Delete ${s.label}`);
    del.addEventListener('click', () => {
      aoiManager.deleteZone(s.id);
      renderAoiStatsUI();
      state.forceRender = true;
    });
    top.append(dot, lbl, metrics, del);

    const track = document.createElement('div');
    track.className = 'aoi-bar-track';
    const fill = document.createElement('div');
    fill.className = 'aoi-bar-fill';
    fill.style.width = `${Math.min(100, s.pct).toFixed(1)}%`;
    fill.style.background = s.color;
    track.appendChild(fill);

    row.append(top, track);
    el.aoiStatsList.appendChild(row);
  }
}

function setLanguage(lang) {
  const next = i18n.setLang(lang);
  saveSettings({ lang: next });
  applyTranslations();
}

function cycleLanguage() {
  const langs = APP_CONFIG.supportedLangs;
  const idx = langs.indexOf(i18n.getLang());
  setLanguage(langs[(idx + 1) % langs.length]);
}

function getDuration() {
  if (state.sourceType === 'demo') return demoPlayer.duration;
  if (state.sourceType === 'video') return Number.isFinite(el.video.duration) ? el.video.duration : 0;
  return 0;
}

function getCurrentTime() {
  if (state.sourceType === 'demo') return demoPlayer.currentTime;
  if (state.sourceType === 'video') return el.video.currentTime || 0;
  return 0;
}

function isPaused() {
  if (state.sourceType === 'demo') return demoPlayer.paused;
  return el.video.paused;
}

function getSourceDims() {
  if (state.sourceType === 'demo') return { w: DEMO_WIDTH, h: DEMO_HEIGHT };
  if (state.sourceType === 'video') return { w: el.video.videoWidth || 0, h: el.video.videoHeight || 0 };
  return { w: 0, h: 0 };
}

function seekTo(timeSec) {
  const dur = getDuration();
  if (dur <= 0) return;
  const clamped = Math.min(dur, Math.max(0, timeSec));
  if (state.sourceType === 'demo') {
    demoPlayer.currentTime = clamped;
  } else if (state.sourceType === 'video') {
    el.video.currentTime = clamped;
    state.needsFrameSync = true;
  }
  tracker.resetForSeek();
  face3d.invalidateTexture();
  eyeDetail.reset();
  state.lastDetectTime = -1;
  state.forceRender = true;
  syncTimelineUI(el, clamped, dur);
  chart.markDirty();
}

function togglePlayPause() {
  if (!state.hasMedia) return;
  if (state.sourceType === 'demo') {
    if (demoPlayer.paused) demoPlayer.play();
    else demoPlayer.pause();
  } else {
    if (el.video.paused) el.video.play().catch((err) => showToast(`Playback blocked: ${err.message}`));
    else el.video.pause();
  }
  state.forceRender = true;
  updatePlayButtonIcon();
}

function stepFrame(dir) {
  if (!state.hasMedia) return;
  if (!isPaused()) {
    if (state.sourceType === 'demo') demoPlayer.pause();
    else el.video.pause();
    updatePlayButtonIcon();
  }
  seekTo(getCurrentTime() + dir * FRAME_STEP);
}

function updatePlayButtonIcon() {
  const paused = isPaused();
  el.iconPlay.hidden = !paused;
  el.iconPause.hidden = paused;
}

function refreshPausedOverlay() {
  if (state.trackingMode === 'auto') {
    const reprojected = tracker.reprojectLast();
    if (reprojected) {
      state.lastTracking = state.autoTargetOverride
        ? {
            ...reprojected,
            target: state.autoTargetOverride,
            dx: state.autoTargetOverride.x - reprojected.eye.x,
            dy: state.autoTargetOverride.y - reprojected.eye.y,
          }
        : reprojected;
    }
  }
  state.forceRender = true;
  chart.markDirty();
}

async function initAutoTracker(forceRetry = false) {
  if (forceRetry && tracker.mpStatus === 'unavailable') {
    tracker.mpStatus = 'idle';
    tracker.lastError = '';
  }
  updateDiagnosticsUI();
  await tracker.ensureLoaded((status, msg) => {
    el.autoStatusText.textContent = msg;
    updateDiagnosticsUI();
    if (status === 'fallback') {
      showToast(t('toastWasmFallback'), 3600);
    }
  });
  updateDiagnosticsUI();
}

function loadVideoBlob(blobOrFile, displayName, autoToast = null) {
  if (!blobOrFile) return;
  if (state.videoUrl) {
    URL.revokeObjectURL(state.videoUrl);
    state.videoUrl = null;
  }

  demoPlayer.pause();
  state.videoUrl = URL.createObjectURL(blobOrFile);
  state.sourceType = 'video';
  state.sourceName = displayName || 'Recorded Clip';
  state.hasMedia = true;
  state.lastTimeRendered = -1;
  state.lastDetectTime = -1;
  state.rawFrameTime = -1;
  state.needsFrameSync = true;
  state.forceRender = true;
  state.lastTracking = null;
  state.autoTargetOverride = null;
  state.manualEye = { x: 0.45, y: 0.42 };
  state.manualTarget = { x: 0.62, y: 0.46 };

  tracker.reset();
  tracker.seedEye(state.manualEye.x, state.manualEye.y);
  face3d.invalidateTexture();
  eyeDetail.reset();
  keyframes.clear();
  chart.clear();
  heatmap.clear();

  el.video.muted = !state.captureAudio;
  el.video.src = state.videoUrl;
  el.video.playbackRate = Number(el.speedSelect.value) || 1;
  el.video.load();

  setStartScreenVisible(false);
  el.emptyState.hidden = true;
  el.stageHud.hidden = false;
  el.metaSource.textContent = state.sourceName;
  el.btnClearTargetOverride.hidden = true;

  if (state.trackingMode === 'auto') initAutoTracker();
  showToast(autoToast || t('toastLoadedFile', { name: state.sourceName }));
}

function loadLocalVideo(file) {
  loadVideoBlob(file, file?.name || 'Local Video');
}

function loadDemoClip() {
  if (state.videoUrl) {
    URL.revokeObjectURL(state.videoUrl);
    state.videoUrl = null;
  }
  el.video.pause();
  el.video.removeAttribute('src');

  state.sourceType = 'demo';
  state.sourceName = 'Synthetic Demo Clip';
  state.hasMedia = true;
  state.lastTimeRendered = -1;
  state.lastDetectTime = -1;
  state.rawFrameTime = -1;
  state.needsFrameSync = false;
  state.forceRender = true;
  state.lastTracking = null;
  state.autoTargetOverride = null;
  demoPlayer.currentTime = 0;
  demoPlayer.playbackRate = Number(el.speedSelect.value) || 1;
  demoPlayer.play();

  tracker.reset();
  tracker.seedEye(0.365, 0.425);
  state.manualEye = { x: 0.365, y: 0.425 };
  state.manualTarget = { x: 0.72, y: 0.34 };
  face3d.invalidateTexture();
  eyeDetail.reset();

  seedDemoKeyframes(keyframes);
  chart.clear();
  heatmap.clear();
  if (state.trackingMode === 'keyframes') {
    chart.rebuildFromKeyframes(keyframes, demoPlayer.duration);
  }

  setStartScreenVisible(false);
  el.emptyState.hidden = true;
  el.stageHud.hidden = false;
  el.metaSource.textContent = state.sourceName;
  el.metaRes.textContent = `${DEMO_WIDTH}×${DEMO_HEIGHT}`;
  el.durationLabel.textContent = formatTime(demoPlayer.duration);
  el.btnClearTargetOverride.hidden = true;

  updateKeyframeUI();
  updatePlayButtonIcon();

  if (state.trackingMode === 'auto') {
    initAutoTracker();
    showToast(t('toastDemoAuto'));
  } else {
    showToast(t('toastDemoLoaded'));
  }
}

function setTrackingMode(mode) {
  const prev = state.trackingMode;
  state.trackingMode = VALID_MODES.has(mode) ? mode : 'auto';
  saveSettings({ trackingMode: state.trackingMode });
  state.lastDetectTime = -1;
  state.lastTracking = null;
  state.forceRender = true;

  if (state.trackingMode === 'auto') {
    if (prev !== 'auto') chart.clear();
    if (state.hasMedia) initAutoTracker();
  } else if (state.trackingMode === 'keyframes') {
    chart.rebuildFromKeyframes(keyframes, getDuration());
  } else {
    if (prev === 'keyframes') chart.clear();
  }
  updateModeUI();
  updateDiagnosticsUI();
  chart.markDirty();
}

function updateModeUI() {
  const m = state.trackingMode;
  el.btnDrawerAuto.classList.toggle('active', m === 'auto');
  el.btnDrawerManual.classList.toggle('active', m === 'manual');
  el.btnDrawerKeyframes.classList.toggle('active', m === 'keyframes');

  el.autoOptions.hidden = m !== 'auto';
  el.btnClearTargetOverride.hidden = !(m === 'auto' && state.autoTargetOverride);

  if (m === 'auto') {
    el.autoStatusText.textContent =
      tracker.mpStatus === 'ready'
        ? t('autoDescReady', { delegate: tracker.delegateUsed })
        : t('autoDescIdle');
  } else if (m === 'keyframes') {
    el.autoStatusText.textContent = t('keyframeDesc');
  } else {
    el.autoStatusText.textContent = t('manualDesc');
  }

  el.hudTrackingPill.textContent =
    m === 'auto' ? t('modeAuto') : m === 'keyframes' ? t('modeKeyframes') : t('modeManual');
  const targetWord =
    state.tapTarget === 'aoi' ? t('aoiToolShort')
      : state.tapTarget === 'point' ? t('annotPoint')
      : state.tapTarget === 'line' ? t('annotLine')
      : state.tapTarget === 'eye' ? t('eye')
      : t('target');
  el.hudTapPill.textContent =
    m === 'auto'
      ? `${t('tapReSeed')}: ${targetWord}`
      : `${t('tapLabel')}: ${targetWord}`;
}

function setEyeView(mode, persist = true) {
  const next = VALID_EYE_VIEWS.has(mode) ? mode : 'both';
  state.eyeView = next;
  eyeDetail.setEyeView(next);
  el.btnEyeBoth.classList.toggle('active', next === 'both');
  el.btnEyeLeft.classList.toggle('active', next === 'left');
  el.btnEyeRight.classList.toggle('active', next === 'right');
  el.btnDrawerEyeBoth.classList.toggle('active', next === 'both');
  el.btnDrawerEyeLeft.classList.toggle('active', next === 'left');
  el.btnDrawerEyeRight.classList.toggle('active', next === 'right');
  if (persist) saveSettings({ eyeView: next });
  state.forceRender = true;
}

function setTapTarget(target) {
  const valid = new Set(['eye', 'target', 'point', 'line', 'aoi']);
  state.tapTarget = valid.has(target) ? target : 'eye';
  if (state.tapTarget !== 'line') state.pendingLinePointId = null;
  if (state.tapTarget !== 'aoi') aoiManager.cancelDraft();
  el.btnTapEye.classList.toggle('active', state.tapTarget === 'eye');
  el.btnTapTarget.classList.toggle('active', state.tapTarget === 'target');
  if (el.btnTapPoint) el.btnTapPoint.classList.toggle('active', state.tapTarget === 'point');
  if (el.btnTapLine) el.btnTapLine.classList.toggle('active', state.tapTarget === 'line');
  if (el.btnTapAoi) el.btnTapAoi.classList.toggle('active', state.tapTarget === 'aoi');
  updateModeUI();
  state.forceRender = true;
}

function mapPointerToCanvasNorm(e) {
  const rect = el.overlayCanvas.getBoundingClientRect();
  const cw = el.overlayCanvas.width;
  const ch = el.overlayCanvas.height;
  if (!rect.width || !rect.height || !cw || !ch) return null;

  const canvasAspect = cw / ch;
  const rectAspect = rect.width / rect.height;
  let drawW, drawH, offsetX, offsetY;

  if (canvasAspect > rectAspect) {
    drawW = rect.width;
    drawH = rect.width / canvasAspect;
    offsetX = 0;
    offsetY = (rect.height - drawH) / 2;
  } else {
    drawH = rect.height;
    drawW = rect.height * canvasAspect;
    offsetX = (rect.width - drawW) / 2;
    offsetY = 0;
  }

  const nx = (e.clientX - rect.left - offsetX) / drawW;
  const ny = (e.clientY - rect.top - offsetY) / drawH;
  if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return null;
  return { x: nx, y: ny };
}

function handleCanvasTap(e, isDrag = false) {
  if (!state.hasMedia || state.isCameraRecording) return;
  const pt = mapPointerToCanvasNorm(e);
  if (!pt) return;
  const nowTs = performance.now();
  const curTime = getCurrentTime();

  if (state.tapTarget === 'aoi') {
    if (!isDrag) aoiManager.startDraft(pt);
    else aoiManager.updateDraft(pt);
    state.forceRender = true;
    return;
  }

  if (state.tapTarget === 'point' || state.tapTarget === 'line') {
    handleAnnot2DTap({ state, pt, isDrag, t, showToast, updateAnnotButtons });
    return;
  }

  if (state.trackingMode === 'auto') {
    if (state.tapTarget === 'eye') {
      if (isDrag && nowTs - state.lastDragSeedTs < 65) return;
      state.lastDragSeedTs = nowTs;
      state.manualEye = { ...pt };
      tracker.seedEye(pt.x, pt.y);
      eyeDetail.reset();
      state.lastDetectTime = -1;
      state.forceRender = true;
      if (!isDrag) showToast(t('toastReSeeded'));
    } else {
      state.autoTargetOverride = { ...pt };
      state.manualTarget = { ...pt };
      el.btnClearTargetOverride.hidden = false;
      if (state.lastTracking?.eye) {
        const dx = pt.x - state.lastTracking.eye.x;
        const dy = pt.y - state.lastTracking.eye.y;
        state.lastTracking = { ...state.lastTracking, target: { ...pt }, dx, dy };
        chart.recordSample(curTime, dx, dy);
      }
      state.forceRender = true;
      if (!isDrag) showToast(t('toastTargetOverride'));
    }
    chart.markDirty();
    return;
  }

  if (state.trackingMode === 'manual') {
    if (state.tapTarget === 'eye') state.manualEye = { ...pt };
    else state.manualTarget = { ...pt };
    chart.recordSample(curTime, state.manualTarget.x - state.manualEye.x, state.manualTarget.y - state.manualEye.y);
    state.forceRender = true;
    return;
  }

  keyframes.set(state.tapTarget, curTime, pt.x, pt.y);
  chart.rebuildFromKeyframes(keyframes, getDuration());
  updateKeyframeUI();
  state.forceRender = true;
}

// 5-Point Calibration
function updateCalDot() {
  const pt = CAL_POINTS[state.calStep] || CAL_POINTS[0];
  el.calStepLabel.textContent = `${state.calStep + 1} / ${CAL_POINTS.length}`;
  el.calTargetDot.style.left = `${pt.x * 100}%`;
  el.calTargetDot.style.top = `${pt.y * 100}%`;
}

function startMultiPointCalibration() {
  if (!state.hasMedia || state.trackingMode !== 'auto') {
    showToast(t('toastCalibrateNoSample'));
    return;
  }
  state.calStep = 0;
  state.calSamples = [];
  updateCalDot();
  el.calModal.hidden = false;
  showToast(t('toastCalStep', { n: 1 }));
}

function closeCalibrationModal() {
  state.calStep = -1;
  state.calSamples = [];
  el.calModal.hidden = true;
}

function captureCalibrationPoint() {
  if (state.calStep < 0) return;
  if (!tracker.hasRawSample) {
    showToast(t('toastCalibrateNoSample'));
    return;
  }
  const pt = CAL_POINTS[state.calStep];
  state.calSamples.push({
    targetX: pt.x,
    targetY: pt.y,
    rawDX: tracker.lastRawDX,
    rawDY: tracker.lastRawDY,
  });
  state.calStep++;
  if (state.calStep >= CAL_POINTS.length) {
    const res = tracker.applyMultiPointCalibration(state.calSamples);
    closeCalibrationModal();
    if (res) {
      saveSettings({
        calOffsetDX: res.dx,
        calOffsetDY: res.dy,
        calScaleX: res.scaleX,
        calScaleY: res.scaleY,
      });
      debugConsole.logEvent('info', `5-point calibration saved: dx=${res.dx.toFixed(4)} dy=${res.dy.toFixed(4)} sx=${res.scaleX.toFixed(2)} sy=${res.scaleY.toFixed(2)}`);
      showToast(t('toastCalDone'));
      refreshPausedOverlay();
    }
    return;
  }
  updateCalDot();
  showToast(t('toastCalStep', { n: state.calStep + 1 }));
}

const toggleRecording = () =>
  runToggleRecording({
    el,
    state,
    recorder,
    tracker,
    heatmap,
    rawFrameCanvas,
    recordCanvas,
    recordCtx,
    t,
    showToast,
    setStartScreenVisible,
    initAutoTracker,
    loadVideoBlob,
    isPaused,
    togglePlayPause,
    updateDiagnosticsUI,
  });

function resetAllSettings() {
  clearSettings();
  i18n.setLang(DEFAULT_SETTINGS.lang);
  applySettingsToUI(DEFAULT_SETTINGS);
  tracker.clearCalibration();
  applyTranslations();
  state.forceRender = true;
  chart.markDirty();
  showToast(t('toastSettingsReset'));
}

function bindEvents() {
  el.btnStartApp.addEventListener('click', () => setStartScreenVisible(false));
  el.btnStartDemo.addEventListener('click', loadDemoClip);
  el.btnBrandHome.addEventListener('click', () => setStartScreenVisible(true));

  if (el.startDropZone) {
    el.startDropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      el.startDropZone.classList.add('drag-over');
    });
    el.startDropZone.addEventListener('dragleave', () => {
      el.startDropZone.classList.remove('drag-over');
    });
    el.startDropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      el.startDropZone.classList.remove('drag-over');
      const file = e.dataTransfer?.files?.[0];
      if (file && file.type.startsWith('video/')) loadLocalVideo(file);
    });
  }

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => setActiveTab(btn.getAttribute('data-tab')));
  });

  el.btnLangToggle.addEventListener('click', cycleLanguage);
  document.querySelectorAll('[data-lang]').forEach((btn) => {
    btn.addEventListener('click', () => setLanguage(btn.getAttribute('data-lang')));
  });

  el.fileInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) loadLocalVideo(file);
    e.target.value = '';
  });

  el.stageContainer.addEventListener('dragover', (e) => e.preventDefault());
  el.stageContainer.addEventListener('drop', (e) => {
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0];
    if (file && file.type.startsWith('video/')) loadLocalVideo(file);
  });

  el.btnLoadDemo.addEventListener('click', loadDemoClip);
  el.btnLoadDemoDrawer.addEventListener('click', () => {
    loadDemoClip();
    if (window.innerWidth <= 1024) setDrawerOpen(false);
  });

  el.statusPill.addEventListener('click', () => setDrawerOpen(true, 'performance'));

  el.video.addEventListener('loadedmetadata', () => {
    const { w, h } = getSourceDims();
    el.metaRes.textContent = w && h ? `${w}×${h}` : '—';
    el.durationLabel.textContent = formatTime(getDuration());
    if (keyframes.eye.length === 0) keyframes.set('eye', 0, state.manualEye.x, state.manualEye.y);
    if (keyframes.target.length === 0) keyframes.set('target', 0, state.manualTarget.x, state.manualTarget.y);
    updateKeyframeUI();
    updatePlayButtonIcon();
    state.lastTimeRendered = -1;
    state.lastDetectTime = -1;
    state.needsFrameSync = true;
    state.forceRender = true;
    face3d.invalidateTexture();
    chart.markDirty();
  });
  el.video.addEventListener('seeked', () => {
    state.needsFrameSync = true;
    state.forceRender = true;
    face3d.invalidateTexture();
    chart.markDirty();
  });
  el.video.addEventListener('play', () => {
    updatePlayButtonIcon();
    state.forceRender = true;
  });
  el.video.addEventListener('pause', updatePlayButtonIcon);
  el.video.addEventListener('ended', updatePlayButtonIcon);

  el.btnDrawerAuto.addEventListener('click', () => setTrackingMode('auto'));
  el.btnDrawerManual.addEventListener('click', () => setTrackingMode('manual'));
  el.btnDrawerKeyframes.addEventListener('click', () => setTrackingMode('keyframes'));
  el.btnRetryWasm.addEventListener('click', () => initAutoTracker(true));

  el.perfModeSelect.addEventListener('change', () => {
    state.perfMode = PERF_PRESETS[el.perfModeSelect.value] ? el.perfModeSelect.value : 'balanced';
    saveSettings({ perfMode: state.perfMode });
    resetAdaptiveDetection(state.perfMode);
    const preset = PERF_PRESETS[state.perfMode];
    showToast(t('toastPerfMode', { label: preset ? t(preset.labelKey) : state.perfMode }));
  });
  el.chkSkipPaused.addEventListener('change', () => {
    state.skipPausedRedraw = Boolean(el.chkSkipPaused.checked);
    saveSettings({ skipPausedRedraw: state.skipPausedRedraw });
    state.forceRender = true;
  });
  el.chkShowFps.addEventListener('change', () => {
    state.showFps = Boolean(el.chkShowFps.checked);
    el.statusPill.hidden = !state.showFps;
    saveSettings({ showFps: state.showFps });
  });

  // Precision tuning
  el.gainXRange.addEventListener('input', () => {
    const gx = Number(el.gainXRange.value);
    tracker.setGainX(gx);
    el.gainXReadout.textContent = `${gx.toFixed(1)}×`;
    saveSettings({ gainX: gx });
    refreshPausedOverlay();
  });
  el.gainYRange.addEventListener('input', () => {
    const gy = Number(el.gainYRange.value);
    tracker.setGainY(gy);
    el.gainYReadout.textContent = `${gy.toFixed(1)}×`;
    saveSettings({ gainY: gy });
    refreshPausedOverlay();
  });
  el.deadzoneRange.addEventListener('input', () => {
    const dz = Number(el.deadzoneRange.value);
    tracker.setDeadzone(dz);
    el.deadzoneReadout.textContent = dz.toFixed(3);
    saveSettings({ deadzone: dz });
    refreshPausedOverlay();
  });
  el.smoothRange.addEventListener('input', () => {
    const s = Number(el.smoothRange.value);
    tracker.setSmoothing(s);
    el.smoothReadout.textContent = s.toFixed(2);
    saveSettings({ smoothing: s });
    refreshPausedOverlay();
  });
  el.chkInvertY.addEventListener('change', () => {
    const inverted = Boolean(el.chkInvertY.checked);
    tracker.setInvertY(inverted);
    saveSettings({ invertY: inverted });
    showToast(t('toastInvertY', { state: inverted ? 'ON' : 'OFF' }));
    refreshPausedOverlay();
  });
  el.filterTypeSelect.addEventListener('change', () => {
    const f = VALID_FILTERS.has(el.filterTypeSelect.value) ? el.filterTypeSelect.value : DEFAULT_SETTINGS.filterType;
    tracker.setFilterType(f);
    saveSettings({ filterType: f });
    debugConsole.logEvent('info', `Filter changed to ${f}`);
    refreshPausedOverlay();
  });
  el.tremorRange.addEventListener('input', () => {
    const v = Number(el.tremorRange.value);
    tracker.setTremorComp(v);
    el.tremorReadout.textContent = v.toFixed(2);
    saveSettings({ tremorComp: v });
    refreshPausedOverlay();
  });
  el.driftRange.addEventListener('input', () => {
    const v = Number(el.driftRange.value);
    tracker.setDriftComp(v);
    el.driftReadout.textContent = v.toFixed(2);
    saveSettings({ driftComp: v });
    refreshPausedOverlay();
  });
  el.btnCalibrateCenter.addEventListener('click', () => {
    const res = tracker.calibrateCenter();
    if (!res) {
      showToast(t('toastCalibrateNoSample'));
      return;
    }
    saveSettings({ calOffsetDX: res.dx, calOffsetDY: res.dy, calScaleX: 1, calScaleY: 1 });
    debugConsole.logEvent('info', `Center calibrated: dx=${res.dx.toFixed(4)} dy=${res.dy.toFixed(4)}`);
    showToast(t('toastCalibrated'));
    refreshPausedOverlay();
  });
  el.btnCalibrate5pt.addEventListener('click', startMultiPointCalibration);
  el.btnCalCapture.addEventListener('click', captureCalibrationPoint);
  el.btnCalCancel.addEventListener('click', closeCalibrationModal);
  el.btnClearCalibration.addEventListener('click', () => {
    tracker.clearCalibration();
    saveSettings({ calOffsetDX: 0, calOffsetDY: 0, calScaleX: 1, calScaleY: 1 });
    debugConsole.logEvent('info', 'Calibration cleared.');
    showToast(t('toastCalCleared'));
    refreshPausedOverlay();
  });
  el.btnReseedCenter.addEventListener('click', () => {
    state.manualEye = { x: 0.5, y: 0.45 };
    tracker.seedEye(0.5, 0.45);
    eyeDetail.reset();
    state.lastDetectTime = -1;
    state.forceRender = true;
    showToast(t('toastReseededCenter'));
  });
  el.btnClearTargetOverride.addEventListener('click', () => {
    state.autoTargetOverride = null;
    el.btnClearTargetOverride.hidden = true;
    refreshPausedOverlay();
    showToast(t('toastTargetCleared'));
  });

  // Accent picker
  el.customAccentColor.addEventListener('input', () => {
    applyAccentColor('custom', true, el.customAccentColor.value);
  });
  el.customAccentHex.addEventListener('change', () => {
    const norm = normalizeHex(el.customAccentHex.value, state.customAccentHex);
    applyAccentColor('custom', true, norm);
  });

  // 3D models controls & raycast hooks
  el.btnToggle3d.addEventListener('click', () => setModels3dOpen(!state.models3dOpen));
  el.btnResetFace3d.addEventListener('click', () => face3d.resetView());
  el.btnResetEye3d.addEventListener('click', () => eye3d.resetView());
  document.querySelectorAll('.face3d-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-face-mode');
      face3d.setMode(mode);
      document.querySelectorAll('.face3d-mode-btn').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
    });
  });
  if (el.btnExpandFace3d) {
    el.btnExpandFace3d.addEventListener('click', () => setFace3dExpanded(!state.face3dExpanded));
  }
  face3d.setOnSurfaceClick((payload) => {
    handleAnnot3DClick({ state, payload, t, showToast, updateAnnotButtons });
  });
  face3d.setOnMeasure3D((text) => {
    if (!el.face3dMeasureBadge) return;
    el.face3dMeasureBadge.textContent = text || '';
    el.face3dMeasureBadge.hidden = !text;
  });

  // Debug console
  el.btnToggleConsole.addEventListener('click', () => setConsoleOpen(!state.consoleOpen));
  el.btnConsolePause.addEventListener('click', () => {
    const next = !debugConsole.isPaused();
    debugConsole.setPaused(next);
    el.btnConsolePause.textContent = next ? t('consoleResume') : t('consolePause');
  });
  el.btnConsoleClear.addEventListener('click', () => debugConsole.clear());
  el.btnConsoleCopy.addEventListener('click', async () => {
    const ok = await debugConsole.copy();
    if (ok) showToast(t('toastLogsCopied'));
  });
  el.btnConsoleJson.addEventListener('click', () => {
    debugConsole.exportJSON();
    showToast(t('toastLogsExported'));
  });
  el.btnConsoleTxt.addEventListener('click', () => {
    debugConsole.exportTXT();
    showToast(t('toastLogsExported'));
  });

  // Eye detail view
  el.btnEyeBoth.addEventListener('click', () => setEyeView('both'));
  el.btnEyeLeft.addEventListener('click', () => setEyeView('left'));
  el.btnEyeRight.addEventListener('click', () => setEyeView('right'));
  el.btnDrawerEyeBoth.addEventListener('click', () => setEyeView('both'));
  el.btnDrawerEyeLeft.addEventListener('click', () => setEyeView('left'));
  el.btnDrawerEyeRight.addEventListener('click', () => setEyeView('right'));

  // Overlay settings
  const persistOverlay = () => {
    const lt = Number(el.lineThicknessRange.value);
    const ps = Number(el.pointSizeRange.value);
    const op = Number(el.overlayOpacityRange.value);
    el.lineThicknessReadout.textContent = lt.toFixed(1);
    el.pointSizeReadout.textContent = ps.toFixed(1);
    el.overlayOpacityReadout.textContent = `${Math.round(op * 100)}%`;

    face3d.setColors({
      accent: state.accentHex,
      leftEye: el.colLeftEye.value,
      rightEye: el.colRightEye.value,
      vector: el.colVector.value,
    });
    eye3d.setColors({ accent: state.accentHex, vector: el.colVector.value });

    saveSettings({
      showVector: el.chkShowVector.checked,
      showLabel: el.chkShowLabel.checked,
      showReticles: el.chkShowReticles.checked,
      showIpAxis: el.chkShowIpAxis.checked,
      showEyelids: el.chkShowEyelids.checked,
      showLandmarks: el.chkShowLandmarks.checked,
      showFaceMesh: el.chkShowFaceMesh.checked,
      showHeatmap: Boolean(el.chkShowHeatmap?.checked),
      lineThickness: lt,
      pointSize: ps,
      overlayOpacity: op,
      colorLeftEye: el.colLeftEye.value,
      colorRightEye: el.colRightEye.value,
      colorLandmarks: el.colLandmarks.value,
      colorVector: el.colVector.value,
      burnTelemetry: el.chkBurnTelemetry.checked,
      glow: Number(el.glowRange.value),
      reticleScale: Number(el.reticleScaleRange.value),
    });
    state.forceRender = true;
  };
  for (const ctrl of [
    el.chkShowVector,
    el.chkShowLabel,
    el.chkShowReticles,
    el.chkShowIpAxis,
    el.chkShowEyelids,
    el.chkShowLandmarks,
    el.chkShowFaceMesh,
    el.lineThicknessRange,
    el.pointSizeRange,
    el.overlayOpacityRange,
    el.colLeftEye,
    el.colRightEye,
    el.colLandmarks,
    el.colVector,
    el.chkBurnTelemetry,
    el.glowRange,
    el.reticleScaleRange,
  ]) {
    ctrl.addEventListener('input', persistOverlay);
    ctrl.addEventListener('change', persistOverlay);
  }

  // Heatmap
  if (el.chkShowHeatmap) el.chkShowHeatmap.addEventListener('change', () => setShowHeatmap(el.chkShowHeatmap.checked, true));
  if (el.btnHeatmapQuick) el.btnHeatmapQuick.addEventListener('click', () => setShowHeatmap(!Boolean(el.chkShowHeatmap?.checked), true));
  if (el.btnClearHeatmap) {
    el.btnClearHeatmap.addEventListener('click', () => {
      heatmap.clear();
      state.forceRender = true;
      showToast(t('toastHeatmapCleared'));
    });
  }

  // Scanpath / Trail, AOI, Gaze Dwell Cursor, CSV export
  if (el.chkShowScanpath) el.chkShowScanpath.addEventListener('change', () => setShowScanpath(el.chkShowScanpath.checked, true));
  if (el.btnScanpathQuick) el.btnScanpathQuick.addEventListener('click', () => setShowScanpath(!Boolean(el.chkShowScanpath?.checked), true));
  if (el.btnClearScanpath) {
    el.btnClearScanpath.addEventListener('click', () => {
      scanpath.reset();
      state.forceRender = true;
      showToast(t('toastScanpathCleared'));
    });
  }
  if (el.chkShowAoi) {
    el.chkShowAoi.addEventListener('change', () => {
      saveSettings({ showAoi: Boolean(el.chkShowAoi.checked) });
      state.forceRender = true;
    });
  }
  if (el.btnResetAoiStats) {
    el.btnResetAoiStats.addEventListener('click', () => {
      aoiManager.resetStats();
      renderAoiStatsUI();
      state.forceRender = true;
      showToast(t('toastAoiStatsReset'));
    });
  }
  if (el.btnClearAoi) {
    el.btnClearAoi.addEventListener('click', () => {
      if (aoiManager.clear()) {
        renderAoiStatsUI();
        state.forceRender = true;
        showToast(t('toastAoiCleared'));
      }
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !recorder.isRecording) {
      state.lastRenderTs = performance.now();
      state.forceRender = true;
      ensureLoopsRunning();
    }
  });

  if (el.btnExportCsv) {
    el.btnExportCsv.addEventListener('click', () => {
      const res = csvLogger.exportCsv();
      if (!res.ok) showToast(t('toastCsvEmpty'));
      else showToast(t('toastCsvExported', { count: res.count, name: res.filename }));
    });
  }
  if (el.btnClearCsv) {
    el.btnClearCsv.addEventListener('click', () => {
      csvLogger.clear();
      fatigueMonitor.reset();
      if (el.csvSampleCount) el.csvSampleCount.textContent = '0';
      showToast(t('toastCsvCleared'));
    });
  }

  // Capture / camera / export
  el.recSourceSelect.addEventListener('change', () => {
    state.recordSource = VALID_REC_SOURCES.has(el.recSourceSelect.value) ? el.recSourceSelect.value : 'composite';
    saveSettings({ recordSource: state.recordSource });
  });
  document.querySelectorAll('.cam-res-btn').forEach((btn) => {
    btn.addEventListener('click', () => setCameraResolution(btn.getAttribute('data-cam-res')));
  });
  document.querySelectorAll('.cam-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => setCameraCaptureMode(btn.getAttribute('data-cam-mode')));
  });
  document.querySelectorAll('.cam-facing-btn').forEach((btn) => {
    btn.addEventListener('click', () => setCameraFacing(btn.getAttribute('data-cam-facing')));
  });

  if (el.btnExportPng) {
    el.btnExportPng.addEventListener('click', () =>
      exportPngSnapshot({ el, recordCanvas, recordCtx, state, t, showToast })
    );
  }
  const handleExportObj = () => exportFaceMeshOBJ({ face3d, t, showToast });
  if (el.btnExportObj) el.btnExportObj.addEventListener('click', handleExportObj);
  if (el.btnExportObjQuick) el.btnExportObjQuick.addEventListener('click', handleExportObj);

  // WebView / PWA update & cache controls
  if (el.btnPwaApplyUpdate) {
    el.btnPwaApplyUpdate.addEventListener('click', () => {
      el.btnPwaApplyUpdate.disabled = true;
      pwa.applyUpdate();
    });
  }
  if (el.btnPwaDismissUpdate) el.btnPwaDismissUpdate.addEventListener('click', () => { el.pwaUpdateBanner.hidden = true; });
  if (el.btnPwaCheckUpdate) {
    el.btnPwaCheckUpdate.addEventListener('click', async () => {
      el.btnPwaCheckUpdate.disabled = true;
      try {
        const found = await pwa.checkForUpdates();
        if (!found) showToast(t('pwaUpToDate'));
      } finally {
        el.btnPwaCheckUpdate.disabled = false;
      }
    });
  }
  if (el.btnPwaClearCache) {
    el.btnPwaClearCache.addEventListener('click', () => {
      el.btnPwaClearCache.disabled = true;
      showToast(t('pwaCacheCleared'));
      pwa.clearCachesAndReload();
    });
  }

  el.chkAutoLoadRec.addEventListener('change', () => {
    state.autoLoadRecording = Boolean(el.chkAutoLoadRec.checked);
    saveSettings({ autoLoadRecording: state.autoLoadRecording });
  });
  el.chkCaptureAudio.addEventListener('change', () => {
    state.captureAudio = Boolean(el.chkCaptureAudio.checked);
    el.video.muted = !state.captureAudio;
    saveSettings({ captureAudio: state.captureAudio });
    updateAudioMeta();
  });

  el.btnResetSettings.addEventListener('click', resetAllSettings);
  el.btnDrawerToggle.addEventListener('click', () => setDrawerOpen(el.controlDrawer.hidden));
  el.btnDrawerClose.addEventListener('click', () => setDrawerOpen(false));
  el.drawerBackdrop.addEventListener('click', () => setDrawerOpen(false));

  // Transport
  el.btnPlayPause.addEventListener('click', togglePlayPause);
  el.btnPrevFrame.addEventListener('click', () => stepFrame(-1));
  el.btnNextFrame.addEventListener('click', () => stepFrame(1));
  el.speedSelect.addEventListener('change', () => {
    const rate = Number(el.speedSelect.value) || 1;
    el.video.playbackRate = rate;
    demoPlayer.playbackRate = rate;
  });

  el.btnTapEye.addEventListener('click', () => setTapTarget('eye'));
  el.btnTapTarget.addEventListener('click', () => setTapTarget('target'));
  if (el.btnTapPoint) el.btnTapPoint.addEventListener('click', () => setTapTarget('point'));
  if (el.btnTapLine) el.btnTapLine.addEventListener('click', () => setTapTarget('line'));
  if (el.btnTapAoi) el.btnTapAoi.addEventListener('click', () => setTapTarget('aoi'));
  if (el.btnAnnotUndo) {
    el.btnAnnotUndo.addEventListener('click', () => {
      if (popAnnotUndo(state)) {
        updateAnnotButtons();
        state.forceRender = true;
      }
    });
  }
  if (el.btnAnnotClear) {
    el.btnAnnotClear.addEventListener('click', () => {
      if (clearAllAnnotations(state)) {
        updateAnnotButtons();
        state.forceRender = true;
        showToast(t('toastAnnotsCleared'));
      }
    });
  }

  // Timeline scrubbing
  const scrubTimeline = (e) => {
    const rect = el.timelineTrack.getBoundingClientRect();
    if (rect.width <= 0) return;
    const u = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    seekTo(u * getDuration());
  };
  el.timelineTrack.addEventListener('pointerdown', (e) => {
    if (!state.hasMedia) return;
    state.isTimelineScrubbing = true;
    try { el.timelineTrack.setPointerCapture(e.pointerId); } catch {}
    scrubTimeline(e);
  });
  el.timelineTrack.addEventListener('pointermove', (e) => {
    if (!state.isTimelineScrubbing) return;
    scrubTimeline(e);
  });
  const endTimelineScrub = (e) => {
    if (!state.isTimelineScrubbing) return;
    state.isTimelineScrubbing = false;
    try { el.timelineTrack.releasePointerCapture(e.pointerId); } catch {}
  };
  el.timelineTrack.addEventListener('pointerup', endTimelineScrub);
  el.timelineTrack.addEventListener('pointercancel', endTimelineScrub);

  // Canvas tap/drag
  el.overlayCanvas.addEventListener('pointerdown', (e) => {
    if (!state.hasMedia) return;
    state.isPointerDown = true;
    try { el.overlayCanvas.setPointerCapture(e.pointerId); } catch {}
    handleCanvasTap(e, false);
  });
  el.overlayCanvas.addEventListener('pointermove', (e) => {
    if (!state.isPointerDown) return;
    handleCanvasTap(e, true);
  });
  const endCanvasPointer = (e) => {
    if (!state.isPointerDown) return;
    state.isPointerDown = false;
    if (state.tapTarget === 'aoi') {
      const added = aoiManager.commitDraft();
      if (added) {
        renderAoiStatsUI();
        showToast(t('toastAoiAdded', { label: added.label }));
      }
      state.forceRender = true;
    }
    if (state.draggingAnnotPointId !== null) {
      state.draggingAnnotPointId = null;
      persistAnnotations(state.annotations);
    }
    try { el.overlayCanvas.releasePointerCapture(e.pointerId); } catch {}
  };
  el.overlayCanvas.addEventListener('pointerup', endCanvasPointer);
  el.overlayCanvas.addEventListener('pointercancel', endCanvasPointer);

  // Eye zoom slider
  el.zoomRange.addEventListener('input', () => {
    const z = Number(el.zoomRange.value);
    eyeDetail.setZoom(z);
    el.zoomReadout.textContent = `${z.toFixed(2).replace(/\.00$/, '.0')}×`;
    saveSettings({ eyeZoom: z });
    state.forceRender = true;
  });

  // Keyframes + combined JSON export/import (keyframes + annotations)
  el.btnAddKeyframe.addEventListener('click', () => {
    if (!state.hasMedia) return;
    const curTime = getCurrentTime();
    const eyePt = state.lastTracking?.eye || state.manualEye;
    const targetPt = state.lastTracking?.target || state.manualTarget;
    if (eyePt) keyframes.set('eye', curTime, eyePt.x, eyePt.y);
    if (targetPt) keyframes.set('target', curTime, targetPt.x, targetPt.y);
    if (state.trackingMode === 'keyframes') chart.rebuildFromKeyframes(keyframes, getDuration());
    updateKeyframeUI();
    state.forceRender = true;
    showToast(t('toastPinned', { time: curTime.toFixed(2) }));
  });
  el.btnDeleteKeyframe.addEventListener('click', () => {
    const res = keyframes.deleteNearest(getCurrentTime());
    if (res.removed > 0) {
      if (state.trackingMode === 'keyframes') chart.rebuildFromKeyframes(keyframes, getDuration());
      updateKeyframeUI();
      state.forceRender = true;
      showToast(t('toastDeletedKf', { track: res.track === 'eye' ? t('eye') : t('target'), time: res.t.toFixed(2) }));
    } else {
      showToast(t('toastNoKf'));
    }
  });
  el.btnClearKeyframes.addEventListener('click', () => {
    keyframes.clear();
    if (state.trackingMode === 'keyframes') chart.clear();
    updateKeyframeUI();
    state.forceRender = true;
    showToast(t('toastClearedKfs'));
  });
  el.btnExportJson.addEventListener('click', () => {
    const annots = serializeAnnotations(state.annotations);
    const aoiZones = aoiManager.serialize();
    const payload = { ...keyframes.toJSON(), annotations: annots, aoiZones };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    triggerDownload(blob, 'gaze-studio-export.json');
    showToast(annots.points.length > 0 || annots.lines.length > 0
      ? t('toastExportedAll', { pts: annots.points.length, lns: annots.lines.length })
      : t('toastExportedJson'));
  });
  el.importJsonInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const counts = keyframes.fromJSON(parsed);
      let annotCounts = null;
      if (parsed && typeof parsed === 'object' && parsed.annotations) {
        pushAnnotUndo(state);
        annotCounts = applyAnnotationsObject(state, parsed.annotations);
        persistAnnotations(state.annotations);
        updateAnnotButtons();
      }
      if (parsed && typeof parsed === 'object' && parsed.aoiZones) {
        aoiManager.hydrate(parsed.aoiZones);
        aoiManager.persist();
        renderAoiStatsUI();
      }
      el.interpSelect.value = keyframes.interpolation;
      saveSettings({ interpolation: keyframes.interpolation });
      if (state.trackingMode === 'keyframes') chart.rebuildFromKeyframes(keyframes, getDuration());
      updateKeyframeUI();
      state.forceRender = true;
      showToast(annotCounts
        ? t('toastImportedAll', { eye: counts.eye, target: counts.target, pts: annotCounts.points, lns: annotCounts.lines })
        : t('toastImportedJson', { eye: counts.eye, target: counts.target }));
    } catch (err) {
      showToast(t('toastImportFailed', { err: err?.message || String(err) }), 4000);
    }
  });
  el.interpSelect.addEventListener('change', () => {
    keyframes.interpolation = el.interpSelect.value;
    saveSettings({ interpolation: keyframes.interpolation });
    if (state.trackingMode === 'keyframes') chart.rebuildFromKeyframes(keyframes, getDuration());
    state.forceRender = true;
  });

  // Recording buttons & preview modal
  el.btnRecord.addEventListener('click', toggleRecording);
  el.btnRecordDrawer.addEventListener('click', toggleRecording);
  const startCameraRec = () => {
    state.recordSource = 'camera';
    if (el.recSourceSelect) el.recSourceSelect.value = 'camera';
    saveSettings({ recordSource: 'camera' });
    if (!recorder.isRecording) toggleRecording();
  };
  if (el.btnStartRecordCam) el.btnStartRecordCam.addEventListener('click', startCameraRec);
  if (el.btnEmptyRecordCam) el.btnEmptyRecordCam.addEventListener('click', startCameraRec);

  const syncScreenShareUI = () => {
    const active = state.isScreenSharing;
    if (el.btnShareScreen) {
      el.btnShareScreen.classList.toggle('active', active);
      el.btnShareScreen.setAttribute('aria-pressed', String(active));
    }
    if (el.shareScreenLabel) {
      el.shareScreenLabel.textContent = active ? t('shareScreenStop') : t('shareScreen');
    }
    if (el.screenShare) {
      el.screenShare.hidden = !active;
    }
    if (active) {
      el.emptyState.hidden = true;
    } else if (!state.hasMedia && !state.isCameraRecording) {
      el.emptyState.hidden = false;
    }
  };

  const stopScreenShare = () => {
    if (state.screenStream) {
      try {
        state.screenStream.getTracks().forEach((tr) => tr.stop());
      } catch {
        // ignore stop errors
      }
      state.screenStream = null;
    }
    if (el.screenShare) {
      el.screenShare.srcObject = null;
    }
    if (state.isScreenSharing) {
      state.isScreenSharing = false;
      syncScreenShareUI();
      showToast(t('toastScreenShareOff'));
    }
  };

  const startScreenShare = async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      showToast(t('toastScreenShareErr', { err: 'unsupported' }), 4200);
      return;
    }
    try {
      setStartScreenVisible(false);
      let stream;
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 60 } },
          audio: true,
        });
      } catch {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 60 } },
          audio: false,
        });
      }
      if (state.screenStream) stopScreenShare();
      state.screenStream = stream;
      state.isScreenSharing = true;
      if (el.screenShare) {
        el.screenShare.srcObject = stream;
        await el.screenShare.play().catch(() => {});
      }
      const [vTrack] = stream.getVideoTracks();
      if (vTrack) {
        vTrack.onended = () => stopScreenShare();
      }
      syncScreenShareUI();
      showToast(t('toastScreenShareOn'), 3600);
    } catch (err) {
      showToast(t('toastScreenShareErr', { err: err?.message || 'cancelled' }), 3600);
    }
  };

  const toggleScreenShare = () => {
    if (state.isScreenSharing) stopScreenShare();
    else startScreenShare();
  };

  if (el.btnShareScreen) el.btnShareScreen.addEventListener('click', toggleScreenShare);
  if (el.btnStartShareScreen) el.btnStartShareScreen.addEventListener('click', startScreenShare);
  el.btnDownloadRecording.addEventListener('click', () => {
    if (state.recordedBlob) {
      triggerDownload(state.recordedBlob, state.recordedFilename);
      const mb = (state.recordedBlob.size / (1024 * 1024)).toFixed(2);
      showToast(t('toastSaved', { name: state.recordedFilename, mb }));
    }
  });
  el.btnCloseRecModal.addEventListener('click', () => closeRecPreviewModal(el));
  el.btnDismissRecModal.addEventListener('click', () => closeRecPreviewModal(el));

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') {
      if (state.face3dExpanded) { setFace3dExpanded(false); return; }
      if (!el.recPreviewModal.hidden) { closeRecPreviewModal(el); return; }
      if (!el.controlDrawer.hidden) { setDrawerOpen(false); return; }
    }
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
    if (!el.startScreen.hidden) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlayPause(); }
    else if (e.code === 'ArrowLeft') { e.preventDefault(); stepFrame(-1); }
    else if (e.code === 'ArrowRight') { e.preventDefault(); stepFrame(1); }
    else if (e.code === 'KeyE') setTapTarget('eye');
    else if (e.code === 'KeyT') setTapTarget('target');
    else if (e.code === 'KeyD') setDrawerOpen(el.controlDrawer.hidden);
  });

  window.addEventListener('resize', () => {
    chart.markDirty();
    state.forceRender = true;
    if (window.innerWidth > 1024) el.drawerBackdrop.hidden = true;
    else if (!el.controlDrawer.hidden) el.drawerBackdrop.hidden = false;
  });
}

let renderRafId = 0;

function ensureLoopsRunning() {
  if (!renderRafId) renderRafId = requestAnimationFrame(renderLoop);
  if (!state.detectTimer) scheduleDetectionLoop();
}

// rAF-aligned high-refresh detection loop (pauses cleanly when WebView is hidden)
function scheduleDetectionLoop() {
  if (state.detectTimer) return;
  const tick = (nowMs) => {
    if (document.hidden && !recorder.isRecording) {
      state.detectTimer = 0;
      return;
    }
    const preset = PERF_PRESETS[state.perfMode] || PERF_PRESETS.balanced;
    const interval = Math.max(12, state.adaptiveIntervalMs || preset.intervalMs);
    if (nowMs - lastDetectLoopTs >= interval) {
      lastDetectLoopTs = nowMs;
      runDetectionStep(preset);
    }
    state.detectTimer = requestAnimationFrame(tick);
  };
  state.detectTimer = requestAnimationFrame(tick);
}

function lerpPt(cur, dst, a) {
  if (!dst) return null;
  if (!cur) return { x: dst.x, y: dst.y, z: dst.z || 0 };
  cur.x += (dst.x - cur.x) * a;
  cur.y += (dst.y - cur.y) * a;
  cur.z = (cur.z || 0) + ((dst.z || 0) - (cur.z || 0)) * a;
  return cur;
}

function lerpPtList(curList, dstList, a) {
  if (!dstList || dstList.length === 0) return null;
  if (!curList || curList.length !== dstList.length) {
    return dstList.map((p) => ({ x: p.x, y: p.y, z: p.z || 0 }));
  }
  for (let i = 0; i < dstList.length; i++) {
    const c = curList[i];
    const d = dstList[i];
    c.x += (d.x - c.x) * a;
    c.y += (d.y - c.y) * a;
  }
  return curList;
}

function smoothDisplayTracking(src, dtSec, snap = false) {
  if (!src) {
    state.displayTracking = null;
    return null;
  }
  if (snap || !state.displayTracking || state.displayTracking.engine !== src.engine) {
    state.displayTracking = {
      ...src,
      eye: src.eye ? { ...src.eye } : null,
      leftEye: src.leftEye ? { ...src.leftEye } : null,
      rightEye: src.rightEye ? { ...src.rightEye } : null,
      target: src.target ? { ...src.target } : null,
      pose: src.pose ? { ...src.pose } : null,
      landmarks: src.landmarks ? src.landmarks.map((p) => ({ ...p })) : null,
      faceContour: src.faceContour ? src.faceContour.map((p) => ({ ...p })) : null,
      leftEyelid: src.leftEyelid ? src.leftEyelid.map((p) => ({ ...p })) : null,
      rightEyelid: src.rightEyelid ? src.rightEyelid.map((p) => ({ ...p })) : null,
    };
    return state.displayTracking;
  }
  // Frame-rate-independent fast exponential glide for silky 60 FPS overlay motion
  const alpha = Math.min(1, 1 - Math.exp(-32 * Math.max(0.004, Math.min(0.1, dtSec))));
  const d = state.displayTracking;
  d.eye = lerpPt(d.eye, src.eye, alpha);
  d.leftEye = lerpPt(d.leftEye, src.leftEye, alpha);
  d.rightEye = lerpPt(d.rightEye, src.rightEye, alpha);
  d.target = lerpPt(d.target, src.target, alpha);
  d.dx = (d.dx ?? 0) + ((src.dx ?? 0) - (d.dx ?? 0)) * alpha;
  d.dy = (d.dy ?? 0) + ((src.dy ?? 0) - (d.dy ?? 0)) * alpha;
  if (src.pose) {
    if (!d.pose) d.pose = { ...src.pose };
    else {
      d.pose.yaw += (src.pose.yaw - d.pose.yaw) * alpha;
      d.pose.pitch += (src.pose.pitch - d.pose.pitch) * alpha;
      d.pose.roll += (src.pose.roll - d.pose.roll) * alpha;
    }
  } else {
    d.pose = null;
  }
  d.landmarks = lerpPtList(d.landmarks, src.landmarks, alpha);
  d.faceContour = lerpPtList(d.faceContour, src.faceContour, alpha);
  d.leftEyelid = lerpPtList(d.leftEyelid, src.leftEyelid, alpha);
  d.rightEyelid = lerpPtList(d.rightEyelid, src.rightEyelid, alpha);
  d.faceLandmarks468 = src.faceLandmarks468;
  d.faceLandmarksCount = src.faceLandmarksCount;
  d.faceAspect = src.faceAspect;
  d.earLeft = src.earLeft;
  d.earRight = src.earRight;
  d.ear = src.ear;
  d.isBlink = src.isBlink;
  d.fixationState = src.fixationState;
  d.fixationStability = src.fixationStability;
  d.confidence = src.confidence;
  d.latencyMs = src.latencyMs;
  d.rawDX = src.rawDX;
  d.rawDY = src.rawDY;
  return d;
}

function runDetectionStep(preset, forceDetect = false) {
  if (state.isCameraRecording) return;
  if (!state.hasMedia || state.trackingMode !== 'auto') return;
  if (tracker.isDetecting) return;
  if (state.needsFrameSync || state.rawFrameTime < 0) return;

  const w = rawFrameCanvas.width;
  const h = rawFrameCanvas.height;
  if (!w || !h) return;

  const frameTime = state.rawFrameTime;
  if (!forceDetect && Math.abs(frameTime - state.lastDetectTime) < 0.001 && state.lastDetectTime >= 0) {
    return;
  }

  const res = tracker.detect(rawFrameCanvas, w, h, {
    analysisRes: preset.analysisRes,
    seedEye: state.manualEye,
  });

  if (res) {
    updateAdaptiveDetection(res.latencyMs, preset);
    state.trackFrames++;
    const now = performance.now();
    if (now - state.trackFpsLastTs >= 700) {
      const tfps = (state.trackFrames * 1000) / (now - state.trackFpsLastTs);
      state.lastTrackFpsStr = `${tfps.toFixed(0)} fps`;
      el.metaTrackFps.textContent = state.lastTrackFpsStr;
      el.statusFps.textContent = state.hasMedia ? state.lastTrackFpsStr : '— fps';
      state.trackFrames = 0;
      state.trackFpsLastTs = now;
    }

    const effective = state.autoTargetOverride
      ? {
          ...res,
          target: state.autoTargetOverride,
          dx: state.autoTargetOverride.x - res.eye.x,
          dy: state.autoTargetOverride.y - res.eye.y,
        }
      : res;

    state.lastTracking = effective;
    state.lastDetectTime = frameTime;
    state.forceRender = true;

    if (!recorder.isRecording) {
      if (res.engine === 'mediapipe' && el.diagEngine.textContent !== 'MediaPipe Dual-Eye') {
        updateStatusPill('active', t('statusActive'), 'MediaPipe Dual-Eye');
      } else if (res.engine === 'optical-flow' && el.diagEngine.textContent !== 'Optical Flow + Pupil') {
        updateStatusPill('fallback', t('statusFallback'), 'Optical Flow + Pupil');
      }
    }

    chart.recordSample(frameTime, effective.dx, effective.dy);

    const confPct = `${Math.round((effective.confidence ?? 0) * 100)}%`;
    const stabPct = `${Math.round((effective.fixationStability ?? 0) * 100)}%`;
    const latStr = `${(effective.latencyMs ?? 0).toFixed(1)} ms`;
    const fState = effective.isBlink ? 'blink' : effective.fixationState || 'idle';
    const fLabel = fState === 'blink'
      ? t('stateBlink')
      : fState === 'fixated'
        ? t('stateFixated')
        : fState === 'saccade'
          ? t('stateSaccade')
          : t('stateIdle');

    if (el.valConfTag) el.valConfTag.textContent = `C ${confPct}`;
    if (el.valStabTag) el.valStabTag.textContent = `S ${stabPct}`;
    if (el.valLatTag) el.valLatTag.textContent = latStr;
    if (el.valStateTag) {
      el.valStateTag.textContent = fLabel;
      el.valStateTag.className = `mono-state state-${fState}`;
    }
    if (el.diagConf) el.diagConf.textContent = confPct;
    if (el.diagStab) el.diagStab.textContent = `${fLabel} (${stabPct})`;
    if (el.diagLatency) el.diagLatency.textContent = latStr;

    debugConsole.logFrame(effective, { time: frameTime, mode: state.trackingMode });
  }
}

// Display-rate render loop (runs smoothly at 60 FPS when visible; pauses cleanly in background)
function renderLoop() {
  renderRafId = 0;
  if (document.hidden && !recorder.isRecording) {
    return;
  }
  const now = performance.now();
  const dtSec = Math.max(0.004, Math.min(0.1, (now - (state.lastRenderTs || now)) / 1000));
  state.lastRenderTs = now;
  state.fpsFrames++;
  if (now - state.fpsLastTs >= 700) {
    const fps = (state.fpsFrames * 1000) / (now - state.fpsLastTs);
    const fpsStr = `${fps.toFixed(0)} fps`;
    el.metaFps.textContent = state.hasMedia || state.isCameraRecording ? fpsStr : '—';
    if (state.trackingMode !== 'auto') {
      el.statusFps.textContent = state.hasMedia || state.isCameraRecording ? fpsStr : '— fps';
    }
    state.fpsFrames = 0;
    state.fpsLastTs = now;
  }

  if (recorder.isRecording) {
    const elapsedSec = Math.floor(recorder.elapsedMs() / 1000);
    const mm = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
    const ss = String(elapsedSec % 60).padStart(2, '0');
    el.recTimer.textContent = `REC ${mm}:${ss}`;
  }

  // Live camera preview & recording (clean / overlay / +3D PiP modes)
  if (state.isCameraRecording && el.cameraPreview.videoWidth > 0 && el.cameraPreview.videoHeight > 0) {
    const cw = el.cameraPreview.videoWidth;
    const ch = el.cameraPreview.videoHeight;
    if (el.overlayCanvas.width !== cw || el.overlayCanvas.height !== ch) {
      el.overlayCanvas.width = cw;
      el.overlayCanvas.height = ch;
    }
    if (rawFrameCanvas.width !== cw || rawFrameCanvas.height !== ch) {
      rawFrameCanvas.width = cw;
      rawFrameCanvas.height = ch;
    }

    const camTime = el.cameraPreview.currentTime;
    const camFrameChanged = camTime !== state.cameraLastVideoTime;
    if (camFrameChanged) {
      state.cameraLastVideoTime = camTime;
      state.cameraFrameSeq++;
      rawFrameCtx.drawImage(el.cameraPreview, 0, 0, cw, ch);
    }
    overlayCtx.drawImage(rawFrameCanvas, 0, 0, cw, ch);

    const camMode = state.cameraCaptureMode || 'clean';
    if (camMode === 'overlay' || camMode === '3d') {
      const preset = PERF_PRESETS[state.perfMode] || PERF_PRESETS.balanced;
      // Strictly respect adaptiveIntervalMs and skip duplicate frames so camera stays buttery smooth
      const interval = Math.max(16, state.adaptiveIntervalMs || preset.intervalMs);
      if (
        state.cameraFrameSeq !== state.cameraLastDetectSeq &&
        now - state.cameraLastDetectTs >= interval &&
        !tracker.isDetecting
      ) {
        const res = tracker.detect(rawFrameCanvas, cw, ch, {
          analysisRes: preset.analysisRes,
          seedEye: state.manualEye,
        });
        if (res) {
          updateAdaptiveDetection(res.latencyMs, preset);
          state.lastTracking = res;
          state.cameraLastDetectTs = now;
          state.cameraLastDetectSeq = state.cameraFrameSeq;
          state.trackFrames++;
          if (now - state.trackFpsLastTs >= 700) {
            const tfps = (state.trackFrames * 1000) / (now - state.trackFpsLastTs);
            state.lastTrackFpsStr = `${tfps.toFixed(0)} fps`;
            el.metaTrackFps.textContent = state.lastTrackFpsStr;
            el.statusFps.textContent = state.lastTrackFpsStr;
            state.trackFrames = 0;
            state.trackFpsLastTs = now;
          }
        }
      }

      const tracking = smoothDisplayTracking(state.lastTracking, dtSec, false);
      if (tracking) {
        resolveAnnotationsForFrame(state.annotations, tracking.faceLandmarks468);
        if (tracking.target && Number.isFinite(tracking.target.x) && Number.isFinite(tracking.target.y)) {
          heatmap.addSample(tracking.target.x, tracking.target.y, tracking.isBlink ? 0.25 : 1.0);
        }
        drawGazeOverlay(
          overlayCtx,
          cw,
          ch,
          {
            eye: tracking.eye,
            leftEye: tracking.leftEye,
            rightEye: tracking.rightEye,
            target: tracking.target,
            landmarks: tracking.landmarks,
            faceContour: tracking.faceContour,
            leftEyelid: tracking.leftEyelid,
            rightEyelid: tracking.rightEyelid,
            sourceMode: 'camera',
          },
          {
            showVector: el.chkShowVector.checked,
            showLabel: el.chkShowLabel.checked,
            showReticles: el.chkShowReticles.checked,
            showIpAxis: el.chkShowIpAxis.checked,
            showEyelids: el.chkShowEyelids.checked,
            showLandmarks: el.chkShowLandmarks.checked,
            showFaceMesh: el.chkShowFaceMesh.checked,
            showHeatmap: Boolean(el.chkShowHeatmap?.checked),
            heatmap,
            lineThickness: Number(el.lineThicknessRange.value),
            pointSize: Number(el.pointSizeRange.value),
            overlayOpacity: Number(el.overlayOpacityRange.value),
            colorLeftEye: el.colLeftEye.value,
            colorRightEye: el.colRightEye.value,
            colorLandmarks: el.colLandmarks.value,
            colorVector: el.colVector.value,
            glow: state.perfMode === 'low' ? 0 : Number(el.glowRange.value),
            reticleScale: Number(el.reticleScaleRange.value),
            isBurnIn: true,
            accentHex: state.accentHex,
            annotations: state.annotations,
            pendingLinePointId: state.pendingLinePointId,
          }
        );

        if (camMode === '3d') {
          face3d.render(
            tracking.pose || { yaw: 0, pitch: 0, roll: 0 },
            { dx: tracking.dx || 0, dy: tracking.dy || 0 },
            rawFrameCanvas,
            cw,
            ch,
            tracking,
            state.annotations,
            state.cameraFrameSeq
          );
          const f3dCanvas = face3d.getActiveCanvas();
          if (f3dCanvas && f3dCanvas.width > 0 && f3dCanvas.height > 0) {
            const pipW = Math.round(cw * 0.28);
            const pipH = Math.round(pipW * 0.78);
            const pad = Math.round(Math.min(cw, ch) * 0.025);
            const pipX = cw - pipW - pad;
            const pipY = ch - pipH - pad;
            overlayCtx.save();
            overlayCtx.fillStyle = '#050d14';
            overlayCtx.fillRect(pipX, pipY, pipW, pipH);
            overlayCtx.drawImage(f3dCanvas, pipX, pipY, pipW, pipH);
            overlayCtx.strokeStyle = state.accentHex;
            overlayCtx.lineWidth = Math.max(1.5, cw / 640);
            overlayCtx.strokeRect(pipX + 0.5, pipY + 0.5, pipW - 1, pipH - 1);
            overlayCtx.fillStyle = 'rgba(5, 13, 20, 0.85)';
            overlayCtx.fillRect(pipX + 1, pipY + 1, Math.min(pipW - 2, 74), 18);
            overlayCtx.fillStyle = state.accentHex;
            overlayCtx.font = '700 10px ui-monospace, monospace';
            overlayCtx.textBaseline = 'middle';
            overlayCtx.fillText(tracking.faceLandmarks468 ? '3D · 468' : '3D · POSE', pipX + 6, pipY + 10);
            overlayCtx.restore();
          }
        }
      }
    } else {
      drawGazeOverlay(
        overlayCtx,
        cw,
        ch,
        { eye: null, leftEye: null, rightEye: null, target: null, landmarks: null, sourceMode: 'camera' },
        { showVector: false, showLabel: false, showReticles: false, accentHex: state.accentHex }
      );
    }

    renderRafId = requestAnimationFrame(renderLoop);
    return;
  }

  if (state.hasMedia) {
    const { w, h } = getSourceDims();
    if (w > 0 && h > 0) {
      const paused = isPaused();
      const curTime = getCurrentTime();
      const dur = getDuration();
      const frameChanged = Math.abs(curTime - state.lastTimeRendered) > 0.002;
      const shouldRedraw =
        !state.skipPausedRedraw ||
        !paused ||
        frameChanged ||
        state.needsFrameSync ||
        state.forceRender ||
        recorder.isRecording;

      if (shouldRedraw) {
        if (el.overlayCanvas.width !== w || el.overlayCanvas.height !== h) {
          el.overlayCanvas.width = w;
          el.overlayCanvas.height = h;
        }
        if (rawFrameCanvas.width !== w || rawFrameCanvas.height !== h) {
          rawFrameCanvas.width = w;
          rawFrameCanvas.height = h;
        }

        if (state.sourceType === 'video' && el.video.readyState < 2) {
          renderRafId = requestAnimationFrame(renderLoop);
          return;
        }

        const sourceEl = state.sourceType === 'demo' ? demoPlayer.tick() : el.video;
        const needNewFrame = frameChanged || state.needsFrameSync || state.rawFrameTime < 0;
        if (needNewFrame) {
          rawFrameCtx.drawImage(sourceEl, 0, 0, w, h);
          state.rawFrameTime = curTime;
        }
        const wasFrameSync = state.needsFrameSync;
        state.needsFrameSync = false;
        state.forceRender = false;
        syncTimelineUI(el, curTime, dur);

        // Only run immediate synchronous detect on explicit seek/load; playback uses decoupled adaptive loop
        if (state.trackingMode === 'auto' && wasFrameSync && !tracker.isDetecting) {
          const preset = PERF_PRESETS[state.perfMode] || PERF_PRESETS.balanced;
          runDetectionStep(preset, true);
        }

        let tracking = state.trackingMode === 'auto'
          ? smoothDisplayTracking(state.lastTracking, dtSec, wasFrameSync)
          : state.lastTracking;
        let engineBadge = '—';

        if (state.trackingMode === 'auto') {
          if (tracking?.engine === 'mediapipe') engineBadge = 'MP';
          else if (tracking?.engine === 'optical-flow') engineBadge = 'OF';
          else engineBadge = '—';
        } else if (state.trackingMode === 'keyframes') {
          const eye = keyframes.sample('eye', curTime);
          const target = keyframes.sample('target', curTime);
          tracking = {
            eye,
            leftEye: null,
            rightEye: null,
            target,
            landmarks: null,
            dx: eye && target ? target.x - eye.x : null,
            dy: eye && target ? target.y - eye.y : null,
            pose: eye && target ? { yaw: (target.x - eye.x) * 35, pitch: (target.y - eye.y) * 28, roll: 0 } : null,
          };
          engineBadge = 'KF';
        } else {
          tracking = {
            eye: state.manualEye,
            leftEye: null,
            rightEye: null,
            target: state.manualTarget,
            landmarks: null,
            dx: state.manualTarget.x - state.manualEye.x,
            dy: state.manualTarget.y - state.manualEye.y,
            pose: { yaw: (state.manualTarget.x - state.manualEye.x) * 35, pitch: (state.manualTarget.y - state.manualEye.y) * 28, roll: 0 },
          };
          engineBadge = 'MAN';
          if (frameChanged) chart.recordSample(curTime, tracking.dx, tracking.dy);
        }

        state.lastTracking = tracking;
        state.lastTimeRendered = curTime;

        overlayCtx.clearRect(0, 0, w, h);
        overlayCtx.drawImage(rawFrameCanvas, 0, 0, w, h);

        resolveAnnotationsForFrame(state.annotations, tracking?.faceLandmarks468);

        let activeAoiLabel = '';
        if (tracking?.target && (!paused || frameChanged) && Number.isFinite(tracking.target.x) && Number.isFinite(tracking.target.y)) {
          heatmap.addSample(tracking.target.x, tracking.target.y, tracking.isBlink ? 0.25 : 1.0);
          scanpath.record(now, tracking.target.x, tracking.target.y, Boolean(tracking.isBlink));
          activeAoiLabel = aoiManager.update(dtSec * 1000, tracking.target.x, tracking.target.y, Boolean(tracking.isBlink));
        }

        // Fatigue / Blink Rate / PERCLOS update + CSV telemetry logger
        if (tracking && (!paused || frameChanged)) {
          const fStats = fatigueMonitor.update(now, tracking.ear ?? null, Boolean(tracking.isBlink));
          const avgFixMs = scanpath.getAvgFixationMs();
          csvLogger.log(now, {
            t: curTime,
            gx: tracking.target?.x ?? null,
            gy: tracking.target?.y ?? null,
            dx: Number.isFinite(tracking.dx) ? tracking.dx : null,
            dy: Number.isFinite(tracking.dy) ? tracking.dy : null,
            yaw: Number.isFinite(tracking.pose?.yaw) ? tracking.pose.yaw : null,
            pitch: Number.isFinite(tracking.pose?.pitch) ? tracking.pose.pitch : null,
            roll: Number.isFinite(tracking.pose?.roll) ? tracking.pose.roll : null,
            ear: Number.isFinite(tracking.ear) ? tracking.ear : null,
            blink: Boolean(tracking.isBlink),
            state: tracking.fixationState || 'IDLE',
            aoi: activeAoiLabel,
            bpm: fStats.bpm,
            perclos: fStats.perclos,
          });

          if (now - lastAoiDomSyncMs >= 260) {
            lastAoiDomSyncMs = now;
            if (el.valBpmTag) el.valBpmTag.textContent = `${fStats.bpm}/m`;
            if (el.valPerclosTag) el.valPerclosTag.textContent = `P ${Math.round(fStats.perclos)}%`;
            if (el.valFixTag) el.valFixTag.textContent = avgFixMs > 0 ? `F ${avgFixMs}ms` : 'F —';
            if (el.valFatigueTag) {
              if (fStats.status === 'drowsy') {
                el.valFatigueTag.hidden = false;
                el.valFatigueTag.className = 'fatigue-pill';
                el.valFatigueTag.textContent = t('fatigueAlert');
              } else if (fStats.status === 'warn') {
                el.valFatigueTag.hidden = false;
                el.valFatigueTag.className = 'fatigue-pill is-warn';
                el.valFatigueTag.textContent = t('fatigueWarn');
              } else {
                el.valFatigueTag.hidden = true;
              }
            }
            if (el.csvSampleCount) el.csvSampleCount.textContent = String(csvLogger.getCount());
            if (!el.controlDrawer.hidden && state.activeTab === 'tracking') renderAoiStatsUI();
          }
        }

        const aoiRenderZones = aoiManager.zones.length > 0
          ? (() => {
              const aoiStats = aoiManager.getStats();
              return aoiManager.zones.map((z, idx) => ({
                ...z,
                pct: aoiStats[idx]?.pct ?? 0,
                active: aoiStats[idx]?.active ?? false,
              }));
            })()
          : [];

        const shouldDrawOverlay = !recorder.isRecording || el.chkBurnTelemetry.checked;
        if (shouldDrawOverlay && tracking) {
          drawGazeOverlay(
            overlayCtx,
            w,
            h,
            {
              eye: tracking.eye,
              leftEye: tracking.leftEye,
              rightEye: tracking.rightEye,
              target: tracking.target,
              landmarks: tracking.landmarks,
              faceContour: tracking.faceContour,
              leftEyelid: tracking.leftEyelid,
              rightEyelid: tracking.rightEyelid,
              sourceMode: state.trackingMode,
            },
            {
              showVector: el.chkShowVector.checked,
              showLabel: el.chkShowLabel.checked,
              showReticles: el.chkShowReticles.checked,
              showIpAxis: el.chkShowIpAxis.checked,
              showEyelids: el.chkShowEyelids.checked,
              showLandmarks: el.chkShowLandmarks.checked,
              showFaceMesh: el.chkShowFaceMesh.checked,
              showHeatmap: Boolean(el.chkShowHeatmap?.checked),
              heatmap,
              showScanpath: Boolean(el.chkShowScanpath?.checked),
              scanpathTrail: scanpath.getTrail(now),
              scanpathFixations: scanpath.getFixations(),
              scanpathMaxAgeMs: scanpath.maxAgeMs,
              showAoi: Boolean(el.chkShowAoi?.checked),
              aoiZones: aoiRenderZones,
              aoiDraft: aoiManager.draft,
              lineThickness: Number(el.lineThicknessRange.value),
              pointSize: Number(el.pointSizeRange.value),
              overlayOpacity: Number(el.overlayOpacityRange.value),
              colorLeftEye: el.colLeftEye.value,
              colorRightEye: el.colRightEye.value,
              colorLandmarks: el.colLandmarks.value,
              colorVector: el.colVector.value,
              glow: state.perfMode === 'low' ? 0 : Number(el.glowRange.value),
              reticleScale: Number(el.reticleScaleRange.value),
              isBurnIn: recorder.isRecording && el.chkBurnTelemetry.checked,
              accentHex: state.accentHex,
              annotations: state.annotations,
              pendingLinePointId: state.pendingLinePointId,
            }
          );
        }

        eyeDetail.render(rawFrameCanvas, w, h, tracking, engineBadge);
        chart.render(curTime, dur, tracking?.dx ?? null, tracking?.dy ?? null, !paused && state.perfMode === 'high');

        if (state.models3dOpen) {
          const min3dIntervalMs = paused ? 0 : 33;
          if (now - lastModels3dRenderMs >= min3dIntervalMs) {
            lastModels3dRenderMs = now;
            face3d.render(
              tracking?.pose || { yaw: 0, pitch: 0, roll: 0 },
              { dx: tracking?.dx || 0, dy: tracking?.dy || 0 },
              rawFrameCanvas,
              w,
              h,
              tracking,
              state.annotations,
              state.rawFrameTime
            );
            eye3d.render(
              { dx: tracking?.dx || 0, dy: tracking?.dy || 0 },
              tracking?.ear ?? 0.3,
              Boolean(tracking?.isBlink),
              rawFrameCanvas,
              w,
              h,
              tracking
            );
          }
        }

        if (recorder.isRecording && recorder.mode === 'composite') {
          renderCompositeRecordFrame({ el, recordCanvas, recordCtx, state, t });
        }
      }
    }
  } else if (state.forceRender) {
    state.forceRender = false;
    eyeDetail.render(null, 0, 0, null, '—');
    chart.render(0, 0, null, null, true);
    if (state.models3dOpen) {
      face3d.render({ yaw: 0, pitch: 0, roll: 0 }, { dx: 0, dy: 0 });
      eye3d.render({ dx: 0, dy: 0 }, 0.3, false);
    }
  }

  renderRafId = requestAnimationFrame(renderLoop);
}

function init() {
  document.querySelectorAll('[data-app-version]').forEach((node) => {
    node.textContent = `v${APP_CONFIG.version}`;
  });
  if (el.githubRepoLink) el.githubRepoLink.href = APP_CONFIG.repoUrl;

  buildAccentPicker(el, t, (id, labelKey) => {
    applyAccentColor(id, true);
    showToast(t('toastAccentChanged', { label: t(labelKey) }));
  });
  applySettingsToUI(initialSettings);
  hydrateAnnotations(state);
  applyTranslations();
  bindEvents();
  updateAnnotButtons();
  updateKeyframeUI();
  updateCodecMeta(el);
  updateStatusPill('manual', t('statusIdle'), '—');
  pwa.init();

  // Strip temporary cache-bust query param and handle manifest shortcut launches (?mode=camera | demo | studio)
  try {
    const params = new URLSearchParams(window.location.search);
    let urlChanged = false;
    if (params.has('_bust')) {
      params.delete('_bust');
      urlChanged = true;
    }
    const launchMode = params.get('mode');
    if (launchMode === 'camera' || launchMode === 'demo' || launchMode === 'studio') {
      setStartScreenVisible(false);
      params.delete('mode');
      urlChanged = true;
      if (launchMode === 'demo') {
        loadDemoClip();
      } else if (launchMode === 'camera') {
        startCameraRec();
      }
    }
    if (urlChanged) {
      const cleanQuery = params.toString();
      const cleanUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
    }
  } catch {
    // ignore URL parsing errors in restricted environments
  }

  ensureLoopsRunning();
}

init();
