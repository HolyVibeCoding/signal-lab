import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { CornerUpLeft, CornerUpRight, MoveUp, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BeaconCanvasMap } from './components/BeaconCanvasMap';
import { BeaconSenderView } from './components/BeaconSenderView';
import { CompassDial } from './components/CompassDial';
import { Header } from './components/Header';
import { RouteLogView } from './components/RouteLogView';
import { subscribeMyBeacons } from './lib/beaconStore';
import { auth, googleProvider } from './lib/firebase';
import {
  appendRoutePoint,
  buildRouteSegments,
  clearSavedRoute,
  formatDistance,
  loadSavedRoute,
  normalizeDeg,
  saveRoute,
} from './lib/routeMath';
import {
  AppTab,
  BeaconData,
  HeadingSource,
  MapOrientation,
  RoutePoint,
} from './types/beacon';

const THEME_KEY = 'esp-v2-theme';
const SNAP90_KEY = 'esp-v2-snap90';
const BEACON_ONLINE_MS = 45_000;
const LOCAL_ROUTE_KEY = 'local-sandbox';

const INITIAL_ORIGIN: RoutePoint[] = [{ x: 0, z: 0, headingDeg: 0, steps: 0, t: Date.now() }];

// Realistic demo walk: Forward 2.1m → Right 1.4m → Right 2.1m → Right 1.4m
const DEMO_SCRIPT: Array<{ turnDeg?: number; step?: boolean }> = [
  { step: true }, { step: true }, { step: true },
  { turnDeg: 45 }, { turnDeg: 45 },
  { step: true }, { step: true },
  { turnDeg: 45 }, { turnDeg: 45 },
  { step: true }, { step: true }, { step: true },
  { turnDeg: 45 }, { turnDeg: 45 },
  { step: true }, { step: true },
];

