// Dual-eye & full-reach gaze tracker optimized for mid-range Android tablets
// (Samsung Galaxy Tab A9 / A9+, Helio G99 / Snapdragon 695).
//
// Primary:  MediaPipe Tasks Vision FaceLandmarker (GPU/WebGL preferred, CPU fallback).
// Fallback: Zero-allocation Canvas SAD optical-flow + darkest-region pupil centroid.
// v1.2.0:   Selectable One-Euro / Kalman / EMA filters, micro-tremor & head-drift
//           compensation, 5-point calibration scaling, head pose (yaw/pitch/roll),
//           EAR / blink detection, fixation stability, face oval & eyelid contours.

const MP_VISION_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MP_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

// MediaPipe/TFLite WASM writes harmless INFO logs (e.g. XNNPACK delegate init)
// to stderr, which Emscripten forwards to console.error. Reroute those exact
// informational lines to console.info while preserving all real errors.
const MP_HARMLESS_INFO_RE = /^\s*(?:INFO:\s*Created TensorFlow Lite|INFO:\s|I\d{4}\s\d{2}:\d{2}:\d{2})/;
let _mpQuietDepth = 0;
let _origConsoleError = null;

function _enterQuietMpInfo() {
  if (_mpQuietDepth === 0) {
    _origConsoleError = console.error;
    console.error = (...args) => {
      const first = typeof args[0] === 'string' ? args[0] : '';
      if (MP_HARMLESS_INFO_RE.test(first)) {
        console.info(...args);
        return;
      }
      _origConsoleError.apply(console, args);
    };
  }
  _mpQuietDepth++;
}

function _exitQuietMpInfo() {
  _mpQuietDepth = Math.max(0, _mpQuietDepth - 1);
  if (_mpQuietDepth === 0 && _origConsoleError) {
    console.error = _origConsoleError;
    _origConsoleError = null;
  }
}

// MediaPipe 478-point face mesh indices (bone-anchored corners + iris centers)
const LEFT_IRIS_CENTER = 473;
const RIGHT_IRIS_CENTER = 468;
const LEFT_EYE_OUTER = 263;
const LEFT_EYE_INNER = 362;
const RIGHT_EYE_OUTER = 33;
const RIGHT_EYE_INNER = 133;

// Eyelid contour indices for EAR & contour overlay
const LEFT_EYE_CONTOUR = [362, 385, 387, 263, 373, 380];
const RIGHT_EYE_CONTOUR = [33, 160, 158, 133, 153, 144];
const FACE_OVAL_IDS = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288,
  397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
  172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];
const SUBTLE_LANDMARK_IDS = [
  1, 33, 133, 159, 145, 263, 362, 386, 374, 468, 473, 10, 152, 234, 454,
];

const DEFAULT_FALLBACK_ANCHOR = { x: 0.5, y: 0.45 };

