// DOM element registry and UI synchronization helpers.

import { ACCENT_PRESETS, getAccentPreset, hexToRgb, normalizeHex } from './config.js';
import { saveSettings } from './storage.js';

export const VALID_TABS = new Set(['tracking', 'performance', 'export', 'general']);

export function collectElements() {
  return {
    startScreen: document.getElementById('startScreen'),
    startDropZone: document.getElementById('startDropZone'),
    btnStartApp: document.getElementById('btnStartApp'),
    btnStartDemo: document.getElementById('btnStartDemo'),
    btnBrandHome: document.getElementById('btnBrandHome'),

    video: document.getElementById('videoEl'),
    cameraPreview: document.getElementById('cameraPreviewEl'),
    screenShare: document.getElementById('screenShareEl'),
    overlayCanvas: document.getElementById('overlayCanvas'),
    stageContainer: document.getElementById('stageContainer'),
    emptyState: document.getElementById('emptyState'),
    stageHud: document.getElementById('stageHud'),
    hudTapPill: document.getElementById('hudTapPill'),
    hudTrackingPill: document.getElementById('hudTrackingPill'),
    recBadge: document.getElementById('recBadge'),
    recTimer: document.getElementById('recTimer'),
    toast: document.getElementById('toast'),

    statusPill: document.getElementById('statusPill'),
    statusText: document.getElementById('statusText'),
    statusFps: document.getElementById('statusFps'),
    statusErrFlag: document.getElementById('statusErrFlag'),

    fileInput: document.getElementById('videoFileInput'),
    btnLoadDemo: document.getElementById('btnLoadDemo'),
    btnLoadDemoDrawer: document.getElementById('btnLoadDemoDrawer'),
    btnLangToggle: document.getElementById('btnLangToggle'),
    btnRecord: document.getElementById('btnRecord'),
    recordLabel: document.getElementById('recordLabel'),
    btnShareScreen: document.getElementById('btnShareScreen'),
    shareScreenLabel: document.getElementById('shareScreenLabel'),
    btnRecordDrawer: document.getElementById('btnRecordDrawer'),
    recordDrawerLabel: document.getElementById('recordDrawerLabel'),
    btnExportPng: document.getElementById('btnExportPng'),
    btnExportObj: document.getElementById('btnExportObj'),
    btnExportObjQuick: document.getElementById('btnExportObjQuick'),
    btnDrawerToggle: document.getElementById('btnDrawerToggle'),
    btnDrawerClose: document.getElementById('btnDrawerClose'),
    controlDrawer: document.getElementById('controlDrawer'),
    drawerBackdrop: document.getElementById('drawerBackdrop'),

    btnPrevFrame: document.getElementById('btnPrevFrame'),
    btnPlayPause: document.getElementById('btnPlayPause'),
    btnNextFrame: document.getElementById('btnNextFrame'),
    iconPlay: document.getElementById('iconPlay'),
    iconPause: document.getElementById('iconPause'),
    currentTimeLabel: document.getElementById('currentTimeLabel'),
    durationLabel: document.getElementById('durationLabel'),
    timelineTrack: document.getElementById('timelineTrack'),
    timelineProgress: document.getElementById('timelineProgress'),
    timelinePlayhead: document.getElementById('timelinePlayhead'),
    keyframeMarkers: document.getElementById('keyframeMarkers'),
    btnTapEye: document.getElementById('btnTapEye'),
    btnTapTarget: document.getElementById('btnTapTarget'),
    btnTapPoint: document.getElementById('btnTapPoint'),
    btnTapLine: document.getElementById('btnTapLine'),
    btnTapAoi: document.getElementById('btnTapAoi'),
    btnAnnotUndo: document.getElementById('btnAnnotUndo'),
    btnAnnotClear: document.getElementById('btnAnnotClear'),
    btnHeatmapQuick: document.getElementById('btnHeatmapQuick'),
    btnScanpathQuick: document.getElementById('btnScanpathQuick'),
    btnStartRecordCam: document.getElementById('btnStartRecordCam'),
    btnStartShareScreen: document.getElementById('btnStartShareScreen'),
    btnEmptyRecordCam: document.getElementById('btnEmptyRecordCam'),
    btnExpandFace3d: document.getElementById('btnExpandFace3d'),
    face3dCard: document.getElementById('face3dCard'),
    face3dMeasureBadge: document.getElementById('face3dMeasureBadge'),
    speedSelect: document.getElementById('speedSelect'),

    eyeDetailCanvas: document.getElementById('eyeDetailCanvas'),
    eyeCoordOverlay: document.getElementById('eyeCoordOverlay'),
    eyeEngineTag: document.getElementById('eyeEngineTag'),
    btnEyeBoth: document.getElementById('btnEyeBoth'),
    btnEyeLeft: document.getElementById('btnEyeLeft'),
    btnEyeRight: document.getElementById('btnEyeRight'),
    btnDrawerEyeBoth: document.getElementById('btnDrawerEyeBoth'),
    btnDrawerEyeLeft: document.getElementById('btnDrawerEyeLeft'),
    btnDrawerEyeRight: document.getElementById('btnDrawerEyeRight'),
    zoomRange: document.getElementById('zoomRange'),
    zoomReadout: document.getElementById('zoomReadout'),
    movementChartCanvas: document.getElementById('movementChartCanvas'),
    valH: document.getElementById('valH'),
    valV: document.getElementById('valV'),
    valStateTag: document.getElementById('valStateTag'),
    valConfTag: document.getElementById('valConfTag'),
    valStabTag: document.getElementById('valStabTag'),
    valLatTag: document.getElementById('valLatTag'),
    valBpmTag: document.getElementById('valBpmTag'),
    valPerclosTag: document.getElementById('valPerclosTag'),
    valFixTag: document.getElementById('valFixTag'),
    valFatigueTag: document.getElementById('valFatigueTag'),
    chartScaleTag: document.getElementById('chartScaleTag'),

    btnToggle3d: document.getElementById('btnToggle3d'),
    models3dBody: document.getElementById('models3dBody'),
    face3dCanvas: document.getElementById('face3dCanvas'),
    face3dReadout: document.getElementById('face3dReadout'),
    btnResetFace3d: document.getElementById('btnResetFace3d'),
    eye3dCanvas: document.getElementById('eye3dCanvas'),
    eye3dReadout: document.getElementById('eye3dReadout'),
    btnResetEye3d: document.getElementById('btnResetEye3d'),

    btnToggleConsole: document.getElementById('btnToggleConsole'),
    consoleBody: document.getElementById('consoleBody'),
    debugConsoleList: document.getElementById('debugConsoleList'),
    btnConsolePause: document.getElementById('btnConsolePause'),
    btnConsoleClear: document.getElementById('btnConsoleClear'),
    btnConsoleCopy: document.getElementById('btnConsoleCopy'),
    btnConsoleJson: document.getElementById('btnConsoleJson'),
    btnConsoleTxt: document.getElementById('btnConsoleTxt'),

    btnDrawerAuto: document.getElementById('btnDrawerAuto'),
    btnDrawerManual: document.getElementById('btnDrawerManual'),
    btnDrawerKeyframes: document.getElementById('btnDrawerKeyframes'),
    autoStatusText: document.getElementById('autoStatusText'),
    autoOptions: document.getElementById('autoOptions'),
    perfModeSelect: document.getElementById('perfModeSelect'),
    chkSkipPaused: document.getElementById('chkSkipPaused'),
    chkShowFps: document.getElementById('chkShowFps'),
    filterTypeSelect: document.getElementById('filterTypeSelect'),
    gainXRange: document.getElementById('gainXRange'),
    gainXReadout: document.getElementById('gainXReadout'),
    gainYRange: document.getElementById('gainYRange'),
    gainYReadout: document.getElementById('gainYReadout'),
    deadzoneRange: document.getElementById('deadzoneRange'),
    deadzoneReadout: document.getElementById('deadzoneReadout'),
    smoothRange: document.getElementById('smoothRange'),
    smoothReadout: document.getElementById('smoothReadout'),
    tremorRange: document.getElementById('tremorRange'),
    tremorReadout: document.getElementById('tremorReadout'),
    driftRange: document.getElementById('driftRange'),
    driftReadout: document.getElementById('driftReadout'),
    chkInvertY: document.getElementById('chkInvertY'),
    btnCalibrateCenter: document.getElementById('btnCalibrateCenter'),
    btnCalibrate5pt: document.getElementById('btnCalibrate5pt'),
    btnReseedCenter: document.getElementById('btnReseedCenter'),
    btnClearCalibration: document.getElementById('btnClearCalibration'),
    btnRetryWasm: document.getElementById('btnRetryWasm'),
    btnClearTargetOverride: document.getElementById('btnClearTargetOverride'),

    diagState: document.getElementById('diagState'),
    diagEngine: document.getElementById('diagEngine'),
    diagDelegate: document.getElementById('diagDelegate'),
    diagWasm: document.getElementById('diagWasm'),
    diagLatency: document.getElementById('diagLatency'),
    diagAdaptInterval: document.getElementById('diagAdaptInterval'),
    diagConf: document.getElementById('diagConf'),
    diagStab: document.getElementById('diagStab'),
    diagErrorBox: document.getElementById('diagErrorBox'),
    diagErrorText: document.getElementById('diagErrorText'),

    chkShowVector: document.getElementById('chkShowVector'),
    chkShowLabel: document.getElementById('chkShowLabel'),
    chkShowReticles: document.getElementById('chkShowReticles'),
    chkShowIpAxis: document.getElementById('chkShowIpAxis'),
    chkShowEyelids: document.getElementById('chkShowEyelids'),
    chkShowLandmarks: document.getElementById('chkShowLandmarks'),
    chkShowFaceMesh: document.getElementById('chkShowFaceMesh'),
    chkShowHeatmap: document.getElementById('chkShowHeatmap'),
    btnClearHeatmap: document.getElementById('btnClearHeatmap'),
    chkShowScanpath: document.getElementById('chkShowScanpath'),
    btnClearScanpath: document.getElementById('btnClearScanpath'),
    chkShowAoi: document.getElementById('chkShowAoi'),
    aoiStatsList: document.getElementById('aoiStatsList'),
    btnResetAoiStats: document.getElementById('btnResetAoiStats'),
    btnClearAoi: document.getElementById('btnClearAoi'),
    btnExportCsv: document.getElementById('btnExportCsv'),
    btnClearCsv: document.getElementById('btnClearCsv'),
    csvSampleCount: document.getElementById('csvSampleCount'),
    lineThicknessRange: document.getElementById('lineThicknessRange'),
    lineThicknessReadout: document.getElementById('lineThicknessReadout'),
    pointSizeRange: document.getElementById('pointSizeRange'),
    pointSizeReadout: document.getElementById('pointSizeReadout'),
    overlayOpacityRange: document.getElementById('overlayOpacityRange'),
    overlayOpacityReadout: document.getElementById('overlayOpacityReadout'),
    colLeftEye: document.getElementById('colLeftEye'),
    colRightEye: document.getElementById('colRightEye'),
    colLandmarks: document.getElementById('colLandmarks'),
    colVector: document.getElementById('colVector'),
    recSourceSelect: document.getElementById('recSourceSelect'),
    chkAutoLoadRec: document.getElementById('chkAutoLoadRec'),
    chkBurnTelemetry: document.getElementById('chkBurnTelemetry'),
    chkCaptureAudio: document.getElementById('chkCaptureAudio'),
    glowRange: document.getElementById('glowRange'),
    reticleScaleRange: document.getElementById('reticleScaleRange'),

    kfEyeCount: document.getElementById('kfEyeCount'),
    kfTargetCount: document.getElementById('kfTargetCount'),
    btnAddKeyframe: document.getElementById('btnAddKeyframe'),
    btnDeleteKeyframe: document.getElementById('btnDeleteKeyframe'),
    btnClearKeyframes: document.getElementById('btnClearKeyframes'),
    btnExportJson: document.getElementById('btnExportJson'),
    importJsonInput: document.getElementById('importJsonInput'),
    interpSelect: document.getElementById('interpSelect'),

    metaSource: document.getElementById('metaSource'),
    metaRes: document.getElementById('metaRes'),
    metaFps: document.getElementById('metaFps'),
    metaTrackFps: document.getElementById('metaTrackFps'),
    metaRec: document.getElementById('metaRec'),
    metaCodecs: document.getElementById('metaCodecs'),
    metaAudio: document.getElementById('metaAudio'),

    pwaStatusVal: document.getElementById('pwaStatusVal'),
    pwaCacheVal: document.getElementById('pwaCacheVal'),
    btnPwaCheckUpdate: document.getElementById('btnPwaCheckUpdate'),
    btnPwaClearCache: document.getElementById('btnPwaClearCache'),
    pwaUpdateBanner: document.getElementById('pwaUpdateBanner'),
    btnPwaApplyUpdate: document.getElementById('btnPwaApplyUpdate'),
    btnPwaDismissUpdate: document.getElementById('btnPwaDismissUpdate'),
    offlineBadge: document.getElementById('offlineBadge'),

    accentPicker: document.getElementById('accentPicker'),
    customAccentColor: document.getElementById('customAccentColor'),
    customAccentHex: document.getElementById('customAccentHex'),
    customAccentRgb: document.getElementById('customAccentRgb'),
    btnResetSettings: document.getElementById('btnResetSettings'),
    githubRepoLink: document.getElementById('githubRepoLink'),

    calModal: document.getElementById('calModal'),
    calStepLabel: document.getElementById('calStepLabel'),
    calTargetDot: document.getElementById('calTargetDot'),
    btnCalCapture: document.getElementById('btnCalCapture'),
    btnCalCancel: document.getElementById('btnCalCancel'),

    recPreviewModal: document.getElementById('recPreviewModal'),
    recPreviewVideo: document.getElementById('recPreviewVideo'),
    recMetaText: document.getElementById('recMetaText'),
    btnDownloadRecording: document.getElementById('btnDownloadRecording'),
    btnCloseRecModal: document.getElementById('btnCloseRecModal'),
    btnDismissRecModal: document.getElementById('btnDismissRecModal'),
  };
}

