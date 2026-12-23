import { useMemo } from 'react';
import { ExternalLink } from 'lucide-react';

interface TacticalMapProps {
  lat: number;
  lng: number;
  radiusKm: number;
  label: string;
  openCoordsLabel: string;
  radiusLabel: string;
}

const CONTINENTS: Array<Array<[number, number]>> = [
  [[-168, 66], [-142, 70], [-95, 70], [-78, 62], [-55, 52], [-66, 44], [-75, 35], [-81, 25], [-97, 26], [-88, 16], [-79, 9], [-85, 11], [-105, 20], [-117, 32], [-125, 49], [-140, 60], [-164, 55]],
  [[-79, 9], [-62, 10], [-50, 1], [-35, -6], [-39, -18], [-48, -28], [-64, -40], [-69, -55], [-74, -46], [-71, -30], [-81, -5]],
  [[-10, 36], [-9, 43], [-2, 43], [-4, 48], [3, 51], [9, 54], [6, 61], [15, 69], [30, 70], [42, 66], [42, 47], [28, 46], [28, 41], [20, 39], [16, 44], [12, 42], [5, 43], [-2, 36]],
  [[-17, 15], [-10, 31], [10, 37], [25, 32], [32, 31], [43, 12], [51, 12], [41, -10], [35, -24], [27, -34], [18, -34], [12, -16], [9, 4], [-5, 5], [-16, 11]],
  [[27, 41], [42, 47], [42, 66], [68, 70], [105, 76], [140, 72], [175, 66], [162, 56], [142, 46], [130, 42], [122, 31], [110, 20], [103, 2], [97, 16], [88, 22], [77, 8], [66, 25], [56, 26], [52, 14], [43, 12], [36, 30], [36, 37]],
  [[-6, 50], [-5, 58], [-1, 58], [1, 52], [-4, 50]],
  [[130, 31], [136, 34], [141, 39], [145, 44], [140, 41], [135, 35]],
  [[114, -22], [124, -14], [136, -12], [143, -11], [153, -27], [149, -37], [139, -36], [129, -32], [115, -34]],
  [[-52, 61], [-42, 60], [-20, 71], [-22, 82], [-58, 82], [-66, 76]],
];

function project(lng: number, lat: number, w: number, h: number): [number, number] {
  return [((lng + 180) / 360) * w, ((90 - lat) / 180) * h];
}

export function TacticalMap({
  lat,
  lng,
  radiusKm,
  label,
  openCoordsLabel,
  radiusLabel,
}: TacticalMapProps) {
  const W = 640;
  const H = 320;

  const clampedLat = Math.max(-85, Math.min(85, Number.isFinite(lat) ? lat : 0));
  const clampedLng = Math.max(-180, Math.min(180, Number.isFinite(lng) ? lng : 0));

  const continentPaths = useMemo(
    () =>
      CONTINENTS.map((poly) =>
        poly
          .map(([lo, la], i) => {
            const [x, y] = project(lo, la, W, H);
            return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(' ') + ' Z',
      ),
    [],
  );

  const [px, py] = project(clampedLng, clampedLat, W, H);
  const rPx = Math.max(8, Math.min(46, 6 + Math.sqrt(Math.max(1, radiusKm)) * 0.9));
  const mapsUrl = `https://www.openstreetmap.org/?mlat=${clampedLat.toFixed(4)}&mlon=${clampedLng.toFixed(4)}#map=10/${clampedLat.toFixed(4)}/${clampedLng.toFixed(4)}`;

  return (
    <div className="border border-[#242424] bg-black overflow-hidden">
      <div className="relative w-full aspect-[2/1]">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-full block" role="img" aria-label={label}>
          {Array.from({ length: 11 }).map((_, i) => {
            const gx = ((i + 1) / 12) * W;
            return <line key={`gx-${i}`} x1={gx} y1={0} x2={gx} y2={H} stroke="#1a1a1a" strokeWidth="1" />;
          })}
          {Array.from({ length: 5 }).map((_, i) => {
            const gy = ((i + 1) / 6) * H;
            return <line key={`gy-${i}`} x1={0} y1={gy} x2={W} y2={gy} stroke="#1a1a1a" strokeWidth="1" />;
          })}

          {continentPaths.map((d, i) => (
            <path key={i} d={d} fill="#141414" stroke="#363636" strokeWidth="1" strokeLinejoin="round" />
          ))}

          <line x1={px} y1={0} x2={px} y2={H} stroke="var(--accent)" strokeOpacity="0.35" strokeDasharray="3 4" />
          <line x1={0} y1={py} x2={W} y2={py} stroke="var(--accent)" strokeOpacity="0.35" strokeDasharray="3 4" />

          <circle cx={px} cy={py} r={rPx} fill="var(--accent)" fillOpacity="0.14" stroke="var(--accent)" strokeWidth="1.2" />
          <circle cx={px} cy={py} r="4" fill="var(--accent)" />
        </svg>

        <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 text-xs font-mono-num bg-black/90 border border-[#2a2a2a] px-2.5 py-1.5">
          <span className="truncate text-neutral-100">
            {clampedLat.toFixed(4)}°, {clampedLng.toFixed(4)}°
            <span className="text-neutral-500 mx-1.5">·</span>
            {radiusLabel}: ±{Math.round(radiusKm)} km
          </span>
          <a
            href={mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline whitespace-nowrap shrink-0"
          >
            <span>{openCoordsLabel}</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>
    </div>
  );
}
