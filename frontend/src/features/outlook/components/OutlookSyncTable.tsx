import { formatClassName, formatDate, formatDateTime } from '../../../utils/formatters';
import { matchesVietnameseSearch } from '../../../utils/vietnameseSearch';

interface SyncDetailItem {
  lesson_id?: number;
  date?: string;
  time?: string;
  class_name?: string;
  subject_name?: string;
  teacher_name?: string;
  action: string;
  outlook_event_id?: string | null;
  message?: string | null;
}

interface OutlookSyncTableProps {
  syncResult: {
    date_range?: string;
    last_synced_at?: string | null;
    details?: SyncDetailItem[];
  };
  searchQuery: string;
  onSearchChange: (value: string) => void;
  filterStatus: string;
  onFilterStatusChange: (value: string) => void;
}

const ACTION_BADGE_MAP: Record<string, string> = {
  created: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
  updated: 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/70',
  deleted: 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800/70',
  failed: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70',
  skipped: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
};

const ACTION_LABEL_MAP: Record<string, string> = {
  created: '+ Tạo mới',
  updated: 'Cập nhật',
  deleted: 'Đã xóa',
  failed: 'Thất bại',
  skipped: 'Bỏ qua',
};

export function OutlookSyncTable({
  syncResult,
  searchQuery,
  onSearchChange,
  filterStatus,
  onFilterStatusChange,
}: OutlookSyncTableProps) {
  const details = Array.isArray(syncResult?.details) ? syncResult.details : [];
  const filteredDetails = details.filter((item) => {
    const matchStatus = filterStatus === 'all' || item.action === filterStatus;
    if (!matchStatus) return false;
    if (!searchQuery.trim()) return true;
    return matchesVietnameseSearch(
      [
        formatClassName(item.class_name),
        item.teacher_name,
        item.subject_name,
        item.outlook_event_id,
        item.message,
      ]
        .filter(Boolean)
        .join(' '),
      searchQuery,
    );
  });

  return (
    <div className="bg-white dark:bg-[#151e34] rounded-xl border border-slate-200 dark:border-[#30415f] shadow-sm overflow-hidden">
      <div className="p-4 border-b border-slate-200 dark:border-[#30415f] flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h2 className="font-bold text-slate-900 dark:text-slate-100 text-base">Bảng đối soát sự kiện</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Khoảng: {syncResult.date_range || '—'} • Lần sync:{' '}
            {syncResult.last_synced_at ? formatDateTime(syncResult.last_synced_at) : '—'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            aria-label="Tìm kiếm sự kiện Outlook"
            placeholder="Tìm theo lớp, GV, môn, Event ID..."
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className="text-xs px-3 py-1.5 border border-slate-300 dark:border-[#30415f] bg-white dark:bg-[#1c2944] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg w-56 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          />
          <select
            aria-label="Lọc trạng thái đồng bộ"
            value={filterStatus}
            onChange={(e) => onFilterStatusChange(e.target.value)}
            className="text-xs px-3 py-1.5 border border-slate-300 dark:border-[#30415f] rounded-lg bg-white dark:bg-[#1c2944] text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          >
            <option value="all">Tất cả</option>
            <option value="created">Tạo mới</option>
            <option value="updated">Cập nhật</option>
            <option value="deleted">Đã xóa</option>
            <option value="skipped">Bỏ qua</option>
            <option value="failed">Thất bại</option>
          </select>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm text-slate-600 dark:text-slate-300">
          <thead className="bg-slate-50 dark:bg-[#1c2944] text-slate-700 dark:text-slate-300 text-xs font-semibold uppercase tracking-wider border-b border-slate-200 dark:border-[#30415f]">
            <tr>
              <th className="px-4 py-3">Ngày & Giờ</th>
              <th className="px-4 py-3">Lớp học</th>
              <th className="px-4 py-3">Môn học</th>
              <th className="px-4 py-3">Giáo viên</th>
              <th className="px-4 py-3">Thao tác</th>
              <th className="px-4 py-3">Outlook Event ID</th>
              <th className="px-4 py-3">Chi tiết</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-[#30415f]/70">
            {filteredDetails.length === 0 ? (
              <tr>
                <td colSpan={7} className="text-center py-10 text-slate-400 dark:text-slate-500 text-sm">
                  {details.length === 0
                    ? 'Chưa có nhật ký — bấm "Sync ngay" để chạy đồng bộ'
                    : 'Không tìm thấy bản ghi khớp với bộ lọc'}
                </td>
              </tr>
            ) : (
              filteredDetails.map((item, idx) => {
                const badgeCls =
                  ACTION_BADGE_MAP[item.action] ||
                  'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
                return (
                  <tr
                    key={`${item.lesson_id ?? idx}-${item.date ?? ''}-${item.action}`}
                    className="hover:bg-slate-50 dark:hover:bg-[#1c2944]/60 transition"
                  >
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      <div>{formatDate(item.date)}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">{item.time || '—'}</div>
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-800 dark:text-slate-100">
                      {formatClassName(item.class_name)}
                    </td>
                    <td className="px-4 py-3">{item.subject_name || '—'}</td>
                    <td className="px-4 py-3">{item.teacher_name || '—'}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded text-xs font-semibold border ${badgeCls}`}>
                        {ACTION_LABEL_MAP[item.action] || item.action}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-blue-600 dark:text-blue-400">
                      {item.outlook_event_id ? (
                        <span
                          className="bg-blue-50 dark:bg-blue-950/50 px-1.5 py-0.5 rounded border border-blue-100 dark:border-blue-800/60 truncate max-w-[120px] block"
                          title={item.outlook_event_id}
                        >
                          {item.outlook_event_id.slice(0, 16)}…
                        </span>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">—</span>
                      )}
                    </td>
                    <td
                      className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300 max-w-xs truncate"
                      title={item.message || undefined}
                    >
                      {item.message || '—'}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
