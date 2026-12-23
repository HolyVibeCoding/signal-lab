// Analytics engine: Scanpath / Trail & fixation clustering, AOI (Area of Interest)
// zone tracking & persistence, Blink Rate / PERCLOS fatigue estimation, and CSV logger.

import { triggerDownload } from './exporter.js';

const AOI_STORAGE_KEY = 'gaze-overlay-studio:aoi:v1';
const AOI_COLORS = ['#22d3ee', '#f59e0b', '#10b981', '#a78bfa', '#fb7185', '#38bdf8', '#facc15', '#34d399'];

// 1. Rolling Scanpath trail & numbered fixation detector
export class ScanpathTracker {
  constructor({ maxAgeMs = 2600, maxPoints = 140, fixRadius = 0.045, fixMinMs = 180, maxFixations = 12 } = {}) {
    this.maxAgeMs = maxAgeMs;
    this.maxPoints = maxPoints;
    this.fixRadius = fixRadius;
    this.fixMinMs = fixMinMs;
    this.maxFixations = maxFixations;

    this.points = [];
    this.fixations = [];
    this.completedFixDurations = [];
    this.cluster = null;
    this.nextFixNum = 1;
    this.lastSampleMs = 0;
  }

  record(nowMs, nx, ny, isBlink = false) {
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
    if (nowMs - this.lastSampleMs < 24) return;
    this.lastSampleMs = nowMs;

    this.points.push({ t: nowMs, x: nx, y: ny, isBlink });
    const cutoff = nowMs - this.maxAgeMs;
    while (this.points.length > 0 && (this.points[0].t < cutoff || this.points.length > this.maxPoints)) {
      this.points.shift();
    }

    if (isBlink) return;

    if (!this.cluster) {
      this.cluster = { sumX: nx, sumY: ny, count: 1, startMs: nowMs, endMs: nowMs, id: null };
      return;
    }

    const cx = this.cluster.sumX / this.cluster.count;
    const cy = this.cluster.sumY / this.cluster.count;
    const dist = Math.hypot(nx - cx, ny - cy);

    if (dist <= this.fixRadius) {
      this.cluster.sumX += nx;
      this.cluster.sumY += ny;
      this.cluster.count += 1;
      this.cluster.endMs = nowMs;
      const dur = nowMs - this.cluster.startMs;

      if (dur >= this.fixMinMs) {
        const fx = this.cluster.sumX / this.cluster.count;
        const fy = this.cluster.sumY / this.cluster.count;
        if (this.cluster.id === null) {
          this.cluster.id = this.nextFixNum++;
          this.fixations.push({ num: this.cluster.id, x: fx, y: fy, startMs: this.cluster.startMs, durMs: dur });
          while (this.fixations.length > this.maxFixations) this.fixations.shift();
        } else {
          const existing = this.fixations.find((f) => f.num === this.cluster.id);
          if (existing) {
            existing.x = fx;
            existing.y = fy;
            existing.durMs = dur;
          }
        }
      }
    } else {
      const dur = this.cluster.endMs - this.cluster.startMs;
      if (this.cluster.id !== null && dur >= this.fixMinMs) {
        this.completedFixDurations.push(dur);
        if (this.completedFixDurations.length > 60) this.completedFixDurations.shift();
      }
      this.cluster = { sumX: nx, sumY: ny, count: 1, startMs: nowMs, endMs: nowMs, id: null };
    }
  }

  getTrail(nowMs) {
    const cutoff = nowMs - this.maxAgeMs;
    while (this.points.length > 0 && this.points[0].t < cutoff) {
      this.points.shift();
    }
    return this.points;
  }

  getFixations() {
    return this.fixations;
  }

  getAvgFixationMs() {
    let sum = 0;
    let count = 0;
    for (let i = 0; i < this.completedFixDurations.length; i++) {
      sum += this.completedFixDurations[i];
      count++;
    }
    if (this.cluster && this.cluster.id !== null) {
      sum += Math.max(0, this.cluster.endMs - this.cluster.startMs);
      count++;
    }
    return count > 0 ? Math.round(sum / count) : 0;
  }

