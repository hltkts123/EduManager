import { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  RefreshCw,
  Send,
  ShieldAlert,
  CloudOff,
  Cloud,
  AlertCircle,
} from 'lucide-react';
import { useToast } from '../components/useToast';
import { api } from '../api/client';
import { formatDate } from '../utils/formatters';
import {
  getLocalTodayString,
  parseLocalDate,
  shiftMonthSafe,
  toLocalDateString,
} from '../utils/dateUtils';
import { usePermissions } from '../utils/permissions';
import { DatePicker } from '../components/DatePicker';
import { Modal } from '../components/Modal';
import { OutlookSyncBadge } from '../features/outlook/components/OutlookSyncBadge';
import { OutlookConnectPanel } from '../features/outlook/components/OutlookConnectPanel';
import { OutlookCalendarSelector } from '../features/outlook/components/OutlookCalendarSelector';
import {
  OutlookConnectedPanel,
  OutlookStatusData,
} from '../features/outlook/components/OutlookConnectedPanel';
import { OutlookSyncTable } from '../features/outlook/components/OutlookSyncTable';

export { OutlookSyncBadge };

const MAX_SYNC_RANGE_DAYS = 366;

function validateSyncDateRange(startDate: string, endDate: string): string | null {
  if (!startDate || !endDate) {
    return 'Vui lòng chọn đầy đủ ngày bắt đầu và ngày kết thúc.';
  }
  const start = parseLocalDate(startDate);
  const end = parseLocalDate(endDate);
  if (!start || !end) {
    return 'Định dạng ngày không hợp lệ.';
  }
  if (start > end) {
    return 'Ngày bắt đầu không được lớn hơn ngày kết thúc.';
  }
  const diffDays = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays > MAX_SYNC_RANGE_DAYS) {
    return `Khoảng ngày đồng bộ tối đa là ${MAX_SYNC_RANGE_DAYS} ngày (hiện chọn ${diffDays} ngày).`;
  }
  return null;
}

