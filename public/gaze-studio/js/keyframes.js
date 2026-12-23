// Keyframe storage, interpolation, JSON import & export.
// All coordinates are normalized [0, 1] relative to video frame dimensions.

const VALID_INTERP = new Set(['smooth', 'linear', 'step']);

export class KeyframeStore {
  constructor() {
    this.eye = [];    // Array of { t: number, x: number, y: number }
    this.target = []; // Array of { t: number, x: number, y: number }
    this.interpolation = 'smooth'; // 'smooth' | 'linear' | 'step'
  }

  _list(track) {
    return track === 'target' ? this.target : this.eye;
  }

  set(track, t, x, y, tolerance = 0.04) {
    const list = this._list(track);
    const clampedX = clamp01(x);
    const clampedY = clamp01(y);
    const time = Math.max(0, Number(t.toFixed(3)));

    const existingIdx = list.findIndex((kf) => Math.abs(kf.t - time) <= tolerance);
    if (existingIdx >= 0) {
      list[existingIdx] = { t: list[existingIdx].t, x: clampedX, y: clampedY };
    } else {
      list.push({ t: time, x: clampedX, y: clampedY });
      list.sort((a, b) => a.t - b.t);
    }
  }

  sample(track, t) {
    const list = this._list(track);
    if (list.length === 0) return null;
    if (list.length === 1 || t <= list[0].t) {
      return { x: list[0].x, y: list[0].y };
    }
    const last = list[list.length - 1];
    if (t >= last.t) {
      return { x: last.x, y: last.y };
    }

    // Find bounding keyframes via binary search
    let lo = 0;
    let hi = list.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].t <= t) lo = mid;
      else hi = mid;
    }

    const a = list[lo];
    const b = list[hi];
    if (this.interpolation === 'step') {
      return { x: a.x, y: a.y };
    }

    const span = Math.max(1e-6, b.t - a.t);
    let u = (t - a.t) / span;
    if (this.interpolation === 'smooth') {
      u = u * u * (3 - 2 * u); // smoothstep
    }

    return {
      x: a.x + (b.x - a.x) * u,
      y: a.y + (b.y - a.y) * u,
    };
  }

  /**
   * Deletes only the SINGLE nearest keyframe across both eye & target tracks.
   */
  deleteNearest(t, maxDist = 0.75) {
    let bestTrack = null;
    let bestIdx = -1;
    let bestDist = maxDist;

    for (const track of ['eye', 'target']) {
      const list = this._list(track);
      for (let i = 0; i < list.length; i++) {
        const d = Math.abs(list[i].t - t);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
          bestTrack = track;
        }
      }
    }

    if (bestTrack && bestIdx >= 0) {
      const [removed] = this._list(bestTrack).splice(bestIdx, 1);
      return { removed: 1, track: bestTrack, t: removed.t };
    }
    return { removed: 0, track: null, t: null };
  }

  clear() {
    this.eye = [];
    this.target = [];
  }

  toJSON() {
    return {
      schema: 'gaze-overlay-studio/v1',
      disclaimer: 'Simulated or heuristic overlay data — not calibrated forensic measurements.',
      interpolation: this.interpolation,
      eye: this.eye.map((k) => ({ ...k })),
      target: this.target.map((k) => ({ ...k })),
    };
  }

  fromJSON(data) {
    if (!data || typeof data !== 'object') {
      throw new Error('Invalid keyframe JSON object.');
    }
    const sanitize = (arr) => {
      if (!Array.isArray(arr)) return [];
      return arr
        .filter((k) => k && Number.isFinite(Number(k.t)) && Number.isFinite(Number(k.x)) && Number.isFinite(Number(k.y)))
        .map((k) => ({
          t: Math.max(0, Number(Number(k.t).toFixed(3))),
          x: clamp01(Number(k.x)),
          y: clamp01(Number(k.y)),
        }))
        .sort((a, b) => a.t - b.t);
    };

    const nextEye = sanitize(data.eye);
    const nextTarget = sanitize(data.target);
    if (nextEye.length === 0 && nextTarget.length === 0) {
      throw new Error('No valid eye or target keyframes found in JSON.');
    }

    this.eye = nextEye;
    this.target = nextTarget;
    if (typeof data.interpolation === 'string' && VALID_INTERP.has(data.interpolation)) {
      this.interpolation = data.interpolation;
    }

    return { eye: this.eye.length, target: this.target.length, interpolation: this.interpolation };
  }
}

function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}
