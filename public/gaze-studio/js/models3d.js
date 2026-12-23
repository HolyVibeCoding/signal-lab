// Three.js WebGL Real 3D Face Mesh Renderer (local vendor bundle, zero CDN)
// with automatic Canvas 2D fallback on missing WebGL or webglcontextlost.
//
// 1. Face3DRenderer — Uses official MediaPipe 468-vertex canonical topology
//    (898 triangles) with real-time 468 3D landmarks from js/tracker.js, live UV
//    video frame texture, and TEXTURE / CLAY / WIRE / POINTS view modes.
// 2. Eye3DRenderer  — Realistic 3D eyeball sphere textured from the live eye crop
//    with shaded sclera, limbal ring, curved iris/pupil, catchlights, EAR eyelids,
//    and 3D gaze vector ray.

import * as THREE from './vendor/three.module.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';
import {
  CANONICAL_VERTEX_COUNT,
  CANONICAL_VERTICES,
  CANONICAL_UVS,
  TRIANGULATION,
} from './vendor/faceTriangulation.js';

export const FACE_3D_MODES = Object.freeze(['texture', 'clay', 'wire', 'points']);

function degToRad(d) {
  return (d * Math.PI) / 180;
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function detectSoftwareWebGL() {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return { supported: false, isSoftware: true };
    let rendererStr = '';
    try {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      rendererStr = String(gl.getParameter(param) || '');
    } catch {
      rendererStr = '';
    }
    try {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {}
    const isSoftware = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
    return { supported: true, isSoftware };
  } catch {
    return { supported: false, isSoftware: true };
  }
}

// Build unique edge pairs once from canonical TRIANGULATION for fast shared-attribute wireframe
function buildUniqueEdgeIndices(triIndices) {
  const seen = new Set();
  const edges = [];
  for (let i = 0; i < triIndices.length; i += 3) {
    const a = triIndices[i];
    const b = triIndices[i + 1];
    const c = triIndices[i + 2];
    const pairs = [
      [a, b],
      [b, c],
      [c, a],
    ];
    for (let p = 0; p < 3; p++) {
      const u = pairs[p][0];
      const v = pairs[p][1];
      const lo = u < v ? u : v;
      const hi = u < v ? v : u;
      const key = (lo << 10) | hi;
      if (!seen.has(key)) {
        seen.add(key);
        edges.push(lo, hi);
      }
    }
  }
  return new Uint16Array(edges);
}

const CANONICAL_EDGE_INDICES = buildUniqueEdgeIndices(TRIANGULATION);

// Create crisp circular sprite texture for POINTS mode
function createPointSpriteTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.8, 'rgba(255,255,255,0.25)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Compute face crop rect in source pixels from tracking data (tight square around face)
function computeFaceCropRect(srcW, srcH, tracking) {
  let cx = srcW * 0.5;
  let cy = srcH * 0.44;
  let size = Math.min(srcW, srcH) * 0.54;

  const lm468 = tracking?.faceLandmarks468;
  if (lm468 && lm468.length >= 468 * 3) {
    let minX = 1;
    let maxX = 0;
    let minY = 1;
    let maxY = 0;
    for (let i = 0; i < 468; i++) {
      const lx = lm468[i * 3];
      const ly = lm468[i * 3 + 1];
      if (lx < minX) minX = lx;
      if (lx > maxX) maxX = lx;
      if (ly < minY) minY = ly;
      if (ly > maxY) maxY = ly;
    }
    const bw = (maxX - minX) * srcW;
    const bh = (maxY - minY) * srcH;
    if (bw > 16 && bh > 16) {
      cx = ((minX + maxX) * 0.5) * srcW;
      cy = ((minY + maxY) * 0.5) * srcH;
      size = Math.max(bw, bh) * 1.18;
    }
  } else if (tracking?.faceContour && tracking.faceContour.length >= 6) {
    let minX = 1, maxX = 0, minY = 1, maxY = 0;
    for (const p of tracking.faceContour) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const bw = (maxX - minX) * srcW;
    const bh = (maxY - minY) * srcH;
    if (bw > 24 && bh > 24) {
      cx = ((minX + maxX) * 0.5) * srcW;
      cy = ((minY + maxY) * 0.5) * srcH;
      size = Math.max(bw, bh) * 1.18;
    }
  } else if (tracking?.leftEye && tracking?.rightEye) {
    const lx = tracking.leftEye.x * srcW;
    const ly = tracking.leftEye.y * srcH;
    const rx = tracking.rightEye.x * srcW;
    const ry = tracking.rightEye.y * srcH;
    const ipd = Math.hypot(rx - lx, ry - ly);
    if (ipd > 10) {
      cx = (lx + rx) * 0.5;
      cy = (ly + ry) * 0.5 + ipd * 0.28;
      size = ipd * 3.1;
    }
  } else if (tracking?.eye) {
    cx = tracking.eye.x * srcW;
    cy = tracking.eye.y * srcH + Math.min(srcW, srcH) * 0.06;
    size = Math.min(srcW, srcH) * 0.48;
  }

  size = clamp(size, 64, Math.min(srcW, srcH));
  const sx = clamp(cx - size * 0.5, 0, Math.max(0, srcW - size));
  const sy = clamp(cy - size * 0.5, 0, Math.max(0, srcH - size));
  return { sx, sy, sw: size, sh: size };
}

function rotatePoint(p, rx, ry, rz) {
  let x = p[0];
  let y = p[1];
  let z = p[2];

  if (rz !== 0) {
    const cz = Math.cos(rz);
    const sz = Math.sin(rz);
    const nx = x * cz - y * sz;
    const ny = x * sz + y * cz;
    x = nx;
    y = ny;
  }
  if (rx !== 0) {
    const cx = Math.cos(rx);
    const sx = Math.sin(rx);
    const ny = y * cx - z * sx;
    const nz = y * sx + z * cx;
    y = ny;
    z = nz;
  }
  if (ry !== 0) {
    const cy = Math.cos(ry);
    const sy = Math.sin(ry);
    const nx = x * cy + z * sy;
    const nz = -x * sy + z * cy;
    x = nx;
    z = nz;
  }
  return [x, y, z];
}

function projectPoint(p, cw, ch, scale, fov = 3.6) {
  const z = p[2] + fov;
  const s = (scale * fov) / Math.max(0.5, z);
  return {
    x: cw * 0.5 + p[0] * s,
    y: ch * 0.5 + p[1] * s,
    z: p[2],
    s,
  };
}

function attachOrbitControls2D(canvas, state, onChange) {
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  const pointers = new Map();
  let lastPinchDist = 0;

  canvas.addEventListener('pointerdown', (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    if (pointers.size === 1) {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    } else if (pointers.size === 2) {
      dragging = false;
      const pts = [...pointers.values()];
      lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 2) {
      const pts = [...pointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (lastPinchDist > 1) {
        state.zoom = clamp(state.zoom * (dist / lastPinchDist), 0.65, 2.5);
        onChange?.();
      }
      lastPinchDist = dist;
      return;
    }

    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    state.orbitY = clamp(state.orbitY + dx * 0.012, -1.6, 1.6);
    state.orbitX = clamp(state.orbitX + dy * 0.012, -1.1, 1.1);
    onChange?.();
  });

  const end = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) lastPinchDist = 0;
    if (pointers.size === 1) {
      const remaining = [...pointers.values()][0];
      lastX = remaining.x;
      lastY = remaining.y;
      dragging = true;
    } else if (pointers.size === 0) {
      dragging = false;
    }
    try { canvas.releasePointerCapture(e.pointerId); } catch {}
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.09 : 0.92;
      state.zoom = clamp(state.zoom * factor, 0.65, 2.5);
      onChange?.();
    },
    { passive: false }
  );
}

function syncCanvasDPR(canvas) {
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 10 || rect.height < 10) return false;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(rect.width * dpr);
  const h = Math.round(rect.height * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  return dpr;
}

