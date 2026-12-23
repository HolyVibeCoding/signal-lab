import {
  CornerUpLeft,
  CornerUpRight,
  Download,
  MoveUp,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { deleteBeaconSession } from '../lib/beaconStore';
import { exportRouteSvg, formatDistance } from '../lib/routeMath';
import { BeaconData, RoutePoint, RouteSegment } from '../types/beacon';

interface RouteLogViewProps {
  points: RoutePoint[];
  segments: RouteSegment[];
  steps: number;
  currentX: number;
  currentZ: number;
  beacons: BeaconData[];
  activeBeaconId: string | null;
  onSelectBeacon: (id: string) => void;
  onClearRoute: () => void;
  deviceLabel: string;
}

export function RouteLogView({
  points,
  segments,
  steps,
  currentX,
  currentZ,
  beacons,
  activeBeaconId,
  onSelectBeacon,
  onClearRoute,
  deviceLabel,
}: RouteLogViewProps) {
  const totalWalkedM = segments.reduce((sum, s) => sum + s.distM, 0);
  const directDistM = Math.hypot(currentX, currentZ);
  const turnCount = segments.filter((s, i) => i > 0 && s.dir !== 'forward').length;

  const handleDownloadSvg = () => {
    const svg = exportRouteSvg(segments, points, `ESP V2 — ${deviceLabel}`);
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `route-${Date.now()}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadJson = () => {
    const payload = JSON.stringify(
      {
        device: deviceLabel,
        exportedAt: new Date().toISOString(),
        steps,
        totalWalkedM: Number(totalWalkedM.toFixed(2)),
        directDistM: Number(directDistM.toFixed(2)),
        segments,
        points,
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `route-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto w-full max-w-[1160px] px-4 sm:px-6 py-6 flex flex-col gap-6">
      {/* Header & Export actions */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--ink)]">
            Маршрут
          </h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            {deviceLabel} · збережено автоматично на цьому пристрої
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadSvg}
            disabled={segments.length === 0}
            className="inline-flex h-10 items-center gap-1.5 px-4 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-bold hover:opacity-90 disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Схема SVG
          </button>
          <button
            type="button"
            onClick={handleDownloadJson}
            disabled={points.length < 2}
            className="inline-flex h-10 items-center gap-1.5 px-4 rounded-xl border border-[var(--border-strong)] text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            JSON
          </button>
          <button
            type="button"
            onClick={onClearRoute}
            className="inline-flex h-10 items-center gap-1.5 px-4 rounded-xl border border-[var(--border-strong)] text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--danger)] hover:border-[var(--danger)] cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Очистити
          </button>
        </div>
      </div>

      {/* Big KPI strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: 'Пройдено', value: formatDistance(totalWalkedM) },
          { label: 'По прямій', value: formatDistance(directDistM) },
          { label: 'Кроки', value: String(steps) },
          { label: 'Повороти', value: String(turnCount) },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5"
          >
            <div className="text-xs text-[var(--ink-muted)]">{kpi.label}</div>
            <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-[var(--ink)]">
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Turn-by-turn breakdown */}
        <section className="lg:col-span-7 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
          <h2 className="mb-4 text-sm font-bold text-[var(--ink)]">Покрокова інструкція</h2>
          {segments.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--ink-muted)]">
              Поки немає жодного відрізка. Перейди на «Мапа» і натисни «Демо-маршрут» або прогуляйся з телефоном.
            </p>
          ) : (
            <ol className="divide-y divide-[var(--border)]">
              {segments.map((seg, i) => {
                const Icon =
                  seg.dir === 'right'
                    ? CornerUpRight
                    : seg.dir === 'left'
                      ? CornerUpLeft
                      : seg.dir === 'back'
                        ? RotateCcw
                        : MoveUp;
                return (
                  <li key={i} className="flex items-center justify-between gap-4 py-3.5">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)]">
                        <Icon className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[var(--ink)] truncate">
                          {i + 1}. {seg.label}
                        </div>
                        <div className="font-mono text-[11px] tabular-nums text-[var(--ink-muted)]">
                          Курс {Math.round(seg.headingDeg)}°
                          {i > 0 ? ` · поворот ${seg.turnDeg > 0 ? '+' : ''}${seg.turnDeg}°` : ''}
                        </div>
                      </div>
                    </div>
                    <span className="font-mono text-sm font-bold tabular-nums text-[var(--ink)] whitespace-nowrap">
                      {formatDistance(seg.distM)}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        {/* Paired Devices list */}
        <section className="lg:col-span-5 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
          <h2 className="mb-4 text-sm font-bold text-[var(--ink)]">
            Підключені маяки ({beacons.length})
          </h2>
          {beacons.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--ink-muted)]">
              Активних хмарних маяків немає. Відкрий вкладку «Маяк» на Samsung A04 і запусти трансляцію.
            </p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {beacons.map((b) => {
                const selected = b.id === activeBeaconId;
                const ageSec = Math.max(0, Math.round((Date.now() - b.updatedAtMs) / 1000));
                const isOnline = ageSec < 45;
                return (
                  <div
                    key={b.id}
                    className={`flex items-center justify-between gap-3 rounded-2xl border p-3.5 transition-colors ${
                      selected
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border)] bg-[var(--bg)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectBeacon(b.id)}
                      className="flex-1 text-left min-w-0 cursor-pointer"
                    >
                      <div className="flex items-center gap-2 text-sm font-bold text-[var(--ink)]">
                        <span className="truncate">{b.deviceName}</span>
                        <span className="font-mono text-[11px] font-medium text-[var(--ink-muted)]">
                          {b.code}
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[var(--ink-muted)]">
                        {isOnline ? 'онлайн' : `${ageSec}с тому`} · {b.steps} кр · {Math.round(b.headingDeg)}°
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteBeaconSession(b.id)}
                      aria-label={`Видалити ${b.deviceName}`}
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--danger)] hover:border-[var(--danger)] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