function createAnalysisCanvas(w, h, willReadFrequently = false) {
  const opts = willReadFrequently ? { willReadFrequently: true } : undefined;
  if (typeof OffscreenCanvas !== 'undefined') {
    try {
      const oc = new OffscreenCanvas(w, h);
      const ctx = opts ? oc.getContext('2d', opts) : oc.getContext('2d');
      if (ctx) return { canvas: oc, ctx, isOffscreen: true };
    } catch {
      // fall through to DOM canvas
    }
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { canvas: c, ctx: opts ? c.getContext('2d', opts) : c.getContext('2d'), isOffscreen: false };
}

/**
 * Lightweight zero-reallocation SAD template matcher + pupil centroid tracker.
 * Works 100% offline on low-light, cropped, stylized, or synthetic clips.
 */
export class OpticalFlowEyeTracker {
  constructor(initialAnchor = DEFAULT_FALLBACK_ANCHOR) {
    this.anchorX = clamp01(initialAnchor.x);
    this.anchorY = clamp01(initialAnchor.y);
    this.template = null;
    this.patchHalf = 13;
    this.searchRadius = 11;
    this.eyeSmoothX = this.anchorX;
    this.eyeSmoothY = this.anchorY;
    this.pupilSmoothDX = 0;
    this.pupilSmoothDY = 0;
    this.initialized = false;
    this.prevW = 0;
    this.prevH = 0;
    this.lastConfidence = 0;
  }

  seed(nx, ny) {
    this.anchorX = clamp01(nx);
    this.anchorY = clamp01(ny);
    this.eyeSmoothX = this.anchorX;
    this.eyeSmoothY = this.anchorY;
    this.pupilSmoothDX = 0;
    this.pupilSmoothDY = 0;
    this.initialized = false;
  }

  reset() {
    this.initialized = false;
    this.pupilSmoothDX = 0;
    this.pupilSmoothDY = 0;
    this.lastConfidence = 0;
  }

  update(gray, w, h, seedPt = null, smoothAlpha = 0.35) {
    if (!gray || w < 48 || h < 48) return null;

    if (seedPt && !this.initialized) {
      this.anchorX = clamp01(seedPt.x);
      this.anchorY = clamp01(seedPt.y);
      this.eyeSmoothX = this.anchorX;
      this.eyeSmoothY = this.anchorY;
    }

    const r = Math.min(this.patchHalf, Math.floor(Math.min(w, h) * 0.08));
    const pSize = r * 2 + 1;
    const needed = pSize * pSize;

    if (!this.template || this.template.length !== needed) {
      this.template = new Float32Array(needed);
      this.initialized = false;
    }

    if (!this.initialized || this.prevW !== w || this.prevH !== h) {
      this.prevW = w;
      this.prevH = h;
      extractPatchInto(this.template, gray, w, h, Math.round(this.anchorX * w), Math.round(this.anchorY * h), r);
      this.initialized = true;
    } else {
      const baseX = Math.round(this.anchorX * w);
      const baseY = Math.round(this.anchorY * h);
      const sr = Math.min(this.searchRadius, Math.floor(Math.min(w, h) * 0.06));

      let bestSAD = Infinity;
      let bestX = baseX;
      let bestY = baseY;
      let centerSAD = 0;

      for (let oy = -sr; oy <= sr; oy += 2) {
        const cy = baseY + oy;
        if (cy - r < 0 || cy + r >= h) continue;
        for (let ox = -sr; ox <= sr; ox += 2) {
          const cx = baseX + ox;
          if (cx - r < 0 || cx + r >= w) continue;
          const sad = computeSAD(gray, w, cx, cy, r, this.template);
          if (ox === 0 && oy === 0) centerSAD = sad;
          if (sad < bestSAD) {
            bestSAD = sad;
            bestX = cx;
            bestY = cy;
          }
        }
      }

      const rx0 = bestX;
      const ry0 = bestY;
      for (let oy = -1; oy <= 1; oy++) {
        const cy = ry0 + oy;
        if (cy - r < 0 || cy + r >= h) continue;
        for (let ox = -1; ox <= 1; ox++) {
          const cx = rx0 + ox;
          if (cx - r < 0 || cx + r >= w) continue;
          const sad = computeSAD(gray, w, cx, cy, r, this.template);
          if (sad < bestSAD) {
            bestSAD = sad;
            bestX = cx;
            bestY = cy;
          }
        }
      }

      // Sub-pixel parabolic refinement around integer SAD minimum
      let subX = bestX;
      let subY = bestY;
      if (bestX - 1 - r >= 0 && bestX + 1 + r < w) {
        const sL = computeSAD(gray, w, bestX - 1, bestY, r, this.template);
        const sR = computeSAD(gray, w, bestX + 1, bestY, r, this.template);
        const denomX = 2 * (sL - 2 * bestSAD + sR);
        if (Math.abs(denomX) > 1e-3) {
          subX += clampRange((sL - sR) / denomX, -0.5, 0.5);
        }
      }
      if (bestY - 1 - r >= 0 && bestY + 1 + r < h) {
        const sU = computeSAD(gray, w, bestX, bestY - 1, r, this.template);
        const sD = computeSAD(gray, w, bestX, bestY + 1, r, this.template);
        const denomY = 2 * (sU - 2 * bestSAD + sD);
        if (Math.abs(denomY) > 1e-3) {
          subY += clampRange((sU - sD) / denomY, -0.5, 0.5);
        }
      }

      const avgErr = bestSAD / needed;
      this.lastConfidence = Math.max(0, Math.min(1, 1 - avgErr / 65));

      if (this.lastConfidence > 0.28) {
        const nx = subX / w;
        const ny = subY / h;
        const moveAlpha = this.lastConfidence > 0.55 ? 0.68 : 0.32;
        this.anchorX = clamp01(this.anchorX + (nx - this.anchorX) * moveAlpha);
        this.anchorY = clamp01(this.anchorY + (ny - this.anchorY) * moveAlpha);

        // Only adapt template when lock is strong to avoid drift/background lock
        if (avgErr < 30 && centerSAD < bestSAD * 1.45) {
          blendPatchInto(this.template, gray, w, h, Math.round(this.anchorX * w), Math.round(this.anchorY * h), r, 0.12);
        }
      }
      // On low confidence (e.g. blink / transient occlusion), keep the existing
      // template intact so the tracker can re-acquire when the eye reappears.
    }

    const posAlpha = clampRange(1 - smoothAlpha * 0.7, 0.14, 0.6);
    this.eyeSmoothX += (this.anchorX - this.eyeSmoothX) * posAlpha;
    this.eyeSmoothY += (this.anchorY - this.eyeSmoothY) * posAlpha;

    const pupilRx = Math.max(8, Math.round(r * 0.85));
    const pupilRy = Math.max(6, Math.round(r * 0.55));
    const pupil = estimatePupilOffset(
      gray,
      w,
      h,
      Math.round(this.eyeSmoothX * w),
      Math.round(this.eyeSmoothY * h),
      pupilRx,
      pupilRy
    );

    const gAlpha = clampRange(1 - smoothAlpha * 0.78, 0.12, 0.7);
    this.pupilSmoothDX += (pupil.dx - this.pupilSmoothDX) * gAlpha;
    this.pupilSmoothDY += (pupil.dy - this.pupilSmoothDY) * gAlpha;

    return {
      leftEye: null,
      rightEye: null,
      origin: { x: this.eyeSmoothX, y: this.eyeSmoothY },
      rawDX: this.pupilSmoothDX,
      rawDY: this.pupilSmoothDY,
      confidence: this.lastConfidence,
    };
  }
}

export class AutoGazeTracker {
  constructor(initialAnchor = DEFAULT_FALLBACK_ANCHOR) {
    this.landmarker = null;
    this.mpStatus = 'idle'; // 'idle' | 'loading' | 'ready' | 'unavailable'
    this.delegateUsed = 'None';
    this.lastError = '';
    this.activeEngine = 'none'; // 'none' | 'mediapipe' | 'optical-flow'

    // GPU-accelerated canvas (NO willReadFrequently!) for fast MediaPipe WebGL detectForVideo
    const analysis = createAnalysisCanvas(256, 144, false);
    this.analysisCanvas = analysis.canvas;
    this.analysisCtx = analysis.ctx;
    this.isOffscreen = analysis.isOffscreen;
    // Separate lazy CPU readback canvas used ONLY for offline Optical-Flow getImageData fallback
    this.cpuCanvas = null;
    this.cpuCtx = null;
    this.grayBuf = null;

    this.opticalFlow = new OpticalFlowEyeTracker(initialAnchor);
    this.isDetecting = false;
    this.consecutiveNoFace = 0;
    this.consecutiveErrors = 0;
    this.probeCounter = 0;
    this.lastTimestampMs = -1;

    // Precision filtering & calibration state
    this.filterType = 'one-euro'; // 'one-euro' | 'kalman' | 'ema'
    this.gainX = 2.2;
    this.gainY = 2.2;
    this.deadzone = 0.012;
    this.smoothing = 0.38;
    this.tremorComp = 0.35; // 0..1 micro-tremor suppression
    this.driftComp = 0.0;   // 0..1 slow head-drift recentering
    this.invertY = false;
    this.calOffsetDX = 0;
    this.calOffsetDY = 0;
    this.calScaleX = 1;
    this.calScaleY = 1;

    this.smoothDX = 0;
    this.smoothDY = 0;
    this.driftDX = 0;
    this.driftDY = 0;
    this.prevFilteredX = 0;
    this.prevFilteredY = 0;
    this.kalmanX = new ScalarKalman();
    this.kalmanY = new ScalarKalman();
    this.oneEuroX = new OneEuroFilter();
    this.oneEuroY = new OneEuroFilter();

    // Adaptive One-Euro filters for eye centers & head pose (silky reticles + 3D orientation)
    this.eyeFilters = {
      ox: new OneEuroFilter(), oy: new OneEuroFilter(), oz: new OneEuroFilter(),
      lx: new OneEuroFilter(), ly: new OneEuroFilter(), lz: new OneEuroFilter(),
      rx: new OneEuroFilter(), ry: new OneEuroFilter(), rz: new OneEuroFilter(),
      yaw: new OneEuroFilter(), pitch: new OneEuroFilter(), roll: new OneEuroFilter(),
    };
    this.lastGeomTs = 0;
    this.blinkHoldFrames = 0;

    this.lastRawDX = 0;
    this.lastRawDY = 0;
    this.hasRawSample = false;

    // Fixation stability ring buffer
    this.history = [];
    this.maxHistory = 14;
    this.lastFilterTs = 0;

    this.lastResult = null;
    this.lastDetectMs = 0;

    // Reused zero-GC buffer for all 468 canonical 3D face mesh landmarks (x, y, z interleaved)
    this.landmarks468Buf = new Float32Array(468 * 3);
    this.landmarks468Valid = false;
  }

  _resetFilters() {
    this.smoothDX = 0;
    this.smoothDY = 0;
    this.driftDX = 0;
    this.driftDY = 0;
    this.prevFilteredX = 0;
    this.prevFilteredY = 0;
    this.kalmanX.reset();
    this.kalmanY.reset();
    this.oneEuroX.reset();
    this.oneEuroY.reset();
    if (this.eyeFilters) {
      for (const key in this.eyeFilters) this.eyeFilters[key].reset();
    }
    this.lastGeomTs = 0;
    this.blinkHoldFrames = 0;
    this.history = [];
    this.lastFilterTs = 0;
  }

  seedEye(nx, ny) {
    this._resetFilters();
    this.lastRawDX = 0;
    this.lastRawDY = 0;
    this.hasRawSample = false;
    this.opticalFlow.seed(nx, ny);
  }

  setFilterType(type) {
    if (type === 'kalman' || type === 'ema' || type === 'one-euro') {
      if (this.filterType !== type) {
        this.filterType = type;
        this.kalmanX.reset();
        this.kalmanY.reset();
        this.oneEuroX.reset();
        this.oneEuroY.reset();
      }
    }
  }

  setGain(g) {
    const val = clampRange(Number(g) || 2.2, 1.0, 4.0);
    this.gainX = val;
    this.gainY = val;
  }

  setGainX(g) {
    this.gainX = clampRange(Number(g) || 2.2, 1.0, 4.0);
  }

  setGainY(g) {
    this.gainY = clampRange(Number(g) || 2.2, 1.0, 4.0);
  }

  setDeadzone(d) {
    const v = Number(d);
    this.deadzone = Number.isFinite(v) ? clampRange(v, 0, 0.08) : 0.012;
  }

  setSmoothing(s) {
    this.smoothing = clampRange(Number(s) || 0.38, 0.05, 0.9);
  }

  setTremorComp(t) {
    const v = Number(t);
    this.tremorComp = Number.isFinite(v) ? clampRange(v, 0, 1) : 0.35;
  }

  setDriftComp(d) {
    const v = Number(d);
    this.driftComp = Number.isFinite(v) ? clampRange(v, 0, 1) : 0;
  }

  setInvertY(enabled) {
    this.invertY = Boolean(enabled);
  }

  setCalibration(dx, dy, scaleX = 1, scaleY = 1) {
    this.calOffsetDX = Number.isFinite(Number(dx)) ? Number(dx) : 0;
    this.calOffsetDY = Number.isFinite(Number(dy)) ? Number(dy) : 0;
    this.calScaleX = Number.isFinite(Number(scaleX)) && Number(scaleX) > 0.2 ? clampRange(Number(scaleX), 0.35, 3.0) : 1;
    this.calScaleY = Number.isFinite(Number(scaleY)) && Number(scaleY) > 0.2 ? clampRange(Number(scaleY), 0.35, 3.0) : 1;
  }

  getCalibration() {
    return {
      dx: this.calOffsetDX,
      dy: this.calOffsetDY,
      scaleX: this.calScaleX,
      scaleY: this.calScaleY,
    };
  }

  calibrateCenter() {
    if (!this.hasRawSample || !this.lastResult) return null;
    this.calOffsetDX = this.lastRawDX;
    this.calOffsetDY = this.lastRawDY;
    this.calScaleX = 1;
    this.calScaleY = 1;
    this._resetFilters();
    return this.getCalibration();
  }

  /**
   * Computes center offset & span scale from 5-point calibration samples:
   * [{ targetX, targetY, rawDX, rawDY }, ...]
   */
  applyMultiPointCalibration(samples) {
    if (!Array.isArray(samples) || samples.length < 3) return null;
    const centerSample = samples.find(
      (s) => Math.abs(s.targetX - 0.5) < 0.08 && Math.abs(s.targetY - 0.5) < 0.08
    );
    const meanRawX = centerSample
      ? centerSample.rawDX
      : samples.reduce((a, s) => a + s.rawDX, 0) / samples.length;
    const meanRawY = centerSample
      ? centerSample.rawDY
      : samples.reduce((a, s) => a + s.rawDY, 0) / samples.length;

    let sumSpanX = 0;
    let sumSpanY = 0;
    let countX = 0;
    let countY = 0;
    for (const s of samples) {
      const dtX = Math.abs(s.targetX - 0.5);
      const dtY = Math.abs(s.targetY - 0.5);
      if (dtX > 0.15) {
        const drX = Math.abs(s.rawDX - meanRawX);
        if (drX > 0.015) {
          sumSpanX += clampRange(dtX / (drX * 2.2), 0.5, 2.2);
          countX++;
        }
      }
      if (dtY > 0.15) {
        const drY = Math.abs(s.rawDY - meanRawY);
        if (drY > 0.015) {
          sumSpanY += clampRange(dtY / (drY * 2.2), 0.5, 2.2);
          countY++;
        }
      }
    }

    this.calOffsetDX = meanRawX;
    this.calOffsetDY = meanRawY;
    this.calScaleX = countX > 0 ? clampRange(sumSpanX / countX, 0.5, 2.2) : 1;
    this.calScaleY = countY > 0 ? clampRange(sumSpanY / countY, 0.5, 2.2) : 1;
    this._resetFilters();
    return this.getCalibration();
  }

  clearCalibration() {
    this.calOffsetDX = 0;
    this.calOffsetDY = 0;
    this.calScaleX = 1;
    this.calScaleY = 1;
    this._resetFilters();
  }

  reprojectLast() {
    if (!this.hasRawSample || !this.lastResult?.eye) return null;
    const proj = this._projectFullReachTarget(this.lastResult.eye, this.lastRawDX, this.lastRawDY, true);
    this.lastResult = {
      ...this.lastResult,
      target: proj.target,
      dx: proj.dx,
      dy: proj.dy,
    };
    return this.lastResult;
  }

  /**
   * Full reset used on timeline seeks/cuts so filters, stale reticles,
   * and optical-flow templates never carry over from the previous frame.
   */
  resetForSeek() {
    this._resetFilters();
    this.lastRawDX = 0;
    this.lastRawDY = 0;
    this.hasRawSample = false;
    this.lastResult = null;
    this.landmarks468Valid = false;
    this.consecutiveNoFace = 0;
    this.opticalFlow.reset();
  }

  reset() {
    this.lastResult = null;
    this.consecutiveNoFace = 0;
    this.consecutiveErrors = 0;
    this.probeCounter = 0;
    this.lastTimestampMs = -1;
    this.isDetecting = false;
    this._resetFilters();
    this.lastRawDX = 0;
    this.lastRawDY = 0;
    this.hasRawSample = false;
    this.opticalFlow.reset();
  }

  async ensureLoaded(onStatus) {
    if (this.mpStatus === 'ready') return true;
    if (this.mpStatus === 'loading') return false;

    this.mpStatus = 'loading';
    this.lastError = '';
    onStatus?.('loading', 'Loading MediaPipe FaceLandmarker (GPU/WebGL)…');

    try {
      const visionModule = await import(`${MP_VISION_CDN}/vision_bundle.mjs`);
      const { FilesetResolver, FaceLandmarker } = visionModule;
      const fileset = await FilesetResolver.forVisionTasks(`${MP_VISION_CDN}/wasm`);

      _enterQuietMpInfo();
      try {
        try {
          this.landmarker = await FaceLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath: MP_MODEL_URL,
              delegate: 'GPU',
            },
            outputFaceBlendshapes: false,
            runningMode: 'VIDEO',
            numFaces: 1,
          });
          this.delegateUsed = 'GPU (WebGL)';
          this.mpStatus = 'ready';
          onStatus?.('ready', 'MediaPipe FaceLandmarker ready (GPU/WebGL delegate).');
          return true;
        } catch {
          this.landmarker = await FaceLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath: MP_MODEL_URL,
              delegate: 'CPU',
            },
            outputFaceBlendshapes: false,
            runningMode: 'VIDEO',
            numFaces: 1,
          });
          this.delegateUsed = 'CPU (WASM)';
          this.mpStatus = 'ready';
          this.lastError = '';
          onStatus?.('ready', 'MediaPipe FaceLandmarker ready (CPU/WASM fallback).');
          return true;
        }
      } finally {
        _exitQuietMpInfo();
      }
    } catch (err) {
      this.mpStatus = 'unavailable';
      this.delegateUsed = 'Offline';
      this.lastError = err?.message || String(err);
      onStatus?.(
        'fallback',
        `WASM unavailable (${this.lastError}). Using offline Optical-Flow + Pupil fallback.`
      );
      return false;
    }
  }

  _updateFixation(x, y, isBlink) {
    this.history.push({ x, y });
    if (this.history.length > this.maxHistory) this.history.shift();
    if (this.history.length < 3) {
      return { state: isBlink ? 'blink' : 'idle', stability: 0 };
    }

    let meanX = 0;
    let meanY = 0;
    for (const p of this.history) {
      meanX += p.x;
      meanY += p.y;
    }
    meanX /= this.history.length;
    meanY /= this.history.length;

    let varSum = 0;
    for (const p of this.history) {
      varSum += (p.x - meanX) ** 2 + (p.y - meanY) ** 2;
    }
    const stdDev = Math.sqrt(varSum / this.history.length);
    const stability = clampRange(1 - stdDev / 0.09, 0, 1);

    if (isBlink) return { state: 'blink', stability };
    if (stdDev < 0.022) return { state: 'fixated', stability };
    return { state: 'saccade', stability };
  }

  _projectFullReachTarget(origin, rawDX, rawDY, snap = false) {
    this.lastRawDX = rawDX;
    this.lastRawDY = rawDY;
    this.hasRawSample = true;

    const now = performance.now();
    const dtSec = this.lastFilterTs > 0 ? clampRange((now - this.lastFilterTs) / 1000, 0.008, 0.2) : 1 / 30;
    this.lastFilterTs = now;

    // Optional slow head-drift baseline removal
    if (!snap && this.driftComp > 0) {
      const driftRate = 0.002 + this.driftComp * 0.025;
      this.driftDX += (rawDX - this.calOffsetDX - this.driftDX) * driftRate;
      this.driftDY += (rawDY - this.calOffsetDY - this.driftDY) * driftRate;
    } else if (snap) {
      this.driftDX = 0;
      this.driftDY = 0;
    }

    const invertSign = this.invertY ? -1 : 1;
    let calDX = (rawDX - this.calOffsetDX - this.driftDX * this.driftComp) * this.calScaleX;
    let calDY = (rawDY - this.calOffsetDY - this.driftDY * this.driftComp) * this.calScaleY;

    // Soft radial deadzone
    if (this.deadzone > 0) {
      const r = Math.hypot(calDX, calDY);
      if (r <= this.deadzone) {
        calDX = 0;
        calDY = 0;
      } else {
        const scaled = (r - this.deadzone) / r;
        calDX *= scaled;
        calDY *= scaled;
      }
    }

    if (snap) {
      this.smoothDX = calDX;
      this.smoothDY = calDY;
      this.kalmanX.snap(calDX);
      this.kalmanY.snap(calDY);
      this.oneEuroX.snap(calDX);
      this.oneEuroY.snap(calDY);
    } else if (this.filterType === 'one-euro') {
      // Properly scaled for normalized iris deltas (~0.01..0.15): steady on fixation, zero-lag on saccades
      const minCutoff = clampRange(3.2 * (1 - this.smoothing) + 1.1, 0.9, 3.8);
      const beta = clampRange(8.0 + (1 - this.smoothing) * 28.0, 6.0, 36.0);
      this.smoothDX = this.oneEuroX.update(calDX, dtSec, minCutoff, beta, 1.5);
      this.smoothDY = this.oneEuroY.update(calDY, dtSec, minCutoff, beta, 1.5);
    } else if (this.filterType === 'ema') {
      const alpha = clampRange(1 - this.smoothing * 0.65, 0.25, 0.96);
      this.smoothDX += (calDX - this.smoothDX) * alpha;
      this.smoothDY += (calDY - this.smoothDY) * alpha;
    } else {
      const q = clampRange(0.14 * (1 - this.smoothing) + 0.012, 0.012, 0.16);
      const rNoise = clampRange(0.01 + this.smoothing * 0.08, 0.01, 0.1);
      this.smoothDX = this.kalmanX.update(calDX, q, rNoise);
      this.smoothDY = this.kalmanY.update(calDY, q, rNoise);
    }

    // Gentle smoothstep micro-tremor damping only for true tiny shimmer (never delays saccades)
    if (!snap && this.tremorComp > 0) {
      const delta = Math.hypot(this.smoothDX - this.prevFilteredX, this.smoothDY - this.prevFilteredY);
      const tremorThresh = 0.0045 * (0.4 + this.tremorComp);
      if (delta < tremorThresh && tremorThresh > 1e-5) {
        const u = delta / tremorThresh;
        const smooth = u * u * (3 - 2 * u);
        const hold = this.tremorComp * 0.42 * (1 - smooth);
        this.smoothDX = this.prevFilteredX + (this.smoothDX - this.prevFilteredX) * (1 - hold);
        this.smoothDY = this.prevFilteredY + (this.smoothDY - this.prevFilteredY) * (1 - hold);
      }
    }
    this.prevFilteredX = this.smoothDX;
    this.prevFilteredY = this.smoothDY;

    const vx = this.smoothDX * (1.65 * this.gainX);
    const vy = this.smoothDY * (1.65 * this.gainY) * invertSign;

    const targetX = clampRange(origin.x + vx, 0.03, 0.97);
    const targetY = clampRange(origin.y + vy, 0.03, 0.97);

    return {
      target: { x: targetX, y: targetY },
      dx: clampRange(this.smoothDX * this.gainX, -0.5, 0.5),
      dy: clampRange(this.smoothDY * this.gainY * invertSign, -0.5, 0.5),
    };
  }

  detect(sourceEl, sourceWidth, sourceHeight, options = {}) {
    if (this.isDetecting) return this.lastResult;
    if (!sourceEl || !sourceWidth || !sourceHeight) return this.lastResult;

    const t0 = performance.now();
    this.isDetecting = true;
    try {
      const maxDim = options.analysisRes || 320;
      const seedEye = options.seedEye || null;
      const scale = Math.min(1, maxDim / Math.max(sourceWidth, sourceHeight));
      const dw = Math.max(64, Math.round(sourceWidth * scale));
      const dh = Math.max(64, Math.round(sourceHeight * scale));

      this.probeCounter++;
      const mpNoFaceReady = this.consecutiveNoFace < 10 || this.probeCounter % 4 === 0;
      const mpErrorReady = this.consecutiveErrors === 0 || this.probeCounter % 10 === 0;
      const shouldTryMP = this.mpStatus === 'ready' && this.landmarker && mpNoFaceReady && mpErrorReady;

      const isGpuMp = shouldTryMP && this.delegateUsed.includes('GPU');
      // Pass video/canvas straight to MediaPipe GPU delegate when possible to skip redundant CPU copies
      const mpInput = isGpuMp && sourceWidth <= 1280 ? sourceEl : this.analysisCanvas;
      if (!isGpuMp || mpInput === this.analysisCanvas) {
        if (this.analysisCanvas.width !== dw || this.analysisCanvas.height !== dh) {
          this.analysisCanvas.width = dw;
          this.analysisCanvas.height = dh;
        }
        this.analysisCtx.drawImage(sourceEl, 0, 0, dw, dh);
      }

      if (shouldTryMP) {
        const now = performance.now();
        const ts = now > this.lastTimestampMs ? now : this.lastTimestampMs + 1;
        this.lastTimestampMs = ts;

        try {
          let res;
          _enterQuietMpInfo();
          try {
            res = this.landmarker.detectForVideo(mpInput, ts);
          } finally {
            _exitQuietMpInfo();
          }
          const lm = res?.faceLandmarks?.[0];
          this.consecutiveErrors = 0;

          if (lm && lm.length >= 474) {
            const lIris = lm[LEFT_IRIS_CENTER];
            const rIris = lm[RIGHT_IRIS_CENTER];
            const hasLeft = Boolean(lIris && lm[LEFT_EYE_INNER] && lm[LEFT_EYE_OUTER]);
            const hasRight = Boolean(rIris && lm[RIGHT_EYE_INNER] && lm[RIGHT_EYE_OUTER]);

            if (hasLeft || hasRight) {
              this.consecutiveNoFace = 0;
              this.activeEngine = 'mediapipe';

              const leftEye = hasLeft ? { x: lIris.x, y: lIris.y, z: lIris.z || 0 } : null;
              const rightEye = hasRight ? { x: rIris.x, y: rIris.y, z: rIris.z || 0 } : null;

              let origin;
              let rawDX = 0;
              let rawDY = 0;

              if (hasLeft && hasRight) {
                origin = {
                  x: (lIris.x + rIris.x) * 0.5,
                  y: (lIris.y + rIris.y) * 0.5,
                  z: ((lIris.z || 0) + (rIris.z || 0)) * 0.5,
                };
                const relL = irisOffset(lIris, lm[LEFT_EYE_INNER], lm[LEFT_EYE_OUTER]);
                const relR = irisOffset(rIris, lm[RIGHT_EYE_INNER], lm[RIGHT_EYE_OUTER]);
                rawDX = (relL.dx + relR.dx) * 0.5;
                rawDY = (relL.dy + relR.dy) * 0.5;
              } else if (hasLeft) {
                origin = leftEye;
                const relL = irisOffset(lIris, lm[LEFT_EYE_INNER], lm[LEFT_EYE_OUTER]);
                rawDX = relL.dx;
                rawDY = relL.dy;
              } else {
                origin = rightEye;
                const relR = irisOffset(rIris, lm[RIGHT_EYE_INNER], lm[RIGHT_EYE_OUTER]);
                rawDX = relR.dx;
                rawDY = relR.dy;
              }

              this.opticalFlow.anchorX = clamp01(origin.x);
              this.opticalFlow.anchorY = clamp01(origin.y);
              this.opticalFlow.initialized = false;

              const earLeft = computeEAR(lm, LEFT_EYE_CONTOUR);
              const earRight = computeEAR(lm, RIGHT_EYE_CONTOUR);
              const ear = (earLeft + earRight) * 0.5;
              // Looking down naturally lowers upper eyelid (EAR ~0.15..0.19); only treat EAR < 0.145 as a real blink
              const isBlink = ear > 0 && ear < 0.145;
              const isDeepBlink = ear > 0 && ear < 0.13;
              if (isDeepBlink) this.blinkHoldFrames++;
              else this.blinkHoldFrames = 0;

              const geomNow = performance.now();
              const geomDt = this.lastGeomTs > 0 ? clampRange((geomNow - this.lastGeomTs) / 1000, 0.008, 0.2) : 1 / 30;
              this.lastGeomTs = geomNow;
              const sAmt = this.smoothing;
              const eyeCutoff = clampRange(3.2 * (1 - sAmt) + 1.2, 1.0, 4.0);
              const eyeBeta = clampRange(12.0 + (1 - sAmt) * 28.0, 10.0, 40.0);
              const ef = this.eyeFilters;

              const smoothOrigin = {
                x: ef.ox.update(origin.x, geomDt, eyeCutoff, eyeBeta, 1.5),
                y: ef.oy.update(origin.y, geomDt, eyeCutoff, eyeBeta, 1.5),
                z: ef.oz.update(origin.z || 0, geomDt, eyeCutoff, eyeBeta, 1.5),
              };
              const smoothLeftEye = leftEye
                ? {
                    x: ef.lx.update(leftEye.x, geomDt, eyeCutoff, eyeBeta, 1.5),
                    y: ef.ly.update(leftEye.y, geomDt, eyeCutoff, eyeBeta, 1.5),
                    z: ef.lz.update(leftEye.z || 0, geomDt, eyeCutoff, eyeBeta, 1.5),
                  }
                : null;
              const smoothRightEye = rightEye
                ? {
                    x: ef.rx.update(rightEye.x, geomDt, eyeCutoff, eyeBeta, 1.5),
                    y: ef.ry.update(rightEye.y, geomDt, eyeCutoff, eyeBeta, 1.5),
                    z: ef.rz.update(rightEye.z || 0, geomDt, eyeCutoff, eyeBeta, 1.5),
                  }
                : null;

              // Only briefly hold gaze during a genuine deep blink (<= 3 frames); never freeze sustained downward gaze
              const holdForBlink = isDeepBlink && this.blinkHoldFrames <= 3 && this.hasRawSample;
              const projRawDX = holdForBlink ? this.lastRawDX * 0.7 + rawDX * 0.3 : rawDX;
              const projRawDY = holdForBlink ? this.lastRawDY * 0.7 + rawDY * 0.3 : rawDY;
              const proj = this._projectFullReachTarget(smoothOrigin, projRawDX, projRawDY);

              const rawPose = estimateHeadPose(lm);
              const poseCutoff = clampRange(2.8 * (1 - sAmt) + 0.9, 0.8, 3.4);
              const pose = {
                yaw: ef.yaw.update(rawPose.yaw, geomDt, poseCutoff, 0.65, 1.5),
                pitch: ef.pitch.update(rawPose.pitch, geomDt, poseCutoff, 0.65, 1.5),
                roll: ef.roll.update(rawPose.roll, geomDt, poseCutoff, 0.65, 1.5),
              };
              const fix = this._updateFixation(proj.target.x, proj.target.y, isBlink);

              // Velocity-gated zero-GC adaptive smoothing across all 468 3D landmarks (fast lock, zero trailing)
              const lm468 = this.landmarks468Buf;
              const minLmAlpha = clampRange(0.68 - sAmt * 0.34, 0.28, 0.72);
              const wasValid = this.landmarks468Valid;
              for (let i = 0; i < 468; i++) {
                const p = lm[i];
                const o = i * 3;
                const px = p.x;
                const py = p.y;
                const pz = p.z || 0;
                if (!wasValid) {
                  lm468[o] = px;
                  lm468[o + 1] = py;
                  lm468[o + 2] = pz;
                } else {
                  const dx = px - lm468[o];
                  const dy = py - lm468[o + 1];
                  const dz = pz - lm468[o + 2];
                  const dist = Math.hypot(dx, dy, dz);
                  const speedRamp = clampRange((dist - 0.0005) / 0.008, 0, 1);
                  const alpha = minLmAlpha + (0.98 - minLmAlpha) * (speedRamp * speedRamp * (3 - 2 * speedRamp));
                  lm468[o] += dx * alpha;
                  lm468[o + 1] += dy * alpha;
                  lm468[o + 2] += dz * alpha;
                }
              }
              this.landmarks468Valid = true;

              // Derive 2D contours & anchors directly from the smoothed 468 buffer for exact 2D/3D lock
              const subtleLandmarks = SUBTLE_LANDMARK_IDS.map((idx) => ({
                x: lm468[idx * 3],
                y: lm468[idx * 3 + 1],
                z: lm468[idx * 3 + 2],
              }));
              const faceContour = FACE_OVAL_IDS.map((idx) => ({
                x: lm468[idx * 3],
                y: lm468[idx * 3 + 1],
              }));
              const leftEyelid = LEFT_EYE_CONTOUR.map((idx) => ({ x: lm468[idx * 3], y: lm468[idx * 3 + 1] }));
              const rightEyelid = RIGHT_EYE_CONTOUR.map((idx) => ({ x: lm468[idx * 3], y: lm468[idx * 3 + 1] }));

              const detectMs = performance.now() - t0;
              this.lastResult = {
                eye: smoothOrigin,
                leftEye: smoothLeftEye,
                rightEye: smoothRightEye,
                target: proj.target,
                dx: proj.dx,
                dy: proj.dy,
                rawDX,
                rawDY,
                landmarks: subtleLandmarks,
                faceLandmarks468: lm468,
                faceLandmarksCount: 468,
                faceAspect: sourceWidth / Math.max(1, sourceHeight),
                faceContour,
                leftEyelid,
                rightEyelid,
                pose,
                earLeft,
                earRight,
                ear,
                isBlink,
                fixationState: fix.state,
                fixationStability: fix.stability,
                engine: 'mediapipe',
                confidence: isBlink ? 0.6 : 0.95,
                latencyMs: detectMs,
              };
              return this.lastResult;
            }
          }
          this.consecutiveNoFace++;
        } catch (err) {
          this.lastError = `MediaPipe error: ${err?.message || String(err)}`;
          this.consecutiveErrors++;
        }
      }

      // 2. Fallback: lazy CPU readback canvas for zero-reallocation grayscale SAD optical flow
      if (!this.cpuCanvas) {
        const cpu = createAnalysisCanvas(dw, dh, true);
        this.cpuCanvas = cpu.canvas;
        this.cpuCtx = cpu.ctx;
      }
      if (this.cpuCanvas.width !== dw || this.cpuCanvas.height !== dh) {
        this.cpuCanvas.width = dw;
        this.cpuCanvas.height = dh;
        this.grayBuf = new Uint8Array(dw * dh);
      } else if (!this.grayBuf || this.grayBuf.length !== dw * dh) {
        this.grayBuf = new Uint8Array(dw * dh);
      }
      this.cpuCtx.drawImage(sourceEl, 0, 0, dw, dh);
      const data = this.cpuCtx.getImageData(0, 0, dw, dh).data;
      const g = this.grayBuf;
      for (let i = 0, j = 0; i < g.length; i++, j += 4) {
        g[i] = (data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8;
      }

      const ofRes = this.opticalFlow.update(g, dw, dh, seedEye, this.smoothing);
      if (ofRes) {
        this.activeEngine = 'optical-flow';
        const proj = this._projectFullReachTarget(ofRes.origin, ofRes.rawDX, ofRes.rawDY);
        const fix = this._updateFixation(proj.target.x, proj.target.y, false);
        const detectMs = performance.now() - t0;
        const estPose = {
          yaw: clampRange(proj.dx * 36, -45, 45),
          pitch: clampRange(-proj.dy * 26, -35, 35),
          roll: 0,
        };
        this.landmarks468Valid = false;
        this.lastResult = {
          eye: { x: ofRes.origin.x, y: ofRes.origin.y, z: 0 },
          leftEye: null,
          rightEye: null,
          target: proj.target,
          dx: proj.dx,
          dy: proj.dy,
          rawDX: ofRes.rawDX,
          rawDY: ofRes.rawDY,
          landmarks: null,
          faceLandmarks468: null,
          faceLandmarksCount: 0,
          faceAspect: sourceWidth / Math.max(1, sourceHeight),
          faceContour: null,
          leftEyelid: null,
          rightEyelid: null,
          pose: estPose,
          earLeft: 0.3,
          earRight: 0.3,
          ear: 0.3,
          isBlink: false,
          fixationState: fix.state,
          fixationStability: fix.stability,
          engine: 'optical-flow',
          confidence: ofRes.confidence,
          latencyMs: detectMs,
        };
        return this.lastResult;
      }

      return this.lastResult;
    } finally {
      this.lastDetectMs = performance.now() - t0;
      this.isDetecting = false;
    }
  }
}