function hexAlpha(hex, a) {
  let clean = (hex || '#22d3ee').replace('#', '');
  if (clean.length === 3) clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
  if (clean.length !== 6) return `rgba(34,211,238,${a})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

// Software UV-mapped affine triangle draw onto Canvas 2D (fallback path)
function drawTexturedTriangle(ctx, img, sx0, sy0, sx1, sy1, sx2, sy2, dx0, dy0, dx1, dy1, dx2, dy2) {
  const denom = (sx1 - sx0) * (sy2 - sy0) - (sx2 - sx0) * (sy1 - sy0);
  if (Math.abs(denom) < 0.001) return;

  const cx = (dx0 + dx1 + dx2) / 3;
  const cy = (dy0 + dy1 + dy2) / 3;
  const pad = 0.65;
  const expand = (x, y) => {
    const vx = x - cx;
    const vy = y - cy;
    const len = Math.hypot(vx, vy);
    if (len < 0.001) return [x, y];
    return [x + (vx / len) * pad, y + (vy / len) * pad];
  };
  const [ex0, ey0] = expand(dx0, dy0);
  const [ex1, ey1] = expand(dx1, dy1);
  const [ex2, ey2] = expand(dx2, dy2);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(ex0, ey0);
  ctx.lineTo(ex1, ey1);
  ctx.lineTo(ex2, ey2);
  ctx.closePath();
  ctx.clip();

  const m11 = ((dx1 - dx0) * (sy2 - sy0) - (dx2 - dx0) * (sy1 - sy0)) / denom;
  const m12 = ((dy1 - dy0) * (sy2 - sy0) - (dy2 - dy0) * (sy1 - sy0)) / denom;
  const m21 = ((sx1 - sx0) * (dx2 - dx0) - (sx2 - sx0) * (dx1 - dx0)) / denom;
  const m22 = ((sx1 - sx0) * (dy2 - dy0) - (sx2 - sx0) * (dy1 - dy0)) / denom;
  const tx = dx0 - m11 * sx0 - m21 * sy0;
  const ty = dy0 - m12 * sx0 - m22 * sy0;

  ctx.transform(m11, m12, m21, m22, tx, ty);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

// ---------- Reusable module-scope math helpers (zero GC inside render loop) ----------
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vMid = new THREE.Vector3();
const _vTip = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _localHit = new THREE.Vector3();
const AVG_FACE_WIDTH_CM = 14.5; // Average adult bizygomatic breadth (234 <-> 454)

// ---------- 2D Software Fallback for the 468-vertex canonical face mesh ----------
class Face2DFallback {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.view = { orbitX: 0.08, orbitY: -0.22, zoom: 1.0 };
    this.lastDrawArgs = null;
    attachOrbitControls2D(canvas, this.view, () => {
      if (this.lastDrawArgs) this.draw(this.lastDrawArgs);
    });
  }

  resetView() {
    this.view.orbitX = 0.08;
    this.view.orbitY = -0.22;
    this.view.zoom = 1.0;
    if (this.lastDrawArgs) this.draw(this.lastDrawArgs);
  }

  draw(args) {
    this.lastDrawArgs = args;
    const dpr = syncCanvasDPR(this.canvas);
    if (!dpr || !this.ctx) return;

    const {
      positions,
      uvs,
      texCanvas,
      hasTexture,
      hasLive468,
      mode,
      accentHex,
      leftEyeHex,
      rightEyeHex,
      vectorHex,
      yaw,
      pitch,
      roll,
      gaze,
    } = args;

    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    const bg = ctx.createRadialGradient(
      cw * 0.5,
      ch * 0.45,
      Math.min(cw, ch) * 0.08,
      cw * 0.5,
      ch * 0.5,
      Math.max(cw, ch) * 0.68
    );
    bg.addColorStop(0, '#0c1c2c');
    bg.addColorStop(1, '#040a10');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);

    const scale = Math.min(cw, ch) * 0.36 * this.view.zoom;
    const headRx = hasLive468 ? 0 : degToRad(pitch);
    const headRy = hasLive468 ? 0 : degToRad(yaw);
    const headRz = hasLive468 ? 0 : degToRad(roll);

    const transform3d = (pt) => {
      const local = rotatePoint(pt, headRx, headRy, headRz);
      return rotatePoint(local, this.view.orbitX, this.view.orbitY, 0);
    };
    const project3d = (pt) => projectPoint(transform3d(pt), cw, ch, scale);

    // Reference ring
    ctx.strokeStyle = 'rgba(130, 165, 184, 0.14)';
    ctx.lineWidth = Math.max(0.8, dpr * 0.75);
    ctx.beginPath();
    ctx.arc(cw * 0.5, ch * 0.5, Math.min(cw, ch) * 0.43, 0, Math.PI * 2);
    ctx.stroke();

    const tw = texCanvas?.width || 256;
    const th = texCanvas?.height || 256;

    // Transform all 468 vertices (note: flip Y back for Canvas 2D Y-down)
    const tx = new Float32Array(CANONICAL_VERTEX_COUNT);
    const ty = new Float32Array(CANONICAL_VERTEX_COUNT);
    const wz = new Float32Array(CANONICAL_VERTEX_COUNT);
    const wx = new Float32Array(CANONICAL_VERTEX_COUNT);
    const wy = new Float32Array(CANONICAL_VERTEX_COUNT);

    for (let i = 0; i < CANONICAL_VERTEX_COUNT; i++) {
      const o = i * 3;
      const w3 = transform3d([positions[o], -positions[o + 1], -positions[o + 2]]);
      const p2 = projectPoint(w3, cw, ch, scale);
      wx[i] = w3[0];
      wy[i] = w3[1];
      wz[i] = w3[2];
      tx[i] = p2.x;
      ty[i] = p2.y;
    }

    if (mode === 'points') {
      ctx.fillStyle = hexAlpha(accentHex, 0.92);
      const r = Math.max(1.2, 1.55 * dpr);
      for (let i = 0; i < CANONICAL_VERTEX_COUNT; i++) {
        ctx.beginPath();
        ctx.arc(tx[i], ty[i], r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (mode === 'wire') {
      ctx.strokeStyle = hexAlpha(accentHex, 0.72);
      ctx.lineWidth = Math.max(0.55, 0.65 * dpr);
      ctx.beginPath();
      for (let i = 0; i < CANONICAL_EDGE_INDICES.length; i += 2) {
        const a = CANONICAL_EDGE_INDICES[i];
        const b = CANONICAL_EDGE_INDICES[i + 1];
        ctx.moveTo(tx[a], ty[a]);
        ctx.lineTo(tx[b], ty[b]);
      }
      ctx.stroke();
    } else {
      const tris = [];
      for (let i = 0; i < TRIANGULATION.length; i += 3) {
        const a = TRIANGULATION[i];
        const b = TRIANGULATION[i + 1];
        const c = TRIANGULATION[i + 2];
        const avgZ = (wz[a] + wz[b] + wz[c]) / 3;
        const ux = wx[b] - wx[a], uy = wy[b] - wy[a], uz = wz[b] - wz[a];
        const vx = wx[c] - wx[a], vy = wy[c] - wy[a], vz = wz[c] - wz[a];
        const nx = uy * vz - uz * vy;
        const ny = uz * vx - ux * vz;
        const nz = ux * vy - uy * vx;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        const ndotl = clamp((nx * 0.28 - ny * 0.35 - nz * 0.9) / nLen, -1, 1);
        tris.push({ a, b, c, avgZ, ndotl });
      }
      tris.sort((t1, t2) => t2.avgZ - t1.avgZ);

      for (const { a, b, c, ndotl } of tris) {
        if (mode === 'texture' && hasTexture && texCanvas) {
          drawTexturedTriangle(
            ctx,
            texCanvas,
            uvs[a * 2] * tw,
            (1 - uvs[a * 2 + 1]) * th,
            uvs[b * 2] * tw,
            (1 - uvs[b * 2 + 1]) * th,
            uvs[c * 2] * tw,
            (1 - uvs[c * 2 + 1]) * th,
            tx[a], ty[a], tx[b], ty[b], tx[c], ty[c]
          );
          const shade = clamp((0.68 - ndotl) * 0.38, 0, 0.42);
          if (shade > 0.03) {
            ctx.beginPath();
            ctx.moveTo(tx[a], ty[a]);
            ctx.lineTo(tx[b], ty[b]);
            ctx.lineTo(tx[c], ty[c]);
            ctx.closePath();
            ctx.fillStyle = `rgba(3,10,18,${shade.toFixed(3)})`;
            ctx.fill();
          }
        } else {
          const bVal = Math.round(clamp(78 + ndotl * 92, 28, 210));
          ctx.beginPath();
          ctx.moveTo(tx[a], ty[a]);
          ctx.lineTo(tx[b], ty[b]);
          ctx.lineTo(tx[c], ty[c]);
          ctx.closePath();
          ctx.fillStyle =
            mode === 'clay'
              ? `rgb(${bVal}, ${Math.round(bVal * 0.98)}, ${Math.round(bVal * 0.96)})`
              : `rgb(${Math.round(bVal * 0.45)}, ${Math.round(bVal * 0.7)}, ${Math.round(bVal * 0.92)})`;
          ctx.fill();
        }
      }
    }

    // Eye dots & gaze ray (MediaPipe landmark indices: L eye ~468/386, R eye ~33/159)
    const le = [positions[386 * 3], -positions[386 * 3 + 1], -positions[386 * 3 + 2]];
    const re = [positions[159 * 3], -positions[159 * 3 + 1], -positions[159 * 3 + 2]];
    const mid = [(le[0] + re[0]) * 0.5, (le[1] + re[1]) * 0.5, (le[2] + re[2]) * 0.5];
    const gx = clamp((gaze?.dx || 0) * 1.45, -0.95, 0.95);
    const gy = clamp((gaze?.dy || 0) * 1.45, -0.75, 0.75);
    const pL = project3d(le);
    const pR = project3d(re);
    const pMid = project3d(mid);
    const pTip = project3d([mid[0] + gx, mid[1] + gy, mid[2] - 1.1]);

    const rEye = Math.max(2.0, 2.5 * dpr);
    ctx.fillStyle = hexAlpha(leftEyeHex, 0.9);
    ctx.beginPath();
    ctx.arc(pL.x, pL.y, rEye, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = hexAlpha(rightEyeHex, 0.9);
    ctx.beginPath();
    ctx.arc(pR.x, pR.y, rEye, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = hexAlpha(vectorHex, 0.95);
    ctx.lineWidth = Math.max(1.3, 1.8 * dpr);
    ctx.beginPath();
    ctx.moveTo(pMid.x, pMid.y);
    ctx.lineTo(pTip.x, pTip.y);
    ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(pTip.x, pTip.y, Math.max(2.2, 2.9 * dpr), 0, Math.PI * 2);
    ctx.fill();
  }
}

// ---------- Main Three.js WebGL Face3DRenderer with Auto Fallback ----------
export class Face3DRenderer {
  constructor(canvas, readoutEl = null) {
    this.fallbackCanvas = canvas;
    this.container = canvas?.parentElement || null;
    this.readoutEl = readoutEl;

    this.mode = 'texture'; // 'texture' | 'clay' | 'wire' | 'points'
    this.accentHex = '#22d3ee';
    this.leftEyeHex = '#22d3ee';
    this.rightEyeHex = '#38bdf8';
    this.vectorHex = '#22d3ee';
    this.showWireframe = false;

    this.smoothYaw = 0;
    this.smoothPitch = 0;
    this.smoothRoll = 0;
    this.lastPose = { yaw: 0, pitch: 0, roll: 0 };
    this.lastGaze = { dx: 0, dy: 0 };
    this.lastTracking = null;
    this.lastAnnotations = null;
    this.lastCropRect = null;
    this.lastSrcSize = { w: 0, h: 0 };
    this.hasTexture = false;
    this.hasLive468 = false;
    this.usingCanonical = true;
    this.contextLost = false;
    this.usingWebGL = false;

    // Shared 468-vertex buffers (used by both WebGL and 2D fallback)
    this.posArray = new Float32Array(CANONICAL_VERTICES);
    this.uvArray = new Float32Array(CANONICAL_UVS);

    // Detect WebGL capability & software GL
    const probe = detectSoftwareWebGL();
    this.isSoftwareGl = probe.isSoftware;

    // Offscreen square face texture buffer
    const texSize = this.isSoftwareGl ? 256 : 512;
    this.texCanvas = document.createElement('canvas');
    this.texCanvas.width = texSize;
    this.texCanvas.height = texSize;
    this.texCtx = this.texCanvas.getContext('2d');

    // Always instantiate 2D fallback ready to take over instantly
    this.fallback2d = new Face2DFallback(this.fallbackCanvas);

    // Initialize Three.js WebGL renderer when supported
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.controls = null;
    this.headGroup = null;
    this.faceMesh = null;
    this.wireLines = null;
    this.pointCloud = null;
    this.faceGeo = null;
    this.posAttr = null;
    this.uvAttr = null;
    this.videoTex = null;
    this.matTexture = null;
    this.matClay = null;
    this.matWireCore = null;
    this.matWire = null;
    this.matPoints = null;
    this.pointSpriteTex = null;
    this.leftEyeDot = null;
    this.rightEyeDot = null;
    this.gazeLine = null;
    this.gazeTip = null;
    this.gazePositions = new Float32Array(6);
    this.annotGroup = null;
    this.annotLineGeo = null;
    this.annotLineMat = null;
    this.annotLines = null;
    this.annotDotGeo = null;
    this.annotDotMat = null;
    this.annotDotPool = [];
    this.webglCanvas = null;
    this._renderPending = false;
    this._renderBusy = false;
    this._renderDirty = false;
    this._frameId = 0;
    this.onSurfaceClick = null;
    this.onMeasure3D = null;
    this.matHitProxy = null;
    this._lastMeasureText = '';
    this.lastTexFrameTime = null;
    this.lastTexSrc = null;
    this.lastTexW = 0;
    this.lastTexH = 0;

    if (probe.supported && this.container) {
      try {
        this._initWebGL();
        this.usingWebGL = true;
        this.fallbackCanvas.hidden = true;
        this.webglCanvas.hidden = false;
      } catch (err) {
        console.warn('[Face3D] WebGL initialization failed, falling back to Canvas 2D:', err);
        this.usingWebGL = false;
        this.fallbackCanvas.hidden = false;
      }
    } else {
      this.usingWebGL = false;
      this.fallbackCanvas.hidden = false;
    }

    // Observe container resize (handles Expand / Fullscreen / orientation change cleanly)
    if (typeof ResizeObserver !== 'undefined' && this.container) {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.container);
    }

    this._applyModeVisuals();
    this._updateReadout();
  }

  _initWebGL() {
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x050d14, 1);

    this.webglCanvas = this.renderer.domElement;
    this.webglCanvas.className = 'face3d-webgl-canvas';
    this.webglCanvas.setAttribute('aria-label', 'Interactive WebGL 3D face mesh');
    this.container.appendChild(this.webglCanvas);

    // Graceful WebGL context loss / restore handling -> automatic Canvas 2D fallback
    this.webglCanvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
      this.usingWebGL = false;
      this.webglCanvas.hidden = true;
      this.fallbackCanvas.hidden = false;
      this._renderFallbackNow();
      this._updateReadout();
    });

    this.webglCanvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.usingWebGL = true;
      this.fallbackCanvas.hidden = true;
      this.webglCanvas.hidden = false;
      if (this.videoTex) this.videoTex.needsUpdate = true;
      this.resize();
      this._requestRender();
      this._updateReadout();
    });

    // Scene & Fog matching deep tactical navy background
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x050d14);
    this.scene.fog = new THREE.FogExp2(0x050d14, 0.08);

    // Zero-dependency procedural studio environment map for realistic PBR depth
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    pmrem.dispose();

    // Camera
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
    this.camera.position.set(0.55, 0.18, 3.65);

    // OrbitControls (touch pinch + drag + wheel zoom)
    this.controls = new OrbitControls(this.camera, this.webglCanvas);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 1.65;
    this.controls.maxDistance = 7.5;
    this.controls.target.set(0, 0, 0.15);
    this.controls.addEventListener('change', () => this._requestRender());

    // Studio 3-point warm/cool lighting rig
    const hemi = new THREE.HemisphereLight(0xaad8ff, 0x162230, 0.9);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff5e8, 1.55);
    keyLight.position.set(2.4, 2.8, 3.4);
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x7cc8ff, 0.65);
    fillLight.position.set(-2.6, 0.6, 2.0);
    this.scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x22d3ee, 0.85);
    rimLight.position.set(0.0, 2.2, -3.2);
    this.scene.add(rimLight);
    this.rimLight = rimLight;

    // Subtle tactical reference ring around head space
    const ringGeo = new THREE.RingGeometry(1.18, 1.195, 72);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = -1.08;
    this.scene.add(ring);
    this.refRing = ring;

    // Group holding face mesh, wireframe, points, eyes, gaze ray, annotations
    this.headGroup = new THREE.Group();
    this.scene.add(this.headGroup);

    // Build real MediaPipe 468-vertex / 898-triangle BufferGeometry
    this.faceGeo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.posArray, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.uvAttr = new THREE.BufferAttribute(this.uvArray, 2);
    this.uvAttr.setUsage(THREE.DynamicDrawUsage);
    this.faceGeo.setAttribute('position', this.posAttr);
    this.faceGeo.setAttribute('uv', this.uvAttr);
    this.faceGeo.setIndex(new THREE.BufferAttribute(TRIANGULATION, 1));
    this.faceGeo.computeVertexNormals();
    this.faceGeo.computeBoundingSphere();

    // Live video crop CanvasTexture (SRGB + max anisotropy)
    this.videoTex = new THREE.CanvasTexture(this.texCanvas);
    this.videoTex.colorSpace = THREE.SRGBColorSpace;
    this.videoTex.minFilter = THREE.LinearFilter;
    this.videoTex.magFilter = THREE.LinearFilter;
    this.videoTex.generateMipmaps = false;
    this.videoTex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();

    // Materials for TEXTURE / CLAY / WIRE / POINTS modes
    this.matTexture = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.02,
      side: THREE.DoubleSide,
      envMapIntensity: 0.35,
    });

    this.matClay = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.56,
      metalness: 0.05,
      side: THREE.DoubleSide,
      envMapIntensity: 0.55,
    });

    this.matWireCore = new THREE.MeshStandardMaterial({
      color: 0x071522,
      roughness: 0.9,
      metalness: 0.0,
      transparent: true,
      opacity: 0.68,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      side: THREE.FrontSide,
    });

    // Invisible double-sided hit proxy keeps raycasting working cleanly in POINTS mode
    this.matHitProxy = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.faceMesh = new THREE.Mesh(this.faceGeo, this.matClay);
    this.headGroup.add(this.faceMesh);

    // Raycast tap/click directly onto the 3D face mesh (distinguishes tap from orbit drag)
    this._attachSurfaceRaycast();

    // Wireframe LineSegments sharing the exact same live posAttr buffer (zero copy!)
    this.wireGeo = new THREE.BufferGeometry();
    this.wireGeo.setAttribute('position', this.posAttr);
    this.wireGeo.setIndex(new THREE.BufferAttribute(CANONICAL_EDGE_INDICES, 1));
    this.matWire = new THREE.LineBasicMaterial({
      color: new THREE.Color(this.accentHex),
      transparent: true,
      opacity: 0.85,
    });
    this.wireLines = new THREE.LineSegments(this.wireGeo, this.matWire);
    this.wireLines.renderOrder = 2;
    this.headGroup.add(this.wireLines);

    // 468-point tactical landmark cloud sharing the exact same posAttr buffer
    this.pointSpriteTex = createPointSpriteTexture();
    this.matPoints = new THREE.PointsMaterial({
      color: new THREE.Color(this.accentHex),
      size: 0.052,
      map: this.pointSpriteTex,
      transparent: true,
      alphaTest: 0.12,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.pointCloud = new THREE.Points(this.faceGeo, this.matPoints);
    this.pointCloud.renderOrder = 3;
    this.headGroup.add(this.pointCloud);

    // Eye marker spheres + live 3D gaze vector ray
    const eyeSphereGeo = new THREE.SphereGeometry(0.036, 12, 12);
    this.matLeftEye = new THREE.MeshBasicMaterial({ color: new THREE.Color(this.leftEyeHex) });
    this.matRightEye = new THREE.MeshBasicMaterial({ color: new THREE.Color(this.rightEyeHex) });
    this.leftEyeDot = new THREE.Mesh(eyeSphereGeo, this.matLeftEye);
    this.rightEyeDot = new THREE.Mesh(eyeSphereGeo, this.matRightEye);
    this.headGroup.add(this.leftEyeDot, this.rightEyeDot);

    this.gazeGeo = new THREE.BufferGeometry();
    this.gazePositionsAttr = new THREE.BufferAttribute(this.gazePositions, 3);
    this.gazeGeo.setAttribute('position', this.gazePositionsAttr);
    this.matGazeLine = new THREE.LineBasicMaterial({ color: new THREE.Color(this.vectorHex) });
    this.gazeLine = new THREE.Line(this.gazeGeo, this.matGazeLine);
    this.headGroup.add(this.gazeLine);

    const tipGeo = new THREE.SphereGeometry(0.042, 12, 12);
    this.matGazeTip = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
    this.gazeTip = new THREE.Mesh(tipGeo, this.matGazeTip);
    this.headGroup.add(this.gazeTip);

    // Custom user annotation group (projected points & measurement lines)
    this.annotGroup = new THREE.Group();
    this.headGroup.add(this.annotGroup);
    this.annotLineGeo = new THREE.BufferGeometry();
    this.annotLineMat = new THREE.LineBasicMaterial({ color: 0xfacc15 });
    this.annotLines = new THREE.LineSegments(this.annotLineGeo, this.annotLineMat);
    this.annotLines.renderOrder = 4;
    this.annotGroup.add(this.annotLines);
    this.annotDotGeo = new THREE.SphereGeometry(0.028, 10, 10);
    this.annotDotMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });

    this._syncEyeAndGazeObjects(this.lastGaze);
    this.resize();
  }

  _applyModeVisuals() {
    this.showWireframe = this.mode === 'wire';
    if (!this.usingWebGL || !this.faceMesh) return;

    if (this.mode === 'texture') {
      this.faceMesh.visible = true;
      if (this.hasTexture) {
        if (this.matTexture.map !== this.videoTex) {
          this.matTexture.map = this.videoTex;
          this.matTexture.needsUpdate = true;
        }
        this.faceMesh.material = this.matTexture;
      } else {
        // Before any video frame is loaded, show crisp sculpted canonical clay
        this.faceMesh.material = this.matClay;
      }
      this.wireLines.visible = !this.hasTexture;
      this.matWire.opacity = this.hasTexture ? 0.25 : 0.16;
      this.pointCloud.visible = false;
    } else if (this.mode === 'clay') {
      this.faceMesh.visible = true;
      this.faceMesh.material = this.matClay;
      this.wireLines.visible = false;
      this.pointCloud.visible = false;
    } else if (this.mode === 'wire') {
      this.faceMesh.visible = true;
      this.faceMesh.material = this.matWireCore;
      this.wireLines.visible = true;
      this.matWire.opacity = 0.88;
      this.pointCloud.visible = false;
    } else if (this.mode === 'points') {
      // Keep faceMesh invisible in color/depth buffers so Raycaster still hits it
      this.faceMesh.visible = true;
      this.faceMesh.material = this.matHitProxy;
      this.wireLines.visible = true;
      this.matWire.opacity = 0.18;
      this.pointCloud.visible = true;
    }
  }

  setOnSurfaceClick(cb) {
    this.onSurfaceClick = typeof cb === 'function' ? cb : null;
  }

  setOnMeasure3D(cb) {
    this.onMeasure3D = typeof cb === 'function' ? cb : null;
  }

  getActiveCanvas() {
    if (this.usingWebGL && this.webglCanvas) return this.webglCanvas;
    return this.canvas;
  }

  _getCmPerUnit() {
    // MediaPipe landmarks 234 (left cheek/tragus) and 454 (right cheek/tragus) ≈ 14.5 cm
    const p = this.posArray;
    const dx = p[454 * 3] - p[234 * 3];
    const dy = p[454 * 3 + 1] - p[234 * 3 + 1];
    const dz = p[454 * 3 + 2] - p[234 * 3 + 2];
    const cheekSpan = Math.hypot(dx, dy, dz);
    if (cheekSpan > 0.2) return AVG_FACE_WIDTH_CM / cheekSpan;
    return 9.8;
  }

  _attachSurfaceRaycast() {
    if (!this.webglCanvas) return;
    let downX = 0;
    let downY = 0;
    let downTime = 0;
    let activePointers = 0;

    this.webglCanvas.addEventListener('pointerdown', (e) => {
      activePointers++;
      if (activePointers === 1) {
        downX = e.clientX;
        downY = e.clientY;
        downTime = performance.now();
      }
    });

    this.webglCanvas.addEventListener('pointercancel', () => {
      activePointers = Math.max(0, activePointers - 1);
    });

    this.webglCanvas.addEventListener('pointerup', (e) => {
      const wasSingle = activePointers === 1;
      activePointers = Math.max(0, activePointers - 1);
      if (!wasSingle || !this.onSurfaceClick || !this.usingWebGL || !this.faceMesh) return;

      const moveDist = Math.hypot(e.clientX - downX, e.clientY - downY);
      const elapsed = performance.now() - downTime;
      if (moveDist > 6 || elapsed > 450) return;

      const rect = this.webglCanvas.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      _ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      _raycaster.setFromCamera(_ndc, this.camera);
      const hits = _raycaster.intersectObject(this.faceMesh, false);
      if (!hits || hits.length === 0) return;

      const hit = hits[0];
      // Convert hit point to headGroup local coordinates
      _localHit.copy(hit.point);
      this.headGroup.worldToLocal(_localHit);

      // Find nearest landmark vertex among the intersected triangle's 3 vertices
      let anchorIdx = -1;
      if (hit.face) {
        const candidates = [hit.face.a, hit.face.b, hit.face.c];
        let bestD2 = Infinity;
        for (let i = 0; i < 3; i++) {
          const idx = candidates[i];
          const o = idx * 3;
          const dx = this.posArray[o] - _localHit.x;
          const dy = this.posArray[o + 1] - _localHit.y;
          const dz = this.posArray[o + 2] - _localHit.z;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < bestD2) {
            bestD2 = d2;
            anchorIdx = idx;
          }
        }
      }

      // Compute normalized video frame coordinates from hit UV + current face crop rect
      let normX = null;
      let normY = null;
      if (hit.uv && this.lastCropRect && this.lastSrcSize.w > 0 && this.lastSrcSize.h > 0) {
        normX = clamp((this.lastCropRect.sx + hit.uv.x * this.lastCropRect.sw) / this.lastSrcSize.w, 0.01, 0.99);
        normY = clamp((this.lastCropRect.sy + (1 - hit.uv.y) * this.lastCropRect.sh) / this.lastSrcSize.h, 0.01, 0.99);
      } else if (this.lastTracking?.faceLandmarks468 && anchorIdx >= 0) {
        const o = anchorIdx * 3;
        normX = clamp(this.lastTracking.faceLandmarks468[o], 0.01, 0.99);
        normY = clamp(this.lastTracking.faceLandmarks468[o + 1], 0.01, 0.99);
      }

      const cmScale = this._getCmPerUnit();
      this.onSurfaceClick({
        anchorIdx,
        x: normX,
        y: normY,
        hit3d: { x: _localHit.x, y: _localHit.y, z: _localHit.z },
        cmScale,
        shiftKey: e.shiftKey,
      });
    });
  }

  _afterDraw(cb) {
    const gl = this.renderer?.getContext?.();
    if (!gl || typeof gl.fenceSync !== 'function') {
      this._frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.contextLost || !this.renderer) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this._frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this._frameId = window.setTimeout(cb, 80);
      }
    };
    this._frameId = window.setTimeout(poll, 5);
  }

  _requestRender() {
    if (!this.usingWebGL || !this.renderer || this.contextLost) {
      this._renderFallbackNow();
      return;
    }
    if (this._renderBusy) {
      this._renderDirty = true;
      return;
    }
    this._renderBusy = true;
    this._frameId = requestAnimationFrame(() => {
      this._renderDirty = false;
      if (!this.usingWebGL || !this.renderer || this.contextLost) {
        this._renderBusy = false;
        return;
      }
      if (this.controls) {
        const stillDamping = this.controls.update();
        if (stillDamping) this._renderDirty = true;
      }
      this.renderer.render(this.scene, this.camera);
      const done = () => {
        this._renderBusy = false;
        if (this._renderDirty) this._requestRender();
      };
      if (this.isSoftwareGl) this._afterDraw(done);
      else done();
    });
  }

  _renderFallbackNow() {
    this.fallback2d.draw({
      positions: this.posArray,
      uvs: this.uvArray,
      texCanvas: this.texCanvas,
      hasTexture: this.hasTexture,
      hasLive468: this.hasLive468,
      mode: this.mode,
      accentHex: this.accentHex,
      leftEyeHex: this.leftEyeHex,
      rightEyeHex: this.rightEyeHex,
      vectorHex: this.vectorHex,
      yaw: this.smoothYaw,
      pitch: this.smoothPitch,
      roll: this.smoothRoll,
      gaze: this.lastGaze,
    });
  }

  isWebGL() {
    return this.usingWebGL && !this.contextLost;
  }

  getMode() {
    return this.mode;
  }

  setMode(mode) {
    if (!FACE_3D_MODES.includes(mode)) return;
    this.mode = mode;
    this._applyModeVisuals();
    this._updateReadout();
    this._requestRender();
  }

  setWireframe(enabled) {
    this.setMode(enabled ? 'wire' : 'texture');
  }

  setColors({ accent, leftEye, rightEye, vector }) {
    if (accent) {
      this.accentHex = accent;
      if (this.matWire) this.matWire.color.set(accent);
      if (this.matPoints) this.matPoints.color.set(accent);
      if (this.refRing) this.refRing.material.color.set(accent);
      if (this.rimLight) this.rimLight.color.set(accent);
    }
    if (leftEye) {
      this.leftEyeHex = leftEye;
      if (this.matLeftEye) this.matLeftEye.color.set(leftEye);
    }
    if (rightEye) {
      this.rightEyeHex = rightEye;
      if (this.matRightEye) this.matRightEye.color.set(rightEye);
    }
    if (vector) {
      this.vectorHex = vector;
      if (this.matGazeLine) this.matGazeLine.color.set(vector);
    }
    this._requestRender();
  }

  resize() {
    if (!this.container) return;
    const rect = this.container.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    if (this.usingWebGL && this.renderer && this.camera) {
      const w = Math.floor(rect.width);
      const h = Math.floor(rect.height);
      this.camera.aspect = w / Math.max(1, h);
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h, false);
      this.webglCanvas.style.width = '100%';
      this.webglCanvas.style.height = '100%';
      this._requestRender();
    } else {
      this._renderFallbackNow();
    }
  }

  resetView() {
    if (this.usingWebGL && this.camera && this.controls) {
      this.camera.position.set(0.55, 0.18, 3.65);
      this.controls.target.set(0, 0, 0.15);
      this.controls.update();
      this._requestRender();
    } else {
      this.fallback2d.resetView();
    }
  }

  invalidateTexture() {
    this.lastTexFrameTime = null;
    this.lastTexSrc = null;
  }

  _updateTexture(sourceCanvas, srcW, srcH, tracking, frameTime = null) {
    if (!sourceCanvas || srcW < 16 || srcH < 16) return;
    // Skip expensive 2D draw + GPU texture upload if the video frame itself hasn't changed
    if (
      this.hasTexture &&
      frameTime !== null &&
      Number.isFinite(frameTime) &&
      this.lastTexFrameTime !== null &&
      Math.abs(frameTime - this.lastTexFrameTime) < 1e-4 &&
      this.lastTexSrc === sourceCanvas &&
      this.lastTexW === srcW &&
      this.lastTexH === srcH
    ) {
      return;
    }
    try {
      const rect = computeFaceCropRect(srcW, srcH, tracking);
      this.lastCropRect = rect;
      this.lastSrcSize = { w: srcW, h: srcH };
      this.texCtx.drawImage(
        sourceCanvas,
        rect.sx,
        rect.sy,
        rect.sw,
        rect.sh,
        0,
        0,
        this.texCanvas.width,
        this.texCanvas.height
      );
      const wasNoTex = !this.hasTexture;
      this.hasTexture = true;
      this.lastTexFrameTime = Number.isFinite(frameTime) ? frameTime : null;
      this.lastTexSrc = sourceCanvas;
      this.lastTexW = srcW;
      this.lastTexH = srcH;
      if (this.videoTex) this.videoTex.needsUpdate = true;
      if (wasNoTex) this._applyModeVisuals();
    } catch {
      this.hasTexture = false;
    }
  }

  _updateGeometryFromLandmarks(lm468, srcW, srcH, rect) {
    // Compute face bounding box in aspect-corrected units for stable framing
    const aspect = srcW > 0 && srcH > 0 ? srcW / srcH : 1;
    const yScale = 1 / Math.max(0.2, aspect);

    let minX = 1e9, maxX = -1e9;
    let minY = 1e9, maxY = -1e9;
    let minZ = 1e9, maxZ = -1e9;

    for (let i = 0; i < 468; i++) {
      const o = i * 3;
      const lx = lm468[o];
      const ly = lm468[o + 1] * yScale;
      const lz = lm468[o + 2];
      if (lx < minX) minX = lx;
      if (lx > maxX) maxX = lx;
      if (ly < minY) minY = ly;
      if (ly > maxY) maxY = ly;
      if (lz < minZ) minZ = lz;
      if (lz > maxZ) maxZ = lz;
    }

    const span = Math.max(1e-4, maxX - minX, maxY - minY);
    const scale = 1.85 / span;
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const cz = (minZ + maxZ) * 0.5;

    const pos = this.posArray;
    const uv = this.uvArray;
    const hasRect = Boolean(rect && rect.sw > 1 && rect.sh > 1 && srcW > 0 && srcH > 0);

    for (let i = 0; i < 468; i++) {
      const o = i * 3;
      const rawX = lm468[o];
      const rawY = lm468[o + 1];
      const rawZ = lm468[o + 2];

      // Convert MediaPipe normalized coords (+Y down, +Z into screen) -> Three.js (+Y up, +Z toward viewer)
      pos[o] = (rawX - cx) * scale;
      pos[o + 1] = -(rawY * yScale - cy) * scale;
      pos[o + 2] = -(rawZ - cz) * scale;

      if (hasRect) {
        const u = clamp((rawX * srcW - rect.sx) / rect.sw, 0.002, 0.998);
        const v = clamp(1.0 - (rawY * srcH - rect.sy) / rect.sh, 0.002, 0.998);
        uv[i * 2] = u;
        uv[i * 2 + 1] = v;
      }
    }

    this.hasLive468 = true;
    this.usingCanonical = false;

    if (this.posAttr) this.posAttr.needsUpdate = true;
    if (this.uvAttr && hasRect) this.uvAttr.needsUpdate = true;
    if (this.faceGeo) {
      this.faceGeo.computeVertexNormals();
      this.faceGeo.computeBoundingSphere();
    }
  }

  _restoreCanonicalGeometry() {
    if (this.usingCanonical && !this.hasLive468) return;
    this.posArray.set(CANONICAL_VERTICES);
    this.uvArray.set(CANONICAL_UVS);
    this.hasLive468 = false;
    this.usingCanonical = true;
    if (this.posAttr) this.posAttr.needsUpdate = true;
    if (this.uvAttr) this.uvAttr.needsUpdate = true;
    if (this.faceGeo) {
      this.faceGeo.computeVertexNormals();
      this.faceGeo.computeBoundingSphere();
    }
  }

  _syncEyeAndGazeObjects(gaze) {
    if (!this.usingWebGL || !this.leftEyeDot) return;
    const p = this.posArray;
    // Left eye upper/inner midpoint proxy (MediaPipe 386 & 374), Right eye (159 & 145)
    _vA.set(
      (p[386 * 3] + p[374 * 3]) * 0.5,
      (p[386 * 3 + 1] + p[374 * 3 + 1]) * 0.5,
      (p[386 * 3 + 2] + p[374 * 3 + 2]) * 0.5 + 0.04
    );
    _vB.set(
      (p[159 * 3] + p[145 * 3]) * 0.5,
      (p[159 * 3 + 1] + p[145 * 3 + 1]) * 0.5,
      (p[159 * 3 + 2] + p[145 * 3 + 2]) * 0.5 + 0.04
    );
    this.leftEyeDot.position.copy(_vA);
    this.rightEyeDot.position.copy(_vB);

    _vMid.addVectors(_vA, _vB).multiplyScalar(0.5);
    const gx = clamp((gaze?.dx || 0) * 1.45, -0.95, 0.95);
    const gy = clamp(-(gaze?.dy || 0) * 1.45, -0.75, 0.75);
    _vTip.set(_vMid.x + gx, _vMid.y + gy, _vMid.z + 1.05);

    this.gazePositions[0] = _vMid.x;
    this.gazePositions[1] = _vMid.y;
    this.gazePositions[2] = _vMid.z;
    this.gazePositions[3] = _vTip.x;
    this.gazePositions[4] = _vTip.y;
    this.gazePositions[5] = _vTip.z;
    this.gazePositionsAttr.needsUpdate = true;
    this.gazeTip.position.copy(_vTip);
  }

  _syncAnnotations3D(annotations) {
    if (!this.usingWebGL || !this.annotGroup) return;
    if (!annotations || annotations.visible === false) {
      this.annotGroup.visible = false;
      if (this._lastMeasureText !== '') {
        this._lastMeasureText = '';
        this.onMeasure3D?.('');
      }
      return;
    }

    const { points = [], lines = [] } = annotations;
    if (points.length === 0) {
      this.annotGroup.visible = false;
      if (this._lastMeasureText !== '') {
        this._lastMeasureText = '';
        this.onMeasure3D?.('');
      }
      return;
    }
    this.annotGroup.visible = true;

    const rect = this.lastCropRect;
    const sw = this.lastSrcSize.w;
    const sh = this.lastSrcSize.h;
    const posById = new Map();
    const cmScale = this._getCmPerUnit();

    // Ensure dot pool matches point count
    while (this.annotDotPool.length < points.length) {
      const m = new THREE.Mesh(this.annotDotGeo, this.annotDotMat);
      m.renderOrder = 5;
      this.annotGroup.add(m);
      this.annotDotPool.push(m);
    }

    for (let i = 0; i < this.annotDotPool.length; i++) {
      const dot = this.annotDotPool[i];
      if (i >= points.length) {
        dot.visible = false;
        continue;
      }
      const pt = points[i];
      let px = 0;
      let py = 0;
      let pz = 0;

      if (Number.isInteger(pt.anchorIdx) && pt.anchorIdx >= 0 && pt.anchorIdx < 468) {
        // Locked directly to real 468-landmark vertex — moves perfectly with head & expressions
        const o = pt.anchorIdx * 3;
        px = this.posArray[o];
        py = this.posArray[o + 1];
        pz = this.posArray[o + 2] + 0.04;
      } else if (rect && sw > 0 && sh > 0) {
        // Nearest face vertex in UV space fallback
        const uNorm = clamp((pt.x * sw - rect.sx) / rect.sw, 0, 1);
        const vNorm = clamp(1.0 - (pt.y * sh - rect.sy) / rect.sh, 0, 1);
        let bestIdx = 1;
        let bestD2 = Infinity;
        const uv = this.uvArray;
        for (let v = 0; v < 468; v++) {
          const du = uv[v * 2] - uNorm;
          const dv = uv[v * 2 + 1] - vNorm;
          const d2 = du * du + dv * dv;
          if (d2 < bestD2) {
            bestD2 = d2;
            bestIdx = v;
          }
        }
        const o = bestIdx * 3;
        px = this.posArray[o];
        py = this.posArray[o + 1];
        pz = this.posArray[o + 2] + 0.04;
      } else if (Number.isFinite(pt.x3) && Number.isFinite(pt.y3) && Number.isFinite(pt.z3)) {
        px = pt.x3;
        py = pt.y3;
        pz = pt.z3 + 0.04;
      } else {
        dot.visible = false;
        continue;
      }

      // Write live 3D coordinates back so 2D overlay can display real 3D distances/angles
      pt.x3 = px;
      pt.y3 = py;
      pt.z3 = pz - 0.04;
      pt.cmScale = cmScale;

      dot.position.set(px, py, pz);
      dot.visible = true;
      posById.set(pt.id, [px, py, pz]);
    }

    let latestMeasure = '';
    if (lines.length > 0) {
      const segData = [];
      for (const ln of lines) {
        const a = posById.get(ln.a);
        const b = posById.get(ln.b);
        if (!a || !b) continue;
        segData.push(a[0], a[1], a[2], b[0], b[1], b[2]);

        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const dz = b[2] - a[2];
        const distUnits = Math.hypot(dx, dy, dz);
        const distCm = distUnits * cmScale;
        const horiz = Math.max(1e-5, Math.hypot(dx, dz));
        const elevDeg = (Math.atan2(dy, horiz) * 180) / Math.PI;
        ln.dist3dCm = distCm;
        ln.angle3dDeg = elevDeg;
        latestMeasure = `P${ln.a}–P${ln.b}: ${distCm.toFixed(2)} cm · ${elevDeg.toFixed(1)}°`;
      }
      this.annotLineGeo.setAttribute('position', new THREE.Float32BufferAttribute(segData, 3));
      this.annotLines.visible = segData.length > 0;
    } else {
      this.annotLines.visible = false;
      const last = points[points.length - 1];
      if (last && Number.isFinite(last.x3)) {
        const anchorTag = Number.isInteger(last.anchorIdx) && last.anchorIdx >= 0 ? `#${last.anchorIdx}` : '';
        latestMeasure = `${last.label}${anchorTag}: (${last.x3.toFixed(2)}, ${last.y3.toFixed(2)}, ${last.z3.toFixed(2)})`;
      }
    }

    if (latestMeasure !== this._lastMeasureText) {
      this._lastMeasureText = latestMeasure;
      this.onMeasure3D?.(latestMeasure);
    }
  }

  _updateReadout() {
    if (!this.readoutEl) return;
    const engineTag = !this.isWebGL()
      ? '2D·FB'
      : this.hasLive468
        ? '3D·468'
        : 'CAN·468';
    const modeTag =
      this.mode === 'texture'
        ? 'TEX'
        : this.mode === 'clay'
          ? 'CLAY'
          : this.mode === 'wire'
            ? 'WIRE'
            : 'PTS';
    this.readoutEl.textContent =
      `${engineTag} ${modeTag} · Y ${this.smoothYaw.toFixed(1)}° · P ${this.smoothPitch.toFixed(1)}° · R ${this.smoothRoll.toFixed(1)}°`;
  }

  render(pose = null, gaze = null, sourceCanvas = null, srcW = 0, srcH = 0, tracking = null, annotations = null, frameTime = null) {
    const p = pose || this.lastPose;
    const g = gaze || this.lastGaze;
    this.lastPose = p;
    this.lastGaze = g;
    if (tracking !== null) this.lastTracking = tracking;
    if (annotations !== null) this.lastAnnotations = annotations;

    this.smoothYaw += ((p.yaw || 0) - this.smoothYaw) * 0.25;
    this.smoothPitch += ((p.pitch || 0) - this.smoothPitch) * 0.25;
    this.smoothRoll += ((p.roll || 0) - this.smoothRoll) * 0.25;

    if (sourceCanvas && srcW > 0 && srcH > 0) {
      this._updateTexture(sourceCanvas, srcW, srcH, this.lastTracking, frameTime);
    }

    const lm468 = this.lastTracking?.faceLandmarks468;
    if (lm468 && lm468.length >= 468 * 3) {
      const w = srcW > 0 ? srcW : this.lastSrcSize.w;
      const h = srcH > 0 ? srcH : this.lastSrcSize.h;
      this._updateGeometryFromLandmarks(lm468, w, h, this.lastCropRect);
      if (this.headGroup) {
        this.headGroup.rotation.set(0, 0, 0);
      }
    } else {
      this._restoreCanonicalGeometry();
      if (this.headGroup) {
        // Apply estimated head pose rotation when no real 468-point mesh is active
        this.headGroup.rotation.set(
          degToRad(this.smoothPitch),
          degToRad(this.smoothYaw),
          degToRad(-this.smoothRoll),
          'YXZ'
        );
      }
    }

    this._syncEyeAndGazeObjects(g);
    this._syncAnnotations3D(this.lastAnnotations);
    this._updateReadout();
    this._requestRender();
  }

  exportOBJ(name = 'GazeFaceMesh') {
    const pos = this.posArray && this.posArray.length >= CANONICAL_VERTEX_COUNT * 3
      ? this.posArray
      : CANONICAL_VERTICES;
    const uvs = this.uvArray && this.uvArray.length >= CANONICAL_VERTEX_COUNT * 2
      ? this.uvArray
      : CANONICAL_UVS;

    // Ensure up-to-date smooth vertex normals for OBJ export
    let normals = null;
    if (this.faceGeo?.attributes?.normal) {
      this.faceGeo.computeVertexNormals();
      normals = this.faceGeo.attributes.normal.array;
    } else {
      normals = new Float32Array(CANONICAL_VERTEX_COUNT * 3);
      for (let i = 0; i < TRIANGULATION.length; i += 3) {
        const a = TRIANGULATION[i] * 3;
        const b = TRIANGULATION[i + 1] * 3;
        const c = TRIANGULATION[i + 2] * 3;
        const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
        const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
        const nx = uy * vz - uz * vy;
        const ny = uz * vx - ux * vz;
        const nz = ux * vy - uy * vx;
        normals[a] += nx; normals[a + 1] += ny; normals[a + 2] += nz;
        normals[b] += nx; normals[b + 1] += ny; normals[b + 2] += nz;
        normals[c] += nx; normals[c + 1] += ny; normals[c + 2] += nz;
      }
      for (let i = 0; i < CANONICAL_VERTEX_COUNT; i++) {
        const o = i * 3;
        const len = Math.hypot(normals[o], normals[o + 1], normals[o + 2]) || 1;
        normals[o] /= len; normals[o + 1] /= len; normals[o + 2] /= len;
      }
    }

    const lines = [
      `# Gaze Overlay Studio 3D Face Mesh (${this.hasLive468 ? 'Live 468 Landmarks' : 'Canonical Model'})`,
      `# Vertices: ${CANONICAL_VERTEX_COUNT} | Triangles: ${TRIANGULATION.length / 3}`,
      `o ${name}`,
    ];

    for (let i = 0; i < CANONICAL_VERTEX_COUNT; i++) {
      const o = i * 3;
      lines.push(`v ${pos[o].toFixed(6)} ${pos[o + 1].toFixed(6)} ${pos[o + 2].toFixed(6)}`);
    }
    for (let i = 0; i < CANONICAL_VERTEX_COUNT; i++) {
      const o = i * 2;
      lines.push(`vt ${uvs[o].toFixed(6)} ${uvs[o + 1].toFixed(6)}`);
    }
    for (let i = 0; i < CANONICAL_VERTEX_COUNT; i++) {
      const o = i * 3;
      lines.push(`vn ${normals[o].toFixed(6)} ${normals[o + 1].toFixed(6)} ${normals[o + 2].toFixed(6)}`);
    }
    for (let i = 0; i < TRIANGULATION.length; i += 3) {
      const a = TRIANGULATION[i] + 1;
      const b = TRIANGULATION[i + 1] + 1;
      const c = TRIANGULATION[i + 2] + 1;
      lines.push(`f ${a}/${a}/${a} ${b}/${b}/${b} ${c}/${c}/${c}`);
    }
    return lines.join('\n') + '\n';
  }

  dispose() {
    cancelAnimationFrame(this._frameId);
    clearTimeout(this._frameId);
    if (this.resizeObserver) this.resizeObserver.disconnect();
    if (this.controls) this.controls.dispose();
    if (this.faceGeo) this.faceGeo.dispose();
    if (this.wireGeo) this.wireGeo.dispose();
    if (this.gazeGeo) this.gazeGeo.dispose();
    if (this.annotLineGeo) this.annotLineGeo.dispose();
    if (this.annotDotGeo) this.annotDotGeo.dispose();
    if (this.videoTex) this.videoTex.dispose();
    if (this.pointSpriteTex) this.pointSpriteTex.dispose();
    if (this.envRT) this.envRT.dispose();
    if (this.matTexture) this.matTexture.dispose();
    if (this.matClay) this.matClay.dispose();
    if (this.matWireCore) this.matWireCore.dispose();
    if (this.matHitProxy) this.matHitProxy.dispose();
    if (this.matWire) this.matWire.dispose();
    if (this.matPoints) this.matPoints.dispose();
    if (this.renderer) this.renderer.dispose();
  }
}

