// Built-in synthetic animated broadcast scene so users can test
// timeline scrubbing, reticles, eye detail crop, dual-series chart,
// and video export immediately without uploading a local file.

export const DEMO_DURATION = 12.0; // seconds
export const DEMO_WIDTH = 960;
export const DEMO_HEIGHT = 540;

const EYE_ANCHOR = { x: 0.365, y: 0.425 };

const DEMO_TARGETS = [
  { t: 0.0, x: 0.72, y: 0.34 },
  { t: 1.8, x: 0.72, y: 0.34 },
  { t: 2.3, x: 0.64, y: 0.66 },
  { t: 4.1, x: 0.64, y: 0.66 },
  { t: 4.7, x: 0.80, y: 0.48 },
  { t: 6.4, x: 0.80, y: 0.48 },
  { t: 7.0, x: 0.56, y: 0.28 },
  { t: 8.8, x: 0.56, y: 0.28 },
  { t: 9.4, x: 0.74, y: 0.60 },
  { t: 12.0, x: 0.74, y: 0.60 },
];

export function seedDemoKeyframes(keyframeStore) {
  keyframeStore.clear();
  for (let i = 0; i < DEMO_TARGETS.length; i++) {
    const pt = DEMO_TARGETS[i];
    // Slight natural head sway on the eye anchor
    const swayX = EYE_ANCHOR.x + Math.sin(pt.t * 0.7) * 0.008;
    const swayY = EYE_ANCHOR.y + Math.cos(pt.t * 0.5) * 0.006;
    keyframeStore.set('eye', pt.t, swayX, swayY, 0.01);
    keyframeStore.set('target', pt.t, pt.x, pt.y, 0.01);
  }
}