export function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '00:00.00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const cs = Math.floor((sec - Math.floor(sec)) * 100);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function showToast(el, state, msg, ms = 3000) {
  el.toast.textContent = msg;
  el.toast.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    el.toast.hidden = true;
  }, ms);
}

export function buildAccentPicker(el, t, applyAccent) {
  if (!el.accentPicker) return;
  el.accentPicker.innerHTML = '';
  for (const preset of ACCENT_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'accent-swatch';
    btn.setAttribute('data-accent', preset.id);
    btn.setAttribute('title', t(preset.labelKey));
    btn.setAttribute('aria-label', t(preset.labelKey));
    btn.style.setProperty('--swatch-color', preset.hex);
    btn.addEventListener('click', () => applyAccent(preset.id, preset.labelKey));
    el.accentPicker.appendChild(btn);
  }
}

export function applyAccentColor({ el, state, eyeDetail, chart, face3d, eye3d, id, persist = false, customHex = null }) {
  const nextHex = customHex ? normalizeHex(customHex, state.customAccentHex) : state.customAccentHex;
  state.customAccentHex = nextHex;
  const preset = getAccentPreset(id, nextHex);
  state.accentColor = preset.id;
  state.accentHex = preset.hex;

  const root = document.documentElement.style;
  root.setProperty('--accent', preset.hex);
  root.setProperty('--accent-strong', preset.strong);
  root.setProperty('--accent-dim', preset.dim);
  root.setProperty('--accent-border', preset.border);
  root.setProperty('--accent-glow', preset.glow);

  eyeDetail.setAccentColor(preset.hex);
  chart.setAccentColor(preset.hex);
  face3d.setColors({
    accent: preset.hex,
    leftEye: el.colLeftEye?.value,
    rightEye: el.colRightEye?.value,
    vector: el.colVector?.value,
  });
  eye3d.setColors({ accent: preset.hex, vector: el.colVector?.value });

  if (el.customAccentColor) el.customAccentColor.value = preset.hex;
  if (el.customAccentHex) el.customAccentHex.value = preset.hex;
  if (el.customAccentRgb) {
    const { r, g, b } = hexToRgb(preset.hex);
    el.customAccentRgb.textContent = `${r},${g},${b}`;
  }

  document.querySelectorAll('.accent-swatch').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-accent') === preset.id);
  });

  if (persist) saveSettings({ accentColor: preset.id, customAccentHex: state.customAccentHex });
  state.forceRender = true;
}

