// Bottom Telemetry Dock widgets:
// 1. EyeDetailRenderer — frames Both / Left / Right eyes smoothly (2x–4x zoom) with DPR-scaled crosshairs
// 2. MovementChartRenderer — real-time auto-scaled dual-series chart (H blue, V orange)
//    with O(log n) ordered insertion, full-clip decimation (never drops t=0),
//    and dirty-flag redraw skipping when video is paused.

const COLOR_V = '#ff9447';

export class EyeDetailRenderer {
  constructor(canvas, coordEl, engineTagEl = null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.coordEl = coordEl;
    this.engineTagEl = engineTagEl;
    this.smoothX = 0.5;
    this.smoothY = 0.45;
    this.initialized = false;
    this.zoom = 3.0;
    this.eyeView = 'both'; // 'both' | 'left' | 'right'
    this.noLockText = 'No eye lock';
    this.accentColor = '#22d3ee';
  }

  setAccentColor(hex) {
    this.accentColor = hex || '#22d3ee';
  }

  setNoLockText(text) {
    this.noLockText = text || 'No eye lock';
  }

  setZoom(z) {
    this.zoom = Math.min(4, Math.max(2, Number(z) || 3));
  }

  setEyeView(mode) {
    this.eyeView = mode === 'left' || mode === 'right' ? mode : 'both';
  }

