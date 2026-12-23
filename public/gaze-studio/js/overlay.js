// Canvas 2D tactical forensic dual-eye gaze overlay renderer (v1.2.0).
// Supports independent layer toggles (face contour/mesh, anchor landmarks,
// eyelid/pupil contours, interpupillary axis, gaze vector, reticles, badge),
// per-element custom colors, line thickness, point size, and overlay opacity.

const DEFAULT_ACCENT = '#22d3ee';
const COLOR_TARGET = '#f59e0b';
const COLOR_CORE = '#e6f6fa';

function hexToRgba(hex, alpha) {
  let clean = (hex || DEFAULT_ACCENT).trim().replace('#', '');
  if (clean.length === 3) {
    clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
  }
  if (clean.length !== 6) return `rgba(34, 211, 238, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// Lightweight zero-allocation tactical gaze heatmap accumulator (96x54 grid)
export class GazeHeatmap {
  constructor(gridW = 128, gridH = 72) {
    this.gw = gridW;
    this.gh = gridH;
    this.grid = new Float32Array(gridW * gridH);
    this.maxVal = 0.001;
    this.canvas = document.createElement('canvas');
    this.canvas.width = gridW;
    this.canvas.height = gridH;
    this.ctx = this.canvas.getContext('2d');
    this.imgData = this.ctx.createImageData(gridW, gridH);
    this.dirty = false;
    this.lastAddTs = 0;

    // Precompute 256-entry thermal RGBA LUT (transparent -> cyan -> emerald -> yellow -> amber -> crimson)
    this.lut = new Uint8ClampedArray(256 * 4);
    const stops = [
      [0.0, 0, 0, 0, 0],
      [0.14, 14, 116, 144, 72],
      [0.34, 34, 211, 238, 130],
      [0.54, 16, 185, 129, 170],
      [0.74, 250, 204, 21, 205],
      [0.9, 245, 158, 11, 228],
      [1.0, 239, 68, 68, 245],
    ];
    for (let i = 0; i < 256; i++) {
      const t = i / 255;
      let a = stops[0];
      let b = stops[stops.length - 1];
      for (let s = 0; s < stops.length - 1; s++) {
        if (t >= stops[s][0] && t <= stops[s + 1][0]) {
          a = stops[s];
          b = stops[s + 1];
          break;
        }
      }
      const span = Math.max(1e-5, b[0] - a[0]);
      const u = (t - a[0]) / span;
      const o = i * 4;
      this.lut[o] = Math.round(a[1] + (b[1] - a[1]) * u);
      this.lut[o + 1] = Math.round(a[2] + (b[2] - a[2]) * u);
      this.lut[o + 2] = Math.round(a[3] + (b[3] - a[3]) * u);
      this.lut[o + 3] = Math.round(a[4] + (b[4] - a[4]) * u);
    }
  }

  addSample(nx, ny, weight = 1.0) {
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
    const now = performance.now();
    if (now - this.lastAddTs < 24) return;
    this.lastAddTs = now;

    const cx = nx * (this.gw - 1);
    const cy = ny * (this.gh - 1);
    const radius = 6;
    const sigma2 = 2 * 2.8 * 2.8;
    const x0 = Math.max(0, Math.floor(cx - radius));
    const x1 = Math.min(this.gw - 1, Math.ceil(cx + radius));
    const y0 = Math.max(0, Math.floor(cy - radius));
    const y1 = Math.min(this.gh - 1, Math.ceil(cy + radius));

    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      const row = y * this.gw;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const d2 = dx * dx + dy * dy;
        if (d2 > radius * radius) continue;
        const v = this.grid[row + x] + weight * Math.exp(-d2 / sigma2);
        this.grid[row + x] = v;
        if (v > this.maxVal) this.maxVal = v;
      }
    }
    this.dirty = true;
  }

  clear() {
    this.grid.fill(0);
    this.maxVal = 0.001;
    this.dirty = true;
    this.ctx.clearRect(0, 0, this.gw, this.gh);
  }

  _rebuild() {
    if (!this.dirty) return;
    this.dirty = false;
    const data = this.imgData.data;
    const invMax = 1 / Math.max(0.5, this.maxVal);
    for (let i = 0; i < this.grid.length; i++) {
      const norm = Math.min(1, Math.pow(this.grid[i] * invMax, 0.72));
      const li = Math.round(norm * 255) * 4;
      const o = i * 4;
      data[o] = this.lut[li];
      data[o + 1] = this.lut[li + 1];
      data[o + 2] = this.lut[li + 2];
      data[o + 3] = this.lut[li + 3];
    }
    this.ctx.putImageData(this.imgData, 0, 0);
  }

  draw(ctx, width, height, opacity = 0.58) {
    if (this.maxVal <= 0.01) return;
    this._rebuild();
    ctx.save();
    ctx.globalAlpha = Math.max(0.1, Math.min(0.9, opacity));
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.canvas, 0, 0, width, height);
    ctx.restore();
  }
}

export function drawGazeOverlay(ctx, width, height, state, opts) {
  const {
    eye,
    leftEye,
    rightEye,
    target,
    landmarks,
    faceContour,
    leftEyelid,
    rightEyelid,
    sourceMode,
  } = state;
  const {
    showVector = true,
    showLabel = true,
    showReticles = true,
    showLandmarks = false,
    showFaceMesh = false,
    showEyelids = true,
    showIpAxis = true,
    glow = 0.65,
    reticleScale = 1.0,
    lineThickness = 1.8,
    pointSize = 3.0,
    overlayOpacity = 0.92,
    isBurnIn = false,
    accentHex = DEFAULT_ACCENT,
    colorLeftEye = null,
    colorRightEye = null,
    colorLandmarks = null,
    colorVector = null,
    annotations = null,
    pendingLinePointId = null,
    showHeatmap = false,
    heatmap = null,
    showScanpath = false,
    scanpathTrail = null,
    scanpathFixations = null,
    scanpathMaxAgeMs = 2600,
    showAoi = false,
    aoiZones = null,
    aoiDraft = null,
  } = opts;

  const accent = accentHex || DEFAULT_ACCENT;
  const colL = colorLeftEye || accent;
  const colR = colorRightEye || accent;
  const colLm = colorLandmarks || accent;
  const colVec = colorVector || accent;

  const unit = Math.max(0.65, Math.min(width, height) / 720) * reticleScale;
  const lwScale = Math.max(0.5, Math.min(3.5, (Number(lineThickness) || 1.8) / 1.8));
  const ptR = Math.max(1.0, (Number(pointSize) || 3.0) * 0.5) * unit;
  const alpha = Math.max(0.1, Math.min(1, Number(overlayOpacity) || 0.92));

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Layer: Gaze Heatmap (composited underneath crisp tactical reticles & vectors)
  if (showHeatmap && heatmap) {
    heatmap.draw(ctx, width, height, 0.62);
  }

  // Layer: Area of Interest (AOI) zones & active drag draft
  if (showAoi && ((aoiZones && aoiZones.length > 0) || aoiDraft)) {
    drawAoiLayer(ctx, width, height, aoiZones || [], aoiDraft, unit, lwScale);
  }

  // Layer: Scanpath fading trail & numbered fixation circles
  if (showScanpath && ((scanpathTrail && scanpathTrail.length > 1) || (scanpathFixations && scanpathFixations.length > 0))) {
    drawScanpathLayer(ctx, width, height, scanpathTrail || [], scanpathFixations || [], scanpathMaxAgeMs, unit, lwScale, colVec);
  }

  // Tactical viewport corner brackets
  drawCornerBrackets(ctx, width, height, unit, lwScale, accent);

  // Layer: Face contour / mesh wireframe (smooth closed spline)
  if (showFaceMesh && faceContour && faceContour.length > 2) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    traceSmoothClosedSpline(ctx, faceContour, width, height);
    ctx.strokeStyle = 'rgba(5, 13, 20, 0.42)';
    ctx.lineWidth = Math.max(1.8, 2.3 * unit * lwScale);
    ctx.stroke();
    ctx.strokeStyle = hexToRgba(colLm, 0.62);
    ctx.lineWidth = Math.max(0.95, 1.2 * unit * lwScale);
    ctx.stroke();

    // Subtle facial cross-axes if anchor landmarks exist
    if (landmarks && landmarks.length >= 15) {
      ctx.strokeStyle = hexToRgba(colLm, 0.24);
      ctx.setLineDash([4 * unit, 4 * unit]);
      ctx.beginPath();
      // Forehead (idx 11) -> Chin (idx 12)
      ctx.moveTo(landmarks[11].x * width, landmarks[11].y * height);
      ctx.lineTo(landmarks[12].x * width, landmarks[12].y * height);
      // Left cheek (idx 13) -> Right cheek (idx 14)
      ctx.moveTo(landmarks[13].x * width, landmarks[13].y * height);
      ctx.lineTo(landmarks[14].x * width, landmarks[14].y * height);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Layer: Eyelid & pupil contours
  if (showEyelids) {
    if (leftEyelid && leftEyelid.length > 2) {
      drawContourLoop(ctx, leftEyelid, width, height, colL, 1.2 * unit * lwScale, 0.72);
    }
    if (rightEyelid && rightEyelid.length > 2) {
      drawContourLoop(ctx, rightEyelid, width, height, colR, 1.2 * unit * lwScale, 0.72);
    }
  }

  // Layer: Anchor face landmarks
  if (showLandmarks && landmarks && landmarks.length > 0) {
    ctx.save();
    ctx.fillStyle = hexToRgba(colLm, 0.82);
    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i];
      ctx.beginPath();
      ctx.arc(lm.x * width, lm.y * height, ptR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  const eyePx = eye ? { x: eye.x * width, y: eye.y * height } : null;
  const leftPx = leftEye ? { x: leftEye.x * width, y: leftEye.y * height } : null;
  const rightPx = rightEye ? { x: rightEye.x * width, y: rightEye.y * height } : null;
  const targetPx = target ? { x: target.x * width, y: target.y * height } : null;

  // Layer: Interpupillary axis
  if (showIpAxis && leftPx && rightPx) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(5, 13, 20, 0.5)';
    ctx.lineWidth = Math.max(2.0, 2.4 * unit * lwScale);
    ctx.setLineDash([4.5 * unit, 3.2 * unit]);
    ctx.beginPath();
    ctx.moveTo(leftPx.x, leftPx.y);
    ctx.lineTo(rightPx.x, rightPx.y);
    ctx.stroke();

    const grad = ctx.createLinearGradient(leftPx.x, leftPx.y, rightPx.x, rightPx.y);
    grad.addColorStop(0, hexToRgba(colL, 0.85));
    grad.addColorStop(1, hexToRgba(colR, 0.85));
    ctx.strokeStyle = grad;
    ctx.lineWidth = Math.max(1.05, 1.3 * unit * lwScale);
    ctx.stroke();
    ctx.restore();
  }

  // Dual-eye corner box reticles
  if (showReticles && leftPx && rightPx) {
    drawSubtleEyeReticle(ctx, leftPx.x, leftPx.y, unit, lwScale, colL);
    drawSubtleEyeReticle(ctx, rightPx.x, rightPx.y, unit, lwScale, colR);
  }

  // Full-reach sharp gaze vector line (origin -> target)
  if (showVector && eyePx && targetPx) {
    const dx = targetPx.x - eyePx.x;
    const dy = targetPx.y - eyePx.y;
    const dist = Math.hypot(dx, dy);

    if (dist > 1.5) {
      const angle = Math.atan2(dy, dx);
      const startGap = (leftPx && rightPx ? 4 : 10) * unit;
      const endGap = 2 * unit;
      const sx = eyePx.x + Math.cos(angle) * Math.min(startGap, dist * 0.12);
      const sy = eyePx.y + Math.sin(angle) * Math.min(startGap, dist * 0.12);
      const ex = targetPx.x - Math.cos(angle) * Math.min(endGap, dist * 0.12);
      const ey = targetPx.y - Math.sin(angle) * Math.min(endGap, dist * 0.12);

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Crisp dark contrast halo so thin vector stays sharp over bright highlights
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.strokeStyle = 'rgba(5, 13, 20, 0.56)';
      ctx.lineWidth = Math.max(2.4, 3.6 * unit * lwScale);
      ctx.stroke();

      const grad = ctx.createLinearGradient(sx, sy, ex, ey);
      grad.addColorStop(0, hexToRgba(colVec, 0.98));
      grad.addColorStop(0.58, 'rgba(230, 246, 250, 0.94)');
      grad.addColorStop(1, 'rgba(245, 158, 11, 0.98)');

      // Fast outer glow stroke (avoids slow CPU shadowBlur)
      if (glow > 0) {
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.strokeStyle = hexToRgba(colVec, Math.min(0.32, 0.28 * glow));
        ctx.lineWidth = Math.max(4.5, (5.5 + 4.0 * glow) * unit * lwScale);
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.strokeStyle = grad;
      ctx.lineWidth = Math.max(1.15, 2.05 * unit * lwScale);
      ctx.stroke();

      // Directional tactical chevron at 58% along vector
      const mx = sx + (ex - sx) * 0.58;
      const my = sy + (ey - sy) * 0.58;
      const chevSize = 6.5 * unit;
      ctx.beginPath();
      ctx.moveTo(mx - Math.cos(angle - 0.52) * chevSize, my - Math.sin(angle - 0.52) * chevSize);
      ctx.lineTo(mx + Math.cos(angle) * (chevSize * 0.58), my + Math.sin(angle) * (chevSize * 0.58));
      ctx.lineTo(mx - Math.cos(angle + 0.52) * chevSize, my - Math.sin(angle + 0.52) * chevSize);
      ctx.strokeStyle = 'rgba(5, 13, 20, 0.65)';
      ctx.lineWidth = Math.max(2.2, 2.9 * unit * lwScale);
      ctx.stroke();
      ctx.strokeStyle = COLOR_CORE;
      ctx.lineWidth = Math.max(1.05, 1.6 * unit * lwScale);
      ctx.stroke();
      ctx.restore();

      if (showLabel) {
        const deg = ((angle * 180) / Math.PI).toFixed(1);
        const pct = ((dist / Math.hypot(width, height)) * 100).toFixed(1);
        const label = `${deg}°  |  ${Math.round(dist)}px  (${pct}%)`;
        drawLabelTag(ctx, mx, my - 19 * unit, label, unit, width, height, colVec);
      }
    }
  }

  // Primary gaze origin reticle
  if (showReticles && eyePx) {
    if (leftPx && rightPx) {
      drawMidpointOrigin(ctx, eyePx.x, eyePx.y, unit, lwScale, glow, colVec);
    } else {
      drawEyeReticle(ctx, eyePx.x, eyePx.y, unit, lwScale, glow, colL);
    }
  }

  // Target reticle
  if (showReticles && targetPx) {
    drawTargetReticle(ctx, targetPx.x, targetPx.y, unit, lwScale, glow);
  }

  // Custom user face annotation points & connecting lines
  if (annotations && annotations.visible !== false) {
    drawFaceAnnotations(ctx, width, height, annotations, pendingLinePointId, unit, lwScale, ptR);
  }

  // Burn-in disclaimer watermark when exporting/recording video
  if (isBurnIn) {
    ctx.save();
    ctx.globalAlpha = 1;
    const fontSize = Math.max(10, Math.round(10.5 * unit));
    ctx.font = `600 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
    const modeTag = sourceMode === 'auto' ? 'AUTO' : sourceMode === 'keyframes' ? 'KEYFRAMES' : 'MANUAL';
    const tag = `SIMULATED / HEURISTIC · ${modeTag}`;
    const padX = 8 * unit;
    const padY = 4.5 * unit;
    const tw = ctx.measureText(tag).width;
    const bx = 14 * unit;
    const by = height - fontSize - padY * 2 - 14 * unit;
    ctx.fillStyle = 'rgba(5, 13, 20, 0.82)';
    ctx.fillRect(bx, by, tw + padX * 2, fontSize + padY * 2);
    ctx.strokeStyle = hexToRgba(accent, 0.45);
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, tw + padX * 2, fontSize + padY * 2);
    ctx.fillStyle = COLOR_CORE;
    ctx.textBaseline = 'middle';
    ctx.fillText(tag, bx + padX, by + (fontSize + padY * 2) / 2 + 0.5);
    ctx.restore();
  }

  ctx.restore();
}

