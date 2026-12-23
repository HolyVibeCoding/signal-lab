import { RoutePoint, RouteSegment, TurnDirection } from '../types/beacon';

const ROUTE_STORAGE_PREFIX = 'esp-v2-route:';
const MAX_POINTS = 500;

export function normalizeDeg(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

export function shortestAngleDelta(fromDeg: number, toDeg: number): number {
  let diff = (toDeg - fromDeg) % 360;
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;
  return diff;
}

export function formatDistance(m: number): string {
  if (!Number.isFinite(m) || m < 0.01) return '0 см';
  if (m < 1) return `${Math.round(m * 100)} см`;
  return `${m.toFixed(1)} м`;
}

export function cardinalLabel(deg: number): string {
  const d = normalizeDeg(deg);
  const dirs = ['Пн', 'Пн-Сх', 'Сх', 'Пд-Сх', 'Пд', 'Пд-Зх', 'Зх', 'Пн-Зх'];
  return dirs[Math.round(d / 45) % 8];
}

export function appendRoutePoint(
  points: RoutePoint[],
  next: { x: number; z: number; headingDeg: number; steps: number; t?: number }
): RoutePoint[] {
  const t = next.t ?? Date.now();
  const clean: RoutePoint = {
    x: Number(next.x.toFixed(3)),
    z: Number(next.z.toFixed(3)),
    headingDeg: normalizeDeg(next.headingDeg),
    steps: Math.max(0, Math.round(next.steps)),
    t,
  };

  if (points.length === 0) {
    return [clean];
  }

  const last = points[points.length - 1];
  // Reset route automatically when sender recalibrates back to 0 steps or exact origin (0, 0)
  const recalibratedToOrigin =
    clean.x === 0 &&
    clean.z === 0 &&
    clean.steps === 0 &&
    clean.headingDeg === 0 &&
    Math.hypot(last.x, last.z) >= 0.8;
  if (clean.steps < last.steps || recalibratedToOrigin) {
    return [clean];
  }

  const dist = Math.hypot(clean.x - last.x, clean.z - last.z);
  const turn = Math.abs(shortestAngleDelta(last.headingDeg, clean.headingDeg));

  // Record a new point whenever walking >= 0.12 m OR making a noticeable corner turn (>= 18°) after moving
  if (dist < 0.12 && turn < 18) {
    return points;
  }

  // If standing on the exact same spot turning, update heading of last point instead of stacking duplicates
  if (dist < 0.06) {
    const copy = points.slice();
    copy[copy.length - 1] = { ...last, headingDeg: clean.headingDeg, t };
    return copy;
  }

  const out = [...points, clean];
  if (out.length > MAX_POINTS) {
    out.shift();
  }
  return out;
}

function perpDistance(p: RoutePoint, a: RoutePoint, b: RoutePoint): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return Math.hypot(p.x - a.x, p.z - a.z);
  return Math.abs(dz * p.x - dx * p.z + b.x * a.z - b.z * a.x) / len;
}

/**
 * Ramer-Douglas-Peucker simplification — preserves sharp 90° and 45° corners
 * with sub-15cm precision while removing tiny step wobble.
 */
function rdpSimplify(pts: RoutePoint[], epsilonM: number): RoutePoint[] {
  if (pts.length <= 2) return pts.slice();
  let maxDist = 0;
  let splitIdx = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = perpDistance(pts[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      splitIdx = i;
    }
  }
  if (maxDist > epsilonM) {
    const left = rdpSimplify(pts.slice(0, splitIdx + 1), epsilonM);
    const right = rdpSimplify(pts.slice(splitIdx), epsilonM);
    return left.slice(0, -1).concat(right);
  }
  return [first, last];
}

/** Converts WGS84 GPS coordinates to local metric (X=East/right, Z=North/forward) relative to origin. */
export function latLngToLocalMeters(
  lat: number,
  lng: number,
  originLat: number,
  originLng: number
): { x: number; z: number } {
  const meanLatRad = ((lat + originLat) * 0.5 * Math.PI) / 180;
  const x = (lng - originLng) * 111320 * Math.cos(meanLatRad);
  const z = (lat - originLat) * 111320;
  return { x, z };
}

/**
 * Turns raw walking waypoints into sharp cornered schematic legs with exact
 * relative turn instructions ("Прямо 1.5 м", "Направо 50 см", "Направо 1.5 м").
 * When `snap90` is true (default), aligns legs to exact 0°/90°/180°/270° axes
 * so crooked 75–105° drift becomes crisp architectural right angles.
 */
