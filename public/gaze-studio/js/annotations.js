// Custom face annotation points (P1..Pn) & lines:
// MediaPipe 468 landmark anchoring, 3D raycast placement, 3D distance/angle metrics,
// undo stack, and serialization for localStorage and JSON export/import.

import { loadAnnotationsRaw, saveAnnotationsRaw } from './storage.js';

export function serializeAnnotations(annotations) {
  const points = (annotations?.points || []).map((pt) => {
    const out = {
      id: pt.id,
      x: Number(pt.x.toFixed(5)),
      y: Number(pt.y.toFixed(5)),
      label: pt.label || `P${pt.id}`,
    };
    if (Number.isInteger(pt.anchorIdx) && pt.anchorIdx >= 0) {
      out.anchorIdx = pt.anchorIdx;
      out.offX = Number((pt.offX || 0).toFixed(5));
      out.offY = Number((pt.offY || 0).toFixed(5));
    }
    if (Number.isFinite(pt.x3) && Number.isFinite(pt.y3) && Number.isFinite(pt.z3)) {
      out.x3 = Number(pt.x3.toFixed(5));
      out.y3 = Number(pt.y3.toFixed(5));
      out.z3 = Number(pt.z3.toFixed(5));
    }
    if (Number.isFinite(pt.cmScale) && pt.cmScale > 0) {
      out.cmScale = Number(pt.cmScale.toFixed(4));
    }
    return out;
  });
  const lines = (annotations?.lines || []).map((ln) => {
    const out = { a: ln.a, b: ln.b };
    if (Number.isFinite(ln.dist3dCm)) out.dist3dCm = Number(ln.dist3dCm.toFixed(3));
    if (Number.isFinite(ln.angle3dDeg)) out.angle3dDeg = Number(ln.angle3dDeg.toFixed(2));
    return out;
  });
  return {
    visible: Boolean(annotations?.visible),
    points,
    lines,
    nextId: annotations?.nextId || 1,
  };
}

export function persistAnnotations(annotations) {
  saveAnnotationsRaw(serializeAnnotations(annotations));
}

export function applyAnnotationsObject(state, raw) {
  if (!raw || typeof raw !== 'object') return null;
  const srcPoints = Array.isArray(raw.points) ? raw.points : [];
  const srcLines = Array.isArray(raw.lines) ? raw.lines : [];
  const points = [];
  const validIds = new Set();
  let maxId = 0;

  for (const pt of srcPoints) {
    if (!pt || !Number.isFinite(Number(pt.x)) || !Number.isFinite(Number(pt.y))) continue;
    const id = Number.isInteger(pt.id) && pt.id > 0 ? pt.id : maxId + 1;
    if (validIds.has(id)) continue;
    validIds.add(id);
    if (id > maxId) maxId = id;
    const clean = {
      id,
      x: Math.min(0.99, Math.max(0.01, Number(pt.x))),
      y: Math.min(0.99, Math.max(0.01, Number(pt.y))),
      label: typeof pt.label === 'string' && pt.label.trim() ? pt.label.trim().slice(0, 12) : `P${id}`,
    };
    if (Number.isInteger(pt.anchorIdx) && pt.anchorIdx >= 0 && pt.anchorIdx < 468) {
      clean.anchorIdx = pt.anchorIdx;
      clean.offX = Number.isFinite(Number(pt.offX)) ? Number(pt.offX) : 0;
      clean.offY = Number.isFinite(Number(pt.offY)) ? Number(pt.offY) : 0;
    }
    if (Number.isFinite(Number(pt.x3)) && Number.isFinite(Number(pt.y3)) && Number.isFinite(Number(pt.z3))) {
      clean.x3 = Number(pt.x3);
      clean.y3 = Number(pt.y3);
      clean.z3 = Number(pt.z3);
    }
    if (Number.isFinite(Number(pt.cmScale)) && Number(pt.cmScale) > 0) {
      clean.cmScale = Number(pt.cmScale);
    }
    points.push(clean);
  }

  const lines = [];
  const seenPairs = new Set();
  for (const ln of srcLines) {
    if (!ln || !validIds.has(ln.a) || !validIds.has(ln.b) || ln.a === ln.b) continue;
    const key = ln.a < ln.b ? `${ln.a}-${ln.b}` : `${ln.b}-${ln.a}`;
    if (seenPairs.has(key)) continue;
    seenPairs.add(key);
    const cleanLine = { a: ln.a, b: ln.b };
    if (Number.isFinite(Number(ln.dist3dCm))) cleanLine.dist3dCm = Number(ln.dist3dCm);
    if (Number.isFinite(Number(ln.angle3dDeg))) cleanLine.angle3dDeg = Number(ln.angle3dDeg);
    lines.push(cleanLine);
  }

  state.annotations.visible = raw.visible !== false;
  state.annotations.points = points;
  state.annotations.lines = lines;
  state.annotations.nextId = Math.max(
    Number.isInteger(raw.nextId) ? raw.nextId : 1,
    maxId + 1
  );
  state.pendingLinePointId = null;
  state.draggingAnnotPointId = null;
  return { points: points.length, lines: lines.length };
}

