import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { BeaconData } from '../types/beacon';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

const BEACON_COLLECTION = 'beacon_sessions';

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
}

function sanitizeCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 16);
}

export function normalizeBeaconSessionId(code: string, uid: string): string {
  const safeCode = sanitizeCode(code) || 'A04-0001';
  const safeUid = sanitizeId(uid).slice(0, 24);
  return `${safeUid}_${safeCode}`;
}

export interface BeaconPayload {
  code: string;
  deviceName: string;
  headingDeg: number;
  relX: number;
  relZ: number;
  steps: number;
  lat: number;
  lng: number;
  gpsAccuracyM: number;
  gpsActive: boolean;
  imuActive: boolean;
}

export async function createOrResetBeaconSession(payload: BeaconPayload): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Потрібен вхід через Google.');
  const safeCode = sanitizeCode(payload.code);
  if (safeCode.length < 4) throw new Error('Код маяка має містити щонайменше 4 символи.');
  const sessionId = normalizeBeaconSessionId(safeCode, uid);
  const path = `${BEACON_COLLECTION}/${sessionId}`;

  try {
    await setDoc(doc(db, BEACON_COLLECTION, sessionId), {
      ownerId: uid,
      code: safeCode,
      deviceName: (payload.deviceName.trim() || 'Samsung A04').slice(0, 64),
      headingDeg: clamp(payload.headingDeg, 0, 360),
      relX: clamp(payload.relX, -500, 500),
      relZ: clamp(payload.relZ, -500, 500),
      steps: Math.round(clamp(payload.steps, 0, 1000000)),
      lat: clamp(payload.lat, -90, 90),
      lng: clamp(payload.lng, -180, 180),
      gpsAccuracyM: clamp(payload.gpsAccuracyM, 0, 50000),
      gpsActive: Boolean(payload.gpsActive),
      imuActive: Boolean(payload.imuActive),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return sessionId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function pushBeaconTelemetry(
  sessionId: string,
  payload: Omit<BeaconPayload, 'code'>
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeId(sessionId);
  const path = `${BEACON_COLLECTION}/${safeId}`;

  try {
    await updateDoc(doc(db, BEACON_COLLECTION, safeId), {
      deviceName: (payload.deviceName.trim() || 'Samsung A04').slice(0, 64),
      headingDeg: clamp(payload.headingDeg, 0, 360),
      relX: clamp(payload.relX, -500, 500),
      relZ: clamp(payload.relZ, -500, 500),
      steps: Math.round(clamp(payload.steps, 0, 1000000)),
      lat: clamp(payload.lat, -90, 90),
      lng: clamp(payload.lng, -180, 180),
      gpsAccuracyM: clamp(payload.gpsAccuracyM, 0, 50000),
      gpsActive: Boolean(payload.gpsActive),
      imuActive: Boolean(payload.imuActive),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteBeaconSession(sessionId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeId(sessionId);
  const path = `${BEACON_COLLECTION}/${safeId}`;
  try {
    await deleteDoc(doc(db, BEACON_COLLECTION, safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

const beaconFreshness = new Map<string, { sig: string; receivedAtMs: number }>();

export function subscribeMyBeacons(
  uid: string,
  onData: (sessions: BeaconData[]) => void,
  onErr?: (msg: string) => void
): () => void {
  const q = query(collection(db, BEACON_COLLECTION), where('ownerId', '==', uid), limit(6));
  return onSnapshot(
    q,
    (snap) => {
      const nowMs = Date.now();
      const items: BeaconData[] = snap.docs.map((d) => {
        const data = d.data();
        const serverTs = data.updatedAt instanceof Timestamp ? data.updatedAt.toMillis() : nowMs;
        const sig = `${data.relX}|${data.relZ}|${data.headingDeg}|${data.steps}|${data.lat}|${data.lng}|${data.gpsActive}|${data.imuActive}|${serverTs}`;
        const prev = beaconFreshness.get(d.id);
        let effectiveTs = serverTs;
        if (!prev) {
          beaconFreshness.set(d.id, { sig, receivedAtMs: serverTs });
        } else if (prev.sig !== sig) {
          effectiveTs = nowMs;
          beaconFreshness.set(d.id, { sig, receivedAtMs: nowMs });
        } else {
          effectiveTs = prev.receivedAtMs;
        }
        return {
          id: d.id,
          ownerId: String(data.ownerId ?? ''),
          code: String(data.code ?? ''),
          deviceName: String(data.deviceName ?? 'Samsung A04'),
          headingDeg: Number(data.headingDeg ?? 0),
          relX: Number(data.relX ?? 0),
          relZ: Number(data.relZ ?? 0),
          steps: Number(data.steps ?? 0),
          lat: Number(data.lat ?? 0),
          lng: Number(data.lng ?? 0),
          gpsAccuracyM: Number(data.gpsAccuracyM ?? 0),
          gpsActive: Boolean(data.gpsActive),
          imuActive: Boolean(data.imuActive),
          updatedAtMs: effectiveTs,
        };
      });
      items.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onData(items);
    },
    (error) => {
      onErr?.(error.message);
      handleFirestoreError(error, OperationType.LIST, BEACON_COLLECTION);
    }
  );
}
