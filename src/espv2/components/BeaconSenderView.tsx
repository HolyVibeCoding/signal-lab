import { User } from 'firebase/auth';
import {
  ArrowUp,
  Camera,
  CameraOff,
  Footprints,
  Lock,
  LogIn,
  MapPin,
  Radio,
  RotateCcw,
  RotateCw,
  Unlock,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BeaconSensorEngine } from '../lib/beaconSensors';
import {
  createOrResetBeaconSession,
  pushBeaconTelemetry,
} from '../lib/beaconStore';
import { OpticalTurnTracker } from '../lib/opticalTurn';
import {
  appendRoutePoint,
  buildRouteSegments,
  formatDistance,
  latLngToLocalMeters,
  normalizeDeg,
  shortestAngleDelta,
} from '../lib/routeMath';
import { RoutePoint, SensorDiagnostics } from '../types/beacon';
import { CompassDial } from './CompassDial';

interface BeaconSenderViewProps {
  user: User | null;
  onSignIn: () => Promise<void>;
  onSelectBeacon: (id: string) => void;
  onOpenMap: () => void;
}

function generateCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'A04-';
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

const DEFAULT_DIAG: SensorDiagnostics = {
  activeSource: 'none',
  absCompassSeen: false,
  absCompassMoving: false,
  relCompassSeen: false,
  relCompassMoving: false,
  gyroSeen: false,
  gyroMoving: false,
  accelSeen: false,
  gpsActive: false,
  gpsAccuracyM: 0,
  permissionState: 'idle',
  motionSampleHz: 0,
};

