import React from 'react';

interface GaugeChartProps {
  value: number;
  targetMin?: number;
  targetMax?: number;
  maxScale?: number;
  size?: number;
  label?: string;
  subtext?: string;
}

export const GaugeChart: React.FC<GaugeChartProps> = ({
  value,
  targetMin = 3,
  targetMax = 6,
  maxScale = 9,
  size = 190,
  label = 'Months Covered',
  subtext,
}) => {
  const center = size / 2;
  const radius = size * 0.42;
  const arc = `M ${center - radius} ${center} A ${radius} ${radius} 0 0 1 ${center + radius} ${center}`;
  const percent = Math.max(0, Math.min(value / maxScale, 1)) * 100;
  const valueColor = value >= targetMin
    ? 'text-[color:var(--accent)]'
    : value >= 1.5
      ? 'text-amber-300'
      : 'text-rose-300';

  return (
    <div className="flex min-w-0 flex-col items-center text-center">
      <div className="relative max-w-full" style={{ width: size }}>
        <svg
          aria-hidden="true"
          className="block h-auto w-full"
          viewBox={`0 0 ${size} ${size * 0.55}`}
        >
          <path
            d={arc}
            fill="none"
            stroke="var(--line)"
            strokeWidth="8"
            strokeLinecap="round"
          />
          {percent > 0 && (
            <path
              d={arc}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="8"
              strokeLinecap="round"
              pathLength="100"
              strokeDasharray={`${percent} 100`}
              className="transition-[stroke-dasharray] duration-500"
            />
          )}
        </svg>
        <p className={`absolute inset-x-0 bottom-1 text-3xl font-semibold leading-none tracking-tight tabular-nums ${valueColor}`}>
          {value.toFixed(1)} <span className="text-xs font-medium tracking-normal text-[color:var(--muted)]">mo</span>
        </p>
      </div>
      <div className="flex w-full max-w-[190px] justify-between text-[10px] tabular-nums text-[color:var(--muted)]" aria-hidden="true">
        <span>0m</span>
        <span>{maxScale}m+</span>
      </div>
      <p className="text-sm font-medium">{label}</p>
      <p className="mt-1 text-xs text-[color:var(--muted)]">Target {targetMin}–{targetMax} mo</p>
      {subtext && <p className="mt-1 text-xs text-[color:var(--muted)]">{subtext}</p>}
    </div>
  );
};