export function setModels3dOpen(el, state, open, persist = true) {
  state.models3dOpen = Boolean(open);
  if (el.models3dBody) el.models3dBody.hidden = !state.models3dOpen;
  if (el.btnToggle3d) {
    el.btnToggle3d.setAttribute('aria-expanded', String(state.models3dOpen));
    const caret = el.btnToggle3d.querySelector('.aux-caret');
    if (caret) caret.textContent = state.models3dOpen ? '▾' : '▸';
  }
  if (persist) saveSettings({ models3dOpen: state.models3dOpen });
  state.forceRender = true;
}

export function setFace3dExpanded(el, state, face3d, t, expanded) {
  state.face3dExpanded = Boolean(expanded);
  if (el.face3dCard) {
    el.face3dCard.classList.toggle('is-expanded', state.face3dExpanded);
  }
  document.body.classList.toggle('face3d-fullscreen-open', state.face3dExpanded);
  if (el.btnExpandFace3d) {
    el.btnExpandFace3d.classList.toggle('active', state.face3dExpanded);
    el.btnExpandFace3d.setAttribute('aria-expanded', String(state.face3dExpanded));
    const labelKey = state.face3dExpanded ? 'collapse3d' : 'expand3d';
    const iconEl = el.btnExpandFace3d.querySelector('.expand-icon');
    const labelEl = el.btnExpandFace3d.querySelector('.expand-label');
    if (iconEl) iconEl.textContent = state.face3dExpanded ? '✕' : '⛶';
    if (labelEl) {
      labelEl.setAttribute('data-i18n', labelKey);
      labelEl.textContent = t(labelKey);
    }
    el.btnExpandFace3d.setAttribute('title', t(labelKey));
  }
  requestAnimationFrame(() => face3d.resize());
  state.forceRender = true;
}