export class DemoScenePlayer {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = DEMO_WIDTH;
    this.canvas.height = DEMO_HEIGHT;
    this.ctx = this.canvas.getContext('2d');
    this.duration = DEMO_DURATION;
    this.currentTime = 0;
    this.paused = true;
    this.playbackRate = 1.0;
    this.lastFrameTime = 0;
  }

  play() {
    this.paused = false;
    this.lastFrameTime = performance.now();
  }

  pause() {
    this.paused = true;
  }

  step(deltaSec) {
    this.currentTime = (this.currentTime + deltaSec + this.duration) % this.duration;
  }

  tick() {
    if (!this.paused) {
      const now = performance.now();
      const dt = Math.min(0.1, (now - this.lastFrameTime) / 1000);
      this.lastFrameTime = now;
      this.currentTime += dt * this.playbackRate;
      if (this.currentTime >= this.duration) {
        this.currentTime = this.currentTime % this.duration;
      }
    }
    this.renderFrame(this.currentTime);
    return this.canvas;
  }

  _sampleTarget(t) {
    for (let i = 0; i < DEMO_TARGETS.length - 1; i++) {
      const a = DEMO_TARGETS[i];
      const b = DEMO_TARGETS[i + 1];
      if (t >= a.t && t <= b.t) {
        const u = (t - a.t) / Math.max(1e-4, b.t - a.t);
        const s = u * u * (3 - 2 * u);
        return {
          x: a.x + (b.x - a.x) * s,
          y: a.y + (b.y - a.y) * s,
        };
      }
    }
    return DEMO_TARGETS[0];
  }

  renderFrame(t) {
    const ctx = this.ctx;
    const w = DEMO_WIDTH;
    const h = DEMO_HEIGHT;

    // Studio dark backdrop with subtle lighting gradient
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#141a24');
    bg.addColorStop(0.55, '#0f141d');
    bg.addColorStop(1, '#090c12');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle soft key-light glow behind subject
    const keyLight = ctx.createRadialGradient(w * 0.34, h * 0.42, 20, w * 0.34, h * 0.42, w * 0.42);
    keyLight.addColorStop(0, 'rgba(78, 161, 255, 0.10)');
    keyLight.addColorStop(1, 'rgba(78, 161, 255, 0)');
    ctx.fillStyle = keyLight;
    ctx.fillRect(0, 0, w, h);

    // Subtle broadcast rule-of-thirds frame guides
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w / 3, 0); ctx.lineTo(w / 3, h);
    ctx.moveTo((w * 2) / 3, 0); ctx.lineTo((w * 2) / 3, h);
    ctx.moveTo(0, h / 3); ctx.lineTo(w, h / 3);
    ctx.moveTo(0, (h * 2) / 3); ctx.lineTo(w, (h * 2) / 3);
    ctx.stroke();

    const target = this._sampleTarget(t);
    const swayX = Math.sin(t * 0.7) * 0.008 * w;
    const swayY = Math.cos(t * 0.5) * 0.006 * h;

    // Draw stylized subject silhouette on left third
    const headX = w * 0.31 + swayX;
    const headY = h * 0.44 + swayY;

    ctx.save();
    // Shoulders
    ctx.fillStyle = '#1c2330';
    ctx.beginPath();
    ctx.ellipse(headX - 18, h * 0.96, 155, 195, -0.05, Math.PI, Math.PI * 2);
    ctx.fill();

    // Neck
    ctx.fillStyle = '#262f3f';
    ctx.fillRect(headX - 38, headY + 75, 58, 95);

    // Head profile
    const skinGrad = ctx.createLinearGradient(headX - 70, headY - 90, headX + 80, headY + 90);
    skinGrad.addColorStop(0, '#2e384b');
    skinGrad.addColorStop(0.65, '#47556d');
    skinGrad.addColorStop(1, '#586986');
    ctx.fillStyle = skinGrad;
    ctx.beginPath();
    ctx.ellipse(headX, headY, 82, 102, 0.04, 0, Math.PI * 2);
    ctx.fill();

    // Subtle rim highlight on profile edge
    ctx.strokeStyle = 'rgba(180, 210, 255, 0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(headX, headY, 82, 102, 0.04, -0.8, 0.9);
    ctx.stroke();

    // Eye socket & eyeball tracking the moving target
    const eyeX = w * EYE_ANCHOR.x + swayX;
    const eyeY = h * EYE_ANCHOR.y + swayY;
    const angle = Math.atan2(target.y * h - eyeY, target.x * w - eyeX);

    // Sclera
    ctx.fillStyle = '#dce4ef';
    ctx.beginPath();
    ctx.ellipse(eyeX, eyeY, 19, 10.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Iris following gaze target
    const irisX = eyeX + Math.cos(angle) * 6.5;
    const irisY = eyeY + Math.sin(angle) * 3.0;
    ctx.fillStyle = '#2563a8';
    ctx.beginPath();
    ctx.arc(irisX, irisY, 6.2, 0, Math.PI * 2);
    ctx.fill();

    // Pupil
    ctx.fillStyle = '#090d14';
    ctx.beginPath();
    ctx.arc(irisX + Math.cos(angle) * 1.1, irisY + Math.sin(angle) * 0.5, 2.9, 0, Math.PI * 2);
    ctx.fill();

    // Catchlight
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.beginPath();
    ctx.arc(irisX - 2, irisY - 2, 1.4, 0, Math.PI * 2);
    ctx.fill();

    // Upper eyelid stroke
    ctx.strokeStyle = '#18202c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(eyeX, eyeY, 19.5, 11, 0, Math.PI + 0.12, -0.12);
    ctx.stroke();

    // Eyebrow
    ctx.strokeStyle = '#1e2736';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(eyeX - 24, eyeY - 20);
    ctx.quadraticCurveTo(eyeX, eyeY - 27, eyeX + 24, eyeY - 19);
    ctx.stroke();

    ctx.restore();

    // Draw moving visual focal stimulus card on the right half
    const tx = target.x * w;
    const ty = target.y * h;
    ctx.save();
    ctx.fillStyle = 'rgba(255, 148, 71, 0.10)';
    ctx.beginPath();
    ctx.arc(tx, ty, 38, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 148, 71, 0.22)';
    ctx.beginPath();
    ctx.arc(tx, ty, 18, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ff9447';
    ctx.beginPath();
    ctx.arc(tx, ty, 5.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '500 11px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(255, 210, 172, 0.85)';
    ctx.textAlign = 'center';
    ctx.fillText('STIMULUS', tx, ty + 30);
    ctx.restore();

    // Corner broadcast timecode tag inside clip
    ctx.save();
    ctx.font = '500 12px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(200, 214, 232, 0.55)';
    ctx.textAlign = 'right';
    ctx.fillText(`SYNTHETIC DEMO CLIP · ${t.toFixed(2)}s`, w - 18, 28);
    ctx.restore();
  }
}
