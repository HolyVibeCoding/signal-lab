/**
 * Pure TypeScript Keyframe Visual-Odometry Turn Sensor (zero deps, zero WASM).
 * Built specifically for phones like Samsung Galaxy A04 that have NO physical
 * magnetometer and NO physical gyroscope chip.
 *
 * Key upgrades over naive frame-diff SAD:
 * 1. Attaches to a REAL visible DOM <video> element so Android Chrome NEVER
 *    throttles or freezes frame decoding.
 * 2. Uses Normalized Cross-Correlation (NCC) on a high-pass 96-column horizontal
 *    profile across the middle band — 100% invariant to auto-exposure changes!
 * 3. Compares against a KEYFRAME anchor (`refProfile`) instead of only the 45ms
 *    previous frame — captures BOTH ultra-slow smooth turns AND fast whip turns
 *    with zero deadband loss!
 */
export interface OpticalTurnSample {
  /** Incremental clockwise angle delta (positive = turned RIGHT) */
  deltaDeg: number;
  /** Instant estimated turn speed (deg/s) for live UI turn bar */
  rateDegSec: number;
  /** True when camera sees too little light or blank wall */
  lowLight: boolean;
  /** Texture quality 0..1 */
  quality: number;
  /** True when video frames are actively advancing */
  fpsLive: boolean;
}

export class OpticalTurnTracker {
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;

  // Keyframe NCC state
  private refProfile: Float32Array | null = null;
  private refStd = 0;
  private lastAnchorShiftDeg = 0;
  private lastSampleMs = 0;
  private lastVideoTime = -1;
  private staleFrames = 0;

  private rafId = 0;
  private running = false;
  private sensitivity = 1.0;
  private onDelta: (sample: OpticalTurnSample) => void;
  private onError: (msg: string) => void;

  private readonly w = 96;
  private readonly h = 54;
  private readonly maxShift = 22; // up to ~15° jump per step -> handles fast 300°/s turns
  private readonly degPerCol = 0.64; // ~61° rear FOV / 96 cols

  constructor(opts: {
    onDelta: (sample: OpticalTurnSample) => void;
    onError: (msg: string) => void;
  }) {
    this.onDelta = opts.onDelta;
    this.onError = opts.onError;
  }

  public setSensitivity(val: number): void {
    this.sensitivity = Math.max(0.5, Math.min(2.2, val));
  }

  public isRunning(): boolean {
    return this.running;
  }