  reset() {
    this.initialized = false;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(rect.width * dpr);
    const h = Math.round(rect.height * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  render(sourceEl, sourceWidth, sourceHeight, tracking, engineLabel = '—') {
    this.resize();
    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = '#07090d';
    ctx.fillRect(0, 0, cw, ch);

    if (this.engineTagEl) {
      this.engineTagEl.textContent = engineLabel || '—';
    }

    const origin = tracking?.eye || null;
    const leftEye = tracking?.leftEye || null;
    const rightEye = tracking?.rightEye || null;

    if (!sourceEl || !sourceWidth || !sourceHeight || !origin) {
      ctx.fillStyle = 'rgba(154, 167, 184, 0.5)';
      ctx.font = `500 ${Math.max(11, Math.round(ch * 0.1))}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.noLockText, cw / 2, ch / 2);
      if (this.coordEl) this.coordEl.textContent = 'X — · Y —';
      return;
    }

    // Choose focus point based on Both / Left / Right toggle
    let focus = origin;
    if (this.eyeView === 'left' && leftEye) focus = leftEye;
    else if (this.eyeView === 'right' && rightEye) focus = rightEye;

    if (!this.initialized) {
      this.smoothX = focus.x;
      this.smoothY = focus.y;
      this.initialized = true;
    } else {
      const alpha = 0.28;
      this.smoothX += (focus.x - this.smoothX) * alpha;
      this.smoothY += (focus.y - this.smoothY) * alpha;
    }

    const aspect = cw / Math.max(1, ch);
    let cropW;
    let cropH;

    // Frame BOTH eyes comfortably when both are visible in 'both' mode
    if (this.eyeView === 'both' && leftEye && rightEye) {
      const spanX = Math.abs(leftEye.x - rightEye.x) * sourceWidth;
      const desiredW = Math.max(spanX * 2.15, (Math.min(sourceWidth, sourceHeight) * 0.6) / this.zoom);
      cropW = Math.min(sourceWidth, Math.max(48, desiredW));
      cropH = Math.min(sourceHeight, Math.max(28, cropW / aspect));
      if (cropH * aspect > cropW) cropW = Math.min(sourceWidth, cropH * aspect);
    } else {
      const baseSize = Math.min(sourceWidth, sourceHeight) * 0.42;
      cropH = Math.max(24, baseSize / this.zoom);
      cropW = Math.max(24, cropH * aspect);
    }

    const cx = this.smoothX * sourceWidth;
    const cy = this.smoothY * sourceHeight;
    let sx = cx - cropW * 0.5;
    let sy = cy - cropH * 0.5;

    if (sx < 0) sx = 0;
    if (sy < 0) sy = 0;
    if (sx + cropW > sourceWidth) sx = Math.max(0, sourceWidth - cropW);
    if (sy + cropH > sourceHeight) sy = Math.max(0, sourceHeight - cropH);

    const actualW = Math.min(cropW, sourceWidth);
    const actualH = Math.min(cropH, sourceHeight);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sourceEl, sx, sy, actualW, actualH, 0, 0, cw, ch);

    // Subtle vignette
    const vig = ctx.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.28, cw / 2, ch / 2, Math.max(cw, ch) * 0.68);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(7,9,13,0.42)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, cw, ch);

    // Draw DPR-scaled crisp reticle(s) for visible eye(s)
    const tickOuter = Math.max(10, 12 * dpr);
    const tickInner = Math.max(3.5, 4 * dpr);
    const ringR = Math.max(6 * dpr, ch * 0.11);
    const dotR = Math.max(2 * dpr, cw / 140);

    const drawCross = (pt) => {
      const rx = ((pt.x * sourceWidth - sx) / actualW) * cw;
      const ry = ((pt.y * sourceHeight - sy) / actualH) * ch;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(5, 13, 20, 0.65)';
      ctx.lineWidth = Math.max(2.2, 2.5 * dpr);
      ctx.beginPath();
      ctx.moveTo(rx - tickOuter, ry); ctx.lineTo(rx - tickInner, ry);
      ctx.moveTo(rx + tickInner, ry); ctx.lineTo(rx + tickOuter, ry);
      ctx.moveTo(rx, ry - tickOuter); ctx.lineTo(rx, ry - tickInner);
      ctx.moveTo(rx, ry + tickInner); ctx.lineTo(rx, ry + tickOuter);
      ctx.stroke();

      ctx.strokeStyle = this.accentColor;
      ctx.globalAlpha = 0.92;
      ctx.lineWidth = Math.max(1.2, 1.35 * dpr);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(rx, ry, ringR, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(230, 246, 250, 0.55)';
      ctx.lineWidth = Math.max(1, dpr);
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.fillStyle = this.accentColor;
      ctx.beginPath();
      ctx.arc(rx, ry, dotR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    if (this.eyeView === 'both' && leftEye && rightEye) {
      drawCross(leftEye);
      drawCross(rightEye);
    } else {
      drawCross(focus);
    }

    if (this.coordEl) {
      this.coordEl.textContent = `X ${(focus.x * 100).toFixed(1)}% · Y ${(focus.y * 100).toFixed(1)}%`;
    }
  }
}

export class MovementChartRenderer {
  constructor(canvas, valHEl, valVEl, scaleTagEl, onScrub) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.valHEl = valHEl;
    this.valVEl = valVEl;
    this.scaleTagEl = scaleTagEl;
    this.onScrub = onScrub;

    this.samples = [];
    this.maxSamples = 720;
    this.isScrubbing = false;
    this.halfSpan = 0.25;
    this.dirty = true;
    this.lastW = 0;
    this.lastH = 0;
    this.lastTime = -1;
    this.placeholderText = 'Play or scrub video to populate live gaze telemetry';
    this.accentColor = '#22d3ee';

    this._bindPointer();
  }

  setAccentColor(hex) {
    this.accentColor = hex || '#22d3ee';
    this.dirty = true;
  }

  setPlaceholderText(text) {
    this.placeholderText = text || 'Play or scrub video to populate live gaze telemetry';
    this.dirty = true;
  }

  _bindPointer() {
    const scrubFromEvent = (e) => {
      if (!this.onScrub) return;
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width <= 0) return;
      const padL = 34;
      const padR = 12;
      const u = Math.min(1, Math.max(0, (e.clientX - rect.left - padL) / Math.max(1, rect.width - padL - padR)));
      this.onScrub(u);
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      this.isScrubbing = true;
      try { this.canvas.setPointerCapture(e.pointerId); } catch {}
      scrubFromEvent(e);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.isScrubbing) return;
      scrubFromEvent(e);
    });

    const endScrub = (e) => {
      if (!this.isScrubbing) return;
      this.isScrubbing = false;
      try { this.canvas.releasePointerCapture(e.pointerId); } catch {}
    };
    this.canvas.addEventListener('pointerup', endScrub);
    this.canvas.addEventListener('pointercancel', endScrub);
  }

  markDirty() {
    this.dirty = true;
  }

  clear() {
    this.samples = [];
    this.halfSpan = 0.25;
    this.dirty = true;
    if (this.valHEl) this.valHEl.textContent = '—';
    if (this.valVEl) this.valVEl.textContent = '—';
    if (this.scaleTagEl) this.scaleTagEl.textContent = '±25%';
  }

  rebuildFromKeyframes(keyframeStore, duration) {
    this.samples = [];
    this.dirty = true;
    if (!duration || duration <= 0) return;
    if (keyframeStore.eye.length === 0 && keyframeStore.target.length === 0) return;

    const steps = 160;
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * duration;
      const eye = keyframeStore.sample('eye', t);
      const target = keyframeStore.sample('target', t);
      if (eye && target) {
        this.samples.push({
          t,
          h: clampRange(target.x - eye.x, -0.5, 0.5),
          v: clampRange(target.y - eye.y, -0.5, 0.5),
        });
      } else if (eye || target) {
        const pt = target || eye;
        this.samples.push({
          t,
          h: clampRange(pt.x - 0.5, -0.5, 0.5),
          v: clampRange(pt.y - 0.5, -0.5, 0.5),
        });
      }
    }
    this._updateScale();
  }

  /**
   * Ordered O(log n) insertion with overwrite tolerance.
   * When maxSamples is exceeded, decimates evenly across the full clip
   * so t = 0 is never silently dropped on longer videos.
   */
  recordSample(t, h, v, tolerance = 0.025) {
    const ch = clampRange(h, -0.5, 0.5);
    const cv = clampRange(v, -0.5, 0.5);
    const arr = this.samples;

    // Fast path for monotonic append
    if (arr.length === 0) {
      arr.push({ t, h: ch, v: cv });
    } else {
      const last = arr[arr.length - 1];
      if (Math.abs(last.t - t) < tolerance) {
        last.t = t;
        last.h = ch;
        last.v = cv;
      } else if (t > last.t) {
        arr.push({ t, h: ch, v: cv });
      } else {
        // Binary search for insertion position
        let lo = 0;
        let hi = arr.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (arr[mid].t < t) lo = mid + 1;
          else hi = mid;
        }
        if (lo > 0 && Math.abs(arr[lo - 1].t - t) < tolerance) {
          arr[lo - 1] = { t, h: ch, v: cv };
        } else if (lo < arr.length && Math.abs(arr[lo].t - t) < tolerance) {
          arr[lo] = { t, h: ch, v: cv };
        } else {
          arr.splice(lo, 0, { t, h: ch, v: cv });
        }
      }
    }

    if (arr.length > this.maxSamples) {
      this._decimate();
    }

    this._updateScale();
    this.dirty = true;
  }

  /**
   * Downsamples the series by half (preserving first & last points)
   * so the entire timeline remains plotted without dropping t = 0.
   */
  _decimate() {
    const src = this.samples;
    if (src.length < 4) return;
    const out = [src[0]];
    for (let i = 1; i < src.length - 1; i += 2) {
      if (i + 1 < src.length - 1) {
        const a = src[i];
        const b = src[i + 1];
        out.push({
          t: (a.t + b.t) * 0.5,
          h: (a.h + b.h) * 0.5,
          v: (a.v + b.v) * 0.5,
        });
      } else {
        out.push(src[i]);
      }
    }
    out.push(src[src.length - 1]);
    this.samples = out;
  }

  _updateScale() {
    let peak = 0.08;
    for (let i = 0; i < this.samples.length; i++) {
      const s = this.samples[i];
      const m = Math.max(Math.abs(s.h), Math.abs(s.v));
      if (m > peak) peak = m;
    }
    if (peak <= 0.14) this.halfSpan = 0.15;
    else if (peak <= 0.24) this.halfSpan = 0.25;
    else if (peak <= 0.34) this.halfSpan = 0.35;
    else this.halfSpan = 0.5;

    if (this.scaleTagEl) {
      this.scaleTagEl.textContent = `±${Math.round(this.halfSpan * 100)}%`;
    }
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(rect.width * dpr);
    const h = Math.round(rect.height * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.lastW = w;
      this.lastH = h;
      this.dirty = true;
      return true;
    }
    return false;
  }

  render(currentTime, duration, liveH = null, liveV = null, force = false) {
    this.resize();
    const timeMoved = Math.abs(currentTime - this.lastTime) > 0.002;
    if (!force && !this.dirty && !timeMoved) return;

    this.dirty = false;
    this.lastTime = currentTime;

    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = '#050d14';
    ctx.fillRect(0, 0, cw, ch);

    const padL = 34 * dpr;
    const padR = 12 * dpr;
    const padT = 10 * dpr;
    const padB = 18 * dpr;
    const plotW = Math.max(10, cw - padL - padR);
    const plotH = Math.max(10, ch - padT - padB);
    const midY = padT + plotH / 2;

    const span = this.halfSpan;
    const spanPct = Math.round(span * 100);

    const levels = [0, 0.25, 0.5, 0.75, 1];
    levels.forEach((lv, i) => {
      const y = padT + lv * plotH;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.strokeStyle = i === 2 ? 'rgba(226, 244, 250, 0.14)' : 'rgba(226, 244, 250, 0.05)';
      ctx.lineWidth = 1;
      ctx.stroke();
    });

    ctx.fillStyle = 'rgba(130, 165, 184, 0.68)';
    ctx.font = `500 ${Math.round(9.5 * dpr)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`+${spanPct}`, padL - 5 * dpr, padT + 2 * dpr);
    ctx.fillText('0', padL - 5 * dpr, midY);
    ctx.fillText(`-${spanPct}`, padL - 5 * dpr, padT + plotH - 1 * dpr);

    if (duration > 0) {
      ctx.textBaseline = 'top';
      const tickCount = plotW > 360 * dpr ? 5 : 3;
      for (let i = 0; i <= tickCount; i++) {
        const u = i / tickCount;
        const x = padL + u * plotW;
        const t = u * duration;
        ctx.textAlign = i === 0 ? 'left' : i === tickCount ? 'right' : 'center';
        ctx.fillText(`${t.toFixed(1)}s`, x, padT + plotH + 4 * dpr);
      }
    }

    const totalDur = Math.max(0.1, duration || 1);

    if (this.samples.length >= 2) {
      drawSeries(ctx, this.samples, 'h', this.accentColor, padL, plotW, padT, plotH, totalDur, span, dpr);
      drawSeries(ctx, this.samples, 'v', COLOR_V, padL, plotW, padT, plotH, totalDur, span, dpr);
    } else if (this.samples.length === 0) {
      ctx.fillStyle = 'rgba(130, 165, 184, 0.45)';
      ctx.font = `500 ${Math.round(11 * dpr)}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.placeholderText, padL + plotW / 2, midY);
    }

    if (duration > 0) {
      const u = Math.min(1, Math.max(0, currentTime / totalDur));
      const cx = padL + u * plotW;

      ctx.save();
      ctx.strokeStyle = 'rgba(230, 246, 250, 0.82)';
      ctx.lineWidth = Math.max(1.2, 1.3 * dpr);
      ctx.beginPath();
      ctx.moveTo(cx, padT);
      ctx.lineTo(cx, padT + plotH);
      ctx.stroke();

      ctx.fillStyle = '#e6f6fa';
      ctx.fillRect(cx - 2.5 * dpr, padT - 2.5 * dpr, 5 * dpr, 5 * dpr);

      if (liveH !== null) {
        const hy = padT + clampRange(0.5 - liveH / (span * 2), 0, 1) * plotH;
        ctx.fillStyle = this.accentColor;
        ctx.beginPath();
        ctx.arc(cx, hy, 3.6 * dpr, 0, Math.PI * 2);
        ctx.fill();
      }
      if (liveV !== null) {
        const vy = padT + clampRange(0.5 - liveV / (span * 2), 0, 1) * plotH;
        ctx.fillStyle = COLOR_V;
        ctx.beginPath();
        ctx.arc(cx, vy, 3.6 * dpr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (this.valHEl) {
      this.valHEl.textContent = liveH !== null ? formatSignedPct(liveH) : '—';
    }
    if (this.valVEl) {
      this.valVEl.textContent = liveV !== null ? formatSignedPct(liveV) : '—';
    }
  }
}

function drawSeries(ctx, samples, key, color, padL, plotW, padT, plotH, totalDur, span, dpr) {
  const n = samples.length;
  if (n < 2) return;

  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    xs[i] = padL + Math.min(1, Math.max(0, s.t / totalDur)) * plotW;
    ys[i] = padT + clampRange(0.5 - s[key] / (span * 2), 0, 1) * plotH;
  }

  // Fritsch-Carlson monotone cubic tangents (silky curves with zero saccade overshoot)
  const dx = new Float64Array(n - 1);
  const dy = new Float64Array(n - 1);
  const slope = new Float64Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    dx[i] = xs[i + 1] - xs[i];
    dy[i] = ys[i + 1] - ys[i];
    slope[i] = dx[i] > 1e-4 ? dy[i] / dx[i] : 0;
  }

  const m = new Float64Array(n);
  m[0] = slope[0];
  m[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (slope[i - 1] * slope[i] <= 0) {
      m[i] = 0;
    } else {
      m[i] = (slope[i - 1] + slope[i]) * 0.5;
    }
  }
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(slope[i]) < 1e-6) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const a = m[i] / slope[i];
      const b = m[i + 1] / slope[i];
      const sum = a * a + b * b;
      if (sum > 9) {
        const t = 3 / Math.sqrt(sum);
        m[i] = t * a * slope[i];
        m[i + 1] = t * b * slope[i];
      }
    }
  }

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(xs[0], ys[0]);
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i];
    if (h <= 1e-4) {
      ctx.lineTo(xs[i + 1], ys[i + 1]);
    } else {
      const c1x = xs[i] + h / 3;
      const c1y = ys[i] + (m[i] * h) / 3;
      const c2x = xs[i + 1] - h / 3;
      const c2y = ys[i + 1] - (m[i + 1] * h) / 3;
      ctx.bezierCurveTo(c1x, c1y, c2x, c2y, xs[i + 1], ys[i + 1]);
    }
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.9 * dpr;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();
}

function clampRange(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function formatSignedPct(v) {
  const pct = (v * 100).toFixed(1);
  return v > 0.0005 ? `+${pct}` : `${pct}`;
}