function computeEAR(lm, ids) {
  if (!lm || ids.length < 6) return 0;
  const p0 = lm[ids[0]];
  const p1 = lm[ids[1]];
  const p2 = lm[ids[2]];
  const p3 = lm[ids[3]];
  const p4 = lm[ids[4]];
  const p5 = lm[ids[5]];
  if (!p0 || !p1 || !p2 || !p3 || !p4 || !p5) return 0;
  const v1 = Math.hypot(p1.x - p5.x, p1.y - p5.y);
  const v2 = Math.hypot(p2.x - p4.x, p2.y - p4.y);
  const h = Math.max(1e-5, Math.hypot(p0.x - p3.x, p0.y - p3.y));
  return clampRange((v1 + v2) / (2 * h), 0, 0.8);
}

function estimateHeadPose(lm) {
  const nose = lm[1];
  const leftCheek = lm[234];
  const rightCheek = lm[454];
  const forehead = lm[10];
  const chin = lm[152];
  const lOuter = lm[LEFT_EYE_OUTER];
  const rOuter = lm[RIGHT_EYE_OUTER];

  if (!nose || !leftCheek || !rightCheek || !forehead || !chin || !lOuter || !rOuter) {
    return { yaw: 0, pitch: 0, roll: 0 };
  }

  const faceMidX = (leftCheek.x + rightCheek.x) * 0.5;
  const faceW = Math.max(1e-4, Math.abs(rightCheek.x - leftCheek.x));
  const yaw = clampRange(((nose.x - faceMidX) / (faceW * 0.5)) * 48, -60, 60);

  const faceMidY = (forehead.y + chin.y) * 0.5;
  const faceH = Math.max(1e-4, Math.abs(chin.y - forehead.y));
  const pitch = clampRange(((faceMidY - nose.y) / (faceH * 0.5)) * 42 + 6, -45, 45);

  const dx = lOuter.x - rOuter.x;
  const dy = lOuter.y - rOuter.y;
  const roll = clampRange((Math.atan2(dy, dx) * 180) / Math.PI, -45, 45);

  return { yaw, pitch, roll };
}

