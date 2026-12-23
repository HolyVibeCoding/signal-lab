// Live Calculation & Debug Console module (v1.2.0).
// Maintains a bounded ring buffer of telemetry snapshots & system/error events,
// supports Pause/Resume, Clear, Copy to clipboard, and Export JSON/TXT.

import { triggerDownload } from './exporter.js';

export class DebugConsole {
  constructor(listEl, maxEntries = 180) {
    this.listEl = listEl;
    this.maxEntries = maxEntries;
    this.entries = [];
    this.paused = false;
    this.lastLogTs = 0;
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
  }

  isPaused() {
    return this.paused;
  }

  clear() {
    this.entries = [];
    if (this.listEl) this.listEl.innerHTML = '';
  }

  logEvent(level, message, data = null) {
    const entry = {
      ts: new Date().toISOString(),
      level, // 'info' | 'warn' | 'error' | 'calc'
      message,
      data,
    };
    this._push(entry);
  }

  logFrame(tracking, extra = {}) {
    if (this.paused || !tracking) return;
    const now = performance.now();
    if (now - this.lastLogTs < 180) return; // throttle UI churn (~5.5 Hz)
    this.lastLogTs = now;

    const e = tracking.eye || { x: 0, y: 0, z: 0 };
    const pose = tracking.pose || { yaw: 0, pitch: 0, roll: 0 };
    const dx = tracking.dx ?? 0;
    const dy = tracking.dy ?? 0;
    const ear = tracking.ear ?? 0;
    const conf = tracking.confidence ?? 0;
    const stab = tracking.fixationStability ?? 0;
    const state = (tracking.fixationState || 'idle').toUpperCase();
    const lat = tracking.latencyMs ?? 0;

    const summary =
      `t=${(extra.time || 0).toFixed(2)}s ` +
      `XYZ(${e.x.toFixed(3)},${e.y.toFixed(3)},${(e.z || 0).toFixed(3)}) ` +
      `YPR(${pose.yaw.toFixed(1)}°,${pose.pitch.toFixed(1)}°,${pose.roll.toFixed(1)}°) ` +
      `d(${(dx * 100).toFixed(1)},${(dy * 100).toFixed(1)})% ` +
      `EAR=${ear.toFixed(2)} ${tracking.isBlink ? 'BLINK' : state} ` +
      `conf=${(conf * 100).toFixed(0)}% stab=${(stab * 100).toFixed(0)}% ` +
      `lat=${lat.toFixed(1)}ms`;

    this._push({
      ts: new Date().toISOString(),
      level: tracking.isBlink ? 'warn' : 'calc',
      message: summary,
      data: {
        videoTime: Number((extra.time || 0).toFixed(3)),
        mode: extra.mode || 'auto',
        engine: tracking.engine || 'none',
        eye: { x: round4(e.x), y: round4(e.y), z: round4(e.z || 0) },
        target: tracking.target ? { x: round4(tracking.target.x), y: round4(tracking.target.y) } : null,
        delta: { dx: round4(dx), dy: round4(dy) },
        rawDelta: {
          dx: round4(tracking.rawDX ?? dx),
          dy: round4(tracking.rawDY ?? dy),
        },
        pose: {
          yaw: round2(pose.yaw),
          pitch: round2(pose.pitch),
          roll: round2(pose.roll),
        },
        ear: round3(ear),
        isBlink: Boolean(tracking.isBlink),
        fixationState: tracking.fixationState || 'idle',
        fixationStability: round3(stab),
        confidence: round3(conf),
        latencyMs: round2(lat),
      },
    });
  }

  _push(entry) {
    this.entries.push(entry);
    if (this.entries.length > this.maxEntries) {
      this.entries.shift();
      if (this.listEl && this.listEl.firstChild) {
        this.listEl.removeChild(this.listEl.firstChild);
      }
    }
    if (!this.listEl || this.paused) return;

    const line = document.createElement('div');
    line.className = `console-line console-${entry.level}`;
    const timeTag = entry.ts.slice(11, 23);
    line.textContent = `[${timeTag}] ${entry.message}`;
    this.listEl.appendChild(line);
    this.listEl.scrollTop = this.listEl.scrollHeight;
  }

  toText() {
    return this.entries.map((e) => `[${e.ts}] [${e.level.toUpperCase()}] ${e.message}`).join('\n');
  }

  async copy() {
    const text = this.toText();
    if (!text) return false;
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    }
  }

  exportJSON() {
    const payload = {
      schema: 'gaze-overlay-studio-debug/v1.2.0',
      exportedAt: new Date().toISOString(),
      count: this.entries.length,
      entries: this.entries,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    triggerDownload(blob, 'gaze-debug-logs.json');
  }

  exportTXT() {
    const blob = new Blob([this.toText() + '\n'], { type: 'text/plain;charset=utf-8' });
    triggerDownload(blob, 'gaze-debug-logs.txt');
  }
}

function round2(n) {
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}
function round3(n) {
  return Number.isFinite(n) ? Number(n.toFixed(3)) : 0;
}
function round4(n) {
  return Number.isFinite(n) ? Number(n.toFixed(4)) : 0;
}
