import { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../api/client';
import { Activity, AlertCircle, RefreshCw, RotateCcw } from 'lucide-react';
import { usePermissions } from '../utils/permissions';
import { Navigate } from 'react-router-dom';
import { formatDateTime } from '../utils/formatters';
import { PaginationBar } from '../components/PaginationBar';
import { getRoleLabel } from '../features/users/userValidation';

interface AuditLog {
  id: number;
  username: string;
  role: string;
  action: string;
  entity_type: string;
  entity_id: number | null;
  summary: string;
  metadata_json: string | null;
  timestamp: string;
}

const ACTION_LABELS: Record<string, string> = {
  'auth.login': 'Đăng nhập',
  'auth.logout': 'Đăng xuất',
  'auth.password_change': 'Đổi mật khẩu',
  'auth.sessions_revoke': 'Thu hồi phiên đăng nhập',
  'auth.2fa_enable': 'Bật xác thực 2 bước',
  'auth.2fa_disable': 'Tắt xác thực 2 bước',
  'auth.2fa_recovery_regenerate': 'Tạo lại mã khôi phục 2FA',
  'user.create': 'Tạo tài khoản',
  'user.update': 'Cập nhật tài khoản',
  'user.reset_password': 'Đặt lại mật khẩu',
  'user.unlock': 'Mở khóa tài khoản',
  'settings.organization_update': 'Cập nhật cài đặt đơn vị',
  'student.create': 'Tạo học sinh',
  'student.update': 'Cập nhật học sinh',
  'student.delete': 'Xóa học sinh',
  'student.bulk_delete': 'Xóa nhiều học sinh',
  'student.restore': 'Khôi phục học sinh',
  'teacher.create': 'Tạo giáo viên',
  'teacher.update': 'Cập nhật giáo viên',
  'teacher.delete': 'Xóa giáo viên',
  'teacher.bulk_delete': 'Xóa nhiều giáo viên',
  'teacher.restore': 'Khôi phục giáo viên',
  'class.create': 'Tạo lớp học',
  'class.update': 'Cập nhật lớp học',
  'class.delete': 'Xóa lớp học',
  'class.bulk_delete': 'Xóa nhiều lớp học',
  'class.bulk_archive': 'Lưu trữ nhiều lớp học',
  'class.restore': 'Khôi phục lớp học',
  'tuition.payment_create': 'Tạo thanh toán',
  'tuition.payment_delete': 'Xóa thanh toán',
  'import.execute': 'Nhập dữ liệu',
  'import.students': 'Nhập danh sách học sinh',
  'import.teachers': 'Nhập danh sách giáo viên',
  'import.classes': 'Nhập danh sách lớp học',
  'import.lessons': 'Nhập lịch học',
  'trash.restore': 'Khôi phục từ Thùng rác',
  'trash.permanent_delete': 'Xóa vĩnh viễn',
  'trash.force_delete': 'Xóa cưỡng bức',
  'trash.cleanup': 'Dọn dẹp Thùng rác',
};

const ENTITY_LABELS: Record<string, string> = {
  auth: 'Xác thực',
  user: 'Tài khoản',
  organization_settings: 'Cài đặt đơn vị',
  student: 'Học sinh',
  students: 'Học sinh',
  teacher: 'Giáo viên',
  teachers: 'Giáo viên',
  class: 'Lớp học',
  classes: 'Lớp học',
  subject: 'Môn học',
  subjects: 'Môn học',
  lesson: 'Buổi học',
  lessons: 'Buổi học',
  payment: 'Thanh toán',
  tuition: 'Học phí',
  payroll: 'Bảng lương',
  import: 'Nhập dữ liệu',
  trash: 'Thùng rác',
};

const ENTITY_FILTER_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'auth', label: 'Xác thực' },
  { value: 'user', label: 'Tài khoản' },
  { value: 'organization_settings', label: 'Cài đặt đơn vị' },
  { value: 'student', label: 'Học sinh' },
  { value: 'teacher', label: 'Giáo viên' },
  { value: 'class', label: 'Lớp học' },
  { value: 'subject', label: 'Môn học' },
  { value: 'lesson', label: 'Buổi học' },
  { value: 'payment', label: 'Thanh toán' },
  { value: 'tuition', label: 'Học phí' },
  { value: 'import', label: 'Nhập dữ liệu' },
  { value: 'trash', label: 'Thùng rác' },
];