export function setConsoleOpen(el, state, open, persist = true) {
  state.consoleOpen = Boolean(open);
  if (el.consoleBody) el.consoleBody.hidden = !state.consoleOpen;
  if (el.btnToggleConsole) {
    el.btnToggleConsole.setAttribute('aria-expanded', String(state.consoleOpen));
    const caret = el.btnToggleConsole.querySelector('.aux-caret');
    if (caret) caret.textContent = state.consoleOpen ? '▾' : '▸';
  }
  if (persist) saveSettings({ consoleOpen: state.consoleOpen });
}

export function setActiveTab(state, tab, persist = true) {
  const next = VALID_TABS.has(tab) ? tab : 'tracking';
  state.activeTab = next;
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.getAttribute('data-tab') === next;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.hidden = panel.getAttribute('data-panel') !== next;
  });
  if (persist) saveSettings({ activeTab: next });
}

export function setDrawerOpen(el, state, open, tab = null) {
  if (tab) setActiveTab(state, tab);
  el.controlDrawer.hidden = !open;
  el.btnDrawerToggle.setAttribute('aria-expanded', String(open));
  const isCompact = window.innerWidth <= 1024;
  el.drawerBackdrop.hidden = !(open && isCompact);
}

export function syncCameraOptionButtons(state) {
  document.querySelectorAll('.cam-res-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-cam-res') === state.cameraResolution);
  });
  document.querySelectorAll('.cam-mode-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-cam-mode') === state.cameraCaptureMode);
  });
  document.querySelectorAll('.cam-facing-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-cam-facing') === state.cameraFacing);
  });
}