export function hydrateAnnotations(state) {
  const parsed = loadAnnotationsRaw();
  if (parsed) applyAnnotationsObject(state, parsed);
}

export function findNearestLandmark468(nx, ny, lm468, maxDist = 0.24) {
  if (!lm468 || lm468.length < 468 * 3) return null;
  let bestIdx = -1;
  let bestD2 = maxDist * maxDist;
  for (let i = 0; i < 468; i++) {
    const o = i * 3;
    const dx = nx - lm468[o];
    const dy = ny - lm468[o + 1];
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestIdx = i;
    }
  }
  if (bestIdx < 0) return null;
  const o = bestIdx * 3;
  return { idx: bestIdx, offX: nx - lm468[o], offY: ny - lm468[o + 1] };
}

export function anchorPointToFace(pt, lm468) {
  const hit = findNearestLandmark468(pt.x, pt.y, lm468);
  if (hit) {
    pt.anchorIdx = hit.idx;
    pt.offX = hit.offX;
    pt.offY = hit.offY;
  } else {
    pt.anchorIdx = -1;
    pt.offX = 0;
    pt.offY = 0;
  }
  return pt.anchorIdx;
}

export function resolveAnnotationsForFrame(annotations, lm468) {
  if (!annotations || !Array.isArray(annotations.points) || !lm468 || lm468.length < 468 * 3) return;
  for (const pt of annotations.points) {
    if (!Number.isInteger(pt.anchorIdx) || pt.anchorIdx < 0 || pt.anchorIdx >= 468) continue;
    const o = pt.anchorIdx * 3;
    pt.x = Math.min(0.99, Math.max(0.01, lm468[o] + (pt.offX || 0)));
    pt.y = Math.min(0.99, Math.max(0.01, lm468[o + 1] + (pt.offY || 0)));
  }
}

export function computeLine3DMetrics(pa, pb) {
  if (!pa || !pb) return null;
  if (
    !Number.isFinite(pa.x3) || !Number.isFinite(pa.y3) || !Number.isFinite(pa.z3) ||
    !Number.isFinite(pb.x3) || !Number.isFinite(pb.y3) || !Number.isFinite(pb.z3)
  ) {
    return null;
  }
  const dx = pb.x3 - pa.x3;
  const dy = pb.y3 - pa.y3;
  const dz = pb.z3 - pa.z3;
  const scaleA = Number.isFinite(pa.cmScale) && pa.cmScale > 0 ? pa.cmScale : 9.8;
  const scaleB = Number.isFinite(pb.cmScale) && pb.cmScale > 0 ? pb.cmScale : scaleA;
  const dist3dCm = Math.hypot(dx, dy, dz) * ((scaleA + scaleB) * 0.5);
  const horiz = Math.max(1e-5, Math.hypot(dx, dz));
  const angle3dDeg = (Math.atan2(dy, horiz) * 180) / Math.PI;
  return { dist3dCm, angle3dDeg };
}

export function findNearestAnnotPoint(annotations, x, y, maxDist = 0.036) {
  let best = null;
  let bestD = maxDist;
  for (const pt of annotations.points) {
    const d = Math.hypot(pt.x - x, pt.y - y);
    if (d < bestD) {
      bestD = d;
      best = pt;
    }
  }
  return best;
}

