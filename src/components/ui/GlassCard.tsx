import React from 'react';

interface GlassCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  className?: string;
  glow?: 'none' | 'emerald' | 'indigo' | 'purple' | 'rose' | 'amber';
  interactive?: boolean;
}

export const GlassCard: React.FC<GlassCardProps> = ({
  children,
  className = '',
  glow = 'none',
  interactive = false,
  ...props
}) => {
  const glowClasses = {
    none: '',
    emerald: 'border-[#1ED760]/20',
    indigo: 'border-indigo-400/20',
    purple: 'border-purple-400/20',
    rose: 'border-rose-400/20',
    amber: 'border-amber-400/20',
  }[glow];

  return (
    <div
      className={`rounded-2xl ${
        interactive
          ? 'glass-card-interactive cursor-pointer'
          : 'glass-panel'
      } ${glowClasses} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
};
