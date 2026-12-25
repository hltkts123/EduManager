export function OutlookSyncBadge({ status, error }: { status?: string | null; error?: string | null }) {
  if (!status || status === 'skipped') return null;
  const map: Record<string, { label: string; className: string }> = {
    synced: {
      label: '☁ Đã sync',
      className: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/70',
    },
    syncing: {
      label: '⏳ Đang sync',
      className: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
    },
    pending: {
      label: '⏳ Chờ sync',
      className: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
    },
    failed: {
      label: '⚠ Lỗi sync',
      className: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70',
    },
    cancelled: {
      label: '✕ Đã huỷ',
      className: 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    },
    deleted: {
      label: '🗑 Đã xóa',
      className: 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800/80 dark:text-slate-400 dark:border-slate-700',
    },
  };
  const cfg = map[status];
  if (!cfg) return null;
  return (
    <span
      title={error || cfg.label}
      className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium border ${cfg.className}`}
    >
      {cfg.label}
    </span>
  );
}