// ---------- Realistic Image-Textured 3D Eye Model Renderer (Canvas 2D) ----------
export class Eye3DRenderer {
  constructor(canvas, readoutEl = null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.readoutEl = readoutEl;
    this.view = { orbitX: 0.08, orbitY: -0.18, zoom: 1.05 };
    this.accentHex = '#22d3ee';
    this.vectorHex = '#22d3ee';
    this.smoothGX = 0;
    this.smoothGY = 0;
    this.smoothOpen = 1;
    this.lastGaze = { dx: 0, dy: 0 };
    this.lastEar = 0.3;
    this.lastBlink = false;
    this.hasTexture = false;

    this.eyeTex = document.createElement('canvas');
    this.eyeTex.width = 128;
    this.eyeTex.height = 128;
    this.eyeTexCtx = this.eyeTex.getContext('2d');

    attachOrbitControls2D(canvas, this.view, () =>
      this.render(this.lastGaze, this.lastEar, this.lastBlink)
    );
  }

  setColors({ accent, vector }) {
    if (accent) this.accentHex = accent;
    if (vector) this.vectorHex = vector;
  }

  resetView() {
    this.view.orbitX = 0.08;
    this.view.orbitY = -0.18;
    this.view.zoom = 1.05;
    this.render(this.lastGaze, this.lastEar, this.lastBlink);
  }

