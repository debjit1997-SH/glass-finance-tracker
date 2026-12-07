import React from 'react';
import { GlassCard } from './GlassCard';

interface StatCardProps {
  title: string;
  value: string | number;
  prefix?: string;
  subtext?: string;
  trend?: {
    value: string | number;
    isPositive?: boolean;
    label?: string;
  };
  icon: React.ReactNode;
  accentColor?: 'emerald' | 'indigo' | 'purple' | 'rose' | 'amber' | 'cyan' | 'blue';
  className?: string;
}

export const StatCard: React.FC<StatCardProps> = ({
  title,
  value,
  prefix = '₹',
  subtext,
  trend,
  icon,
  accentColor = 'indigo',
  className = '',
}) => {
  const accent = {
    emerald: 'bg-[#1ED760]/10 text-[color:var(--accent)]',
    indigo: 'bg-indigo-400/10 text-indigo-300',
    purple: 'bg-purple-400/10 text-purple-300',
    rose: 'bg-rose-400/10 text-rose-300',
    amber: 'bg-amber-400/10 text-amber-300',
    cyan: 'bg-cyan-400/10 text-cyan-300',
    blue: 'bg-blue-400/10 text-blue-300',
  }[accentColor];

  const formattedVal =
    typeof value === 'number'
      ? `${prefix}${value.toLocaleString('en-IN')}`
      : `${prefix}${value}`;

  return (
    <GlassCard className={`flex min-w-0 flex-col p-4 sm:p-5 ${className}`}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[color:var(--muted)] sm:text-sm">
          {title}
        </span>
        <span aria-hidden="true" className={`grid size-8 shrink-0 place-items-center rounded-lg ${accent}`}>
          {icon}
        </span>
      </div>

      <div>
        <p className="break-words text-[1.65rem] font-semibold leading-tight tracking-tight tabular-nums sm:text-[1.8rem]">
          {formattedVal}
        </p>

        {subtext && (
          <p className="mt-1 text-xs leading-relaxed text-[color:var(--muted)]">
            {subtext}
          </p>
        )}

        {trend && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs font-medium">
            <span
              className={`rounded-full px-2 py-0.5 ${
                trend.isPositive
                  ? 'bg-[#1ED760]/10 text-[color:var(--accent)]'
                  : 'bg-rose-400/10 text-rose-300'
              }`}
            >
              {trend.value}
            </span>
            {trend.label && <span className="text-[color:var(--muted)]">{trend.label}</span>}
          </div>
        )}
      </div>
    </GlassCard>
  );
};
