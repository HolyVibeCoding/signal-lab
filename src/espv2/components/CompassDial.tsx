import { HeadingSource } from '../types/beacon';
import { cardinalLabel, normalizeDeg } from '../lib/routeMath';

interface CompassDialProps {
  headingDeg: number;
  source?: HeadingSource;
  size?: 'sm' | 'lg';
  rotateRing?: boolean;
}

const SOURCE_LABELS: Record<HeadingSource, string> = {
  'compass-abs': 'Компас',
  'compass-rel': 'Орієнтація',
  gyro: 'Гіроскоп 3D',
  optical: 'Камера-поворот',
  gps: 'GPS курс',
  manual: 'Ручний',
  none: 'Очікування',
};

export function CompassDial({
  headingDeg,
  source = 'none',
  size = 'sm',
  rotateRing = true,
}: CompassDialProps) {
  const deg = normalizeDeg(headingDeg);
  const rounded = Math.round(deg);
  const isLg = size === 'lg';
  const dim = isLg ? 228 : 148;
  const r = dim / 2;
  const tickOuter = r - 10;

  return (
    <div className="flex flex-col items-center gap-2 select-none">
      <div className="relative" style={{ width: dim, height: dim }}>
        <svg
          viewBox={`0 0 ${dim} ${dim}`}
          className="h-full w-full block"
          aria-label={`Компас ${rounded} градусів`}
        >
          {/* Outer bezel */}
          <circle
            cx={r}
            cy={r}
            r={r - 2}
            fill="var(--surface)"
            stroke="var(--border-strong)"
            strokeWidth="1.2"
          />
          <circle
            cx={r}
            cy={r}
            r={r - (isLg ? 32 : 24)}
            fill="none"
            stroke="var(--border)"
            strokeWidth="1"
            strokeDasharray="2 5"
          />

          {/* Fixed top pointer triangle */}
          <polygon
            points={`${r},2 ${r - 5},10 ${r + 5},10`}
            fill="var(--accent)"
          />

          {/* Rotating degree ring */}
          <g
            style={{
              transform: rotateRing ? `rotate(${-deg}deg)` : undefined,
              transformOrigin: `${r}px ${r}px`,
              transition: 'transform 120ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            {Array.from({ length: 36 }).map((_, i) => {
              const a = (i * 10 * Math.PI) / 180;
              const isMajor = i % 9 === 0;
              const isMid = i % 3 === 0;
              const len = isMajor ? 10 : isMid ? 6 : 3.5;
              const x1 = r + Math.sin(a) * tickOuter;
              const y1 = r - Math.cos(a) * tickOuter;
              const x2 = r + Math.sin(a) * (tickOuter - len);
              const y2 = r - Math.cos(a) * (tickOuter - len);
              return (
                <line
                  key={i}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={isMajor ? 'var(--accent-text)' : isMid ? 'var(--ink-secondary)' : 'var(--border-strong)'}
                  strokeWidth={isMajor ? 2 : 1}
                />
              );
            })}

            {/* Cardinal letters */}
            {[
              { label: 'Пн', angle: 0, highlight: true },
              { label: 'Сх', angle: 90, highlight: false },
              { label: 'Пд', angle: 180, highlight: false },
              { label: 'Зх', angle: 270, highlight: false },
            ].map((c) => {
              const rad = (c.angle * Math.PI) / 180;
              const cr = tickOuter - (isLg ? 21 : 17);
              const tx = r + Math.sin(rad) * cr;
              const ty = r - Math.cos(rad) * cr;
              return (
                <text
                  key={c.label}
                  x={tx}
                  y={ty + 3.5}
                  textAnchor="middle"
                  fill={c.highlight ? 'var(--accent-text)' : 'var(--ink-muted)'}
                  fontSize={isLg ? '11' : '9'}
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight={c.highlight ? '700' : '500'}
                >
                  {c.label}
                </text>
              );
            })}
          </g>

          {/* Subtle heading needle when fixed ring mode */}
          {!rotateRing && (
            <g
              style={{
                transform: `rotate(${deg}deg)`,
                transformOrigin: `${r}px ${r}px`,
                transition: 'transform 120ms cubic-bezier(0.16, 1, 0.3, 1)',
              }}
            >
              <line
                x1={r}
                y1={r}
                x2={r}
                y2={isLg ? 38 : 26}
                stroke="var(--accent)"
                strokeWidth="3"
                strokeLinecap="round"
              />
            </g>
          )}
        </svg>

        {/* Center crisp readout */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span
            className={`font-display font-bold tabular-nums tracking-tight text-[var(--ink)] ${
              isLg ? 'text-4xl' : 'text-2xl'
            }`}
          >
            {rounded}°
          </span>
          <span className="mt-0.5 font-mono text-[11px] font-medium text-[var(--ink-muted)]">
            {cardinalLabel(deg)}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
        <span>Джерело:</span>
        <span className="font-semibold text-[var(--ink-secondary)]">
          {SOURCE_LABELS[source]}
        </span>
      </div>
    </div>
  );
}