  _updateEyeTexture(sourceCanvas, srcW, srcH, tracking) {
    if (!sourceCanvas || srcW < 16 || srcH < 16 || !tracking) return;
    const anchor = tracking.leftEye || tracking.eye || tracking.rightEye;
    if (!anchor) return;
    try {
      let patchSize = Math.min(srcW, srcH) * 0.14;
      if (tracking.leftEye && tracking.rightEye) {
        const ipd = Math.hypot(
          (tracking.rightEye.x - tracking.leftEye.x) * srcW,
          (tracking.rightEye.y - tracking.leftEye.y) * srcH
        );
        if (ipd > 10) patchSize = ipd * 0.56;
      }
      patchSize = clamp(patchSize, 24, Math.min(srcW, srcH) * 0.45);
      const sx = clamp(anchor.x * srcW - patchSize * 0.5, 0, Math.max(0, srcW - patchSize));
      const sy = clamp(anchor.y * srcH - patchSize * 0.5, 0, Math.max(0, srcH - patchSize));

      this.eyeTexCtx.drawImage(
        sourceCanvas,
        sx,
        sy,
        patchSize,
        patchSize,
        0,
        0,
        this.eyeTex.width,
        this.eyeTex.height
      );
      this.hasTexture = true;
    } catch {
      this.hasTexture = false;
    }
  }