function traceSmoothClosedSpline(ctx, pts, w, h) {
  const n = pts.length;
  if (n < 3) return;
  const startMx = ((pts[n - 1].x + pts[0].x) * 0.5) * w;
  const startMy = ((pts[n - 1].y + pts[0].y) * 0.5) * h;
  ctx.beginPath();
  ctx.moveTo(startMx, startMy);
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const next = pts[(i + 1) % n];
    const cx = p.x * w;
    const cy = p.y * h;
    const mx = ((p.x + next.x) * 0.5) * w;
    const my = ((p.y + next.y) * 0.5) * h;
    ctx.quadraticCurveTo(cx, cy, mx, my);
  }
  ctx.closePath();
}

function drawContourLoop(ctx, pts, w, h, color, lineWidth, alpha) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  traceSmoothClosedSpline(ctx, pts, w, h);
  ctx.strokeStyle = 'rgba(5, 13, 20, 0.48)';
  ctx.lineWidth = Math.max(1.8, lineWidth * 1.9);
  ctx.stroke();
  ctx.strokeStyle = hexToRgba(color, alpha);
  ctx.lineWidth = Math.max(0.85, lineWidth);
  ctx.stroke();
  ctx.restore();
}

function drawCornerBrackets(ctx, w, h, unit, lwScale, accent) {
  const inset = 10 * unit;
  const len = Math.min(26 * unit, Math.min(w, h) * 0.08);
  ctx.save();
  ctx.strokeStyle = hexToRgba(accent, 0.48);
  ctx.lineWidth = Math.max(1.2, 1.4 * unit * lwScale);
  ctx.beginPath();
  ctx.moveTo(inset, inset + len); ctx.lineTo(inset, inset); ctx.lineTo(inset + len, inset);
  ctx.moveTo(w - inset - len, inset); ctx.lineTo(w - inset, inset); ctx.lineTo(w - inset, inset + len);
  ctx.moveTo(inset, h - inset - len); ctx.lineTo(inset, h - inset); ctx.lineTo(inset + len, h - inset);
  ctx.moveTo(w - inset - len, h - inset); ctx.lineTo(w - inset, h - inset); ctx.lineTo(w - inset, h - inset - len);
  ctx.stroke();
  ctx.restore();
}

