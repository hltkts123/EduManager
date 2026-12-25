export const STUDENT_STATUS_BADGES: Record<string, { label: string; class: string }> = {
  active: { label: 'Đang học', class: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' },
  inactive: { label: 'Đã nghỉ', class: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300' },
  suspended: { label: 'Bảo lưu', class: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
};