export function Outlook() {
  const { canManageOutlook } = usePermissions();
  const location = useLocation();
  const navigate = useNavigate();
  const [status, setStatus] = useState<OutlookStatusData | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [initiating, setInitiating] = useState(false);
  const [showCalendarSelector, setShowCalendarSelector] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [startDate, setStartDate] = useState(`${getLocalTodayString().slice(0, 7)}-01`);
  const [endDate, setEndDate] = useState(() => toLocalDateString(shiftMonthSafe(new Date(), 2)));
  const [dateRangeError, setDateRangeError] = useState<string | null>(null);
  const [syncResult, setSyncResult] = useState<any>(null);
  const [filterStatus, setFilterStatus] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const { toast } = useToast();
  const mountedRef = useRef(true);
  const retryTimerRef = useRef<number | null>(null);
  const awaitingDesktopOAuthRef = useRef(false);

  const fetchStatus = useCallback(async (opts?: { silent?: boolean }) => {
    if (!mountedRef.current) return null;
    try {
      if (!opts?.silent) setLoading(true);
      setStatusError(null);
      const res: OutlookStatusData = await api.outlook.getStatus();
      if (!mountedRef.current) return null;
      setStatus(res);
      if (res.last_sync_result) setSyncResult(res.last_sync_result);
      return res;
    } catch (err: unknown) {
      if (!mountedRef.current) return null;
      const message = err instanceof Error ? err.message : 'Không thể tải trạng thái Outlook';
      setStatusError(message);
      if (!opts?.silent) toast(message, 'error');
      return null;
    } finally {
      if (mountedRef.current && !opts?.silent) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    mountedRef.current = true;
    void fetchStatus();
    return () => {
      mountedRef.current = false;
      if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
    };
  }, [fetchStatus]);

  // Desktop OAuth auto-refresh when user returns to the Electron window
  useEffect(() => {
    const handleReturnFromBrowser = async () => {
      if (!awaitingDesktopOAuthRef.current || !mountedRef.current) return;
      const res = await fetchStatus({ silent: true });
      if (!mountedRef.current) return;
      if (res?.connected) {
        awaitingDesktopOAuthRef.current = false;
        if (!res.calendar_id) {
          setShowCalendarSelector(true);
          toast('Kết nối Microsoft Outlook thành công! Vui lòng chọn Calendar để đồng bộ.', 'success');
        } else {
          toast('Đã cập nhật trạng thái kết nối Microsoft Outlook.', 'success');
        }
      }
    };

    const onFocus = () => {
      void handleReturnFromBrowser();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void handleReturnFromBrowser();
      }
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [fetchStatus, toast]);

  useEffect(() => {
    // Handle redirect from web OAuth callback
    const params = new URLSearchParams(location.search || window.location.search);
    if (params.get('connected') === 'true') {
      toast('Kết nối Microsoft Outlook thành công! Vui lòng chọn Calendar để đồng bộ.', 'success');
      setShowCalendarSelector(true);
      if (window.location.search) {
        window.history.replaceState({}, '', `${window.location.pathname}${window.location.hash}`);
      }
      navigate('/outlook', { replace: true });
    } else if (params.get('error')) {
      toast(`Kết nối thất bại: ${params.get('error')}`, 'error');
      if (window.location.search) {
        window.history.replaceState({}, '', `${window.location.pathname}${window.location.hash}`);
      }
      navigate('/outlook', { replace: true });
    }
  }, [location.search, navigate, toast]);

  const handleInitiateConnect = async () => {
    if (!canManageOutlook || initiating) return;
    if (!status?.configured) {
      toast(
        'Microsoft OAuth chưa được cấu hình. Thêm MICROSOFT_CLIENT_ID và MICROSOFT_CLIENT_SECRET vào file .env backend.',
        'error',
      );
      return;
    }
    try {
      setInitiating(true);
      const isDesktop = Boolean(window.eduManagerDesktop?.openExternalUrl);
      const res = await api.outlook.initiateConnect(isDesktop ? 'desktop' : 'web');
      if (isDesktop && window.eduManagerDesktop?.openExternalUrl) {
        awaitingDesktopOAuthRef.current = true;
        await window.eduManagerDesktop.openExternalUrl(res.authorization_url);
        toast(
          'Đã mở trang đăng nhập Microsoft trên trình duyệt hệ thống. Quay lại EduManager sau khi hoàn tất để tự động cập nhật.',
          'info',
        );
        if (mountedRef.current) setInitiating(false);
        return;
      }
      window.location.href = res.authorization_url;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể khởi tạo kết nối';
      toast(msg, 'error');
      if (mountedRef.current) setInitiating(false);
    }
  };

  const handleDisconnect = async () => {
    if (!canManageOutlook || disconnecting) return;
    try {
      setDisconnecting(true);
      await api.outlook.disconnect();
      toast('Đã ngắt kết nối Microsoft Outlook', 'info');
      awaitingDesktopOAuthRef.current = false;
      setShowCalendarSelector(false);
      await fetchStatus();
      if (mountedRef.current) setSyncResult(null);
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Ngắt kết nối thất bại', 'error');
    } finally {
      if (mountedRef.current) setDisconnecting(false);
    }
  };

  const handleRequestSync = () => {
    if (!canManageOutlook || syncing) return;
    const validationError = validateSyncDateRange(startDate, endDate);
    if (validationError) {
      setDateRangeError(validationError);
      toast(validationError, 'error');
      return;
    }
    setDateRangeError(null);
    setShowConfirmModal(true);
  };

  const handleSync = async () => {
    if (!canManageOutlook || syncing) return;
    const validationError = validateSyncDateRange(startDate, endDate);
    if (validationError) {
      setDateRangeError(validationError);
      setShowConfirmModal(false);
      toast(validationError, 'error');
      return;
    }
    setShowConfirmModal(false);
    try {
      setSyncing(true);
      const res = await api.outlook.sync({ start_date: startDate, end_date: endDate });
      if (!mountedRef.current) return;
      setSyncResult(res);
      toast(
        `Sync hoàn tất! Tạo mới: ${res.created_count}, Cập nhật: ${res.updated_count}, Thất bại: ${res.failed_count}`,
        'success',
      );
      await fetchStatus();
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Đồng bộ thất bại', 'error');
    } finally {
      if (mountedRef.current) setSyncing(false);
    }
  };

  const handleRetryFailed = async () => {
    if (!canManageOutlook || retrying) return;
    try {
      setRetrying(true);
      const res = await api.outlook.retryFailed();
      toast(res.message || 'Đã kích hoạt thử lại các ca lỗi', 'info');
      if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        if (mountedRef.current) void fetchStatus();
      }, 3000);
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Thử lại thất bại', 'error');
    } finally {
      if (mountedRef.current) setRetrying(false);
    }
  };

  const handleCalendarSelected = (_id: string, name: string) => {
    setShowCalendarSelector(false);
    toast(`Đã chọn Calendar: "${name}". Bạn có thể sync ngay bây giờ.`, 'success');
    void fetchStatus();
  };

  const isConnected = status?.connected === true;
  const isConfigured = status?.configured !== false;

  return (
    <div className="outlook-page p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
              Đồng bộ Lịch Microsoft Outlook
            </h1>
            <span
              className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border flex items-center gap-1 ${
                isConnected
                  ? 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70'
                  : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
              }`}
            >
              {isConnected ? (
                <>
                  <Cloud className="w-3 h-3" /> Đã kết nối
                </>
              ) : (
                <>
                  <CloudOff className="w-3 h-3" /> Chưa kết nối
                </>
              )}
            </span>
          </div>
          <p className="text-slate-500 dark:text-slate-400 text-sm mt-1">
            Đồng bộ ca dạy EduManager sang lịch Outlook / Microsoft 365 (Graph API)
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchStatus()}
          disabled={loading}
          className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-[#30415f] bg-white dark:bg-[#151e34] hover:bg-slate-50 dark:hover:bg-[#1c2944] text-slate-700 dark:text-slate-200 font-medium text-sm flex items-center gap-2 transition cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Làm mới
        </button>
      </div>

      {/* Status Fetch Error Banner */}
      {!loading && statusError && (
        <div
          role="alert"
          className="p-4 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-xl flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3 text-sm text-rose-800 dark:text-rose-200">
            <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">Không thể tải trạng thái đồng bộ Outlook</div>
              <div className="text-rose-700 dark:text-rose-300 mt-0.5">{statusError}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void fetchStatus()}
            className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition cursor-pointer flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Thử lại
          </button>
        </div>
      )}

      {/* Not configured warning */}
      {!loading && !statusError && !isConfigured && (
        <div className="p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-xl flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="text-sm">
            <div className="font-semibold text-amber-800 dark:text-amber-200">
              Chưa cấu hình Microsoft OAuth
            </div>
            <div className="text-amber-700 dark:text-amber-300 mt-0.5">
              Thêm <code className="bg-amber-100 dark:bg-amber-900/60 px-1 rounded">MICROSOFT_CLIENT_ID</code> và{' '}
              <code className="bg-amber-100 dark:bg-amber-900/60 px-1 rounded">MICROSOFT_CLIENT_SECRET</code> vào file{' '}
              <code className="bg-amber-100 dark:bg-amber-900/60 px-1 rounded">backend/.env</code> rồi khởi động lại server.
            </div>
          </div>
        </div>
      )}

      {/* Connection Panel */}
      {loading ? (
        <div className="bg-white dark:bg-[#151e34] rounded-xl border border-slate-200 dark:border-[#30415f] p-10 text-center">
          <RefreshCw className="w-8 h-8 animate-spin text-blue-400 mx-auto mb-2" />
          <div className="text-slate-500 dark:text-slate-400 text-sm">Đang tải trạng thái...</div>
        </div>
      ) : isConnected && status ? (
        <>
          <OutlookConnectedPanel
            status={status}
            canManageOutlook={canManageOutlook}
            onDisconnect={() => void handleDisconnect()}
            onSync={handleRequestSync}
            onRetry={() => void handleRetryFailed()}
            onChangeCalendar={() => setShowCalendarSelector(true)}
            syncing={syncing}
            retrying={retrying}
            disconnecting={disconnecting}
          />
          {canManageOutlook && showCalendarSelector && (
            <OutlookCalendarSelector
              onSelect={handleCalendarSelected}
              onSkip={() => setShowCalendarSelector(false)}
              onError={(msg) => toast(msg, 'error')}
            />
          )}
        </>
      ) : !statusError && canManageOutlook ? (
        <OutlookConnectPanel
          onInitiate={() => void handleInitiateConnect()}
          loading={initiating}
          configured={isConfigured}
        />
      ) : !statusError ? (
        <div className="bg-white dark:bg-[#151e34] rounded-xl border border-slate-200 dark:border-[#30415f] p-8 text-center">
          <CloudOff className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <div className="font-semibold text-slate-800 dark:text-slate-200">
            Chưa có tài khoản Microsoft Outlook được kết nối
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Liên hệ quản trị viên để kết nối và cấu hình đồng bộ lịch Outlook.
          </p>
        </div>
      ) : null}

      {/* Sync Metrics — chỉ hiện khi đã kết nối */}
      {isConnected && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            {[
              {
                label: 'Đã quét',
                value: syncResult?.scanned_count ?? 0,
                bg: 'bg-white dark:bg-[#151e34]',
                text: 'text-slate-900 dark:text-slate-100',
              },
              {
                label: 'Tạo mới',
                value: syncResult?.created_count ?? 0,
                bg: 'bg-emerald-50 dark:bg-emerald-950/35',
                text: 'text-emerald-900 dark:text-emerald-300',
              },
              {
                label: 'Cập nhật',
                value: syncResult?.updated_count ?? 0,
                bg: 'bg-blue-50 dark:bg-blue-950/35',
                text: 'text-blue-900 dark:text-blue-300',
              },
              {
                label: 'Đã xóa',
                value: syncResult?.deleted_count ?? 0,
                bg: 'bg-purple-50 dark:bg-purple-950/35',
                text: 'text-purple-900 dark:text-purple-300',
              },
              {
                label: 'Bỏ qua',
                value: syncResult?.skipped_count ?? 0,
                bg: 'bg-slate-50 dark:bg-[#1c2944]',
                text: 'text-slate-700 dark:text-slate-200',
              },
              {
                label: 'Thất bại',
                value: syncResult?.failed_count ?? status?.failed_lessons ?? 0,
                bg: 'bg-rose-50 dark:bg-rose-950/35',
                text: 'text-rose-900 dark:text-rose-300',
              },
            ].map((m) => (
              <div
                key={m.label}
                className={`${m.bg} p-4 rounded-xl border border-slate-200 dark:border-[#30415f] shadow-sm`}
              >
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{m.label}</div>
                <div className={`text-2xl font-bold mt-1 ${m.text}`}>{m.value}</div>
              </div>
            ))}
          </div>

          {/* Sync config + date range (chỉ hiện với người có quyền MANAGE_OUTLOOK) */}
          {canManageOutlook && (
            <div className="bg-white dark:bg-[#151e34] rounded-xl border border-slate-200 dark:border-[#30415f] p-4 shadow-sm space-y-2">
              <div className="flex flex-wrap items-end gap-4">
                <div className="space-y-1">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Từ ngày</div>
                  <DatePicker
                    value={startDate}
                    onChange={(val) => {
                      setStartDate(val);
                      setDateRangeError(null);
                    }}
                    inputClassName="text-xs px-2 py-1.5 border-slate-300 dark:border-[#30415f] rounded"
                  />
                </div>
                <div className="space-y-1">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Đến ngày</div>
                  <DatePicker
                    value={endDate}
                    onChange={(val) => {
                      setEndDate(val);
                      setDateRangeError(null);
                    }}
                    inputClassName="text-xs px-2 py-1.5 border-slate-300 dark:border-[#30415f] rounded"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleRequestSync}
                  disabled={syncing || disconnecting}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition disabled:opacity-50 flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed"
                >
                  {syncing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  {syncing ? 'Đang sync...' : 'Sync khoảng ngày này'}
                </button>
              </div>
              {dateRangeError && (
                <div role="alert" className="text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{dateRangeError}</span>
                </div>
              )}
            </div>
          )}

          {/* Detail table */}
          {syncResult && (
            <OutlookSyncTable
              syncResult={syncResult}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              filterStatus={filterStatus}
              onFilterStatusChange={setFilterStatus}
            />
          )}
        </>
      )}

      {/* Confirm Sync Modal (WAI-ARIA) */}
      <Modal
        isOpen={showConfirmModal}
        onClose={() => setShowConfirmModal(false)}
        ariaLabelledBy="outlook-confirm-sync-title"
        disableClose={syncing}
        panelClassName="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-xl max-w-md w-full p-6 shadow-xl space-y-4"
      >
        <div className="flex items-center gap-3 text-amber-600 dark:text-amber-400">
          <div className="p-2 bg-amber-50 dark:bg-amber-950/50 rounded-full border border-amber-200 dark:border-amber-800/70">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h3
            id="outlook-confirm-sync-title"
            className="text-lg font-bold text-slate-900 dark:text-slate-100"
          >
            Xác nhận đồng bộ lên Outlook
          </h3>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Đồng bộ ca dạy từ <strong>{formatDate(startDate)}</strong> đến{' '}
          <strong>{formatDate(endDate)}</strong> lên calendar{' '}
          <strong>"{status?.calendar_name || 'mặc định'}"</strong> của tài khoản{' '}
          <span className="font-mono text-xs bg-slate-100 dark:bg-[#1c2944] text-slate-800 dark:text-slate-200 px-1.5 py-0.5 rounded">
            {status?.account_email || '—'}
          </span>
          .
        </p>
        <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 rounded-lg p-3 text-xs text-blue-800 dark:text-blue-200">
          Ca chưa sync → tạo mới. Ca đã sync → cập nhật thông tin. Dữ liệu EduManager luôn là nguồn gốc.
        </div>
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => setShowConfirmModal(false)}
            disabled={syncing}
            className="px-4 py-2 border border-slate-300 dark:border-[#30415f] bg-white dark:bg-[#1c2944] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#243456] rounded-lg text-sm font-medium cursor-pointer disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={() => void handleSync()}
            disabled={syncing}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium cursor-pointer disabled:opacity-50"
          >
            {syncing ? 'Đang đồng bộ...' : 'Xác nhận & Đồng bộ'}
          </button>
        </div>
      </Modal>
    </div>
  );
}

export default Outlook;