  render(gaze = null, ear = 0.3, isBlink = false, sourceCanvas = null, srcW = 0, srcH = 0, tracking = null) {
    const dpr = syncCanvasDPR(this.canvas);
    if (!dpr) return;

    const g = gaze || this.lastGaze;
    this.lastGaze = g;
    this.lastEar = Number.isFinite(ear) ? ear : 0.3;
    this.lastBlink = Boolean(isBlink);

    if (sourceCanvas && srcW > 0 && srcH > 0 && tracking) {
      this._updateEyeTexture(sourceCanvas, srcW, srcH, tracking);
    }

    const targetGX = clamp((g.dx || 0) * 1.9, -0.78, 0.78);
    const targetGY = clamp((g.dy || 0) * 1.9, -0.62, 0.62);
    const targetOpen = this.lastBlink ? 0.08 : clamp((this.lastEar - 0.14) / 0.22, 0.15, 1.0);

    this.smoothGX += (targetGX - this.smoothGX) * 0.28;
    this.smoothGY += (targetGY - this.smoothGY) * 0.28;
    this.smoothOpen += (targetOpen - this.smoothOpen) * 0.32;

    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    const bg = ctx.createRadialGradient(cw * 0.5, ch * 0.45, Math.min(cw, ch) * 0.06, cw * 0.5, ch * 0.5, Math.max(cw, ch) * 0.65);
    bg.addColorStop(0, '#0c1c2c');
    bg.addColorStop(1, '#040a10');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);