/**
 * Head-roll compensated iris offset anchored to bone-fixed eye corners.
 * Operates in explicit screen/canvas space (Y increases downward):
 *   dx < 0 = left, dx > 0 = right
 *   dy < 0 = up,   dy > 0 = down
 */
export function irisOffset(iris, inner, outer) {
  const leftCorner = inner.x <= outer.x ? inner : outer;
  const rightCorner = inner.x <= outer.x ? outer : inner;

  const midX = (leftCorner.x + rightCorner.x) * 0.5;
  const midY = (leftCorner.y + rightCorner.y) * 0.5;
  const dxC = rightCorner.x - leftCorner.x;
  const dyC = rightCorner.y - leftCorner.y;
  const eyeW = Math.max(1e-4, Math.hypot(dxC, dyC));

  const ux = dxC / eyeW;
  const uy = dyC / eyeW;
  const px = -uy;
  const py = ux;

  const rx = iris.x - midX;
  const ry = iris.y - midY;
  const localX = rx * ux + ry * uy;
  const localY = rx * px + ry * py;

  return {
    dx: localX / eyeW,
    dy: localY / (eyeW * 0.48),
  };
}

function extractPatchInto(out, gray, w, h, cx, cy, r) {
  let idx = 0;
  for (let y = cy - r; y <= cy + r; y++) {
    const sy = Math.min(h - 1, Math.max(0, y));
    const row = sy * w;
    for (let x = cx - r; x <= cx + r; x++) {
      const sx = Math.min(w - 1, Math.max(0, x));
      out[idx++] = gray[row + sx];
    }
  }
}

