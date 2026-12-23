import {
  Compass,
  Crosshair,
  Footprints,
  Minus,
  Moon,
  Navigation,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Square,
  Sun,
  Trash2,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  formatDistance,
  normalizeDeg,
  shortestAngleDelta,
} from '../lib/routeMath';
import { MapOrientation, RoutePoint, RouteSegment } from '../types/beacon';

interface BeaconCanvasMapProps {
  points: RoutePoint[];
  segments: RouteSegment[];
  headingDeg: number;
  currentX: number;
  currentZ: number;
  orientation: MapOrientation;
  onOrientationChange: (next: MapOrientation) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  onTurnTest: (deltaDeg: number) => void;
  onStepTest: () => void;
  demoRunning: boolean;
  onToggleDemo: () => void;
  onClearRoute: () => void;
  deviceLabel: string;
  isLiveRemote: boolean;
  snap90: boolean;
  onToggleSnap90: () => void;
  gpsActive?: boolean;
  gpsAccuracyM?: number;
}

export function BeaconCanvasMap({
  points,
  segments,
  headingDeg,
  currentX,
  currentZ,
  orientation,
  onOrientationChange,
  isDark,
  onToggleTheme,
  onTurnTest,
  onStepTest,
  demoRunning,
  onToggleDemo,
  onClearRoute,
  deviceLabel,
  isLiveRemote,
  snap90,
  onToggleSnap90,
  gpsActive = false,
  gpsAccuracyM = 0,
}: BeaconCanvasMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [zoom, setZoom] = useState(64); // px per meter
  const [follow, setFollow] = useState(true);
  const panRef = useRef({ x: 0, z: 0 });
  const targetPanRef = useRef({ x: 0, z: 0 });
  const smoothHeadingRef = useRef(headingDeg);
  const smoothPosRef = useRef({ x: currentX, z: currentZ });
  const zoomRef = useRef(zoom);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    origPanX: number;
    origPanZ: number;
  }>({ active: false, pointerId: -1, startX: 0, startY: 0, origPanX: 0, origPanZ: 0 });

  const latestRef = useRef({
    points,
    segments,
    headingDeg,
    currentX,
    currentZ,
    orientation,
    isDark,
    follow,
    deviceLabel,
    isLiveRemote,
    snap90,
    gpsActive,
    gpsAccuracyM,
  });

  useEffect(() => {
    latestRef.current = {
      points,
      segments,
      headingDeg,
      currentX,
      currentZ,
      orientation,
      isDark,
      follow,
      deviceLabel,
      isLiveRemote,
      snap90,
      gpsActive,
      gpsAccuracyM,
    };
  }, [
    points,
    segments,
    headingDeg,
    currentX,
    currentZ,
    orientation,
    isDark,
    follow,
    deviceLabel,
    isLiveRemote,
    snap90,
    gpsActive,
    gpsAccuracyM,
  ]);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  const handleRecenter = useCallback(() => {
    setFollow(true);
    targetPanRef.current = { x: currentX, z: currentZ };
  }, [currentX, currentZ]);

  const handleFitAll = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const pts = points.length > 0 ? points : [{ x: currentX, z: currentZ }];
    const segXs = segments.flatMap((s) => [s.x0, s.x1]);
    const segZs = segments.flatMap((s) => [s.z0, s.z1]);
    const minX = Math.min(0, currentX, ...segXs, ...pts.map((p) => p.x));
    const maxX = Math.max(0, currentX, ...segXs, ...pts.map((p) => p.x));
    const minZ = Math.min(0, currentZ, ...segZs, ...pts.map((p) => p.z));
    const maxZ = Math.max(0, currentZ, ...segZs, ...pts.map((p) => p.z));
    const spanX = Math.max(2.6, maxX - minX + 1.8);
    const spanZ = Math.max(2.6, maxZ - minZ + 1.8);
    const fitPx = Math.min(container.clientWidth / spanX, container.clientHeight / spanZ);
    setZoom(Math.max(24, Math.min(130, Math.round(fitPx * 0.85))));
    targetPanRef.current = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };
    setFollow(false);
  }, [currentX, currentZ, points, segments]);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setFollow(false);
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origPanX: targetPanRef.current.x,
      origPanZ: targetPanRef.current.z,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
    const dxPx = e.clientX - dragRef.current.startX;
    const dyPx = e.clientY - dragRef.current.startY;
    const rotRad =
      latestRef.current.orientation === 'heading'
        ? (smoothHeadingRef.current * Math.PI) / 180
        : 0;
    const cos = Math.cos(rotRad);
    const sin = Math.sin(rotRad);
    const ppm = zoomRef.current;
    // Rotate screen pan delta back into world coordinates when in Heading-Up mode
    const worldDx = (-dxPx * cos - dyPx * sin) / ppm;
    const worldDz = (-dxPx * sin + dyPx * cos) / ppm;
    targetPanRef.current = {
      x: dragRef.current.origPanX + worldDx,
      z: dragRef.current.origPanZ + worldDz,
    };
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current.pointerId === e.pointerId) {
      dragRef.current.active = false;
    }
  };

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    setZoom((prev) => Math.max(20, Math.min(180, Math.round(prev * (e.deltaY < 0 ? 1.12 : 0.89)))));
  };

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.008, (now - lastTs) / 1000));
      lastTs = now;

      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (canvas && container) {
        const w = container.clientWidth;
        const h = container.clientHeight;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const tw = Math.max(1, Math.floor(w * dpr));
        const th = Math.max(1, Math.floor(h * dpr));
        if (canvas.width !== tw || canvas.height !== th) {
          canvas.width = tw;
          canvas.height = th;
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          const st = latestRef.current;
          const dark = st.isDark;
          const ppm = zoomRef.current;

          // Smooth heading interpolation along shortest arc
          const hDiff = shortestAngleDelta(smoothHeadingRef.current, st.headingDeg);
          smoothHeadingRef.current = normalizeDeg(
            smoothHeadingRef.current + hDiff * Math.min(1, dt * 11)
          );

          // Anchor puck neatly onto the last snapped 90° segment end when snap90 is ON
          const lastSeg = st.snap90 && st.segments.length > 0 ? st.segments[st.segments.length - 1] : null;
          const targetX = lastSeg ? lastSeg.x1 : st.currentX;
          const targetZ = lastSeg ? lastSeg.z1 : st.currentZ;

          // Smooth beacon position interpolation
          smoothPosRef.current.x += (targetX - smoothPosRef.current.x) * Math.min(1, dt * 10);
          smoothPosRef.current.z += (targetZ - smoothPosRef.current.z) * Math.min(1, dt * 10);

          if (st.follow) {
            targetPanRef.current.x = smoothPosRef.current.x;
            targetPanRef.current.z = smoothPosRef.current.z;
          }

          panRef.current.x += (targetPanRef.current.x - panRef.current.x) * Math.min(1, dt * 9);
          panRef.current.z += (targetPanRef.current.z - panRef.current.z) * Math.min(1, dt * 9);

          const camX = panRef.current.x;
          const camZ = panRef.current.z;
          const mapRotRad =
            st.orientation === 'heading' ? (-smoothHeadingRef.current * Math.PI) / 180 : 0;
          const cosR = Math.cos(mapRotRad);
          const sinR = Math.sin(mapRotRad);

          const cx = w * 0.5;
          const cy = h * 0.5;

          const worldToScreen = (wx: number, wz: number) => {
            const dx = wx - camX;
            const dz = wz - camZ;
            const rx = dx * cosR - dz * sinR;
            const rz = dx * sinR + dz * cosR;
            return { x: cx + rx * ppm, y: cy - rz * ppm };
          };

          // Theme colors
          const bg = dark ? '#0c0c0f' : '#f2f2ee';
          const gridMinor = dark ? 'rgba(244,244,246,0.05)' : 'rgba(10,10,13,0.055)';
          const gridMajor = dark ? 'rgba(244,244,246,0.12)' : 'rgba(10,10,13,0.13)';
          const accent = dark ? '#ccff00' : '#0a0a0d';
          const accentGlow = dark ? 'rgba(204,255,0,0.22)' : 'rgba(10,10,13,0.12)';
          const accentBright = dark ? '#ccff00' : '#84cc16';
          const ink = dark ? '#f4f4f6' : '#0a0a0d';
          const inkMuted = dark ? '#8a8a98' : '#656570';
          const chipBg = dark ? 'rgba(12,12,15,0.9)' : 'rgba(255,255,255,0.94)';
          const chipBorder = dark ? '#363642' : '#c7c7bd';

          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, w, h);

          // ── 1. Rotating Architectural Grid (1 m major, 0.5 m minor) ──
          const halfDiagM = Math.hypot(w, h) / (2 * ppm) + 2;
          const minGX = Math.floor(camX - halfDiagM);
          const maxGX = Math.ceil(camX + halfDiagM);
          const minGZ = Math.floor(camZ - halfDiagM);
          const maxGZ = Math.ceil(camZ + halfDiagM);

          // Minor 0.5 m grid when zoomed in enough
          if (ppm >= 44) {
            ctx.beginPath();
            ctx.strokeStyle = gridMinor;
            ctx.lineWidth = 1;
            for (let gx = minGX; gx <= maxGX; gx++) {
              const p1 = worldToScreen(gx + 0.5, minGZ);
              const p2 = worldToScreen(gx + 0.5, maxGZ);
              ctx.moveTo(p1.x, p1.y);
              ctx.lineTo(p2.x, p2.y);
            }
            for (let gz = minGZ; gz <= maxGZ; gz++) {
              const p1 = worldToScreen(minGX, gz + 0.5);
              const p2 = worldToScreen(maxGX, gz + 0.5);
              ctx.moveTo(p1.x, p1.y);
              ctx.lineTo(p2.x, p2.y);
            }
            ctx.stroke();
          }

          // Major 1 m grid
          ctx.beginPath();
          ctx.strokeStyle = gridMajor;
          ctx.lineWidth = 1;
          for (let gx = minGX; gx <= maxGX; gx++) {
            const p1 = worldToScreen(gx, minGZ);
            const p2 = worldToScreen(gx, maxGZ);
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
          }
          for (let gz = minGZ; gz <= maxGZ; gz++) {
            const p1 = worldToScreen(minGX, gz);
            const p2 = worldToScreen(maxGX, gz);
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
          }
          ctx.stroke();

          // Concentric distance rings centered on START (0,0)
          const originPt = worldToScreen(0, 0);
          ctx.save();
          ctx.setLineDash([4, 6]);
          ctx.strokeStyle = dark ? 'rgba(244,244,246,0.08)' : 'rgba(10,10,13,0.09)';
          ctx.lineWidth = 1;
          for (const rm of [1, 2, 3, 5]) {
            ctx.beginPath();
            ctx.arc(originPt.x, originPt.y, rm * ppm, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.restore();

          // ── 2. Subtle Raw Breadcrumb Path (shown only when 90° snap is OFF) ──
          if (!st.snap90 && st.points.length > 1) {
            ctx.save();
            ctx.beginPath();
            st.points.forEach((pt, idx) => {
              const s = worldToScreen(pt.x, pt.z);
              if (idx === 0) ctx.moveTo(s.x, s.y);
              else ctx.lineTo(s.x, s.y);
            });
            ctx.strokeStyle = dark ? 'rgba(244,244,246,0.22)' : 'rgba(10,10,13,0.22)';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([3, 5]);
            ctx.stroke();
            ctx.restore();
          }

          // ── 3. Crisp Cornered Turning Route Segments ──
          if (st.segments.length > 0) {
            // Soft outer glow pass
            ctx.save();
            ctx.beginPath();
            st.segments.forEach((seg, idx) => {
              const a = worldToScreen(seg.x0, seg.z0);
              const b = worldToScreen(seg.x1, seg.z1);
              if (idx === 0) ctx.moveTo(a.x, a.y);
              else ctx.lineTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
            });
            ctx.strokeStyle = accentGlow;
            ctx.lineWidth = 12;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.stroke();
            ctx.restore();

            // Main high-contrast path stroke
            ctx.save();
            ctx.beginPath();
            st.segments.forEach((seg, idx) => {
              const a = worldToScreen(seg.x0, seg.z0);
              const b = worldToScreen(seg.x1, seg.z1);
              if (idx === 0) ctx.moveTo(a.x, a.y);
              else ctx.lineTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
            });
            ctx.strokeStyle = accent;
            ctx.lineWidth = 4;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.stroke();
            ctx.restore();

            // Animated traveling pulse comet along route
            const totalSegLen = st.segments.reduce((sum, s) => sum + s.distM, 0);
            if (totalSegLen > 0.2) {
              const tPos = ((now * 0.00042) % 1) * totalSegLen;
              let acc = 0;
              for (const seg of st.segments) {
                if (acc + seg.distM >= tPos) {
                  const localT = (tPos - acc) / Math.max(0.001, seg.distM);
                  const px = seg.x0 + (seg.x1 - seg.x0) * localT;
                  const pz = seg.z0 + (seg.z1 - seg.z0) * localT;
                  const sp = worldToScreen(px, pz);
                  ctx.beginPath();
                  ctx.arc(sp.x, sp.y, 4.5, 0, Math.PI * 2);
                  ctx.fillStyle = dark ? '#ffffff' : accentBright;
                  ctx.fill();
                  break;
                }
                acc += seg.distM;
              }
            }

            // Corner dots, directional chevrons, & UPRIGHT collision-free distance tags
            const drawnChips: Array<{ x0: number; y0: number; x1: number; y1: number }> = [
              // Keep clear of START label
              { x0: originPt.x - 10, y0: originPt.y - 12, x1: originPt.x + 56, y1: originPt.y + 12 },
            ];

            st.segments.forEach((seg, i) => {
              const a = worldToScreen(seg.x0, seg.z0);
              const b = worldToScreen(seg.x1, seg.z1);
              const dx = b.x - a.x;
              const dy = b.y - a.y;
              const lenPx = Math.hypot(dx, dy);

              // Corner joint marker & architectural right-angle symbol at turns
              if (i > 0) {
                if (st.snap90 && Math.abs(Math.abs(seg.turnDeg) - 90) <= 12) {
                  const prevSeg = st.segments[i - 1];
                  const pa = worldToScreen(prevSeg.x0, prevSeg.z0);
                  const pdx = a.x - pa.x;
                  const pdy = a.y - pa.y;
                  const plen = Math.hypot(pdx, pdy);
                  if (plen > 20 && lenPx > 20) {
                    const tick = 10;
                    const ux1 = (-pdx / plen) * tick;
                    const uy1 = (-pdy / plen) * tick;
                    const ux2 = (dx / lenPx) * tick;
                    const uy2 = (dy / lenPx) * tick;
                    ctx.beginPath();
                    ctx.moveTo(a.x + ux1, a.y + uy1);
                    ctx.lineTo(a.x + ux1 + ux2, a.y + uy1 + uy2);
                    ctx.lineTo(a.x + ux2, a.y + uy2);
                    ctx.strokeStyle = dark ? 'rgba(204,255,0,0.45)' : 'rgba(10,10,13,0.35)';
                    ctx.lineWidth = 1.25;
                    ctx.stroke();
                  }
                }
                ctx.beginPath();
                ctx.arc(a.x, a.y, 5, 0, Math.PI * 2);
                ctx.fillStyle = bg;
                ctx.fill();
                ctx.lineWidth = 2.5;
                ctx.strokeStyle = accent;
                ctx.stroke();
              }

              // Mid-segment chevron arrow
              if (lenPx > 46) {
                const ang = Math.atan2(dy, dx);
                const mx = (a.x + b.x) * 0.5;
                const my = (a.y + b.y) * 0.5;
                ctx.save();
                ctx.translate(mx, my);
                ctx.rotate(ang);
                ctx.beginPath();
                ctx.moveTo(-4, -4.5);
                ctx.lineTo(3, 0);
                ctx.lineTo(-4, 4.5);
                ctx.strokeStyle = dark ? '#09090b' : accentBright;
                ctx.lineWidth = 2;
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                ctx.stroke();
                ctx.restore();
              }

              // Always-upright distance tag offset perpendicular BESIDE the line (collision-avoided)
              if (lenPx > 26) {
                const text = formatDistance(seg.distM);
                ctx.font = '600 11px "JetBrains Mono", monospace';
                const twPx = ctx.measureText(text).width;
                const bw = twPx + 12;
                const bh = 20;

                const side = i % 2 === 0 ? 1 : -1;
                const nxUnit = -dy / Math.max(1, lenPx);
                const nyUnit = dx / Math.max(1, lenPx);
                const midX = (a.x + b.x) * 0.5;
                const midY = (a.y + b.y) * 0.5;

                const candidates = [
                  { x: midX + nxUnit * 22 * side, y: midY + nyUnit * 22 * side },
                  { x: midX - nxUnit * 22 * side, y: midY - nyUnit * 22 * side },
                  { x: midX + nxUnit * 44 * side, y: midY + nyUnit * 44 * side },
                  { x: midX - nxUnit * 44 * side, y: midY - nyUnit * 44 * side },
                ];

                let chosen = candidates[0];
                let foundClear = false;
                for (const c of candidates) {
                  const box = {
                    x0: c.x - bw / 2 - 2,
                    y0: c.y - bh / 2 - 2,
                    x1: c.x + bw / 2 + 2,
                    y1: c.y + bh / 2 + 2,
                  };
                  const overlaps = drawnChips.some(
                    (o) => !(box.x1 < o.x0 || box.x0 > o.x1 || box.y1 < o.y0 || box.y0 > o.y1)
                  );
                  if (!overlaps) {
                    chosen = c;
                    foundClear = true;
                    break;
                  }
                }

                if (foundClear || i === st.segments.length - 1) {
                  drawnChips.push({
                    x0: chosen.x - bw / 2 - 2,
                    y0: chosen.y - bh / 2 - 2,
                    x1: chosen.x + bw / 2 + 2,
                    y1: chosen.y + bh / 2 + 2,
                  });

                  ctx.fillStyle = chipBg;
                  ctx.strokeStyle = chipBorder;
                  ctx.lineWidth = 1;
                  ctx.beginPath();
                  ctx.roundRect(chosen.x - bw / 2, chosen.y - bh / 2, bw, bh, 6);
                  ctx.fill();
                  ctx.stroke();

                  ctx.fillStyle = ink;
                  ctx.textAlign = 'center';
                  ctx.textBaseline = 'middle';
                  ctx.fillText(text, chosen.x, chosen.y + 0.5);
                }
              }
            });
          }

          // ── 4. START Pin at (0, 0) ──
          ctx.beginPath();
          ctx.arc(originPt.x, originPt.y, 7, 0, Math.PI * 2);
          ctx.fillStyle = bg;
          ctx.fill();
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = ink;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(originPt.x, originPt.y, 2.2, 0, Math.PI * 2);
          ctx.fillStyle = ink;
          ctx.fill();

          ctx.font = '600 10px "JetBrains Mono", monospace';
          ctx.fillStyle = inkMuted;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText('СТАРТ', originPt.x + 12, originPt.y);

          // ── 5. Live Beacon Marker + Rotating Heading Sight Cone ──
          const bp = worldToScreen(smoothPosRef.current.x, smoothPosRef.current.z);
          const screenHeadingRad =
            ((st.orientation === 'heading' ? 0 : smoothHeadingRef.current) - 90) *
            (Math.PI / 180);

          // Translucent GPS accuracy circle around beacon puck (only for usable satellite fixes <= 25 m)
          if (st.gpsActive && st.gpsAccuracyM > 0 && st.gpsAccuracyM <= 25) {
            const accRadiusPx = Math.min(w * 0.35, Math.max(14, st.gpsAccuracyM * ppm));
            ctx.save();
            ctx.beginPath();
            ctx.arc(bp.x, bp.y, accRadiusPx, 0, Math.PI * 2);
            ctx.fillStyle = dark ? 'rgba(56,189,248,0.08)' : 'rgba(2,132,199,0.09)';
            ctx.fill();
            ctx.lineWidth = 1.4;
            ctx.setLineDash([5, 5]);
            ctx.strokeStyle = dark ? 'rgba(56,189,248,0.45)' : 'rgba(2,132,199,0.42)';
            ctx.stroke();
            ctx.restore();
          }

          // Soft radar pulse ring
          const pulsePhase = (now % 1800) / 1800;
          ctx.beginPath();
          ctx.arc(bp.x, bp.y, 12 + pulsePhase * 28, 0, Math.PI * 2);
          ctx.strokeStyle = dark
            ? `rgba(204,255,0,${(1 - pulsePhase) * 0.45})`
            : `rgba(10,10,13,${(1 - pulsePhase) * 0.25})`;
          ctx.lineWidth = 1.8;
          ctx.stroke();

          // Heading sight-cone
          const coneLen = 78;
          const halfSpread = 0.46; // ~52° total cone
          const grad = ctx.createRadialGradient(bp.x, bp.y, 4, bp.x, bp.y, coneLen);
          grad.addColorStop(0, dark ? 'rgba(204,255,0,0.42)' : 'rgba(132,204,22,0.38)');
          grad.addColorStop(1, 'rgba(204,255,0,0)');
          ctx.beginPath();
          ctx.moveTo(bp.x, bp.y);
          ctx.arc(bp.x, bp.y, coneLen, screenHeadingRad - halfSpread, screenHeadingRad + halfSpread);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();

          // Directional puck (rotates smoothly with heading!)
          ctx.save();
          ctx.translate(bp.x, bp.y);
          ctx.rotate(screenHeadingRad + Math.PI / 2);
          ctx.beginPath();
          ctx.moveTo(0, -14);
          ctx.lineTo(10, 10);
          ctx.lineTo(0, 5);
          ctx.lineTo(-10, 10);
          ctx.closePath();
          ctx.fillStyle = dark ? '#ccff00' : '#0a0a0d';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = dark ? '#09090b' : '#b8ff00';
          ctx.stroke();
          ctx.restore();

          // Compact upright label next to beacon
          const tagText = st.deviceLabel;
          ctx.font = '700 11px "Manrope", sans-serif';
          const tagW = ctx.measureText(tagText).width + 14;
          const tagX = bp.x + 16;
          const tagY = bp.y - 20;
          ctx.fillStyle = chipBg;
          ctx.strokeStyle = accent;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.roundRect(tagX, tagY - 11, tagW, 22, 6);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = ink;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(tagText, tagX + 7, tagY + 0.5);

          // ── 6. Floating North Indicator (top-left of canvas) ──
          const nx = 30;
          const ny = 30;
          ctx.save();
          ctx.translate(nx, ny);
          ctx.beginPath();
          ctx.arc(0, 0, 18, 0, Math.PI * 2);
          ctx.fillStyle = chipBg;
          ctx.fill();
          ctx.strokeStyle = chipBorder;
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.rotate(mapRotRad);
          ctx.beginPath();
          ctx.moveTo(0, -11);
          ctx.lineTo(4, -2);
          ctx.lineTo(-4, -2);
          ctx.closePath();
          ctx.fillStyle = accent;
          ctx.fill();
          ctx.font = '700 8px "JetBrains Mono", monospace';
          ctx.fillStyle = ink;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('Пн', 0, 6);
          ctx.restore();

          // ── 7. Scale bar (1 m) at top-right ──
          const barLen = Math.max(36, Math.min(120, ppm));
          const metersShown = barLen / ppm;
          const bx = w - 20;
          const by = 24;
          ctx.strokeStyle = inkMuted;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(bx - barLen, by - 4);
          ctx.lineTo(bx - barLen, by);
          ctx.lineTo(bx, by);
          ctx.lineTo(bx, by - 4);
          ctx.stroke();
          ctx.font = '500 10px "JetBrains Mono", monospace';
          ctx.fillStyle = inkMuted;
          ctx.textAlign = 'right';
          ctx.textBaseline = 'top';
          ctx.fillText(
            metersShown < 1 ? `${Math.round(metersShown * 100)} см` : `${metersShown.toFixed(1)} м`,
            bx,
            by + 4
          );
        }
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative flex-1 min-h-[430px] sm:min-h-[540px] lg:min-h-0 overflow-hidden bg-[var(--bg)]"
    >
      <canvas
        ref={canvasRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        className="map-touch-surface block h-full w-full cursor-grab active:cursor-grabbing"
        aria-label="Інтерактивна схема маршруту маяка"
      />

      {/* Live orientation pill text overlay (clean subtle top-center) */}
      <div
        className={`pointer-events-none absolute top-3.5 left-1/2 -translate-x-1/2 items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--surface)]/85 backdrop-blur-md border text-[11px] font-medium whitespace-nowrap ${
          gpsActive && gpsAccuracyM > 25
            ? 'flex border-amber-500/60 text-amber-500 font-semibold'
            : 'hidden sm:flex border-[var(--border)] text-[var(--ink-secondary)]'
        }`}
      >
        {gpsActive && gpsAccuracyM > 25 ? (
          <span>GPS ±{Math.round(gpsAccuracyM)} м · слабкий сигнал</span>
        ) : (
          <>
            <span>{isLiveRemote ? 'Живий сигнал' : 'Тестовий режим'}</span>
            <span aria-hidden="true">·</span>
            <span>{orientation === 'heading' ? 'Мапа обертається за курсом' : 'Північ зафіксована вгорі'}</span>
          </>
        )}
      </div>

      {/* Bottom-left instant turn & step test bar */}
      <div className="absolute bottom-3 left-3 flex flex-wrap items-center gap-1.5 max-w-[calc(100%-150px)]">
        <button
          type="button"
          onClick={() => onTurnTest(-45)}
          title="Повернути ліворуч на 45°"
          className="inline-flex h-10 items-center gap-1 px-2.5 rounded-xl bg-[var(--surface)]/92 backdrop-blur-md border border-[var(--border-strong)] text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)] transition-colors cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>45°</span>
        </button>
        <button
          type="button"
          onClick={onStepTest}
          title="Зробити тестовий крок уперед"
          className="inline-flex h-10 items-center gap-1.5 px-3 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-bold hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
        >
          <Footprints className="h-3.5 w-3.5" />
          <span>+Крок</span>
        </button>
        <button
          type="button"
          onClick={() => onTurnTest(45)}
          title="Повернути праворуч на 45°"
          className="inline-flex h-10 items-center gap-1 px-2.5 rounded-xl bg-[var(--surface)]/92 backdrop-blur-md border border-[var(--border-strong)] text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)] transition-colors cursor-pointer whitespace-nowrap"
        >
          <RotateCw className="h-3.5 w-3.5" />
          <span>45°</span>
        </button>
        <button
          type="button"
          onClick={() => onTurnTest(90)}
          title="Повернути праворуч на 90°"
          className="hidden sm:inline-flex h-10 items-center gap-1 px-2.5 rounded-xl bg-[var(--surface)]/92 backdrop-blur-md border border-[var(--border-strong)] text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)] transition-colors cursor-pointer whitespace-nowrap"
        >
          <span>+90°</span>
        </button>
        <button
          type="button"
          onClick={onToggleDemo}
          className={`inline-flex h-10 items-center gap-1.5 px-3 rounded-xl backdrop-blur-md border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            demoRunning
              ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
              : 'bg-[var(--surface)]/92 text-[var(--ink)] border-[var(--border-strong)] hover:border-[var(--accent)]'
          }`}
        >
          {demoRunning ? (
            <>
              <Square className="h-3 w-3 fill-current" />
              <span>Стоп</span>
            </>
          ) : (
            <>
              <Play className="h-3 w-3 fill-current" />
              <span className="hidden sm:inline">Демо-маршрут</span>
              <span className="sm:hidden">Демо</span>
            </>
          )}
        </button>
      </div>

      {/* Bottom-right map utility controls */}
      <div className="absolute bottom-3 right-3 flex flex-col items-end gap-1.5">
        <button
          type="button"
          onClick={onToggleSnap90}
          title="Вирівнювання поворотів під рівні 90°"
          className={`inline-flex h-10 items-center justify-center px-3 rounded-xl backdrop-blur-md border font-mono text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
            snap90
              ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-transparent'
              : 'bg-[var(--surface)]/92 text-[var(--ink)] border-[var(--border-strong)] hover:border-[var(--accent)]'
          }`}
        >
          90°
        </button>

        <button
          type="button"
          onClick={() => onOrientationChange(orientation === 'heading' ? 'north' : 'heading')}
          title="Перемкнути обертання мапи"
          className={`inline-flex h-10 items-center gap-1.5 px-3 rounded-xl backdrop-blur-md border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            orientation === 'heading'
              ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-transparent'
              : 'bg-[var(--surface)]/92 text-[var(--ink)] border-[var(--border-strong)]'
          }`}
        >
          {orientation === 'heading' ? (
            <Navigation className="h-3.5 w-3.5" />
          ) : (
            <Compass className="h-3.5 w-3.5" />
          )}
          <span className="hidden sm:inline">
            {orientation === 'heading' ? 'За курсом' : 'Північ'}
          </span>
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(20, z - 12))}
            aria-label="Зменшити масштаб"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--surface)]/92 backdrop-blur-md border border-[var(--border-strong)] text-[var(--ink)] hover:border-[var(--accent)] cursor-pointer"
          >
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(180, z + 12))}
            aria-label="Збільшити масштаб"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--surface)]/92 backdrop-blur-md border border-[var(--border-strong)] text-[var(--ink)] hover:border-[var(--accent)] cursor-pointer"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={follow ? handleFitAll : handleRecenter}
            aria-label="Центрувати маршрут"
            title={follow ? 'Показати весь маршрут' : 'Стежити за маяком'}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--surface)]/92 backdrop-blur-md border border-[var(--border-strong)] text-[var(--ink)] hover:border-[var(--accent)] cursor-pointer"
          >
            <Crosshair className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Змінити тему"
            title={isDark ? 'Світла тема' : 'Темна тема'}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--surface)]/92 backdrop-blur-md border border-[var(--border-strong)] text-[var(--ink)] hover:border-[var(--accent)] cursor-pointer"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onClearRoute}
            aria-label="Очистити маршрут"
            title="Очистити маршрут"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--surface)]/92 backdrop-blur-md border border-[var(--border-strong)] text-[var(--ink-muted)] hover:text-[var(--danger)] hover:border-[var(--danger)] cursor-pointer"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