    const scale = Math.min(cw, ch) * 0.36 * this.view.zoom;
    const eyeRx = this.smoothGY * 0.72;
    const eyeRy = this.smoothGX * 0.85;

    const projectEye = (pt) => {
      const local = rotatePoint(pt, eyeRx, eyeRy, 0);
      const orbited = rotatePoint(local, this.view.orbitX, this.view.orbitY, 0);
      return projectPoint(orbited, cw, ch, scale, 3.8);
    };
    const projectOrbit = (pt) => {
      const orbited = rotatePoint(pt, this.view.orbitX, this.view.orbitY, 0);
      return projectPoint(orbited, cw, ch, scale, 3.8);
    };

    const center = projectOrbit([0, 0, 0]);
    const sphereR = scale * 0.96;

    const scleraGrad = ctx.createRadialGradient(
      center.x - sphereR * 0.28,
      center.y - sphereR * 0.28,
      sphereR * 0.08,
      center.x,
      center.y,
      sphereR
    );
    scleraGrad.addColorStop(0, '#f4f7fb');
    scleraGrad.addColorStop(0.55, '#cbd5e1');
    scleraGrad.addColorStop(0.84, '#64748b');
    scleraGrad.addColorStop(1, '#1e293b');
    ctx.fillStyle = scleraGrad;
    ctx.beginPath();
    ctx.arc(center.x, center.y, sphereR, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(center.x, center.y, sphereR, 0, Math.PI * 2);
    ctx.clip();
    ctx.strokeStyle = 'rgba(185, 72, 72, 0.16)';
    ctx.lineWidth = Math.max(0.6, 0.7 * dpr);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.2;
      const sx = center.x + Math.cos(a) * sphereR * 1.02;
      const sy = center.y + Math.sin(a) * sphereR * 1.02;
      const mx = center.x + Math.cos(a + 0.12) * sphereR * 0.78;
      const my = center.y + Math.sin(a + 0.12) * sphereR * 0.78;
      const ex = center.x + Math.cos(a - 0.06) * sphereR * 0.56;
      const ey = center.y + Math.sin(a - 0.06) * sphereR * 0.56;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(mx, my, ex, ey);
      ctx.stroke();
    }