function drawSubtleEyeReticle(ctx, x, y, unit, lwScale, color) {
  const r = 13 * unit;
  const b = 5 * unit;
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = 'rgba(5, 13, 20, 0.72)';
  ctx.lineWidth = Math.max(1.6, 2.4 * unit * lwScale);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = hexToRgba(color, 0.92);
  ctx.lineWidth = Math.max(1.0, 1.3 * unit * lwScale);
  ctx.beginPath();
  ctx.moveTo(-r, -r + b); ctx.lineTo(-r, -r); ctx.lineTo(-r + b, -r);
  ctx.moveTo(r - b, -r); ctx.lineTo(r, -r); ctx.lineTo(r, -r + b);
  ctx.moveTo(-r, r - b); ctx.lineTo(-r, r); ctx.lineTo(-r + b, r);
  ctx.moveTo(r - b, r); ctx.lineTo(r, r); ctx.lineTo(r, r - b);
  ctx.stroke();

  ctx.fillStyle = COLOR_CORE;
  ctx.fillRect(-1.6 * unit, -1.6 * unit, 3.2 * unit, 3.2 * unit);
  ctx.restore();
}

function drawMidpointOrigin(ctx, x, y, unit, lwScale, glow, accent) {
  const s = 6.5 * unit;
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(0, -s);
  ctx.lineTo(s, 0);
  ctx.lineTo(0, s);
  ctx.lineTo(-s, 0);
  ctx.closePath();
  if (glow > 0) {
    ctx.strokeStyle = hexToRgba(accent, Math.min(0.32, 0.28 * glow));
    ctx.lineWidth = Math.max(3.5, (4.0 + 3.0 * glow) * unit * lwScale);
    ctx.stroke();
  }
  ctx.fillStyle = accent;
  ctx.strokeStyle = COLOR_CORE;
  ctx.lineWidth = Math.max(1.0, 1.3 * unit * lwScale);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawEyeReticle(ctx, x, y, unit, lwScale, glow, accent) {
  const outerR = 23 * unit;
  const innerR = 11 * unit;
  const gap = 6 * unit;
  const tick = 8 * unit;

  ctx.save();
  ctx.translate(x, y);

  ctx.strokeStyle = 'rgba(5, 13, 20, 0.72)';
  ctx.lineWidth = Math.max(2.0, 3.2 * unit * lwScale);
  ctx.beginPath();
  ctx.arc(0, 0, outerR, 0, Math.PI * 2);
  ctx.stroke();

  if (glow > 0) {
    ctx.strokeStyle = hexToRgba(accent, Math.min(0.3, 0.26 * glow));
    ctx.lineWidth = Math.max(4.0, (4.5 + 3.5 * glow) * unit * lwScale);
    for (let i = 0; i < 4; i++) {
      const start = i * (Math.PI / 2) + 0.28;
      const end = (i + 1) * (Math.PI / 2) - 0.28;
      ctx.beginPath();
      ctx.arc(0, 0, outerR, start, end);
      ctx.stroke();
    }
  }

  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(1.1, 1.7 * unit * lwScale);
  for (let i = 0; i < 4; i++) {
    const start = i * (Math.PI / 2) + 0.28;
    const end = (i + 1) * (Math.PI / 2) - 0.28;
    ctx.beginPath();
    ctx.arc(0, 0, outerR, start, end);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(230, 246, 250, 0.65)';
  ctx.lineWidth = Math.max(0.9, 1.0 * unit * lwScale);
  ctx.beginPath();
  ctx.arc(0, 0, innerR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = COLOR_CORE;
  ctx.lineWidth = Math.max(1.0, 1.4 * unit * lwScale);
  ctx.beginPath();
  ctx.moveTo(0, -(outerR + tick)); ctx.lineTo(0, -gap);
  ctx.moveTo(0, gap); ctx.lineTo(0, outerR + tick);
  ctx.moveTo(-(outerR + tick), 0); ctx.lineTo(-gap, 0);
  ctx.moveTo(gap, 0); ctx.lineTo(outerR + tick, 0);
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(0, 0, 2.2 * unit, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawTargetReticle(ctx, x, y, unit, lwScale, glow) {
  const r = 14 * unit;
  const arm = 7 * unit;

  ctx.save();
  ctx.translate(x, y);

  ctx.strokeStyle = 'rgba(5, 13, 20, 0.72)';
  ctx.lineWidth = Math.max(2.0, 3.0 * unit * lwScale);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  if (glow > 0) {
    ctx.strokeStyle = hexToRgba(COLOR_TARGET, Math.min(0.3, 0.26 * glow));
    ctx.lineWidth = Math.max(4.0, (4.5 + 3.2 * glow) * unit * lwScale);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.strokeStyle = COLOR_TARGET;
  ctx.lineWidth = Math.max(1.1, 1.6 * unit * lwScale);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = COLOR_CORE;
  ctx.lineWidth = Math.max(1.0, 1.3 * unit * lwScale);
  for (let i = 0; i < 4; i++) {
    const a = i * (Math.PI / 2) + Math.PI / 4;
    const c = Math.cos(a);
    const s = Math.sin(a);
    ctx.beginPath();
    ctx.moveTo(c * (r - 3 * unit), s * (r - 3 * unit));
    ctx.lineTo(c * (r + arm), s * (r + arm));
    ctx.stroke();
  }

  ctx.fillStyle = COLOR_TARGET;
  ctx.fillRect(-2.2 * unit, -2.2 * unit, 4.4 * unit, 4.4 * unit);

  ctx.restore();
}

function drawLabelTag(ctx, cx, cy, text, unit, canvasWidth, canvasHeight, accent) {
  ctx.save();
  const fontSize = Math.max(10, Math.round(11 * unit));
  ctx.font = `600 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
  const metrics = ctx.measureText(text);
  const padX = 8 * unit;
  const padY = 4.5 * unit;
  const w = metrics.width + padX * 2;
  const h = fontSize + padY * 2;

  const x = Math.min(Math.max(8, cx - w / 2), Math.max(8, canvasWidth - w - 8));
  const y = Math.min(Math.max(8, cy - h / 2), Math.max(8, canvasHeight - h - 8));

  ctx.fillStyle = 'rgba(5, 13, 20, 0.86)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = hexToRgba(accent, 0.55);
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);

  ctx.fillStyle = COLOR_CORE;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + padX, y + h / 2 + 0.5);
  ctx.restore();
}

function drawFaceAnnotations(ctx, w, h, annotations, pendingId, unit, lwScale, ptR) {
  const points = annotations?.points || [];
  const lines = annotations?.lines || [];
  if (points.length === 0 && lines.length === 0) return;

  const ptMap = new Map();
  for (const pt of points) {
    ptMap.set(pt.id, {
      x: pt.x * w,
      y: pt.y * h,
      label: pt.label || `P${pt.id}`,
      anchored: Number.isInteger(pt.anchorIdx) && pt.anchorIdx >= 0,
      has3d: Number.isFinite(pt.x3) && Number.isFinite(pt.y3) && Number.isFinite(pt.z3),
      x3: pt.x3,
      y3: pt.y3,
      z3: pt.z3,
      cmScale: pt.cmScale || 0,
    });
  }

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Connecting measurement lines
  const fontSize = Math.max(9.5, Math.round(9.5 * unit));
  ctx.font = `600 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.textBaseline = 'middle';

  for (const ln of lines) {
    const a = ptMap.get(ln.a);
    const b = ptMap.get(ln.b);
    if (!a || !b) continue;

    ctx.strokeStyle = 'rgba(5, 13, 20, 0.72)';
    ctx.lineWidth = Math.max(2.4, 3.0 * unit * lwScale);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();

    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = Math.max(1.3, 1.7 * unit * lwScale);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();

    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    if (dist > 28 * unit) {
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      let tag;
      if (Number.isFinite(ln.dist3dCm) && Number.isFinite(ln.angle3dDeg)) {
        tag = `${ln.dist3dCm.toFixed(1)}cm · 3D ${ln.angle3dDeg.toFixed(0)}°`;
      } else if (a.has3d && b.has3d) {
        const dx3 = b.x3 - a.x3;
        const dy3 = b.y3 - a.y3;
        const dz3 = b.z3 - a.z3;
        const d3 = Math.hypot(dx3, dy3, dz3);
        const horiz = Math.max(1e-5, Math.hypot(dx3, dz3));
        const elev = (Math.atan2(dy3, horiz) * 180) / Math.PI;
        const cm = (a.cmScale || b.cmScale || 9.8) * d3;
        tag = `${cm.toFixed(1)}cm · ${elev.toFixed(0)}°`;
      } else {
        const deg = ((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI).toFixed(0);
        tag = `${Math.round(dist)}px · ${deg}°`;
      }
      const tw = ctx.measureText(tag).width;
      const padX = 4 * unit;
      const boxH = fontSize + 4 * unit;
      ctx.fillStyle = 'rgba(5, 13, 20, 0.88)';
      ctx.fillRect(mx - tw / 2 - padX, my - boxH / 2, tw + padX * 2, boxH);
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.65)';
      ctx.lineWidth = 1;
      ctx.strokeRect(mx - tw / 2 - padX, my - boxH / 2, tw + padX * 2, boxH);
      ctx.fillStyle = '#fef08a';
      ctx.fillText(tag, mx - tw / 2, my + 0.5);
    }
  }

  // Custom marker points
  const r = Math.max(4.0, ptR * 1.9);
  for (const pt of points) {
    const p = ptMap.get(pt.id);
    if (!p) continue;
    const isPending = pendingId !== null && pt.id === pendingId;

    if (isPending) {
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
      ctx.lineWidth = Math.max(1.2, 1.5 * unit);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 5 * unit, 0, Math.PI * 2);
      ctx.stroke();
    } else if (p.anchored) {
      // Subtle cyan lock ring indicates point is anchored to a 468-landmark vertex
      ctx.strokeStyle = hexToRgba(DEFAULT_ACCENT, 0.78);
      ctx.lineWidth = Math.max(1.0, 1.2 * unit);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 2.8 * unit, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = isPending ? '#ffffff' : '#facc15';
    ctx.strokeStyle = '#050d14';
    ctx.lineWidth = Math.max(1.4, 1.8 * unit);
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Small crisp label badge
    const lbl = p.label;
    ctx.fillStyle = 'rgba(5, 13, 20, 0.84)';
    const ltw = ctx.measureText(lbl).width;
    const lx = p.x + r + 4 * unit;
    const ly = p.y - fontSize * 0.55;
    ctx.fillRect(lx - 2 * unit, ly - 1 * unit, ltw + 4 * unit, fontSize + 2 * unit);
    ctx.fillStyle = '#fef08a';
    ctx.fillText(lbl, lx, ly + fontSize * 0.5);
  }
  ctx.restore();
}

function drawAoiLayer(ctx, w, h, zones, draft, unit, lwScale) {
  ctx.save();
  const fontSize = Math.max(10, Math.round(10.5 * unit));
  ctx.font = `700 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.textBaseline = 'middle';

  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    const rx = z.x * w;
    const ry = z.y * h;
    const rw = z.w * w;
    const rh = z.h * h;
    const col = z.color || DEFAULT_ACCENT;
    const active = Boolean(z.active);

    ctx.fillStyle = hexToRgba(col, active ? 0.18 : 0.08);
    ctx.fillRect(rx, ry, rw, rh);

    ctx.strokeStyle = 'rgba(5, 13, 20, 0.65)';
    ctx.lineWidth = Math.max(2.0, (active ? 3.2 : 2.2) * unit * lwScale);
    ctx.strokeRect(rx, ry, rw, rh);

    ctx.strokeStyle = hexToRgba(col, active ? 0.98 : 0.72);
    ctx.lineWidth = Math.max(1.1, (active ? 2.0 : 1.3) * unit * lwScale);
    ctx.strokeRect(rx, ry, rw, rh);

    // Corner ticks
    const tick = Math.min(10 * unit, Math.min(rw, rh) * 0.25);
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(1.5, 2.0 * unit);
    ctx.beginPath();
    ctx.moveTo(rx, ry + tick); ctx.lineTo(rx, ry); ctx.lineTo(rx + tick, ry);
    ctx.moveTo(rx + rw - tick, ry); ctx.lineTo(rx + rw, ry); ctx.lineTo(rx + rw, ry + tick);
    ctx.moveTo(rx, ry + rh - tick); ctx.lineTo(rx, ry + rh); ctx.lineTo(rx + tick, ry + rh);
    ctx.moveTo(rx + rw - tick, ry + rh); ctx.lineTo(rx + rw, ry + rh); ctx.lineTo(rx + rw, ry + rh - tick);
    ctx.stroke();

    const pct = Number.isFinite(z.pct) ? Math.round(z.pct) : 0;
    const hits = Number.isFinite(z.hits) ? z.hits : 0;
    const tag = `${z.label} · ${pct}% · ${hits}×`;
    const padX = 5 * unit;
    const boxH = fontSize + 5 * unit;
    const tw = ctx.measureText(tag).width + padX * 2;
    const bx = Math.min(Math.max(4, rx), Math.max(4, w - tw - 4));
    const by = ry - boxH - 2 >= 4 ? ry - boxH - 2 : ry + 2;

    ctx.fillStyle = active ? hexToRgba(col, 0.92) : 'rgba(5, 13, 20, 0.88)';
    ctx.fillRect(bx, by, tw, boxH);
    ctx.strokeStyle = hexToRgba(col, 0.8);
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, tw, boxH);
    ctx.fillStyle = active ? '#050d14' : COLOR_CORE;
    ctx.fillText(tag, bx + padX, by + boxH * 0.5 + 0.5);
  }

  if (draft && draft.w > 0.005 && draft.h > 0.005) {
    const rx = draft.x * w;
    const ry = draft.y * h;
    const rw = draft.w * w;
    const rh = draft.h * h;
    ctx.save();
    ctx.setLineDash([5 * unit, 4 * unit]);
    ctx.fillStyle = 'rgba(34, 211, 238, 0.14)';
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeStyle = DEFAULT_ACCENT;
    ctx.lineWidth = Math.max(1.4, 1.8 * unit);
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.restore();
  }

  ctx.restore();
}

function drawScanpathLayer(ctx, w, h, trail, fixations, maxAgeMs, unit, lwScale, accent) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const nowMs = trail.length > 0 ? trail[trail.length - 1].t : performance.now();
  const ageSpan = Math.max(400, maxAgeMs || 2600);

  // Smooth fading trail segments
  if (trail.length > 1) {
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1];
      const b = trail[i];
      if (a.isBlink && b.isBlink) continue;
      const age = Math.max(0, nowMs - b.t);
      const life = Math.max(0, 1 - age / ageSpan);
      if (life <= 0.03) continue;

      ctx.strokeStyle = `rgba(5, 13, 20, ${(0.45 * life).toFixed(3)})`;
      ctx.lineWidth = Math.max(2.0, (2.2 + 2.4 * life) * unit * lwScale);
      ctx.beginPath();
      ctx.moveTo(a.x * w, a.y * h);
      ctx.lineTo(b.x * w, b.y * h);
      ctx.stroke();

      ctx.strokeStyle = hexToRgba(accent, Math.min(0.92, 0.18 + life * 0.74));
      ctx.lineWidth = Math.max(1.0, (1.1 + 1.5 * life) * unit * lwScale);
      ctx.beginPath();
      ctx.moveTo(a.x * w, a.y * h);
      ctx.lineTo(b.x * w, b.y * h);
      ctx.stroke();
    }
  }

  // Numbered fixation circles (1 -> 2 -> 3) connected by thin dashed scanpath links
  if (fixations.length > 1) {
    ctx.save();
    ctx.setLineDash([3.5 * unit, 3.5 * unit]);
    ctx.strokeStyle = hexToRgba('#f59e0b', 0.52);
    ctx.lineWidth = Math.max(1.0, 1.2 * unit);
    ctx.beginPath();
    ctx.moveTo(fixations[0].x * w, fixations[0].y * h);
    for (let i = 1; i < fixations.length; i++) {
      ctx.lineTo(fixations[i].x * w, fixations[i].y * h);
    }
    ctx.stroke();
    ctx.restore();
  }

  const numFont = Math.max(9, Math.round(9.5 * unit));
  ctx.font = `700 ${numFont}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < fixations.length; i++) {
    const f = fixations[i];
    const fx = f.x * w;
    const fy = f.y * h;
    const r = Math.min(20 * unit, (8 + Math.min(1.5, f.durMs / 700) * 6) * unit);
    const isLatest = i === fixations.length - 1;

    ctx.fillStyle = isLatest ? hexToRgba('#f59e0b', 0.30) : hexToRgba(accent, 0.20);
    ctx.strokeStyle = isLatest ? '#f59e0b' : hexToRgba(accent, 0.85);
    ctx.lineWidth = Math.max(1.2, 1.5 * unit);
    ctx.beginPath();
    ctx.arc(fx, fy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = COLOR_CORE;
    ctx.fillText(String(f.num), fx, fy + 0.5);
  }

  ctx.restore();
}