export function BeaconSenderView({
  user,
  onSignIn,
  onSelectBeacon,
  onOpenMap,
}: BeaconSenderViewProps) {
  const [code, setCode] = useState<string>(() => {
    try {
      return localStorage.getItem('esp-v2-beacon-code') || generateCode();
    } catch {
      return generateCode();
    }
  });
  const [deviceName, setDeviceName] = useState('Samsung A04');
  const [stepLengthM, setStepLengthM] = useState(0.68);
  const [broadcasting, setBroadcasting] = useState(false);
  const [opticalActive, setOpticalActive] = useState(false);
  const [opticalLowLight, setOpticalLowLight] = useState(false);
  const [opticalRateDeg, setOpticalRateDeg] = useState(0);
  const [opticalQuality, setOpticalQuality] = useState(0);
  const [opticalFpsLive, setOpticalFpsLive] = useState(true);
  const [opticalSens, setOpticalSens] = useState(1.0);
  const [noHardwareTurn, setNoHardwareTurn] = useState(false);
  const [gpsActive, setGpsActive] = useState(false);
  const [fullGpsMode, setFullGpsMode] = useState(true);
  const [gpsLocked, setGpsLocked] = useState(false);
  const [pocketLock, setPocketLock] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState('Готово до запуску');

  // Live local sensor telemetry
  const [headingDeg, setHeadingDeg] = useState(0);
  const [steps, setSteps] = useState(0);
  const [relX, setRelX] = useState(0);
  const [relZ, setRelZ] = useState(0);
  const [lat, setLat] = useState(0);
  const [lng, setLng] = useState(0);
  const [diag, setDiag] = useState<SensorDiagnostics>(DEFAULT_DIAG);
  const [previewPts, setPreviewPts] = useState<RoutePoint[]>([
    { x: 0, z: 0, headingDeg: 0, steps: 0, t: Date.now() },
  ]);

  const sessionIdRef = useRef<string | null>(null);
  const engineRef = useRef<BeaconSensorEngine | null>(null);
  const opticalRef = useRef<OpticalTurnTracker | null>(null);
  const opticalVideoRef = useRef<HTMLVideoElement | null>(null);
  const prevGpsRef = useRef<{ x: number; z: number } | null>(null);
  const gpsOriginRef = useRef<{ lat: number; lng: number } | null>(null);
  const gpsOriginAccRef = useRef(999);
  const gpsSmoothRef = useRef<{ x: number; z: number } | null>(null);
  const gpsLockedRef = useRef(false);
  const fullGpsModeRef = useRef(true);
  const broadcastStartedMsRef = useRef(0);
  const headingRef = useRef(0);
  const stepsRef = useRef(0);
  const relXRef = useRef(0);
  const relZRef = useRef(0);
  const latRef = useRef(0);
  const lngRef = useRef(0);
  const gpsAccRef = useRef(0);
  const gpsActiveRef = useRef(false);
  const stepLengthRef = useRef(stepLengthM);
  const deviceNameRef = useRef(deviceName);
  const broadcastingRef = useRef(false);

  const lastFlushMsRef = useRef(0);
  const lastFlushedHeadingRef = useRef(0);
  const dirtyRef = useRef(false);
  const syncTimerRef = useRef<number | null>(null);
  const gpsWatchRef = useRef<number | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  useEffect(() => {
    stepLengthRef.current = stepLengthM;
  }, [stepLengthM]);

  useEffect(() => {
    deviceNameRef.current = deviceName;
  }, [deviceName]);

  useEffect(() => {
    fullGpsModeRef.current = fullGpsMode;
  }, [fullGpsMode]);

  useEffect(() => {
    try {
      localStorage.setItem('esp-v2-beacon-code', code);
    } catch {
      // ignore
    }
  }, [code]);

  const flushTelemetryNow = useCallback((force = false) => {
    const sid = sessionIdRef.current;
    if (!sid) return;
    const now = Date.now();
    if (!force && now - lastFlushMsRef.current < 280) {
      dirtyRef.current = true;
      return;
    }
    dirtyRef.current = false;
    lastFlushMsRef.current = now;
    lastFlushedHeadingRef.current = headingRef.current;

    void pushBeaconTelemetry(sid, {
      deviceName: deviceNameRef.current,
      headingDeg: normalizeDeg(headingRef.current),
      relX: Number(relXRef.current.toFixed(2)),
      relZ: Number(relZRef.current.toFixed(2)),
      steps: stepsRef.current,
      lat: latRef.current,
      lng: lngRef.current,
      gpsAccuracyM: gpsAccRef.current,
      gpsActive: gpsActiveRef.current,
      imuActive: broadcastingRef.current,
    }).catch((err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Помилка відправки сигналу');
    });
  }, []);

  const recordStep = useCallback(
    (deg: number) => {
      stepsRef.current += 1;
      setSteps(stepsRef.current);

      // In Full GPS mode with an active lock, never let raw step dead-reckoning
      // fight against real GPS coordinates (prevents crooked diagonal lines!).
      if (gpsActiveRef.current && fullGpsModeRef.current && gpsLockedRef.current) {
        dirtyRef.current = true;
        if (broadcastingRef.current) {
          flushTelemetryNow(false);
        }
        return;
      }

      const rad = (normalizeDeg(deg) * Math.PI) / 180;
      const stride = stepLengthRef.current;
      relXRef.current = Math.max(-500, Math.min(500, relXRef.current + Math.sin(rad) * stride));
      relZRef.current = Math.max(-500, Math.min(500, relZRef.current + Math.cos(rad) * stride));

      setRelX(relXRef.current);
      setRelZ(relZRef.current);
      setPreviewPts((prev) =>
        appendRoutePoint(prev, {
          x: relXRef.current,
          z: relZRef.current,
          headingDeg: deg,
          steps: stepsRef.current,
        })
      );
      dirtyRef.current = true;
      if (broadcastingRef.current) {
        flushTelemetryNow(false);
      }
    },
    [flushTelemetryNow]
  );

  const ensureEngine = useCallback(() => {
    if (!engineRef.current) {
      engineRef.current = new BeaconSensorEngine({
        onHeading: (nextDeg, _src, nextDiag) => {
          headingRef.current = nextDeg;
          setHeadingDeg(Math.round(nextDeg));
          setDiag(nextDiag);
          dirtyRef.current = true;
          if (broadcastingRef.current) {
            const turnDelta = Math.abs(shortestAngleDelta(lastFlushedHeadingRef.current, nextDeg));
            if (turnDelta >= 15) {
              flushTelemetryNow(false);
            }
          }
        },
        onStep: (deg) => {
          recordStep(deg);
        },
        onDiagnostics: (nextDiag) => {
          setDiag(nextDiag);
        },
      });
    }
    return engineRef.current;
  }, [flushTelemetryNow, recordStep]);

  const stopGps = useCallback(() => {
    if (gpsWatchRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(gpsWatchRef.current);
      gpsWatchRef.current = null;
    }
    gpsActiveRef.current = false;
    gpsOriginRef.current = null;
    gpsOriginAccRef.current = 999;
    gpsSmoothRef.current = null;
    gpsLockedRef.current = false;
    prevGpsRef.current = null;
    setGpsActive(false);
    setGpsLocked(false);
    engineRef.current?.setGpsStatus(false, 0);
    dirtyRef.current = true;
  }, []);

  const startGps = useCallback(() => {
    setErrorMsg(null);
    if (!('geolocation' in navigator)) {
      setErrorMsg('Браузер не підтримує GPS.');
      return;
    }
    stopGps();
    gpsActiveRef.current = true;
    setGpsActive(true);
    setStatusMsg('Очікування фіксу GPS...');
    gpsWatchRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const nextLat = pos.coords.latitude;
        const nextLng = pos.coords.longitude;
        const acc = Math.max(1, Math.round(pos.coords.accuracy));
        latRef.current = nextLat;
        lngRef.current = nextLng;
        gpsAccRef.current = acc;
        setLat(nextLat);
        setLng(nextLng);
        engineRef.current?.setGpsStatus(true, acc);

        // Ignore cell-tower / Wi-Fi fixes (> 25 m) — they are useless for 1–10 m walks
        // and MUST NOT lock Full GPS mode or poison the heading/origin!
        if (acc > 25) {
          gpsLockedRef.current = false;
          setGpsLocked(false);
          setStatusMsg(`Слабкий GPS (±${acc} м) — для коротких дистанцій потрібен відкритий простір (≤25 м)`);
          dirtyRef.current = true;
          return;
        }

        gpsLockedRef.current = true;
        setGpsLocked(true);

        // First good fix sets local metric origin (0, 0 m) right where you stand.
        // If we barely moved (< 1.5 m) and a much sharper fix arrives, refine origin cleanly.
        const distWalkedSoFar = Math.hypot(relXRef.current, relZRef.current);
        const canRefineOrigin =
          gpsOriginRef.current !== null &&
          distWalkedSoFar < 1.5 &&
          acc <= Math.max(8, gpsOriginAccRef.current * 0.55);

        if (!gpsOriginRef.current || canRefineOrigin) {
          gpsOriginRef.current = { lat: nextLat, lng: nextLng };
          gpsOriginAccRef.current = acc;
          gpsSmoothRef.current = { x: 0, z: 0 };
          prevGpsRef.current = { x: 0, z: 0 };
          setStatusMsg(
            canRefineOrigin
              ? `GPS уточнено (±${acc} м) — оновлено старт (0, 0 м)`
              : `GPS зафіксовано (±${acc} м) — точка старту (0, 0 м)`
          );
          dirtyRef.current = true;
          return;
        }

        const rawM = latLngToLocalMeters(
          nextLat,
          nextLng,
          gpsOriginRef.current.lat,
          gpsOriginRef.current.lng
        );

        const sm = gpsSmoothRef.current ?? rawM;
        const jumpM = Math.hypot(rawM.x - sm.x, rawM.z - sm.z);

        // Reject obvious multipath spikes
        if (jumpM > Math.max(10, acc * 1.5)) {
          return;
        }

        // Adaptive smoothing: responsive on good accuracy (±3–6m), steady on coarser (±15–30m)
        const gain = acc <= 5 ? 0.65 : acc <= 10 ? 0.48 : acc <= 20 ? 0.34 : 0.22;
        const sx = sm.x + (rawM.x - sm.x) * gain;
        const sz = sm.z + (rawM.z - sm.z) * gain;
        gpsSmoothRef.current = { x: sx, z: sz };

        // Update heading from real short-distance movement (>= 1.1 m) or native GPS heading
        const anchor = prevGpsRef.current ?? { x: sx, z: sz };
        const moveDx = sx - anchor.x;
        const moveDz = sz - anchor.z;
        const moveDist = Math.hypot(moveDx, moveDz);

        if (
          typeof pos.coords.heading === 'number' &&
          Number.isFinite(pos.coords.heading) &&
          (pos.coords.speed ?? 0) > 0.35
        ) {
          ensureEngine().applyExternalAbsoluteHeading(pos.coords.heading, 'gps');
        } else if (moveDist >= 1.1) {
          const bearing = normalizeDeg((Math.atan2(moveDx, moveDz) * 180) / Math.PI);
          ensureEngine().applyExternalAbsoluteHeading(bearing, 'gps');
          prevGpsRef.current = { x: sx, z: sz };
        }

        // Push real GPS position into (relX, relZ) even on short distances (>= 0.65 m)!
        if (fullGpsModeRef.current) {
          const distFromShown = Math.hypot(sx - relXRef.current, sz - relZRef.current);
          if (distFromShown >= 0.65) {
            relXRef.current = sx;
            relZRef.current = sz;
            setRelX(sx);
            setRelZ(sz);
            setPreviewPts((prev) =>
              appendRoutePoint(prev, {
                x: sx,
                z: sz,
                headingDeg: headingRef.current,
                steps: stepsRef.current,
              })
            );
            setStatusMsg(`Повний GPS ±${acc} м · зсув ${Math.hypot(sx, sz).toFixed(1)} м`);
            dirtyRef.current = true;
            if (broadcastingRef.current) {
              flushTelemetryNow(false);
            }
          }
        } else {
          // Hybrid mode: gently pull step dead-reckoning toward real GPS to prevent long-term drift
          const pull = acc <= 8 ? 0.45 : acc <= 18 ? 0.28 : 0.14;
          relXRef.current = relXRef.current * (1 - pull) + sx * pull;
          relZRef.current = relZRef.current * (1 - pull) + sz * pull;
          setRelX(relXRef.current);
          setRelZ(relZRef.current);
          setPreviewPts((prev) =>
            appendRoutePoint(prev, {
              x: relXRef.current,
              z: relZRef.current,
              headingDeg: headingRef.current,
              steps: stepsRef.current,
            })
          );
          dirtyRef.current = true;
          if (broadcastingRef.current) {
            flushTelemetryNow(false);
          }
        }
      },
      (err) => {
        setErrorMsg(`GPS: ${err.message}`);
        stopGps();
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
    );
  }, [ensureEngine, flushTelemetryNow, stopGps]);

  const stopOptical = useCallback(() => {
    opticalRef.current?.stop();
    setOpticalActive(false);
    setOpticalLowLight(false);
    setOpticalRateDeg(0);
    setOpticalQuality(0);
    setOpticalFpsLive(true);
  }, []);

  const toggleOptical = useCallback(async () => {
    setErrorMsg(null);
    if (opticalActive) {
      stopOptical();
      setStatusMsg('Камеру-поворот вимкнено');
      return;
    }
    const videoEl = opticalVideoRef.current;
    if (!videoEl) {
      setErrorMsg('Не вдалося знайти відеопотік камери.');
      return;
    }
    if (!opticalRef.current) {
      opticalRef.current = new OpticalTurnTracker({
        onDelta: (sample) => {
          setOpticalLowLight(sample.lowLight);
          setOpticalRateDeg(Math.round(sample.rateDegSec));
          setOpticalQuality(sample.quality);
          setOpticalFpsLive(sample.fpsLive);
          if (Math.abs(sample.deltaDeg) > 0.01) {
            ensureEngine().applyExternalDelta(sample.deltaDeg, 'optical');
          }
        },
        onError: (msg) => {
          setErrorMsg(msg);
          stopOptical();
        },
      });
    }
    opticalRef.current.setSensitivity(opticalSens);
    const ok = await opticalRef.current.start(videoEl);
    if (ok) {
      setOpticalActive(true);
      setNoHardwareTurn(false);
      setStatusMsg('Камера-поворот активна — повертай телефон плавно');
    }
  }, [ensureEngine, opticalActive, opticalSens, stopOptical]);

  useEffect(() => {
    opticalRef.current?.setSensitivity(opticalSens);
  }, [opticalSens]);

  const stopBroadcast = useCallback(() => {
    broadcastingRef.current = false;
    setBroadcasting(false);
    if (syncTimerRef.current !== null) {
      window.clearInterval(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    engineRef.current?.stop();
    stopOptical();
    stopGps();
    if (wakeLockRef.current) {
      void wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
    if (sessionIdRef.current) {
      void pushBeaconTelemetry(sessionIdRef.current, {
        deviceName: deviceNameRef.current,
        headingDeg: normalizeDeg(headingRef.current),
        relX: Number(relXRef.current.toFixed(2)),
        relZ: Number(relZRef.current.toFixed(2)),
        steps: stepsRef.current,
        lat: latRef.current,
        lng: lngRef.current,
        gpsAccuracyM: gpsAccRef.current,
        gpsActive: false,
        imuActive: false,
      }).catch(() => {});
    }
    setStatusMsg('Трансляцію зупинено');
  }, [stopGps, stopOptical]);

  useEffect(() => {
    return () => {
      broadcastingRef.current = false;
      if (syncTimerRef.current !== null) {
        window.clearInterval(syncTimerRef.current);
      }
      engineRef.current?.stop();
      opticalRef.current?.stop();
      if (gpsWatchRef.current !== null && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(gpsWatchRef.current);
      }
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      if (!broadcastingRef.current || document.visibilityState !== 'visible') return;
      const nav = navigator as Navigator & {
        wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> };
      };
      if (nav.wakeLock && !wakeLockRef.current) {
        void nav.wakeLock
          .request('screen')
          .then((lock) => {
            wakeLockRef.current = lock;
          })
          .catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const startBroadcast = useCallback(async () => {
    setErrorMsg(null);
    if (!user) {
      setErrorMsg('Спочатку увійди через Google, щоб синхронізувати маяк із планшетом.');
      return;
    }

    const engine = ensureEngine();
    await engine.requestPermissions();

    try {
      const sid = await createOrResetBeaconSession({
        code,
        deviceName,
        headingDeg: normalizeDeg(headingRef.current),
        relX: relXRef.current,
        relZ: relZRef.current,
        steps: stepsRef.current,
        lat: latRef.current,
        lng: lngRef.current,
        gpsAccuracyM: gpsAccRef.current,
        gpsActive: gpsActiveRef.current,
        imuActive: true,
      });
      sessionIdRef.current = sid;
      onSelectBeacon(sid);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не вдалося створити сесію маяка.');
      return;
    }

    engine.start();
    broadcastingRef.current = true;
    broadcastStartedMsRef.current = Date.now();
    setNoHardwareTurn(false);
    setBroadcasting(true);
    lastFlushMsRef.current = Date.now();
    setStatusMsg('Маяк в ефірі — сенсори активні');

    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> };
      };
      if (nav.wakeLock && document.visibilityState === 'visible') {
        wakeLockRef.current = await nav.wakeLock.request('screen');
      }
    } catch {
      // optional
    }

    syncTimerRef.current = window.setInterval(() => {
      if (!sessionIdRef.current) return;
      const now = Date.now();
      // Detect phones lacking compass + gyroscope (like Samsung Galaxy A04) within 2.5 s
      if (broadcastStartedMsRef.current > 0 && now - broadcastStartedMsRef.current > 2500) {
        const d = engine.getDiagnostics();
        const hasHw = d.absCompassMoving || d.relCompassMoving || d.gyroMoving;
        setNoHardwareTurn(!hasHw && !opticalRef.current?.isRunning());
      }
      const elapsed = now - lastFlushMsRef.current;
      if (!dirtyRef.current && elapsed < 7500) return;
      flushTelemetryNow(true);
    }, 800);
  }, [code, deviceName, ensureEngine, flushTelemetryNow, onSelectBeacon, user]);

  const calibrateZero = useCallback(() => {
    ensureEngine().calibrateZero();
    headingRef.current = 0;
    stepsRef.current = 0;
    relXRef.current = 0;
    relZRef.current = 0;
    if (latRef.current !== 0) {
      gpsOriginRef.current = { lat: latRef.current, lng: lngRef.current };
      gpsOriginAccRef.current = gpsAccRef.current || 999;
    } else {
      gpsOriginRef.current = null;
      gpsOriginAccRef.current = 999;
    }
    gpsSmoothRef.current = { x: 0, z: 0 };
    prevGpsRef.current = { x: 0, z: 0 };
    setHeadingDeg(0);
    setSteps(0);
    setRelX(0);
    setRelZ(0);
    setPreviewPts([{ x: 0, z: 0, headingDeg: 0, steps: 0, t: Date.now() }]);
    setStatusMsg(
      latRef.current !== 0
        ? 'Точку 0° і новий GPS-старт (0, 0 м) зафіксовано'
        : 'Точку 0° і старт (0, 0 м) зафіксовано'
    );
    dirtyRef.current = true;
    if (broadcastingRef.current) {
      flushTelemetryNow(true);
    }
  }, [ensureEngine, flushTelemetryNow]);

  const manualTurn = useCallback(
    (deltaDeg: number) => {
      const next = ensureEngine().applyManualTurn(deltaDeg);
      headingRef.current = next;
      setHeadingDeg(Math.round(next));
      try {
        if ('vibrate' in navigator) {
          navigator.vibrate(deltaDeg < 0 ? [45, 45, 45] : 75);
        }
      } catch {
        // ignore haptic errors
      }
      dirtyRef.current = true;
      if (broadcastingRef.current) {
        flushTelemetryNow(true);
      }
    },
    [ensureEngine, flushTelemetryNow]
  );

  // Build crisp mini-schematic for immediate visual turn verification on phone
  const previewSegments = buildRouteSegments(previewPts, true);
  const lastPreviewSeg = previewSegments[previewSegments.length - 1];
  const anchorX = lastPreviewSeg ? lastPreviewSeg.x1 : relX;
  const anchorZ = lastPreviewSeg ? lastPreviewSeg.z1 : relZ;
  const segXs = previewSegments.flatMap((s) => [s.x0, s.x1]);
  const segZs = previewSegments.flatMap((s) => [s.z0, s.z1]);
  const pMinX = Math.min(0, anchorX, ...segXs, ...previewPts.map((p) => p.x)) - 0.6;
  const pMaxX = Math.max(0, anchorX, ...segXs, ...previewPts.map((p) => p.x)) + 0.6;
  const pMinZ = Math.min(0, anchorZ, ...segZs, ...previewPts.map((p) => p.z)) - 0.6;
  const pMaxZ = Math.max(0, anchorZ, ...segZs, ...previewPts.map((p) => p.z)) + 0.6;
  const pW = 300;
  const pH = 144;
  const pScale = Math.min((pW - 36) / Math.max(2.2, pMaxX - pMinX), (pH - 28) / Math.max(2.0, pMaxZ - pMinZ));
  const pOx = pW / 2 - ((pMinX + pMaxX) / 2) * pScale;
  const pOy = pH / 2 + ((pMinZ + pMaxZ) / 2) * pScale;
  const pMap = (x: number, z: number) => ({ x: pOx + x * pScale, y: pOy - z * pScale });
  const pCurr = pMap(anchorX, anchorZ);
  const pStart = pMap(0, 0);

  return (
    <div className="mx-auto w-full max-w-[1160px] px-4 sm:px-6 py-5 sm:py-7 flex flex-col gap-6">
      {/* Intro & Auth */}
      {!user && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] p-4 sm:p-5">
          <div>
            <h2 className="font-display text-base font-bold text-[var(--ink)]">
              Підключи телефон до планшета
            </h2>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">
              Увійди через Google на обох пристроях — і рухи миттєво передаватимуться на мапу.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onSignIn()}
            className="inline-flex h-11 items-center gap-2 px-5 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-bold hover:opacity-90 cursor-pointer whitespace-nowrap"
          >
            <LogIn className="h-4 w-4" />
            Увійти через Google
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live Compass + Mini Route Preview */}
        <section className="lg:col-span-5 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 flex flex-col items-center gap-5">
          <CompassDial
            headingDeg={headingDeg}
            source={diag.activeSource}
            size="lg"
            rotateRing
          />

          {/* Honest hardware alert specifically for phones like Samsung A04 without compass/gyro */}
          {noHardwareTurn && !opticalActive && (
            <div className="w-full rounded-2xl border border-[var(--accent)]/60 bg-[var(--accent-soft)] p-3.5 text-xs leading-relaxed text-[var(--ink)]">
              <strong className="font-bold">У цьому телефоні немає датчика компаса й гіроскопа</strong>{' '}
              (як у Samsung Galaxy A04). Щоб схема реально поверталась, натисни{' '}
              <strong className="font-bold">«Камера-поворот»</strong> або натискай ліву/праву половину екрана в режимі кишені при повороті!
            </div>
          )}

          {gpsActive && diag.gpsAccuracyM > 25 && (
            <div className="w-full rounded-2xl border border-amber-500/60 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-[var(--ink)]">
              <strong className="font-bold">GPS неточний (±{diag.gpsAccuracyM} м)</strong> — це визначення за вишкою зв'язку/Wi-Fi, а не супутниками. Вдома воно не може міряти метри: вийди на вулицю (потрібно ≤15 м) або вимкни GPS і користуйся кроками + кнопками ±90° / 180°.
            </div>
          )}

          {opticalActive && opticalLowLight && (
            <div className="w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg)] p-3 text-xs text-[var(--ink-muted)]">
              Темно або камера закрита — повороти на паузі, щоб не було хибного дрейфу.
            </div>
          )}

          {/* Compact stats strip */}
          <div className="w-full grid grid-cols-3 divide-x divide-[var(--border)] border-t border-b border-[var(--border)] py-3 text-center">
            <div>
              <div className="text-[11px] text-[var(--ink-muted)]">Кроки</div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[var(--ink)]">
                {steps}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--ink-muted)]">X зсув</div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[var(--ink)]">
                {relX >= 0 ? '+' : ''}{relX.toFixed(1)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--ink-muted)]">Z вперед</div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[var(--ink)]">
                {relZ.toFixed(1)}
              </div>
            </div>
          </div>

          {/* Live mini turning preview */}
          <div className="w-full">
            <div className="mb-2 flex items-center justify-between text-xs text-[var(--ink-muted)]">
              <span>Попередній перегляд шляху</span>
              <button
                type="button"
                onClick={onOpenMap}
                className="font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
              >
                На велику мапу →
              </button>
            </div>
            <div className="h-[144px] w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] overflow-hidden">
              <svg viewBox={`0 0 ${pW} ${pH}`} className="h-full w-full block">
                <line x1={0} y1={pH / 2} x2={pW} y2={pH / 2} stroke="var(--grid-minor)" strokeWidth="1" />
                <line x1={pW / 2} y1={0} x2={pW / 2} y2={pH} stroke="var(--grid-minor)" strokeWidth="1" />
                {previewSegments.map((s, i) => {
                  const a = pMap(s.x0, s.z0);
                  const b = pMap(s.x1, s.z1);
                  const dx = b.x - a.x;
                  const dy = b.y - a.y;
                  const len = Math.hypot(dx, dy) || 1;
                  const side = i % 2 === 0 ? 1 : -1;
                  const lx = (a.x + b.x) / 2 + (-dy / len) * 14 * side;
                  const ly = (a.y + b.y) / 2 + (dx / len) * 14 * side;
                  return (
                    <g key={i}>
                      <line
                        x1={a.x}
                        y1={a.y}
                        x2={b.x}
                        y2={b.y}
                        stroke="var(--accent)"
                        strokeWidth="3.5"
                        strokeLinecap="round"
                      />
                      {i > 0 && <circle cx={a.x} cy={a.y} r="3" fill="var(--bg)" stroke="var(--accent)" strokeWidth="2" />}
                      <text
                        x={Math.max(22, Math.min(pW - 22, lx))}
                        y={Math.max(12, Math.min(pH - 8, ly))}
                        fill="var(--ink)"
                        fontSize="9"
                        fontFamily="JetBrains Mono, monospace"
                        fontWeight="600"
                        textAnchor="middle"
                      >
                        {formatDistance(s.distM)}
                      </text>
                    </g>
                  );
                })}
                <circle cx={pStart.x} cy={pStart.y} r="4" fill="var(--bg)" stroke="var(--ink)" strokeWidth="2" />
                <g transform={`translate(${pCurr.x}, ${pCurr.y}) rotate(${headingDeg})`}>
                  <polygon points="0,-24 -10,0 10,0" fill="var(--accent)" opacity="0.24" />
                  <polygon points="0,-9 6,7 0,3 -6,7" fill="var(--accent)" />
                </g>
              </svg>
            </div>
          </div>
        </section>

        {/* Right: Primary Controls, Diagnostics & Manual Test */}
        <section className="lg:col-span-7 flex flex-col gap-5">
          {/* Device & Stride */}
          <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 flex flex-col gap-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--ink-muted)]">
                Назва пристрою
                <input
                  type="text"
                  value={deviceName}
                  maxLength={64}
                  onChange={(e) => setDeviceName(e.target.value)}
                  className="h-11 px-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] text-sm font-semibold text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--ink-muted)]">
                Код пари
                <input
                  type="text"
                  value={code}
                  maxLength={16}
                  onChange={(e) =>
                    setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 16))
                  }
                  className="h-11 px-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] font-mono text-sm font-semibold text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                />
              </label>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--ink-muted)]">Довжина кроку</span>
                <span className="font-mono font-bold tabular-nums text-[var(--ink)]">
                  {stepLengthM.toFixed(2)} м
                </span>
              </div>
              <input
                type="range"
                min={0.45}
                max={0.95}
                step={0.01}
                value={stepLengthM}
                onChange={(e) => setStepLengthM(parseFloat(e.target.value))}
                className="volt-range w-full"
              />
            </div>

            {/* Big Thumb-Friendly Primary Button */}
            <div className="flex flex-col sm:flex-row gap-3">
              {!broadcasting ? (
                <button
                  type="button"
                  onClick={() => void startBroadcast()}
                  disabled={!user}
                  className="flex-1 h-14 inline-flex items-center justify-center gap-2 rounded-2xl bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-extrabold hover:opacity-90 disabled:opacity-40 transition-opacity cursor-pointer"
                >
                  <Radio className="h-5 w-5" />
                  Запустити маяк
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopBroadcast}
                  className="flex-1 h-14 inline-flex items-center justify-center gap-2 rounded-2xl border-2 border-[var(--accent)] text-[var(--ink)] text-sm font-extrabold hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
                >
                  Зупинити трансляцію
                </button>
              )}

              <button
                type="button"
                onClick={calibrateZero}
                className="h-14 px-5 inline-flex items-center justify-center gap-2 rounded-2xl border border-[var(--border-strong)] text-sm font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="h-4 w-4" />
                Старт 0°
              </button>
            </div>

            {/* Optical Camera Turn — works even on Samsung A04 without gyro/compass! */}
            <div className="rounded-2xl border border-[var(--border-strong)] bg-[var(--bg)] p-3.5 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[var(--ink)]">
                    Камера-поворот (для Samsung A04)
                  </div>
                  <div className="text-[11px] text-[var(--ink-muted)]">
                    Ловить реальні повороти вправо/вліво через задню камеру без гіроскопа
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void toggleOptical()}
                  className={`h-10 px-4 inline-flex items-center gap-1.5 rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap transition-colors ${
                    opticalActive
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'border border-[var(--border-strong)] text-[var(--ink)] hover:border-[var(--accent)]'
                  }`}
                >
                  {opticalActive ? (
                    <>
                      <CameraOff className="h-3.5 w-3.5" />
                      <span>Вимкнути</span>
                    </>
                  ) : (
                    <>
                      <Camera className="h-3.5 w-3.5" />
                      <span>Увімкнути</span>
                    </>
                  )}
                </button>
              </div>
              {/* Always-mounted DOM video viewfinder so Android Chrome never freezes frame decoding */}
              <div
                className={`relative w-full overflow-hidden rounded-xl border border-[var(--border)] bg-black transition-all duration-150 ${
                  opticalActive ? 'h-32 opacity-100' : 'h-0 opacity-0 border-0 pointer-events-none'
                }`}
              >
                <video
                  ref={opticalVideoRef}
                  playsInline
                  muted
                  autoPlay
                  className="h-full w-full object-cover grayscale contrast-110"
                />
                {opticalActive && (
                  <>
                    {/* Horizontal middle band indicator */}
                    <div className="pointer-events-none absolute inset-x-0 top-1/4 bottom-1/4 border-y border-[#ccff00]/45" />
                    {/* Live optical turn bar */}
                    <div className="pointer-events-none absolute bottom-2 left-3 right-3 flex flex-col gap-1">
                      <div className="relative h-1.5 w-full rounded-full bg-white/20 overflow-hidden">
                        <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/60" />
                        <div
                          className="absolute top-0 bottom-0 rounded-full bg-[#ccff00] transition-all duration-75"
                          style={
                            opticalRateDeg >= 0
                              ? {
                                  left: '50%',
                                  width: `${Math.min(50, Math.abs(opticalRateDeg) * 0.6)}%`,
                                }
                              : {
                                  right: '50%',
                                  width: `${Math.min(50, Math.abs(opticalRateDeg) * 0.6)}%`,
                                }
                          }
                        />
                      </div>
                      <div className="flex items-center justify-between font-mono text-[10px] font-semibold text-white">
                        <span>
                          {!opticalFpsLive
                            ? 'кадр зупинився'
                            : opticalLowLight
                              ? 'темно / стіна'
                              : `деталі ${Math.round(opticalQuality * 100)}%`}
                        </span>
                        <span className="tabular-nums text-[#ccff00]">
                          {opticalRateDeg > 0 ? `+${opticalRateDeg}` : opticalRateDeg}°/с
                        </span>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {opticalActive && (
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--ink-muted)]">Чутливість повороту</span>
                    <span className="font-mono font-bold tabular-nums text-[var(--ink)]">
                      {opticalSens.toFixed(1)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2.2}
                    step={0.1}
                    value={opticalSens}
                    onChange={(e) => setOpticalSens(parseFloat(e.target.value))}
                    className="volt-range w-full"
                  />
                </div>
              )}
            </div>

            {/* Full GPS / Hybrid Mode Card */}
            <div className="rounded-2xl border border-[var(--border-strong)] bg-[var(--bg)] p-3.5 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[var(--ink)]">
                    GPS-позиціонування (короткі дистанції)
                  </div>
                  <div className="text-[11px] text-[var(--ink-muted)] font-mono tabular-nums">
                    {gpsActive
                      ? gpsLocked && lat !== 0
                        ? `${diag.gpsAccuracyM <= 8 ? 'відмінний' : diag.gpsAccuracyM <= 20 ? 'нормальний' : 'слабкий'} ±${diag.gpsAccuracyM} м · ${lat.toFixed(5)}, ${lng.toFixed(5)}`
                        : 'Пошук супутників...'
                      : 'Переводить координати в локальні метри від старту'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={gpsActive ? stopGps : startGps}
                  className={`h-10 px-4 inline-flex items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    gpsActive
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'border border-[var(--border-strong)] text-[var(--ink)] hover:border-[var(--accent)]'
                  }`}
                >
                  <MapPin className="h-3.5 w-3.5" />
                  <span>{gpsActive ? 'Вимкнути GPS' : 'Увімкнути GPS'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1">
                <button
                  type="button"
                  onClick={() => setFullGpsMode(true)}
                  className={`h-8 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                    fullGpsMode
                      ? 'bg-[var(--ink)] text-[var(--bg)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  Повний GPS
                </button>
                <button
                  type="button"
                  onClick={() => setFullGpsMode(false)}
                  className={`h-8 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                    !fullGpsMode
                      ? 'bg-[var(--ink)] text-[var(--bg)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  Гібрид (GPS + кроки)
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setPocketLock(true)}
              disabled={!broadcasting}
              className="h-11 px-4 inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-40 transition-colors cursor-pointer"
            >
              <Lock className="h-4 w-4" />
              Режим кишені (тап ±90°)
            </button>

            <p className="text-xs font-medium text-[var(--ink-secondary)]">{statusMsg}</p>
            {errorMsg && (
              <p className="rounded-xl border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--danger)]">
                {errorMsg}
              </p>
            )}
          </div>

          {/* Instant manual turn & step test pad */}
          <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h3 className="text-sm font-bold text-[var(--ink)]">Швидкий тест поворотів</h3>
              <span className="text-xs text-[var(--ink-muted)]">перевірка без ходьби</span>
            </div>
            <div className="grid grid-cols-5 gap-2">
              <button
                type="button"
                onClick={() => manualTurn(-90)}
                className="h-12 rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] text-xs font-bold text-[var(--ink)] hover:border-[var(--accent)] cursor-pointer"
              >
                ↺ 90°
              </button>
              <button
                type="button"
                onClick={() => manualTurn(-45)}
                className="h-12 rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] text-xs font-bold text-[var(--ink)] hover:border-[var(--accent)] cursor-pointer"
              >
                ↺ 45°
              </button>
              <button
                type="button"
                onClick={() => recordStep(headingRef.current)}
                className="h-12 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-extrabold flex items-center justify-center gap-1 hover:opacity-90 cursor-pointer"
              >
                <Footprints className="h-4 w-4" />
                <span>+1</span>
              </button>
              <button
                type="button"
                onClick={() => manualTurn(45)}
                className="h-12 rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] text-xs font-bold text-[var(--ink)] hover:border-[var(--accent)] cursor-pointer"
              >
                ↻ 45°
              </button>
              <button
                type="button"
                onClick={() => manualTurn(90)}
                className="h-12 rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] text-xs font-bold text-[var(--ink)] hover:border-[var(--accent)] cursor-pointer"
              >
                <RotateCw className="inline h-3.5 w-3.5 mr-0.5" />
                90°
              </button>
            </div>
          </div>

          {/* Live Sensor Diagnostics (no pills, clean tabular hairline list) */}
          <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
            <div className="mb-3 flex items-baseline justify-between">
              <h3 className="text-sm font-bold text-[var(--ink)]">Стан датчиків телефону</h3>
              <span className="font-mono text-xs tabular-nums text-[var(--ink-muted)]">
                {diag.motionSampleHz > 0 ? `${diag.motionSampleHz} Гц` : 'очікування'}
              </span>
            </div>
            <dl className="divide-y divide-[var(--border)] text-xs">
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[var(--ink-muted)]">Абсолютний компас</dt>
                <dd className="font-mono font-semibold text-[var(--ink)]">
                  {diag.absCompassMoving
                    ? 'реагує на поворот'
                    : diag.absCompassSeen
                      ? 'зафіксований / стоїть'
                      : 'немає сигналу'}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[var(--ink-muted)]">3D Гіроскоп (кишеня)</dt>
                <dd className="font-mono font-semibold text-[var(--ink)]">
                  {diag.gyroMoving
                    ? 'крутиться активно'
                    : diag.gyroSeen
                      ? 'готовий'
                      : 'немає сигналу'}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[var(--ink-muted)]">Акселерометр (кроки)</dt>
                <dd className="font-mono font-semibold text-[var(--ink)]">
                  {diag.accelSeen ? 'працює' : 'очікування'}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[var(--ink-muted)]">GPS координати</dt>
                <dd className="font-mono font-semibold tabular-nums text-[var(--ink)]">
                  {gpsActive && lat !== 0
                    ? `${lat.toFixed(5)}, ${lng.toFixed(5)}`
                    : 'вимкнено'}
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-xs leading-relaxed text-[var(--ink-muted)]">
              Порада: на вулиці обирай «Повний GPS» — кроки не перебиватимуть реальні координати, а режим «90°» на мапі вирівнює повороти під прямий кут. У приміщенні краще працює «Гібрид» разом із «Камерою-поворот» або кнопками ±90° у кишені.
            </p>
          </div>
        </section>
      </div>

      {/* OLED Pocket Lock Screen with blind haptic left/right 90° turn halves */}
      {pocketLock && (
        <div className="fixed inset-0 z-50 bg-black text-zinc-200 flex flex-col select-none">
          {/* Top info */}
          <div className="flex flex-col items-center gap-4 pt-10 px-6 text-center pointer-events-none">
            <div className="font-mono text-xs tracking-widest text-zinc-500">
              {deviceName} · {code}
            </div>
            <div
              className="flex h-24 w-24 items-center justify-center rounded-full border border-zinc-800"
              style={{
                transform: `rotate(${headingDeg}deg)`,
                transition: 'transform 140ms ease-out',
              }}
            >
              <ArrowUp className="h-12 w-12 text-[#ccff00]" strokeWidth={2.5} />
            </div>
            <div>
              <div className="font-display text-3xl font-bold tabular-nums text-white">
                {steps} крок.
              </div>
              <div className="mt-1 font-mono text-xs tabular-nums text-zinc-400">
                {headingDeg}° · X {relX >= 0 ? '+' : ''}{relX.toFixed(1)} м · Z {relZ.toFixed(1)} м
              </div>
            </div>
          </div>

          {/* Giant Left / 180° / Right blind turn tap zones */}
          <div className="flex-1 grid grid-cols-3 divide-x divide-zinc-900 mt-6">
            <button
              type="button"
              onClick={() => manualTurn(-90)}
              className="flex flex-col items-center justify-center gap-2 text-zinc-400 active:bg-zinc-900 active:text-[#ccff00] cursor-pointer"
            >
              <RotateCcw className="h-9 w-9" />
              <span className="font-display text-lg font-bold">−90°</span>
              <span className="text-[11px] text-zinc-600">Ліворуч</span>
            </button>
            <button
              type="button"
              onClick={() => manualTurn(180)}
              className="flex flex-col items-center justify-center gap-2 text-zinc-400 active:bg-zinc-900 active:text-[#ccff00] cursor-pointer"
            >
              <ArrowUp className="h-9 w-9 rotate-180" />
              <span className="font-display text-lg font-bold">180°</span>
              <span className="text-[11px] text-zinc-600">Назад</span>
            </button>
            <button
              type="button"
              onClick={() => manualTurn(90)}
              className="flex flex-col items-center justify-center gap-2 text-zinc-400 active:bg-zinc-900 active:text-[#ccff00] cursor-pointer"
            >
              <RotateCw className="h-9 w-9" />
              <span className="font-display text-lg font-bold">+90°</span>
              <span className="text-[11px] text-zinc-600">Праворуч</span>
            </button>
          </div>

          {/* Bottom unlock */}
          <div className="p-6 flex justify-center border-t border-zinc-900">
            <button
              type="button"
              onDoubleClick={() => setPocketLock(false)}
              className="inline-flex h-12 items-center gap-2 px-6 rounded-xl border border-zinc-700 text-xs font-semibold text-zinc-200 cursor-pointer"
            >
              <Unlock className="h-4 w-4" />
              Подвійний дотик — розблокувати
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
