import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, MonitorCog, RefreshCw, Sparkles } from 'lucide-react';
import { APP_NAME, APP_VERSION } from '../config/app';
import { useToast } from '../components/useToast';
import { ConfirmModal } from '../components/ConfirmModal';
import {
  checkForUpdates,
  downloadUpdate,
  getUpdateStatus,
  getRuntimeInfo,
  installUpdate,
  UpdateCheckResult,
} from '../services/updateService';

const formatReleaseDate = (value?: string) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium' }).format(date);
};

interface UpdateStatusState {
  downloaded: boolean;
  version?: string;
  progressPercent?: number;
  error?: string | null;
}

export const UpdatesPage: React.FC = () => {
  const { toast } = useToast();
  const [checking, setChecking] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [confirmInstallOpen, setConfirmInstallOpen] = useState(false);
  const [runtime, setRuntime] = useState<{ platform: string; isPackaged: boolean; updateConfigured: boolean } | null>(null);
  const [result, setResult] = useState<UpdateCheckResult | null>(null);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatusState>({ downloaded: false });
  const mountedRef = useRef(true);
  const pollIntervalRef = useRef<number | null>(null);
  const pollCountRef = useRef(0);

  const stopPollingStatus = () => {
    if (pollIntervalRef.current !== null) {
      window.clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
    pollCountRef.current = 0;
  };

  useEffect(() => {
    mountedRef.current = true;
    void Promise.all([getRuntimeInfo(), getUpdateStatus()])
      .then(([runtimeInfo, status]) => {
        if (!mountedRef.current) return;
        setRuntime(runtimeInfo);
        setUpdateStatus(status);
      })
      .catch(() => {
        // Non-blocking initial runtime query
      });

    return () => {
      mountedRef.current = false;
      stopPollingStatus();
    };
  }, []);

  const handleCheck = async () => {
    setChecking(true);
    try {
      const [runtimeInfo, updateInfo, downloadStatus] = await Promise.all([
        getRuntimeInfo(),
        checkForUpdates(),
        getUpdateStatus(),
      ]);
      if (!mountedRef.current) return;
      setRuntime(runtimeInfo);
      setResult(updateInfo);
      setUpdateStatus(downloadStatus);
      if (updateInfo.updateAvailable) {
        toast(`Đã tìm thấy EduManager ${updateInfo.version}.`, 'success');
      } else {
        toast(updateInfo.message || 'Bạn đang sử dụng phiên bản mới nhất.', 'info');
      }
    } catch (error: any) {
      if (mountedRef.current) toast(error?.message || 'Không thể kiểm tra cập nhật.', 'error');
    } finally {
      if (mountedRef.current) setChecking(false);
    }
  };

  const startStatusPolling = () => {
    stopPollingStatus();
    pollCountRef.current = 0;
    pollIntervalRef.current = window.setInterval(() => {
      pollCountRef.current += 1;
      if (pollCountRef.current > 150) {
        stopPollingStatus();
        return;
      }
      void getUpdateStatus()
        .then((status: UpdateStatusState) => {
          if (!mountedRef.current) return;
          setUpdateStatus(status);
          if (status.downloaded) {
            stopPollingStatus();
            toast('Đã tải xong bản cập nhật. Bạn có thể bấm "Cài đặt ngay".', 'success');
          } else if (status.error) {
            stopPollingStatus();
            toast(status.error, 'error');
          }
        })
        .catch(() => {
          // Keep polling until download completes or timeout
        });
    }, 2000);
  };

  const handleDownload = async () => {
    if (!result?.updateAvailable || downloading) return;
    setDownloading(true);
    try {
      const response = await downloadUpdate(result);
      if (!mountedRef.current) return;
      toast(response.message || 'Đang tải bản cập nhật...', 'info');
      if (window.eduManagerDesktop && response.started !== false) {
        startStatusPolling();
      }
    } catch (error: any) {
      if (mountedRef.current) toast(error?.message || 'Không thể tải bản cập nhật.', 'error');
    } finally {
      if (mountedRef.current) setDownloading(false);
    }
  };

  const confirmInstallUpdate = async () => {
    if (installing) return;
    setInstalling(true);
    try {
      const response = await installUpdate();
      if (!mountedRef.current) return;
      toast(response.message || 'Ứng dụng sẽ khởi động lại để cập nhật.', 'info');
    } catch (error: any) {
      if (mountedRef.current) toast(error?.message || 'Không thể cài đặt bản cập nhật.', 'error');
      throw error;
    } finally {
      if (mountedRef.current) setInstalling(false);
    }
  };

  const isWindowsDesktop = runtime?.platform === 'win32' || Boolean(window.eduManagerDesktop);

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-black text-slate-900 dark:text-indigo-50">
          <Download className="h-5 w-5 text-blue-600" />
          Cập nhật phần mềm
        </h1>
      </div>

      <section className="rounded-3xl border border-blue-200 bg-gradient-to-br from-blue-50 to-indigo-50 p-6 shadow-xs dark:border-indigo-900/60 dark:from-indigo-950/40 dark:to-indigo-950/30">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-lg shadow-blue-600/20">
              <Sparkles className="h-6 w-6" />
            </div>
            <div>
              <p className="text-sm font-black text-slate-900 dark:text-indigo-50">{APP_NAME}</p>
              <p className="mt-1 text-xs text-slate-600 dark:text-[#c0cbe0]">
                Phiên bản hiện tại: <strong>{APP_VERSION}</strong>
              </p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-[#aab8d0]">
                {isWindowsDesktop ? 'Bản Windows desktop' : 'Bản chạy trên trình duyệt'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleCheck()}
            disabled={checking}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-blue-700 disabled:cursor-wait disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />
            {checking ? 'Đang kiểm tra...' : 'Kiểm tra cập nhật'}
          </button>
        </div>
      </section>

      {result && (
        <section
          role="status"
          aria-live="polite"
          aria-busy={checking}
          className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs dark:border-[#34415e] dark:bg-[#141a28]"
        >
          {result.updateAvailable ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <Download className="mt-0.5 h-5 w-5 text-blue-600" />
                <div>
                  <h2 className="text-sm font-black text-slate-900 dark:text-indigo-50">
                    Có phiên bản mới: {result.version}
                  </h2>
                  {result.releaseDate && (
                    <p className="mt-1 text-xs text-slate-500">Phát hành {formatReleaseDate(result.releaseDate)}</p>
                  )}
                </div>
              </div>
              {result.notes && result.notes.length > 0 && (
                <ul className="space-y-1.5 rounded-2xl bg-slate-50 p-4 text-xs text-slate-600 dark:bg-[#202a3d]/70 dark:text-[#c0cbe0]">
                  {result.notes.map((note, idx) => (
                    <li key={`${idx}-${note}`}>• {note}</li>
                  ))}
                </ul>
              )}
              {typeof updateStatus.progressPercent === 'number' && !updateStatus.downloaded && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-semibold text-slate-600 dark:text-[#c0cbe0]">
                    <span>Tiến độ tải xuống</span>
                    <span>{Math.round(updateStatus.progressPercent)}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <div
                      className="h-full bg-blue-600 transition-all"
                      style={{ width: `${Math.min(100, Math.max(0, updateStatus.progressPercent))}%` }}
                    />
                  </div>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownload()}
                  disabled={downloading || updateStatus.downloaded}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  {updateStatus.downloaded
                    ? 'Đã tải xong'
                    : downloading
                      ? 'Đang tải...'
                      : 'Tải bản cập nhật'}
                </button>
                {isWindowsDesktop && (
                  <button
                    type="button"
                    onClick={() => setConfirmInstallOpen(true)}
                    disabled={!updateStatus.downloaded || installing}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#405070] dark:text-[#d8e0ef] dark:hover:bg-[#2a3550] cursor-pointer"
                  >
                    {installing ? 'Đang cài đặt...' : updateStatus.downloaded ? 'Cài đặt ngay' : 'Chờ tải xong'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-3">
              {result.supported ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-600" />
              ) : (
                <AlertCircle className="mt-0.5 h-5 w-5 text-amber-500" />
              )}
              <div>
                <h2 className="text-sm font-black text-slate-900 dark:text-indigo-50">
                  {result.supported ? 'Phần mềm đã được cập nhật' : 'Chưa sẵn sàng kiểm tra tự động'}
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-[#aab8d0]">
                  {result.message || 'Không có phiên bản mới hơn.'}
                </p>
              </div>
            </div>
          )}
        </section>
      )}

      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs dark:border-[#34415e] dark:bg-[#141a28]">
        <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-indigo-50">
          <MonitorCog className="h-4 w-4 text-slate-500" />
          Trạng thái cập nhật
        </h2>
        <div className="mt-4 grid gap-3 text-xs sm:grid-cols-3">
          <div className="rounded-2xl bg-slate-50 p-3 dark:bg-[#202a3d]/70">
            <span className="text-slate-500 dark:text-[#9fb0cc]">Nền tảng</span>
            <p className="mt-1 font-bold text-slate-800 dark:text-indigo-50">
              {runtime?.platform || 'Đang kiểm tra...'}
            </p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3 dark:bg-[#202a3d]/70">
            <span className="text-slate-500 dark:text-[#9fb0cc]">Đóng gói</span>
            <p className="mt-1 font-bold text-slate-800 dark:text-indigo-50">
              {runtime ? (runtime.isPackaged ? 'Có' : 'Không') : 'Đang kiểm tra...'}
            </p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3 dark:bg-[#202a3d]/70">
            <span className="text-slate-500 dark:text-[#9fb0cc]">Máy chủ cập nhật</span>
            <p className="mt-1 font-bold text-slate-800 dark:text-indigo-50">
              {runtime ? (runtime.updateConfigured ? 'Đã cấu hình' : 'Chưa cấu hình') : 'Đang kiểm tra...'}
            </p>
          </div>
        </div>
      </section>

      <ConfirmModal
        isOpen={confirmInstallOpen}
        title="Khởi động lại để cài đặt cập nhật"
        message={`Ứng dụng sẽ sao lưu cơ sở dữ liệu an toàn, đóng dịch vụ nền và khởi động lại để cài đặt EduManager ${updateStatus.version || result?.version || 'phiên bản mới'}. Hãy chắc chắn bạn đã lưu các biểu mẫu đang nhập.`}
        confirmText="Sao lưu & Cài đặt ngay"
        onConfirm={confirmInstallUpdate}
        onClose={() => setConfirmInstallOpen(false)}
      />
    </div>
  );
};