function blendPatchInto(patch, gray, w, h, cx, cy, r, alpha) {
  const inv = 1 - alpha;
  let idx = 0;
  for (let y = cy - r; y <= cy + r; y++) {
    const sy = Math.min(h - 1, Math.max(0, y));
    const row = sy * w;
    for (let x = cx - r; x <= cx + r; x++) {
      const sx = Math.min(w - 1, Math.max(0, x));
      patch[idx] = patch[idx] * inv + gray[row + sx] * alpha;
      idx++;
    }
  }
}

function computeSAD(gray, w, cx, cy, r, template) {
  let sum = 0;
  let idx = 0;
  for (let y = cy - r; y <= cy + r; y++) {
    const row = y * w;
    for (let x = cx - r; x <= cx + r; x++) {
      sum += Math.abs(gray[row + x] - template[idx++]);
    }
  }
  return sum;
}

function estimatePupilOffset(gray, w, h, cx, cy, rx, ry) {
  let minVal = 255;
  let maxVal = 0;
  const y0 = Math.max(0, cy - ry);
  const y1 = Math.min(h - 1, cy + ry);
  const x0 = Math.max(0, cx - rx);
  const x1 = Math.min(w - 1, cx + rx);

  for (let y = y0; y <= y1; y++) {
    const row = y * w;
    for (let x = x0; x <= x1; x++) {
      const v = gray[row + x];
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
    }
  }

  const contrast = maxVal - minVal;
  if (contrast < 14) return { dx: 0, dy: 0 };

  const threshold = minVal + contrast * 0.42;
  let weightSum = 0;
  let sumX = 0;
  let sumY = 0;

  for (let y = y0; y <= y1; y++) {
    const row = y * w;
    for (let x = x0; x <= x1; x++) {
      const v = gray[row + x];
      if (v <= threshold) {
        const wt = (threshold - v + 1) ** 2;
        weightSum += wt;
        sumX += x * wt;
        sumY += y * wt;
      }
    }
  }

  if (weightSum <= 1e-4) return { dx: 0, dy: 0 };

  const px = sumX / weightSum;
  const py = sumY / weightSum;

  return {
    dx: clampRange(((px - cx) / Math.max(1, rx)) * 0.34, -0.4, 0.4),
    dy: clampRange(((py - cy) / Math.max(1, ry)) * 0.34, -0.4, 0.4),
  };
}