export default function App() {
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_KEY) !== 'light';
    } catch {
      return true;
    }
  });
  const [tab, setTab] = useState<AppTab>('map');
  const [orientation, setOrientation] = useState<MapOrientation>('north');
  const [snap90, setSnap90] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SNAP90_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const [sandboxMode, setSandboxMode] = useState(false);

  // Firebase Auth & paired beacons
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [beacons, setBeacons] = useState<BeaconData[]>([]);
  const [activeBeaconId, setActiveBeaconId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Local test / sandbox state (active when no live remote beacon is streaming)
  const [localPts, setLocalPts] = useState<RoutePoint[]>(() => {
    const saved = loadSavedRoute(LOCAL_ROUTE_KEY);
    return saved.length > 0 ? saved : INITIAL_ORIGIN;
  });
  const [localHeading, setLocalHeading] = useState<number>(() => {
    const saved = loadSavedRoute(LOCAL_ROUTE_KEY);
    return saved.length > 0 ? saved[saved.length - 1].headingDeg : 0;
  });
  const [localSteps, setLocalSteps] = useState<number>(() => {
    const saved = loadSavedRoute(LOCAL_ROUTE_KEY);
    return saved.length > 0 ? saved[saved.length - 1].steps : 0;
  });
  const [demoRunning, setDemoRunning] = useState(false);

  // Per-remote-beacon persistent routes stored in React + localStorage
  const [remoteRoutes, setRemoteRoutes] = useState<Record<string, RoutePoint[]>>({});
  const demoTimerRef = useRef<number | null>(null);
  const demoStepIdxRef = useRef(0);
  const localHeadingRef = useRef(localHeading);
  const localStepsRef = useRef(localSteps);
  const localPosRef = useRef({
    x: localPts[localPts.length - 1]?.x ?? 0,
    z: localPts[localPts.length - 1]?.z ?? 0,
  });

  useEffect(() => {
    localHeadingRef.current = localHeading;
  }, [localHeading]);

  useEffect(() => {
    localStepsRef.current = localSteps;
  }, [localSteps]);

  useEffect(() => {
    try {
      localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [isDark]);

  useEffect(() => {
    try {
      localStorage.setItem(SNAP90_KEY, snap90 ? 'true' : 'false');
    } catch {
      // ignore
    }
  }, [snap90]);

  useEffect(() => {
    return onAuthStateChanged(auth, (next) => {
      setUser(next);
      setAuthReady(true);
    });
  }, []);

  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid) {
      setBeacons([]);
      return;
    }
    return subscribeMyBeacons(
      uid,
      (items) => {
        setBeacons(items);
        if (items.length > 0) {
          const now = Date.now();
          const freshestOnline = items.find((b) => now - b.updatedAtMs < BEACON_ONLINE_MS);
          setActiveBeaconId((prev) => {
            const curr = items.find((b) => b.id === prev);
            if (curr && now - curr.updatedAtMs < BEACON_ONLINE_MS) return prev;
            return freshestOnline?.id ?? prev ?? items[0].id;
          });

          // Append new points for every live beacon cleanly
          setRemoteRoutes((prevMap) => {
            let changed = false;
            const nextMap = { ...prevMap };
            for (const b of items) {
              const existing = nextMap[b.id] ?? loadSavedRoute(b.id);
              const updated = appendRoutePoint(existing, {
                x: b.relX,
                z: b.relZ,
                headingDeg: b.headingDeg,
                steps: b.steps,
                t: b.updatedAtMs,
              });
              if (updated !== existing) {
                nextMap[b.id] = updated;
                saveRoute(b.id, updated);
                changed = true;
              } else if (!nextMap[b.id] && existing.length > 0) {
                nextMap[b.id] = existing;
                changed = true;
              }
            }
            return changed ? nextMap : prevMap;
          });
        }
      },
      (msg) => setErrorMsg(`Помилка синхронізації: ${msg}`)
    );
  }, [authReady, uid]);

  const stopDemo = useCallback(() => {
    if (demoTimerRef.current !== null) {
      window.clearInterval(demoTimerRef.current);
      demoTimerRef.current = null;
    }
    setDemoRunning(false);
  }, []);

  useEffect(() => stopDemo, [stopDemo]);

  const handleTurnLocal = useCallback((deltaDeg: number) => {
    const next = normalizeDeg(localHeadingRef.current + deltaDeg);
    localHeadingRef.current = next;
    setLocalHeading(next);
    setLocalPts((prev) => {
      const updated = appendRoutePoint(prev, {
        x: localPosRef.current.x,
        z: localPosRef.current.z,
        headingDeg: next,
        steps: localStepsRef.current,
      });
      saveRoute(LOCAL_ROUTE_KEY, updated);
      return updated;
    });
  }, []);

  const handleStepLocal = useCallback((stride = 0.7) => {
    const rad = (localHeadingRef.current * Math.PI) / 180;
    const nx = localPosRef.current.x + Math.sin(rad) * stride;
    const nz = localPosRef.current.z + Math.cos(rad) * stride;
    localPosRef.current = { x: nx, z: nz };
    const nextSteps = localStepsRef.current + 1;
    localStepsRef.current = nextSteps;
    setLocalSteps(nextSteps);
    setLocalPts((prev) => {
      const updated = appendRoutePoint(prev, {
        x: nx,
        z: nz,
        headingDeg: localHeadingRef.current,
        steps: nextSteps,
      });
      saveRoute(LOCAL_ROUTE_KEY, updated);
      return updated;
    });
  }, []);

  const handleToggleDemo = useCallback(() => {
    if (demoRunning) {
      stopDemo();
      return;
    }
    // Start fresh clean loop from (0,0) facing 0°
    localPosRef.current = { x: 0, z: 0 };
    localHeadingRef.current = 0;
    localStepsRef.current = 0;
    setLocalHeading(0);
    setLocalSteps(0);
    const startPt: RoutePoint[] = [{ x: 0, z: 0, headingDeg: 0, steps: 0, t: Date.now() }];
    setLocalPts(startPt);
    saveRoute(LOCAL_ROUTE_KEY, startPt);

    demoStepIdxRef.current = 0;
    setDemoRunning(true);

    demoTimerRef.current = window.setInterval(() => {
      const action = DEMO_SCRIPT[demoStepIdxRef.current];
      if (!action) {
        stopDemo();
        return;
      }
      if (action.turnDeg) {
        handleTurnLocal(action.turnDeg);
      } else if (action.step) {
        handleStepLocal(0.7);
      }
      demoStepIdxRef.current += 1;
    }, 460);
  }, [demoRunning, handleStepLocal, handleTurnLocal, stopDemo]);

  const handleSignIn = useCallback(async () => {
    setErrorMsg(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/unauthorized-domain') {
        setErrorMsg(
          `Домен "${window.location.hostname}" потрібно додати у Firebase Auth → Authorized domains.`
        );
      } else if (code === 'auth/popup-blocked') {
        setErrorMsg('Браузер заблокував вікно входу Google. Дозволь спливаючі вікна.');
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setErrorMsg('Вікно входу закрито до завершення авторизації.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Не вдалося увійти через Google.');
      }
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    await signOut(auth);
  }, []);

  // Determine whether live remote beacon takes priority over local sandbox
  const activeBeacon = useMemo(
    () => beacons.find((b) => b.id === activeBeaconId) ?? beacons[0] ?? null,
    [beacons, activeBeaconId]
  );
  const beaconOnline =
    activeBeacon !== null && Date.now() - activeBeacon.updatedAtMs < BEACON_ONLINE_MS;
  const usingRemote = beaconOnline && !demoRunning && !sandboxMode && activeBeacon !== null;

  const displayPoints = useMemo(() => {
    if (usingRemote && activeBeacon) {
      const pts = remoteRoutes[activeBeacon.id];
      return pts && pts.length > 0
        ? pts
        : [{ x: activeBeacon.relX, z: activeBeacon.relZ, headingDeg: activeBeacon.headingDeg, steps: activeBeacon.steps, t: activeBeacon.updatedAtMs }];
    }
    return localPts;
  }, [activeBeacon, localPts, remoteRoutes, usingRemote]);

  const displaySegments = useMemo(
    () => buildRouteSegments(displayPoints, snap90),
    [displayPoints, snap90]
  );

  const displayHeading = usingRemote && activeBeacon ? activeBeacon.headingDeg : localHeading;
  const displayX = usingRemote && activeBeacon ? activeBeacon.relX : localPosRef.current.x;
  const displayZ = usingRemote && activeBeacon ? activeBeacon.relZ : localPosRef.current.z;
  const displaySteps = usingRemote && activeBeacon ? activeBeacon.steps : localSteps;
  const displayLabel = usingRemote && activeBeacon ? activeBeacon.deviceName : 'Тест';
  const displaySource: HeadingSource = usingRemote
    ? activeBeacon?.gpsActive && activeBeacon.gpsAccuracyM > 0 && activeBeacon.gpsAccuracyM <= 25
      ? 'gps'
      : 'compass-abs'
    : 'manual';
  const totalWalkedM = displaySegments.reduce((sum, s) => sum + s.distM, 0);

  const handleClearRoute = useCallback(() => {
    stopDemo();
    if (usingRemote && activeBeacon) {
      clearSavedRoute(activeBeacon.id);
      const resetPt: RoutePoint[] = [
        {
          x: activeBeacon.relX,
          z: activeBeacon.relZ,
          headingDeg: activeBeacon.headingDeg,
          steps: activeBeacon.steps,
          t: Date.now(),
        },
      ];
      setRemoteRoutes((prev) => ({ ...prev, [activeBeacon.id]: resetPt }));
    } else {
      clearSavedRoute(LOCAL_ROUTE_KEY);
      localPosRef.current = { x: 0, z: 0 };
      localHeadingRef.current = 0;
      localStepsRef.current = 0;
      setLocalHeading(0);
      setLocalSteps(0);
      setLocalPts([{ x: 0, z: 0, headingDeg: 0, steps: 0, t: Date.now() }]);
    }
  }, [activeBeacon, stopDemo, usingRemote]);

  const handleMapTurn = useCallback(
    (delta: number) => {
      if (demoRunning) stopDemo();
      setSandboxMode(true);
      handleTurnLocal(delta);
    },
    [demoRunning, handleTurnLocal, stopDemo]
  );

  const handleMapStep = useCallback(() => {
    if (demoRunning) stopDemo();
    setSandboxMode(true);
    handleStepLocal(0.7);
  }, [demoRunning, handleStepLocal, stopDemo]);

  return (
    <div
      className={`espv2-scope ${isDark ? '' : 'espv2-light'} flex flex-col bg-[var(--bg)] text-[var(--ink)] border border-[#242424] overflow-hidden`}
    >
      <Header
        tab={tab}
        onTabChange={setTab}
        user={user}
        authReady={authReady}
        onSignIn={() => void handleSignIn()}
        onSignOut={() => void handleSignOut()}
      />

      {errorMsg && (
        <div className="w-full border-b border-[var(--danger)]/40 bg-[var(--danger)]/10 px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 text-xs font-medium text-[var(--danger)]">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="font-bold cursor-pointer"
            aria-label="Закрити"
          >
            ✕
          </button>
        </div>
      )}

      <main className="flex-1 flex flex-col">
        {tab === 'map' && (
          <div className="flex-1 flex flex-col lg:flex-row lg:h-[calc(100vh-11rem)] min-h-[540px] w-full">
            <BeaconCanvasMap
              points={displayPoints}
              segments={displaySegments}
              headingDeg={displayHeading}
              currentX={displayX}
              currentZ={displayZ}
              orientation={orientation}
              onOrientationChange={setOrientation}
              isDark={isDark}
              onToggleTheme={() => setIsDark((d) => !d)}
              onTurnTest={handleMapTurn}
              onStepTest={handleMapStep}
              demoRunning={demoRunning}
              onToggleDemo={handleToggleDemo}
              onClearRoute={handleClearRoute}
              deviceLabel={displayLabel}
              isLiveRemote={usingRemote}
              snap90={snap90}
              onToggleSnap90={() => setSnap90((v) => !v)}
              gpsActive={usingRemote ? Boolean(activeBeacon?.gpsActive) : false}
              gpsAccuracyM={usingRemote ? activeBeacon?.gpsAccuracyM ?? 0 : 0}
            />

            {/* Sleek Right Telemetry & Turn-by-Turn Rail */}
            <aside className="flex flex-col gap-5 border-t lg:border-t-0 lg:border-l border-[var(--border)] bg-[var(--surface)] p-5 lg:w-[340px] shrink-0 overflow-y-auto">
              {/* Live Compass Dial */}
              <div className="flex justify-center pt-1">
                <CompassDial
                  headingDeg={displayHeading}
                  source={displaySource}
                  size="sm"
                  rotateRing
                />
              </div>

              {/* Clean 3-Stat Hairline Grid */}
              <div className="grid grid-cols-3 divide-x divide-[var(--border)] border-t border-b border-[var(--border)] py-3 text-center">
                <div>
                  <div className="text-[11px] text-[var(--ink-muted)]">Пройдено</div>
                  <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-[var(--ink)]">
                    {formatDistance(totalWalkedM)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--ink-muted)]">Кроки</div>
                  <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-[var(--ink)]">
                    {displaySteps}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--ink-muted)]">Вектор</div>
                  <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-[var(--ink)]">
                    {formatDistance(Math.hypot(displayX, displayZ))}
                  </div>
                </div>
              </div>

              {usingRemote && activeBeacon?.gpsActive && activeBeacon.lat !== 0 && (
                <div
                  className={`rounded-xl border px-3 py-2 flex flex-col gap-1 font-mono text-[11px] tabular-nums ${
                    activeBeacon.gpsAccuracyM > 25
                      ? 'border-amber-500/60 bg-amber-500/10'
                      : 'border-[var(--border)] bg-[var(--bg)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-bold ${activeBeacon.gpsAccuracyM > 25 ? 'text-amber-500' : 'text-[var(--ink)]'}`}>
                      GPS ±{Math.round(activeBeacon.gpsAccuracyM)} м
                    </span>
                    <span className="text-[var(--ink-muted)] truncate">
                      {activeBeacon.lat.toFixed(5)}, {activeBeacon.lng.toFixed(5)}
                    </span>
                  </div>
                  {activeBeacon.gpsAccuracyM > 25 && (
                    <span className="font-sans text-[10px] text-[var(--ink-secondary)] leading-snug">
                      Вишка зв'язку / Wi-Fi — занадто неточно для 1–10 м. Вийди на вулицю або вимкни GPS.
                    </span>
                  )}
                </div>
              )}

              {/* Turn-by-Turn Timeline */}
              <div className="flex flex-col gap-2.5">
                <div className="flex items-baseline justify-between">
                  <h2 className="text-xs font-bold text-[var(--ink)]">Повороти</h2>
                  <span className="font-mono text-[11px] tabular-nums text-[var(--ink-muted)]">
                    X {displayX >= 0 ? '+' : ''}{displayX.toFixed(1)} · Z {displayZ.toFixed(1)} м
                  </span>
                </div>

                {displaySegments.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-[var(--border-strong)] p-4 text-xs leading-relaxed text-[var(--ink-muted)]">
                    Натисни «Демо-маршрут» на мапі, щоб побачити повороти в дії, або відкрий «Маяк» на Samsung A04.
                  </p>
                ) : (
                  <ol className="flex flex-col gap-1.5">
                    {displaySegments.slice(-8).map((seg, i, arr) => {
                      const isLast = i === arr.length - 1;
                      const Icon =
                        seg.dir === 'right'
                          ? CornerUpRight
                          : seg.dir === 'left'
                            ? CornerUpLeft
                            : seg.dir === 'back'
                              ? RotateCcw
                              : MoveUp;
                      return (
                        <li
                          key={i}
                          className={`flex items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-xs ${
                            isLast
                              ? 'bg-[var(--accent-soft)] border border-[var(--accent)]/50'
                              : 'bg-[var(--bg)] border border-[var(--border)]'
                          }`}
                        >
                          <span className="flex items-center gap-2 font-semibold text-[var(--ink)] min-w-0">
                            <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />
                            <span className="truncate">{seg.label}</span>
                          </span>
                          <span className="font-mono font-bold tabular-nums text-[var(--ink)] whitespace-nowrap">
                            {formatDistance(seg.distM)}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>

              {/* Paired devices selector */}
              {beacons.length > 0 && (
                <div className="mt-auto border-t border-[var(--border)] pt-4 flex flex-col gap-2">
                  <div className="text-[11px] font-semibold text-[var(--ink-muted)]">
                    Пристрої
                  </div>
                  {beacons.slice(0, 3).map((b) => {
                    const selected = activeBeacon?.id === b.id;
                    const online = Date.now() - b.updatedAtMs < BEACON_ONLINE_MS;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          stopDemo();
                          setSandboxMode(false);
                          setActiveBeaconId(b.id);
                        }}
                        className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs transition-colors cursor-pointer ${
                          selected
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--ink)]'
                            : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <span className="font-bold truncate">{b.deviceName}</span>
                        <span className="font-mono text-[10px] text-[var(--ink-muted)] whitespace-nowrap">
                          {online ? 'онлайн' : 'офлайн'} · {b.steps} кр
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </aside>
          </div>
        )}

        {tab === 'beacon' && (
          <BeaconSenderView
            user={user}
            onSignIn={handleSignIn}
            onSelectBeacon={(id) => {
              stopDemo();
              setSandboxMode(false);
              setActiveBeaconId(id);
            }}
            onOpenMap={() => setTab('map')}
          />
        )}

        {tab === 'route' && (
          <RouteLogView
            points={displayPoints}
            segments={displaySegments}
            steps={displaySteps}
            currentX={displayX}
            currentZ={displayZ}
            beacons={beacons}
            activeBeaconId={activeBeaconId}
            onSelectBeacon={(id) => {
              stopDemo();
              setActiveBeaconId(id);
              setTab('map');
            }}
            onClearRoute={handleClearRoute}
            deviceLabel={displayLabel}
          />
        )}
      </main>
    </div>
  );
}