export function syncTimelineUI(el, tSec, dur) {
  el.currentTimeLabel.textContent = formatTime(tSec);
  if (dur > 0) {
    el.durationLabel.textContent = formatTime(dur);
    const pct = Math.min(100, Math.max(0, (tSec / dur) * 100));
    el.timelineProgress.style.width = `${pct}%`;
    el.timelinePlayhead.style.left = `${pct}%`;
    el.timelineTrack.setAttribute('aria-valuenow', String(Math.round(pct)));
  }
}

export function updateKeyframeUI(el, keyframes, dur) {
  el.kfEyeCount.textContent = String(keyframes.eye.length);
  el.kfTargetCount.textContent = String(keyframes.target.length);
  el.keyframeMarkers.innerHTML = '';
  if (dur <= 0) return;

  const frag = document.createDocumentFragment();
  for (const kf of keyframes.eye) {
    const m = document.createElement('span');
    m.className = 'kf-diamond kf-eye';
    m.style.left = `${(kf.t / dur) * 100}%`;
    frag.appendChild(m);
  }
  for (const kf of keyframes.target) {
    const m = document.createElement('span');
    m.className = 'kf-diamond kf-target';
    m.style.left = `${(kf.t / dur) * 100}%`;
    frag.appendChild(m);
  }
  el.keyframeMarkers.appendChild(frag);
}