export function buildRouteSegments(rawPoints: RoutePoint[], snap90 = true): RouteSegment[] {
  if (rawPoints.length < 2) return [];

  // Deduplicate ultra-close jitter first
  const filtered: RoutePoint[] = [rawPoints[0]];
  for (let i = 1; i < rawPoints.length; i++) {
    const prev = filtered[filtered.length - 1];
    const curr = rawPoints[i];
    if (Math.hypot(curr.x - prev.x, curr.z - prev.z) >= 0.1 || i === rawPoints.length - 1) {
      filtered.push(curr);
    }
  }
  if (filtered.length < 2) return [];

  // Preserve crisp corners while smoothing walking sway
  const corners = rdpSimplify(filtered, 0.16);

  // Merge consecutive nearly-collinear legs (< 22°)
  const legs: Array<{ x0: number; z0: number; x1: number; z1: number }> = [];
  for (let i = 1; i < corners.length; i++) {
    const a = corners[i - 1];
    const b = corners[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.15) continue;

    if (legs.length > 0) {
      const prev = legs[legs.length - 1];
      const pdx = prev.x1 - prev.x0;
      const pdz = prev.z1 - prev.z0;
      const plen = Math.hypot(pdx, pdz) || 1;
      const dot = (pdx * dx + pdz * dz) / (plen * len);
      if (dot > 0.927) {
        // cos(22°) ≈ 0.927
        prev.x1 = b.x;
        prev.z1 = b.z;
        continue;
      }
    }
    legs.push({ x0: a.x, z0: a.z, x1: b.x, z1: b.z });
  }

  // Optional crisp orthogonal 90° snapping anchored to the first leg's axis
  // (snaps to exact N/E/S/W grid when within 18°, otherwise preserves exact 90° turns on angled streets)
  let finalLegs = legs;
  if (snap90 && legs.length > 0) {
    const first = legs[0];
    const firstAngleRad = Math.atan2(first.x1 - first.x0, first.z1 - first.z0);
    const nearestCardinalRad = Math.round(firstAngleRad / (Math.PI / 2)) * (Math.PI / 2);
    const diffFromCardinal = Math.abs(Math.atan2(
      Math.sin(firstAngleRad - nearestCardinalRad),
      Math.cos(firstAngleRad - nearestCardinalRad)
    ));
    const baseRad = diffFromCardinal <= (18 * Math.PI) / 180 ? nearestCardinalRad : firstAngleRad;
    const ux = Math.sin(baseRad);
    const uz = Math.cos(baseRad);
    const vx = uz;
    const vz = -ux;

    const snapped: Array<{
      x0: number;
      z0: number;
      x1: number;
      z1: number;
      axis: 'u' | 'v';
      sign: 1 | -1;
    }> = [];
    let curX = first.x0;
    let curZ = first.z0;

    for (const leg of legs) {
      const dx = leg.x1 - leg.x0;
      const dz = leg.z1 - leg.z0;
      const len = Math.hypot(dx, dz);
      if (len < 0.15) continue;

      const projU = dx * ux + dz * uz;
      const projV = dx * vx + dz * vz;
      const axis: 'u' | 'v' = Math.abs(projU) >= Math.abs(projV) ? 'u' : 'v';
      const sign: 1 | -1 = (axis === 'u' ? projU : projV) >= 0 ? 1 : -1;
      const sdx = (axis === 'u' ? ux : vx) * sign * len;
      const sdz = (axis === 'u' ? uz : vz) * sign * len;

      // Merge consecutive snapped legs going the exact same orthogonal axis & direction
      const prev = snapped[snapped.length - 1];
      if (prev && prev.axis === axis && prev.sign === sign) {
        prev.x1 += sdx;
        prev.z1 += sdz;
        curX = prev.x1;
        curZ = prev.z1;
        continue;
      }

      const nextX = curX + sdx;
      const nextZ = curZ + sdz;
      snapped.push({ x0: curX, z0: curZ, x1: nextX, z1: nextZ, axis, sign });
      curX = nextX;
      curZ = nextZ;
    }
    finalLegs = snapped.map(({ x0, z0, x1, z1 }) => ({ x0, z0, x1, z1 }));
  }

  const out: RouteSegment[] = [];
  for (let i = 0; i < finalLegs.length; i++) {
    const leg = finalLegs[i];
    const dx = leg.x1 - leg.x0;
    const dz = leg.z1 - leg.z0;
    const distM = Math.hypot(dx, dz);
    if (distM < 0.15) continue;

    const headingDeg = normalizeDeg((Math.atan2(dx, dz) * 180) / Math.PI);
    let refDx = 0;
    let refDz = 1;
    if (i > 0) {
      const p = finalLegs[i - 1];
      const plen = Math.hypot(p.x1 - p.x0, p.z1 - p.z0) || 1;
      refDx = (p.x1 - p.x0) / plen;
      refDz = (p.z1 - p.z0) / plen;
    }

    const ndx = dx / distM;
    const ndz = dz / distM;
    // In X-right, Z-forward plane: cross > 0 => turned RIGHT, cross < 0 => turned LEFT
    const cross = refDz * ndx - refDx * ndz;
    const dot = refDx * ndx + refDz * ndz;
    const turnDeg = (Math.atan2(cross, dot) * 180) / Math.PI;

    let dir: TurnDirection = 'forward';
    let label = 'Прямо';
    if (i === 0) {
      if (Math.abs(turnDeg) >= 135) {
        dir = 'back';
        label = 'Назад';
      } else if (turnDeg >= 55) {
        dir = 'right';
        label = 'Праворуч';
      } else if (turnDeg <= -55) {
        dir = 'left';
        label = 'Ліворуч';
      } else {
        dir = 'forward';
        label = 'Прямо';
      }
    } else if (Math.abs(turnDeg) >= 135) {
      dir = 'back';
      label = 'Розворот';
    } else if (turnDeg >= 26) {
      dir = 'right';
      label = turnDeg >= 65 ? 'Направо' : 'Правіше';
    } else if (turnDeg <= -26) {
      dir = 'left';
      label = turnDeg <= -65 ? 'Наліво' : 'Лівіше';
    } else {
      dir = 'forward';
      label = 'Прямо';
    }

    out.push({
      x0: leg.x0,
      z0: leg.z0,
      x1: leg.x1,
      z1: leg.z1,
      distM,
      headingDeg,
      turnDeg: Math.round(turnDeg),
      dir,
      label,
      instruction: `${label} ${formatDistance(distM)}`,
    });
  }

  return out;
}