  reset() {
    this.points.length = 0;
    this.fixations.length = 0;
    this.completedFixDurations.length = 0;
    this.cluster = null;
    this.nextFixNum = 1;
    this.lastSampleMs = 0;
  }
}

// 2. Area of Interest (AOI) rectangular zone manager
export class AoiManager {
  constructor() {
    this.zones = [];
    this.nextId = 1;
    this.draft = null; // { startX, startY, x, y, w, h }
    this.totalTrackedMs = 0;
    this.activeZoneId = null;
    this.hydrate();
  }

  hydrate(raw = null) {
    try {
      let data = raw;
      if (!data) {
        const stored = localStorage.getItem(AOI_STORAGE_KEY);
        if (!stored) return;
        data = JSON.parse(stored);
      }
      if (!data || !Array.isArray(data.zones)) return;
      this.zones = data.zones
        .filter((z) => z && Number.isFinite(z.x) && Number.isFinite(z.y) && Number.isFinite(z.w) && Number.isFinite(z.h))
        .map((z, idx) => ({
          id: Number.isInteger(z.id) ? z.id : idx + 1,
          label: String(z.label || `Z${idx + 1}`).slice(0, 18),
          x: Math.max(0, Math.min(1, z.x)),
          y: Math.max(0, Math.min(1, z.y)),
          w: Math.max(0.02, Math.min(1, z.w)),
          h: Math.max(0.02, Math.min(1, z.h)),
          color: typeof z.color === 'string' && z.color.startsWith('#') ? z.color : AOI_COLORS[idx % AOI_COLORS.length],
          hits: 0,
          dwellMs: 0,
          _inside: false,
        }));
      this.nextId = Math.max(1, Number(data.nextId) || (this.zones.reduce((m, z) => Math.max(m, z.id), 0) + 1));
      this.totalTrackedMs = 0;
      this.activeZoneId = null;
    } catch {
      // ignore corrupted storage
    }
  }

  persist() {
    try {
      localStorage.setItem(AOI_STORAGE_KEY, JSON.stringify(this.serialize()));
    } catch {
      // ignore quota / private mode errors
    }
  }

  serialize() {
    return {
      nextId: this.nextId,
      zones: this.zones.map((z) => ({
        id: z.id,
        label: z.label,
        x: Number(z.x.toFixed(4)),
        y: Number(z.y.toFixed(4)),
        w: Number(z.w.toFixed(4)),
        h: Number(z.h.toFixed(4)),
        color: z.color,
      })),
    };
  }

  startDraft(pt) {
    this.draft = { startX: pt.x, startY: pt.y, x: pt.x, y: pt.y, w: 0, h: 0 };
  }

  updateDraft(pt) {
    if (!this.draft) return;
    const x = Math.min(this.draft.startX, pt.x);
    const y = Math.min(this.draft.startY, pt.y);
    const w = Math.abs(pt.x - this.draft.startX);
    const h = Math.abs(pt.y - this.draft.startY);
    this.draft.x = Math.max(0, x);
    this.draft.y = Math.max(0, y);
    this.draft.w = Math.min(1 - this.draft.x, w);
    this.draft.h = Math.min(1 - this.draft.y, h);
  }

  commitDraft() {
    const d = this.draft;
    this.draft = null;
    if (!d || d.w < 0.03 || d.h < 0.03) return null;
    const id = this.nextId++;
    const zone = {
      id,
      label: `Z${id}`,
      x: d.x,
      y: d.y,
      w: d.w,
      h: d.h,
      color: AOI_COLORS[(id - 1) % AOI_COLORS.length],
      hits: 0,
      dwellMs: 0,
      _inside: false,
    };
    this.zones.push(zone);
    this.persist();
    return zone;
  }

  cancelDraft() {
    this.draft = null;
  }