    ctx.strokeStyle = hexAlpha(this.accentHex, 0.14);
    ctx.lineWidth = Math.max(0.6, 0.7 * dpr);
    for (let j = 0; j < 6; j++) {
      const th = (j / 6) * Math.PI * 2;
      ctx.beginPath();
      for (let i = 0; i <= 18; i++) {
        const phi = (i / 18) * Math.PI;
        const p = projectEye([
          Math.sin(phi) * Math.cos(th) * 0.95,
          Math.cos(phi) * 0.95,
          Math.sin(phi) * Math.sin(th) * 0.95,
        ]);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }

    const irisCenter = projectEye([0, 0, 0.92]);
    const irisPath = (radius, zDepth) => {
      ctx.beginPath();
      const segs = 32;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const p = projectEye([Math.cos(a) * radius, Math.sin(a) * radius, zDepth]);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
    };

    if (irisCenter.z > -0.22) {
      irisPath(0.46, 0.84);
      ctx.fillStyle = '#0f172a';
      ctx.fill();

      ctx.save();
      irisPath(0.43, 0.86);
      ctx.clip();

      if (this.hasTexture) {
        const pRight = projectEye([0.43, 0, 0.86]);
        const pDown = projectEye([0, 0.43, 0.86]);
        const ux = pRight.x - irisCenter.x;
        const uy = pRight.y - irisCenter.y;
        const vx = pDown.x - irisCenter.x;
        const vy = pDown.y - irisCenter.y;
        ctx.save();
        ctx.transform(ux / 34, uy / 34, vx / 34, vy / 34, irisCenter.x, irisCenter.y);
        ctx.drawImage(this.eyeTex, -64, -64, 128, 128);
        ctx.restore();

        const corneaTint = ctx.createRadialGradient(
          irisCenter.x - sphereR * 0.08,
          irisCenter.y - sphereR * 0.08,
          sphereR * 0.05,
          irisCenter.x,
          irisCenter.y,
          sphereR * 0.46
        );
        corneaTint.addColorStop(0, 'rgba(255,255,255,0.12)');
        corneaTint.addColorStop(0.75, hexAlpha(this.accentHex, 0.12));
        corneaTint.addColorStop(1, 'rgba(5,13,20,0.48)');
        ctx.fillStyle = corneaTint;
        ctx.fillRect(center.x - sphereR, center.y - sphereR, sphereR * 2, sphereR * 2);
      } else {
        const irisGrad = ctx.createRadialGradient(
          irisCenter.x,
          irisCenter.y,
          sphereR * 0.08,
          irisCenter.x,
          irisCenter.y,
          sphereR * 0.44
        );
        irisGrad.addColorStop(0, '#0f172a');
        irisGrad.addColorStop(0.45, hexAlpha(this.accentHex, 0.92));
        irisGrad.addColorStop(0.85, hexAlpha(this.accentHex, 0.45));
        irisGrad.addColorStop(1, '#091520');
        ctx.fillStyle = irisGrad;
        ctx.fillRect(center.x - sphereR, center.y - sphereR, sphereR * 2, sphereR * 2);
      }

      const pupilR = clamp(0.18 + (1 - this.smoothOpen) * 0.05, 0.13, 0.24);
      irisPath(pupilR, 0.92);
      ctx.fillStyle = this.hasTexture ? 'rgba(4, 8, 14, 0.82)' : '#04080e';
      ctx.fill();
      ctx.restore();

      irisPath(0.43, 0.86);
      ctx.strokeStyle = hexAlpha(this.accentHex, 0.72);
      ctx.lineWidth = Math.max(1.0, 1.3 * dpr);
      ctx.stroke();

      const spec1 = projectEye([-0.14, -0.14, 0.96]);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.beginPath();
      ctx.arc(spec1.x, spec1.y, Math.max(2.0, 2.7 * dpr), 0, Math.PI * 2);
      ctx.fill();

      const spec2 = projectEye([0.11, 0.12, 0.95]);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.beginPath();
      ctx.arc(spec2.x, spec2.y, Math.max(1.0, 1.4 * dpr), 0, Math.PI * 2);
      ctx.fill();
    }

    const rimShade = ctx.createRadialGradient(
      center.x - sphereR * 0.18,
      center.y - sphereR * 0.18,
      sphereR * 0.62,
      center.x,
      center.y,
      sphereR
    );
    rimShade.addColorStop(0, 'rgba(0,0,0,0)');
    rimShade.addColorStop(1, 'rgba(2,8,14,0.62)');
    ctx.fillStyle = rimShade;
    ctx.beginPath();
    ctx.arc(center.x, center.y, sphereR, 0, Math.PI * 2);
    ctx.fill();

    const lidAmount = 1 - this.smoothOpen;
    if (lidAmount > 0.03) {
      const upperY = center.y - sphereR + lidAmount * sphereR * 1.15;
      const lowerY = center.y + sphereR - lidAmount * sphereR * 0.85;
      const lidGrad = ctx.createLinearGradient(0, center.y - sphereR, 0, center.y + sphereR);
      lidGrad.addColorStop(0, '#1e2c3a');
      lidGrad.addColorStop(1, '#0b1622');
      ctx.fillStyle = lidGrad;

      ctx.beginPath();
      ctx.moveTo(center.x - sphereR - 6, center.y - sphereR - 6);
      ctx.lineTo(center.x + sphereR + 6, center.y - sphereR - 6);
      ctx.lineTo(center.x + sphereR + 6, upperY);
      ctx.quadraticCurveTo(center.x, upperY + sphereR * 0.22 * (1 - lidAmount), center.x - sphereR - 6, upperY);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(center.x - sphereR - 6, center.y + sphereR + 6);
      ctx.lineTo(center.x + sphereR + 6, center.y + sphereR + 6);
      ctx.lineTo(center.x + sphereR + 6, lowerY);
      ctx.quadraticCurveTo(center.x, lowerY - sphereR * 0.14 * (1 - lidAmount), center.x - sphereR - 6, lowerY);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    const rayStart = projectEye([0, 0, 0.94]);
    const rayEnd = projectEye([0, 0, 1.92]);
    ctx.strokeStyle = this.vectorHex;
    ctx.lineWidth = Math.max(1.5, 2.0 * dpr);
    ctx.beginPath();
    ctx.moveTo(rayStart.x, rayStart.y);
    ctx.lineTo(rayEnd.x, rayEnd.y);
    ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(rayEnd.x, rayEnd.y, Math.max(2.5, 3.1 * dpr), 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = hexAlpha(this.accentHex, 0.55);
    ctx.lineWidth = Math.max(1.0, 1.2 * dpr);
    ctx.beginPath();
    ctx.arc(center.x, center.y, sphereR + 1.5 * dpr, 0, Math.PI * 2);
    ctx.stroke();

    if (this.readoutEl) {
      const tag = this.hasTexture ? 'TEX' : '3D';
      const degH = (this.smoothGX * 32).toFixed(1);
      const degV = (this.smoothGY * 26).toFixed(1);
      this.readoutEl.textContent = `${tag} · H ${degH}° · V ${degV}° · EAR ${this.lastEar.toFixed(2)}`;
    }
  }
}