export function pushAnnotUndo(state) {
  state.annotHistory.push(JSON.stringify({
    points: state.annotations.points,
    lines: state.annotations.lines,
    nextId: state.annotations.nextId,
  }));
  if (state.annotHistory.length > 40) state.annotHistory.shift();
}

export function popAnnotUndo(state) {
  const prev = state.annotHistory.pop();
  if (!prev) return false;
  try {
    const snap = JSON.parse(prev);
    state.annotations.points = snap.points || [];
    state.annotations.lines = snap.lines || [];
    state.annotations.nextId = snap.nextId || 1;
    state.pendingLinePointId = null;
    persistAnnotations(state.annotations);
    return true;
  } catch {
    return false;
  }
}

export function clearAllAnnotations(state) {
  if (state.annotations.points.length === 0 && state.annotations.lines.length === 0) return false;
  pushAnnotUndo(state);
  state.annotations.points = [];
  state.annotations.lines = [];
  state.annotations.nextId = 1;
  state.pendingLinePointId = null;
  persistAnnotations(state.annotations);
  return true;
}

export function handleAnnot2DTap({ state, pt, isDrag, t, showToast, updateAnnotButtons }) {
  const lm468 = state.lastTracking?.faceLandmarks468;

  if (state.tapTarget === 'point') {
    if (!isDrag) {
      const hit = findNearestAnnotPoint(state.annotations, pt.x, pt.y);
      if (hit) {
        pushAnnotUndo(state);
        state.draggingAnnotPointId = hit.id;
      } else {
        pushAnnotUndo(state);
        const id = state.annotations.nextId++;
        const newPt = { id, x: pt.x, y: pt.y, label: `P${id}` };
        const anchorIdx = anchorPointToFace(newPt, lm468);
        state.annotations.points.push(newPt);
        state.draggingAnnotPointId = id;
        persistAnnotations(state.annotations);
        updateAnnotButtons();
        showToast(anchorIdx >= 0
          ? t('toastPointAnchored', { n: id, idx: anchorIdx })
          : t('toastPointAdded', { n: id }));
      }
      state.forceRender = true;
    } else if (state.draggingAnnotPointId !== null) {
      const p = state.annotations.points.find((item) => item.id === state.draggingAnnotPointId);
      if (p) {
        p.x = pt.x;
        p.y = pt.y;
        delete p.x3;
        delete p.y3;
        delete p.z3;
        anchorPointToFace(p, lm468);
        state.forceRender = true;
      }
    }
    return;
  }

  if (state.tapTarget === 'line') {
    if (isDrag) return;
    let targetPt = findNearestAnnotPoint(state.annotations, pt.x, pt.y);
    if (!targetPt) {
      pushAnnotUndo(state);
      const id = state.annotations.nextId++;
      targetPt = { id, x: pt.x, y: pt.y, label: `P${id}` };
      anchorPointToFace(targetPt, lm468);
      state.annotations.points.push(targetPt);
    }
    if (state.pendingLinePointId === null) {
      state.pendingLinePointId = targetPt.id;
      showToast(t('toastLineSelectEnd', { p: targetPt.label }));
    } else if (state.pendingLinePointId !== targetPt.id) {
      const a = state.pendingLinePointId;
      const b = targetPt.id;
      const exists = state.annotations.lines.some((ln) => (ln.a === a && ln.b === b) || (ln.a === b && ln.b === a));
      if (!exists) {
        pushAnnotUndo(state);
        const ptA = state.annotations.points.find((item) => item.id === a);
        const lineObj = { a, b };
        const m3 = computeLine3DMetrics(ptA, targetPt);
        if (m3) {
          lineObj.dist3dCm = m3.dist3dCm;
          lineObj.angle3dDeg = m3.angle3dDeg;
        }
        state.annotations.lines.push(lineObj);
        showToast(m3
          ? t('toastLine3dAdded', { dist: m3.dist3dCm.toFixed(1), angle: m3.angle3dDeg.toFixed(0) })
          : t('toastLineAdded'));
      }
      state.pendingLinePointId = null;
    } else {
      state.pendingLinePointId = null;
    }
    persistAnnotations(state.annotations);
    updateAnnotButtons();
    state.forceRender = true;
  }
}