  public async start(videoEl: HTMLVideoElement): Promise<boolean> {
    if (this.running) return true;
    if (!navigator.mediaDevices?.getUserMedia) {
      this.onError('Камера недоступна в цьому браузері.');
      return false;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { exact: 'environment' },
            width: { ideal: 320 },
            height: { ideal: 180 },
          },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 320 },
            height: { ideal: 180 },
          },
          audio: false,
        });
      }

      videoEl.playsInline = true;
      videoEl.muted = true;
      videoEl.setAttribute('playsinline', 'true');
      videoEl.setAttribute('muted', 'true');
      videoEl.srcObject = stream;
      await videoEl.play();

      const canvas = document.createElement('canvas');
      canvas.width = this.w;
      canvas.height = this.h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        stream.getTracks().forEach((t) => t.stop());
        this.onError('Не вдалося запустити аналіз кадрів.');
        return false;
      }

      this.stream = stream;
      this.video = videoEl;
      this.canvas = canvas;
      this.ctx = ctx;
      this.refProfile = null;
      this.refStd = 0;
      this.lastAnchorShiftDeg = 0;
      this.lastSampleMs = 0;
      this.lastVideoTime = -1;
      this.staleFrames = 0;
      this.running = true;

      const loop = (now: number) => {
        if (!this.running) return;
        if (now - this.lastSampleMs >= 33) {
          const dtSec =
            this.lastSampleMs > 0 ? Math.max(0.016, Math.min(0.25, (now - this.lastSampleMs) / 1000)) : 0.033;
          this.lastSampleMs = now;
          this.processFrame(dtSec);
        }
        this.rafId = requestAnimationFrame(loop);
      };
      this.rafId = requestAnimationFrame(loop);
      return true;
    } catch {
      this.onError('Дозволь доступ до задньої камери, щоб бачити повороти.');
      return false;
    }
  }

  public stop(): void {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
      this.video = null;
    }
    this.canvas = null;
    this.ctx = null;
    this.refProfile = null;
    this.lastAnchorShiftDeg = 0;
  }

  private extractProfile(ctx: CanvasRenderingContext2D, video: HTMLVideoElement): {
    profile: Float32Array;
    std: number;
    meanLuma: number;
  } {
    ctx.drawImage(video, 0, 0, this.w, this.h);
    const data = ctx.getImageData(0, 0, this.w, this.h).data;

    // Average central 50% vertical band (rows 13..41) — avoids ceiling/floor tilt distortion
    const raw = new Float32Array(this.w);
    const y0 = 13;
    const y1 = 41;
    const rows = y1 - y0;
    let totalMean = 0;

    for (let x = 0; x < this.w; x++) {
      let s = 0;
      for (let y = y0; y < y1; y++) {
        const i = (y * this.w + x) * 4;
        s += data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
      }
      const v = s / rows;
      raw[x] = v;
      totalMean += v;
    }
    totalMean /= this.w;

    // Mild high-pass gradient mix makes indoor walls/furniture edges WAY sharper for NCC
    const profile = new Float32Array(this.w);
    let mean = 0;
    for (let x = 0; x < this.w; x++) {
      const l = raw[Math.max(0, x - 1)];
      const r = raw[Math.min(this.w - 1, x + 1)];
      const val = (raw[x] - totalMean) * 0.55 + (r - l) * 1.45;
      profile[x] = val;
      mean += val;
    }
    mean /= this.w;

    let varSum = 0;
    for (let x = 0; x < this.w; x++) {
      const d = profile[x] - mean;
      profile[x] = d;
      varSum += d * d;
    }
    const std = Math.sqrt(varSum / this.w);
    return { profile, std, meanLuma: totalMean };
  }

  private processFrame(dtSec: number): void {
    const video = this.video;
    const ctx = this.ctx;
    if (!video || !ctx || video.readyState < 2) return;

    // Ensure camera is truly delivering new frames
    if (video.currentTime === this.lastVideoTime) {
      this.staleFrames += 1;
      if (this.staleFrames > 20) {
        this.onDelta({ deltaDeg: 0, rateDegSec: 0, lowLight: false, quality: 0, fpsLive: false });
      }
      return;
    }
    this.lastVideoTime = video.currentTime;
    this.staleFrames = 0;

    const { profile, std, meanLuma } = this.extractProfile(ctx, video);
    const quality = Math.max(0, Math.min(1, std / 12));

    // Only reject truly covered/pitch-black lenses (sensitive enough for indoor walls!)
    if (meanLuma < 8 || std < 2.2) {
      this.refProfile = null;
      this.lastAnchorShiftDeg = 0;
      this.onDelta({ deltaDeg: 0, rateDegSec: 0, lowLight: true, quality, fpsLive: true });
      return;
    }

    if (!this.refProfile) {
      this.refProfile = profile;
      this.refStd = std;
      this.lastAnchorShiftDeg = 0;
      this.onDelta({ deltaDeg: 0, rateDegSec: 0, lowLight: false, quality, fpsLive: true });
      return;
    }

    const ref = this.refProfile;
    const pad = this.maxShift;
    const numShifts = this.maxShift * 2 + 1;
    const scores = new Float32Array(numShifts);
    let bestIdx = this.maxShift;
    let bestNcc = -1;

    // Normalized Cross-Correlation over interior overlap [pad .. w - pad]
    for (let s = -this.maxShift; s <= this.maxShift; s++) {
      let num = 0;
      let denA = 0;
      let denB = 0;
      for (let x = pad; x < this.w - pad; x++) {
        const a = profile[x];
        const b = ref[x - s];
        num += a * b;
        denA += a * a;
        denB += b * b;
      }
      const denom = Math.sqrt(denA * denB) || 1;
      const ncc = num / denom;
      const idx = s + this.maxShift;
      scores[idx] = ncc;
      if (ncc > bestNcc) {
        bestNcc = ncc;
        bestIdx = idx;
      }
    }

    // Correlation dropped too low (phone shaken / big scene change / whip turn) -> re-anchor cleanly
    if (bestNcc < 0.35) {
      this.refProfile = profile;
      this.refStd = std;
      this.lastAnchorShiftDeg = 0;
      this.onDelta({ deltaDeg: 0, rateDegSec: 0, lowLight: false, quality, fpsLive: true });
      return;
    }

    // Parabolic sub-pixel interpolation around peak NCC
    let shiftCols = bestIdx - this.maxShift;
    if (bestIdx > 0 && bestIdx < numShifts - 1) {
      const cL = scores[bestIdx - 1];
      const cC = scores[bestIdx];
      const cR = scores[bestIdx + 1];
      const denom = cL - 2 * cC + cR;
      if (Math.abs(denom) > 0.0001) {
        shiftCols += Math.max(-0.5, Math.min(0.5, (0.5 * (cL - cR)) / denom));
      }
    }

    // Turning RIGHT moves the background LEFT (shiftCols < 0) -> negate for positive clockwise degrees!
    const currentShiftDeg = -shiftCols * this.degPerCol * this.sensitivity;
    const rawDeltaDeg = currentShiftDeg - this.lastAnchorShiftDeg;

    // Tiny micro-jitter deadband only on the frame-to-frame output, while keeping the TRUE keyframe angle!
    const emitDelta = Math.abs(rawDeltaDeg) >= 0.32 ? rawDeltaDeg : 0;
    if (emitDelta !== 0) {
      this.lastAnchorShiftDeg = currentShiftDeg;
    }

    // Roll keyframe anchor forward once turned >= 9° so we can track infinite 360°+ rotations!
    if (Math.abs(shiftCols) >= 13 || Math.abs(std - this.refStd) > 10) {
      this.refProfile = profile;
      this.refStd = std;
      this.lastAnchorShiftDeg = 0;
    }

    const rateDegSec = emitDelta / dtSec;
    this.onDelta({
      deltaDeg: emitDelta,
      rateDegSec,
      lowLight: false,
      quality,
      fpsLive: true,
    });
  }
}