export function updateAnnotButtons(el, state) {
  const hasAny = state.annotations.points.length > 0 || state.annotations.lines.length > 0;
  if (el.btnAnnotUndo) el.btnAnnotUndo.hidden = !hasAny;
  if (el.btnAnnotClear) el.btnAnnotClear.hidden = !hasAny;
}

export function updateAudioMeta(el, state, t) {
  if (el.metaAudio) {
    el.metaAudio.textContent = state.captureAudio ? t('audioOn') : t('audioOff');
  }
}

export function updatePwaStatusUI(el, state, t) {
  if (el.pwaStatusVal) {
    const netLabel = state.pwaOnline ? t('pwaOnline') : t('pwaOffline');
    const modeLabel = state.pwaInstalled ? t('pwaInstalled') : t('pwaBrowser');
    el.pwaStatusVal.textContent = `${netLabel} · ${modeLabel}`;
  }
  if (el.offlineBadge) {
    el.offlineBadge.hidden = state.pwaOnline;
  }
}

export function updateStatusPill(el, tracker, cssKind, text, engineText) {
  el.statusPill.className = `status-pill status-${cssKind}`;
  el.statusText.textContent = text;
  el.diagState.textContent = text;
  if (engineText !== undefined) el.diagEngine.textContent = engineText;
  el.statusErrFlag.hidden = !tracker.lastError;
}

export function updateDiagnosticsUI({ el, state, tracker, recorder, t }) {
  const wasmLabels = {
    idle: t('wasmNotLoaded'),
    loading: t('wasmLoading'),
    ready: t('wasmReady'),
    unavailable: t('wasmFailed'),
  };
  el.diagWasm.textContent = wasmLabels[tracker.mpStatus] || tracker.mpStatus;
  el.diagDelegate.textContent = tracker.delegateUsed || '—';

  if (tracker.lastError) {
    el.diagErrorBox.hidden = false;
    el.diagErrorText.textContent = tracker.lastError;
    el.statusErrFlag.hidden = false;
  } else {
    el.diagErrorBox.hidden = true;
    el.statusErrFlag.hidden = true;
  }

  if (recorder.isRecording) {
    updateStatusPill(el, tracker, 'rec', t('statusRecording'));
    return;
  }

  if (state.trackingMode === 'auto') {
    if (tracker.mpStatus === 'loading') {
      updateStatusPill(el, tracker, 'loading', t('statusLoading'), 'Initializing');
    } else if (tracker.activeEngine === 'mediapipe') {
      updateStatusPill(el, tracker, 'active', t('statusActive'), 'MediaPipe Dual-Eye');
    } else if (tracker.activeEngine === 'optical-flow') {
      updateStatusPill(el, tracker, 'fallback', t('statusFallback'), 'Optical Flow + Pupil');
    } else {
      updateStatusPill(el, tracker, 'fallback', t('statusStandby'), 'Optical Flow Ready');
    }
  } else if (state.trackingMode === 'keyframes') {
    updateStatusPill(el, tracker, 'manual', t('statusKeyframes'), 'Interpolated KF');
  } else {
    updateStatusPill(el, tracker, 'manual', t('statusManual'), 'Direct Tap');
  }
}

export function applyTranslationsDOM({ el, i18n, t, eyeDetail, chart, recorder }) {
  const lang = i18n.getLang();
  el.btnLangToggle.textContent = lang.toUpperCase();

  document.querySelectorAll('[data-lang]').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-lang') === lang);
  });
  document.querySelectorAll('[data-i18n]').forEach((node) => {
    const key = node.getAttribute('data-i18n');
    if (key) node.textContent = t(key);
  });
  document.querySelectorAll('[data-i18n-title]').forEach((node) => {
    const key = node.getAttribute('data-i18n-title');
    if (key) node.setAttribute('title', t(key));
  });

  for (const preset of ACCENT_PRESETS) {
    const btn = document.querySelector(`.accent-swatch[data-accent="${preset.id}"]`);
    if (btn) {
      btn.setAttribute('title', t(preset.labelKey));
      btn.setAttribute('aria-label', t(preset.labelKey));
    }
  }

  eyeDetail.setNoLockText(t('noEyeLock'));
  chart.setPlaceholderText(t('chartPlaceholder'));
  el.recordLabel.textContent = recorder.isRecording ? t('stop') : t('record');
  el.recordDrawerLabel.textContent = recorder.isRecording ? t('stopRecording') : t('startRecording');
}