export function AuditLogs() {
  const { can } = usePermissions();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Pagination
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  // Filters
  const [filterAction, setFilterAction] = useState('');
  const [filterEntityType, setFilterEntityType] = useState('');
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');

  const mountedRef = useRef(true);
  const requestGenRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestGenRef.current += 1;
    };
  }, []);

  const fetchLogs = useCallback(async () => {
    const generation = ++requestGenRef.current;
    try {
      setLoading(true);
      setError(null);
      const skip = (page - 1) * pageSize;

      const response = await api.audit.list({
        skip,
        limit: pageSize,
        action: filterAction || undefined,
        entity_type: filterEntityType || undefined,
        start_date: filterStartDate || undefined,
        end_date: filterEndDate || undefined,
      });
      if (!mountedRef.current || generation !== requestGenRef.current) return;
      setLogs(response.data || []);
      setTotalItems(response.pagination?.total ?? response.data?.length ?? 0);
      setTotalPages(Math.max(1, response.pagination?.pages ?? 1));
    } catch (err: unknown) {
      if (!mountedRef.current || generation !== requestGenRef.current) return;
      const msg = err instanceof Error ? err.message : 'Lỗi tải nhật ký hoạt động.';
      setError(msg);
    } finally {
      if (mountedRef.current && generation === requestGenRef.current) {
        setLoading(false);
      }
    }
  }, [filterAction, filterEntityType, filterStartDate, filterEndDate, page, pageSize]);

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs]);

  if (!can('VIEW_AUDIT')) {
    return <Navigate to="/" replace />;
  }

  const hasActiveFilters = Boolean(filterAction || filterEntityType || filterStartDate || filterEndDate);

  const handleResetFilters = () => {
    setFilterAction('');
    setFilterEntityType('');
    setFilterStartDate('');
    setFilterEndDate('');
    setPage(1);
  };

  const parseMetadata = (metadataJson: string | null) => {
    if (!metadataJson) return null;
    try {
      return JSON.parse(metadataJson);
    } catch {
      return null;
    }
  };

  const startIndex = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const endIndex = Math.min(page * pageSize, totalItems);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Activity className="w-5 h-5 text-blue-500" />
            Nhật ký hoạt động (Audit Logs)
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Theo dõi lịch sử thao tác quan trọng theo giờ Việt Nam (UTC+7).
          </p>
        </div>
        <div className="flex items-center gap-2">
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-600 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Đặt lại bộ lọc
            </button>
          )}
          <button
            type="button"
            onClick={() => void fetchLogs()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Làm mới
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-center gap-2.5 font-semibold">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <p>{error}</p>
          </div>
          <button
            type="button"
            onClick={() => void fetchLogs()}
            className="rounded-lg bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xs border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div>
            <label htmlFor="audit-action" className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Loại hành động
            </label>
            <select
              id="audit-action"
              value={filterAction}
              onChange={(e) => {
                setFilterAction(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden dark:text-white"
            >
              <option value="">Tất cả hành động</option>
              {Object.entries(ACTION_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="audit-entity" className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Đối tượng
            </label>
            <select
              id="audit-entity"
              value={filterEntityType}
              onChange={(e) => {
                setFilterEntityType(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden dark:text-white"
            >
              <option value="">Tất cả đối tượng</option>
              {ENTITY_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="audit-start-date" className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Từ ngày
            </label>
            <input
              id="audit-start-date"
              type="date"
              value={filterStartDate}
              onChange={(e) => {
                setFilterStartDate(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden dark:text-white"
            />
          </div>
          <div>
            <label htmlFor="audit-end-date" className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Đến ngày
            </label>
            <input
              id="audit-end-date"
              type="date"
              min={filterStartDate || undefined}
              value={filterEndDate}
              onChange={(e) => {
                setFilterEndDate(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden dark:text-white"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 text-[11px] uppercase tracking-wider">
                <th className="p-3.5 font-bold border-b border-slate-200 dark:border-slate-700">Thời gian</th>
                <th className="p-3.5 font-bold border-b border-slate-200 dark:border-slate-700">Người dùng</th>
                <th className="p-3.5 font-bold border-b border-slate-200 dark:border-slate-700">Hành động</th>
                <th className="p-3.5 font-bold border-b border-slate-200 dark:border-slate-700">Đối tượng</th>
                <th className="p-3.5 font-bold border-b border-slate-200 dark:border-slate-700">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={5} className="p-10 text-center text-slate-500">
                    Đang tải nhật ký hoạt động...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-10 text-center text-slate-500">
                    Không có nhật ký nào phù hợp.
                  </td>
                </tr>
              ) : (
                logs.map((log) => {
                  const meta = parseMetadata(log.metadata_json);
                  return (
                    <tr
                      key={log.id}
                      data-testid="audit-row"
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="p-3.5 whitespace-nowrap font-mono text-slate-600 dark:text-slate-300">
                        {formatDateTime(log.timestamp)}
                      </td>
                      <td className="p-3.5 text-slate-900 dark:text-white">
                        <div className="font-bold">{log.username || 'Hệ thống'}</div>
                        {log.role && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {getRoleLabel(log.role)}
                          </div>
                        )}
                      </td>
                      <td className="p-3.5 text-slate-900 dark:text-white font-semibold">
                        {ACTION_LABELS[log.action] || log.action}
                      </td>
                      <td className="p-3.5 text-slate-600 dark:text-slate-300">
                        <div className="font-medium">{ENTITY_LABELS[log.entity_type] || log.entity_type}</div>
                        {log.entity_id !== null && log.entity_id !== undefined && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                            ID: {log.entity_id}
                          </div>
                        )}
                      </td>
                      <td className="p-3.5 text-slate-700 dark:text-slate-200">
                        <div>{log.summary}</div>
                        {meta && (
                          <pre className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-300 font-mono bg-slate-50 dark:bg-slate-950/70 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 max-h-28 overflow-auto whitespace-pre-wrap break-all">
                            {JSON.stringify(meta, null, 2)}
                          </pre>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <PaginationBar
        page={page}
        totalPages={totalPages}
        pageSize={pageSize}
        totalItems={totalItems}
        startIndex={startIndex}
        endIndex={endIndex}
        onPageChange={setPage}
        onPageSizeChange={(nextSize) => {
          setPageSize(nextSize);
          setPage(1);
        }}
        itemLabel="nhật ký"
      />
    </div>
  );
}