export function loadSavedRoute(key: string): RoutePoint[] {
  try {
    const raw = localStorage.getItem(`${ROUTE_STORAGE_PREFIX}${key}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (p): p is RoutePoint =>
          p &&
          typeof p.x === 'number' &&
          typeof p.z === 'number' &&
          typeof p.headingDeg === 'number' &&
          typeof p.steps === 'number'
      )
      .slice(-MAX_POINTS);
  } catch {
    return [];
  }
}

export function saveRoute(key: string, points: RoutePoint[]): void {
  try {
    localStorage.setItem(`${ROUTE_STORAGE_PREFIX}${key}`, JSON.stringify(points.slice(-MAX_POINTS)));
  } catch {
    // ignore quota errors
  }
}

export function clearSavedRoute(key: string): void {
  try {
    localStorage.removeItem(`${ROUTE_STORAGE_PREFIX}${key}`);
  } catch {
    // ignore
  }
}

export function exportRouteSvg(segments: RouteSegment[], points: RoutePoint[], title: string): string {
  const srcPts =
    points.length > 0
      ? points
      : [
          { x: 0, z: 0, headingDeg: 0, steps: 0, t: 0 },
        ];
  const segXs = segments.flatMap((s) => [s.x0, s.x1]);
  const segZs = segments.flatMap((s) => [s.z0, s.z1]);
  const minX = Math.min(0, ...segXs, ...srcPts.map((p) => p.x)) - 1;
  const maxX = Math.max(0, ...segXs, ...srcPts.map((p) => p.x)) + 1;
  const minZ = Math.min(0, ...segZs, ...srcPts.map((p) => p.z)) - 1;
  const maxZ = Math.max(0, ...segZs, ...srcPts.map((p) => p.z)) + 1;
  const spanX = Math.max(3, maxX - minX);
  const spanZ = Math.max(3, maxZ - minZ);
  const w = 900;
  const h = 640;
  const scale = Math.min((w - 120) / spanX, (h - 120) / spanZ);
  const ox = w / 2 - ((minX + maxX) / 2) * scale;
  const oy = h / 2 + ((minZ + maxZ) / 2) * scale;
  const tx = (x: number) => ox + x * scale;
  const ty = (z: number) => oy - z * scale;

  const lines = segments
    .map((s, i) => {
      const x0 = tx(s.x0);
      const y0 = ty(s.z0);
      const x1 = tx(s.x1);
      const y1 = ty(s.z1);
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy) || 1;
      const nx = (-dy / len) * 20 * (i % 2 === 0 ? 1 : -1);
      const ny = (dx / len) * 20 * (i % 2 === 0 ? 1 : -1);
      const mx = (x0 + x1) / 2 + nx;
      const my = (y0 + y1) / 2 + ny;
      return `
  <line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="#CCFF00" stroke-width="5" stroke-linecap="round"/>
  <circle cx="${x0.toFixed(1)}" cy="${y0.toFixed(1)}" r="5" fill="#09090B" stroke="#CCFF00" stroke-width="2.5"/>
  <text x="${mx.toFixed(1)}" y="${my.toFixed(1)}" fill="#F4F4F6" font-family="monospace" font-size="14" font-weight="600" text-anchor="middle" dominant-baseline="middle">${formatDistance(s.distM)}</text>`;
    })
    .join('');

  const endPt =
    segments.length > 0
      ? { x: segments[segments.length - 1].x1, z: segments[segments.length - 1].z1 }
      : srcPts[srcPts.length - 1];
  const startPt = srcPts[0];

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
  <rect width="${w}" height="${h}" fill="#09090B"/>
  <text x="36" y="42" fill="#F4F4F6" font-family="sans-serif" font-size="20" font-weight="700">${title.replace(/[<>&"]/g, '')}</text>
  ${lines}
  <circle cx="${tx(startPt.x).toFixed(1)}" cy="${ty(startPt.z).toFixed(1)}" r="8" fill="#09090B" stroke="#F4F4F6" stroke-width="3"/>
  <circle cx="${tx(endPt.x).toFixed(1)}" cy="${ty(endPt.z).toFixed(1)}" r="9" fill="#CCFF00"/>
</svg>`;
}