  renameZone(id, label) {
    const z = this.zones.find((item) => item.id === id);
    if (!z) return false;
    const clean = String(label || '').trim().slice(0, 18);
    if (!clean) return false;
    z.label = clean;
    this.persist();
    return true;
  }

  deleteZone(id) {
    const before = this.zones.length;
    this.zones = this.zones.filter((z) => z.id !== id);
    if (this.zones.length !== before) {
      if (this.activeZoneId === id) this.activeZoneId = null;
      this.persist();
      return true;
    }
    return false;
  }

  clear() {
    const hadAny = this.zones.length > 0;
    this.zones = [];
    this.nextId = 1;
    this.activeZoneId = null;
    this.totalTrackedMs = 0;
    this.draft = null;
    this.persist();
    return hadAny;
  }

  resetStats() {
    this.totalTrackedMs = 0;
    this.activeZoneId = null;
    for (const z of this.zones) {
      z.hits = 0;
      z.dwellMs = 0;
      z._inside = false;
    }
  }

  update(dtMs, nx, ny, isBlink = false) {
    if (!Number.isFinite(dtMs) || dtMs <= 0 || dtMs > 250) return '';
    if (!Number.isFinite(nx) || !Number.isFinite(ny) || this.zones.length === 0) {
      this.activeZoneId = null;
      return '';
    }

    if (!isBlink) {
      this.totalTrackedMs += dtMs;
    }

    let activeLabel = '';
    let activeId = null;
    for (let i = 0; i < this.zones.length; i++) {
      const z = this.zones[i];
      const inside = nx >= z.x && nx <= z.x + z.w && ny >= z.y && ny <= z.y + z.h;
      if (inside && !isBlink) {
        z.dwellMs += dtMs;
        if (!z._inside) z.hits += 1;
        if (activeId === null) {
          activeId = z.id;
          activeLabel = z.label;
        }
      }
      z._inside = inside;
    }
    this.activeZoneId = activeId;
    return activeLabel;
  }

  getStats() {
    const denom = Math.max(1, this.totalTrackedMs);
    return this.zones.map((z) => ({
      id: z.id,
      label: z.label,
      color: z.color,
      hits: z.hits,
      dwellSec: z.dwellMs / 1000,
      pct: Math.min(100, (z.dwellMs / denom) * 100),
      active: z.id === this.activeZoneId,
    }));
  }
}

// 3. Blink Rate (blinks/min) & PERCLOS rolling fatigue monitor
export class FatigueMonitor {
  constructor({ perclosWindowMs = 30000, bpmWindowMs = 60000 } = {}) {
    this.perclosWindowMs = perclosWindowMs;
    this.bpmWindowMs = bpmWindowMs;
    this.reset();
  }

  reset() {
    this.samples = []; // { t, dt, closed }
    this.blinkTimes = [];
    this.totalBlinks = 0;
    this.wasClosed = false;
    this.closedStartMs = null;
    this.closedMs = 0;
    this.lastTs = 0;
    this.startTs = 0;
  }

  update(nowMs, ear, isBlink) {
    if (!Number.isFinite(nowMs)) return this.getStats(0);
    if (this.startTs === 0) this.startTs = nowMs;
    const dt = this.lastTs > 0 ? Math.min(200, Math.max(0, nowMs - this.lastTs)) : 16;
    this.lastTs = nowMs;

    const closed = Boolean(isBlink) || (Number.isFinite(ear) && ear > 0 && ear < 0.16);

    if (closed) {
      if (!this.wasClosed) {
        this.wasClosed = true;
        this.closedStartMs = nowMs;
      }
      this.closedMs = Math.max(0, nowMs - (this.closedStartMs ?? nowMs));
    } else {
      if (this.wasClosed) {
        const dur = nowMs - (this.closedStartMs ?? nowMs);
        if (dur >= 55 && dur <= 1200) {
          this.totalBlinks++;
          this.blinkTimes.push(nowMs);
        }
      }
      this.wasClosed = false;
      this.closedStartMs = null;
      this.closedMs = 0;
    }

    this.samples.push({ t: nowMs, dt, closed });
    const pCut = nowMs - this.perclosWindowMs;
    while (this.samples.length > 0 && this.samples[0].t < pCut) {
      this.samples.shift();
    }

    const bCut = nowMs - this.bpmWindowMs;
    while (this.blinkTimes.length > 0 && this.blinkTimes[0] < bCut) {
      this.blinkTimes.shift();
    }

    return this.getStats(nowMs);
  }

