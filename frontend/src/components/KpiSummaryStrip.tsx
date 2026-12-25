import React from 'react';

export interface KpiCardItem {
  id: string;
  label: string;
  value: number | string;
  sublabel?: string;
  accent?: 'slate' | 'blue' | 'emerald' | 'amber' | 'rose' | 'indigo' | 'purple';
  active?: boolean;
  onClick?: () => void;
}

interface KpiSummaryStripProps {
  items: KpiCardItem[];
  loading?: boolean;
}

const ACCENT_STYLES: Record<NonNullable<KpiCardItem['accent']>, { value: string; dot: string; activeRing: string }> = {
  slate: {
    value: 'text-slate-900 dark:text-[#f4f7ff]',
    dot: 'bg-slate-400',
    activeRing: 'border-blue-500 ring-2 ring-blue-500/20 bg-blue-50/40 dark:bg-[#1d3263]/40',
  },
  blue: {
    value: 'text-blue-600 dark:text-[#8fa9ff]',
    dot: 'bg-blue-500',
    activeRing: 'border-blue-500 ring-2 ring-blue-500/20 bg-blue-50/50 dark:bg-[#1d3263]/45',
  },
  emerald: {
    value: 'text-emerald-600 dark:text-emerald-400',
    dot: 'bg-emerald-500',
    activeRing: 'border-emerald-500 ring-2 ring-emerald-500/20 bg-emerald-50/50 dark:bg-emerald-950/35',
  },
  amber: {
    value: 'text-amber-600 dark:text-amber-400',
    dot: 'bg-amber-500',
    activeRing: 'border-amber-500 ring-2 ring-amber-500/20 bg-amber-50/50 dark:bg-amber-950/35',
  },
  rose: {
    value: 'text-rose-600 dark:text-rose-400',
    dot: 'bg-rose-500',
    activeRing: 'border-rose-500 ring-2 ring-rose-500/20 bg-rose-50/50 dark:bg-rose-950/35',
  },
  indigo: {
    value: 'text-indigo-600 dark:text-indigo-400',
    dot: 'bg-indigo-500',
    activeRing: 'border-indigo-500 ring-2 ring-indigo-500/20 bg-indigo-50/50 dark:bg-indigo-950/35',
  },
  purple: {
    value: 'text-purple-600 dark:text-purple-400',
    dot: 'bg-purple-500',
    activeRing: 'border-purple-500 ring-2 ring-purple-500/20 bg-purple-50/50 dark:bg-purple-950/35',
  },
};

export const KpiSummaryStrip: React.FC<KpiSummaryStripProps> = ({ items, loading = false }) => {
  const gridCols =
    items.length <= 4
      ? 'grid-cols-2 sm:grid-cols-4'
      : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5';

  return (
    <div className={`grid ${gridCols} gap-2.5`} role="region" aria-label="Thống kê nhanh">
      {items.map((item) => {
        const style = ACCENT_STYLES[item.accent || 'slate'];
        const interactive = Boolean(item.onClick);
        return (
          <button
            key={item.id}
            type="button"
            disabled={!interactive}
            aria-pressed={interactive ? Boolean(item.active) : undefined}
            onClick={item.onClick}
            className={`text-left rounded-2xl border px-3.5 py-2.5 transition shadow-2xs ${
              item.active
                ? style.activeRing
                : 'bg-white dark:bg-[#151e34] border-slate-200 dark:border-[#30415f]'
            } ${
              interactive
                ? 'cursor-pointer hover:border-blue-400 dark:hover:border-[#8fa9ff] focus-visible:outline-2 focus-visible:outline-blue-500'
                : 'cursor-default'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-[#9fb0cc] truncate">
                {item.label}
              </span>
              <span className={`w-2 h-2 rounded-full shrink-0 ${style.dot}`} aria-hidden="true" />
            </div>
            <div className={`text-xl font-black mt-0.5 leading-tight ${style.value}`}>
              {loading ? '—' : item.value}
            </div>
            {item.sublabel && (
              <div className="text-[10px] text-slate-400 dark:text-[#7f93b5] mt-0.5 truncate">
                {item.sublabel}
              </div>
            )}
          </button>
        );
      })}
    </div>
  );
};