export function handleAnnot3DClick({ state, payload, t, showToast, updateAnnotButtons }) {
  if (!state.hasMedia) return;
  const { anchorIdx, x, y, hit3d, cmScale } = payload;
  const lm468 = state.lastTracking?.faceLandmarks468;
  const fallbackX = (lm468 && anchorIdx >= 0) ? lm468[anchorIdx * 3] : 0.5;
  const fallbackY = (lm468 && anchorIdx >= 0) ? lm468[anchorIdx * 3 + 1] : 0.5;
  const nx = Number.isFinite(x) ? x : fallbackX;
  const ny = Number.isFinite(y) ? y : fallbackY;

  const findExisting3D = () => {
    if (anchorIdx >= 0) {
      const byAnchor = state.annotations.points.find((p) => p.anchorIdx === anchorIdx);
      if (byAnchor) return byAnchor;
    }
    if (hit3d) {
      for (const p of state.annotations.points) {
        if (Number.isFinite(p.x3) && Math.hypot(p.x3 - hit3d.x, p.y3 - hit3d.y, p.z3 - hit3d.z) < 0.08) {
          return p;
        }
      }
    }
    return findNearestAnnotPoint(state.annotations, nx, ny, 0.032);
  };

  if (state.tapTarget === 'line') {
    let targetPt = findExisting3D();
    if (!targetPt) {
      pushAnnotUndo(state);
      const id = state.annotations.nextId++;
      targetPt = {
        id,
        x: Math.min(0.99, Math.max(0.01, nx)),
        y: Math.min(0.99, Math.max(0.01, ny)),
        label: `P${id}`,
        anchorIdx: anchorIdx >= 0 ? anchorIdx : -1,
        offX: 0,
        offY: 0,
        x3: hit3d?.x,
        y3: hit3d?.y,
        z3: hit3d?.z,
        cmScale,
      };
      state.annotations.points.push(targetPt);
    } else if (hit3d) {
      targetPt.x3 = hit3d.x;
      targetPt.y3 = hit3d.y;
      targetPt.z3 = hit3d.z;
      targetPt.cmScale = cmScale;
    }

    if (state.pendingLinePointId === null) {
      state.pendingLinePointId = targetPt.id;
      showToast(t('toastLineSelectEnd', { p: targetPt.label }));
    } else if (state.pendingLinePointId !== targetPt.id) {
      const a = state.pendingLinePointId;
      const b = targetPt.id;
      const exists = state.annotations.lines.some((ln) => (ln.a === a && ln.b === b) || (ln.a === b && ln.b === a));
      if (!exists) {
        pushAnnotUndo(state);
        const ptA = state.annotations.points.find((p) => p.id === a);
        const lineObj = { a, b };
        const m3 = computeLine3DMetrics(ptA, targetPt);
        if (m3) {
          lineObj.dist3dCm = m3.dist3dCm;
          lineObj.angle3dDeg = m3.angle3dDeg;
        }
        state.annotations.lines.push(lineObj);
        showToast(m3
          ? t('toastLine3dAdded', { dist: m3.dist3dCm.toFixed(1), angle: m3.angle3dDeg.toFixed(0) })
          : t('toastLineAdded'));
      }
      state.pendingLinePointId = null;
    } else {
      state.pendingLinePointId = null;
    }
    persistAnnotations(state.annotations);
    updateAnnotButtons();
    state.forceRender = true;
    return;
  }

  pushAnnotUndo(state);
  const id = state.annotations.nextId++;
  const newPt = {
    id,
    x: Math.min(0.99, Math.max(0.01, nx)),
    y: Math.min(0.99, Math.max(0.01, ny)),
    label: `P${id}`,
    anchorIdx: anchorIdx >= 0 ? anchorIdx : -1,
    offX: 0,
    offY: 0,
    x3: hit3d?.x,
    y3: hit3d?.y,
    z3: hit3d?.z,
    cmScale,
  };
  state.annotations.points.push(newPt);
  persistAnnotations(state.annotations);
  updateAnnotButtons();
  state.forceRender = true;
  showToast(anchorIdx >= 0
    ? t('toastPoint3dAdded', { n: id, idx: anchorIdx })
    : t('toastPointAdded', { n: id }));
}