  getStats(nowMs = performance.now()) {
    let totalDt = 0;
    let closedDt = 0;
    for (let i = 0; i < this.samples.length; i++) {
      totalDt += this.samples[i].dt;
      if (this.samples[i].closed) closedDt += this.samples[i].dt;
    }
    const perclos = totalDt > 200 ? Math.min(100, (closedDt / totalDt) * 100) : 0;

    const elapsedMin = Math.max(0.25, Math.min(1, (nowMs - (this.startTs || nowMs)) / 60000));
    const bpm = this.startTs > 0 ? Math.round(this.blinkTimes.length / elapsedMin) : 0;

    let status = 'alert';
    if (this.closedMs >= 500 || perclos >= 25) status = 'drowsy';
    else if (this.closedMs >= 260 || perclos >= 14) status = 'warn';

    return {
      bpm,
      perclos,
      closedMs: Math.round(this.closedMs),
      totalBlinks: this.totalBlinks,
      status,
    };
  }
}

// 4. Rolling CSV telemetry logger & Excel-friendly exporter
export class TelemetryCsvLogger {
  constructor({ maxRows = 25000, minIntervalMs = 33 } = {}) {
    this.maxRows = maxRows;
    this.minIntervalMs = minIntervalMs;
    this.rows = [];
    this.lastLogMs = 0;
  }

  log(nowMs, entry) {
    if (nowMs - this.lastLogMs < this.minIntervalMs) return;
    this.lastLogMs = nowMs;

    if (this.rows.length >= this.maxRows) {
      this.rows.shift();
    }
    this.rows.push(entry);
  }

  getCount() {
    return this.rows.length;
  }

  clear() {
    this.rows.length = 0;
    this.lastLogMs = 0;
  }

  exportCsv(filename = null) {
    if (this.rows.length === 0) return { ok: false, count: 0 };
    const header = [
      'time_sec',
      'gaze_x',
      'gaze_y',
      'gaze_dx',
      'gaze_dy',
      'yaw_deg',
      'pitch_deg',
      'roll_deg',
      'ear',
      'blink',
      'fixation_state',
      'aoi_label',
      'blinks_per_min',
      'perclos_pct',
    ].join(',');

    const escape = (v) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const lines = new Array(this.rows.length + 1);
    lines[0] = header;
    for (let i = 0; i < this.rows.length; i++) {
      const r = this.rows[i];
      lines[i + 1] = [
        r.t.toFixed(3),
        r.gx !== null ? r.gx.toFixed(4) : '',
        r.gy !== null ? r.gy.toFixed(4) : '',
        r.dx !== null ? r.dx.toFixed(4) : '',
        r.dy !== null ? r.dy.toFixed(4) : '',
        r.yaw !== null ? r.yaw.toFixed(2) : '',
        r.pitch !== null ? r.pitch.toFixed(2) : '',
        r.roll !== null ? r.roll.toFixed(2) : '',
        r.ear !== null ? r.ear.toFixed(3) : '',
        r.blink ? '1' : '0',
        escape(r.state),
        escape(r.aoi),
        r.bpm,
        r.perclos.toFixed(1),
      ].join(',');
    }

    const slug = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const outName = filename || `gaze-telemetry-${slug}.csv`;
    // Prepend UTF-8 BOM so Microsoft Excel decodes Cyrillic AOI labels cleanly
    const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    triggerDownload(blob, outName);
    return { ok: true, count: this.rows.length, filename: outName };
  }
}