function clamp01(v) {
  return Math.min(0.98, Math.max(0.02, v));
}

function clampRange(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

class ScalarKalman {
  constructor() {
    this.initialized = false;
    this.x = 0;
    this.p = 1;
  }
  reset() {
    this.initialized = false;
    this.x = 0;
    this.p = 1;
  }
  snap(val) {
    this.initialized = true;
    this.x = val;
    this.p = 0.05;
  }
  update(measurement, q = 0.02, r = 0.06) {
    if (!this.initialized) {
      this.initialized = true;
      this.x = measurement;
      this.p = r;
      return this.x;
    }
    const innovation = Math.abs(measurement - this.x);
    const saccadeRatio = Math.min(1, innovation / 0.11);
    const adaptiveQ = q * (1 + 5.0 * saccadeRatio * saccadeRatio);
    this.p += adaptiveQ;
    const k = this.p / (this.p + r);
    this.x += k * (measurement - this.x);
    this.p *= 1 - k;
    return this.x;
  }
}

class OneEuroFilter {
  constructor() {
    this.initialized = false;
    this.xPrev = 0;
    this.dxPrev = 0;
  }
  reset() {
    this.initialized = false;
    this.xPrev = 0;
    this.dxPrev = 0;
  }
  snap(val) {
    this.initialized = true;
    this.xPrev = val;
    this.dxPrev = 0;
  }
  _alpha(cutoff, dt) {
    const tau = 1 / (2 * Math.PI * Math.max(0.01, cutoff));
    return 1 / (1 + tau / Math.max(1e-4, dt));
  }
  update(x, dt, minCutoff = 1.2, beta = 0.4, dCutoff = 1.0) {
    if (!this.initialized) {
      this.initialized = true;
      this.xPrev = x;
      this.dxPrev = 0;
      return x;
    }
    const dx = (x - this.xPrev) / Math.max(1e-4, dt);
    const aD = this._alpha(dCutoff, dt);
    const dxHat = aD * dx + (1 - aD) * this.dxPrev;
    const cutoff = minCutoff + beta * Math.abs(dxHat);
    const a = this._alpha(cutoff, dt);
    const xHat = a * x + (1 - a) * this.xPrev;
    this.xPrev = xHat;
    this.dxPrev = dxHat;
    return xHat;
  }
}
