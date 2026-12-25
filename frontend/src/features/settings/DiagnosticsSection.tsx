import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Copy, FolderOpen, HardDrive, RefreshCw } from 'lucide-react';
import { api } from '../../api/client';
import { useToast } from '../../components/useToast';
import { copyTextToClipboard } from '../../utils/clipboard';

interface DiagnosticsSectionProps {
  canManageData: boolean;
}

export const DiagnosticsSection: React.FC<DiagnosticsSectionProps> = ({ canManageData }) => {
  const { toast } = useToast();
  const mountedRef = useRef(true);
  const [diagnostics, setDiagnostics] = useState<any | null>(null);
  const [diagnosticsBusy, setDiagnosticsBusy] = useState(false);

  const loadDiagnostics = useCallback(async (silent = false) => {
    try {
      setDiagnosticsBusy(true);
      const result = await api.system.diagnostics();
      if (mountedRef.current) setDiagnostics(result);
    } catch (error: any) {
      if (mountedRef.current && !silent) {
        toast(error.message || 'Không thể đọc trạng thái hệ thống.', 'error');
      }
    } finally {
      if (mountedRef.current) setDiagnosticsBusy(false);
    }
  }, [toast]);

  useEffect(() => {
    mountedRef.current = true;
    void loadDiagnostics(true);
    return () => {
      mountedRef.current = false;
    };
  }, [loadDiagnostics]);

  const handleCopySupportReport = async () => {
    if (!diagnostics) return;
    const freeMb = Math.round((diagnostics.storage?.free_bytes || 0) / 1024 / 1024);
    const report = [
      `[EduManager Support Report]`,
      `Phiên bản: ${diagnostics.app_version || '-'}`,
      `Trạng thái: ${diagnostics.status || '-'}`,
      `Database: ${diagnostics.database?.connected ? 'OK' : 'ERROR'} (${diagnostics.database?.engine || '-'})`,
      `Bản sao lưu: ${diagnostics.storage?.backup_count || 0} bản | mới nhất ${Number(diagnostics.storage?.latest_backup_age_hours || 0).toFixed(1)}h trước | stale=${Boolean(diagnostics.storage?.backup_stale)}`,
      `Offsite backups: ${diagnostics.storage?.offsite_backup_count || 0} (lỗi: ${diagnostics.storage?.invalid_offsite_backup_count || 0})`,
      `Dung lượng trống: ${freeMb} MB`,
      `API Metrics: ${diagnostics.metrics?.requests || 0} req | TB ${diagnostics.metrics?.average_duration_ms || 0}ms | Lỗi ${diagnostics.metrics?.error_rate_percent || 0}%`,
    ].join('\n');
    try {
      await copyTextToClipboard(report);
      toast('Đã sao chép báo cáo kỹ thuật để gửi hỗ trợ.', 'success');
    } catch {
      toast('Không thể sao chép báo cáo vào Clipboard.', 'error');
    }
  };

  const handleOpenDataFolder = async () => {
    try {
      await window.eduManagerDesktop?.openDataFolder?.();
    } catch {
      toast('Không thể mở thư mục dữ liệu.', 'error');
    }
  };

  const createManualBackup = async () => {
    if (!canManageData) return;
    try {
      setDiagnosticsBusy(true);
      const result = await api.system.createBackup();
      if (mountedRef.current) toast(`Đã tạo bản sao ${result.filename}.`, 'success');
      await loadDiagnostics();
    } catch (error: any) {
      if (mountedRef.current) toast(error.message || 'Không thể tạo bản sao lưu.', 'error');
    } finally {
      if (mountedRef.current) setDiagnosticsBusy(false);
    }
  };

  return (
    <div id="settings-diagnostics" className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-3xl p-6 shadow-xs space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-indigo-50 flex items-center gap-2">
            <Activity className="w-4 h-4 text-blue-600" />
            Chẩn đoán hệ thống
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#aab8d0]">
            Kiểm tra kết nối dữ liệu, dung lượng lưu trữ và bản sao lưu gần nhất.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void loadDiagnostics()}
            disabled={diagnosticsBusy}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-[#405070] dark:text-slate-200 dark:hover:bg-[#202a3d] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${diagnosticsBusy ? 'animate-spin' : ''}`} />
            Kiểm tra
          </button>
          {diagnostics && (
            <button
              type="button"
              onClick={() => void handleCopySupportReport()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-[#405070] dark:text-slate-200 dark:hover:bg-[#202a3d] cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              Sao chép báo cáo hỗ trợ
            </button>
          )}
          {Boolean(window.eduManagerDesktop?.openDataFolder) && (
            <button
              type="button"
              onClick={() => void handleOpenDataFolder()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-[#405070] dark:text-slate-200 dark:hover:bg-[#202a3d] cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              Mở thư mục dữ liệu
            </button>
          )}
          {canManageData && (
            <button
              type="button"
              onClick={() => void createManualBackup()}
              disabled={diagnosticsBusy}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
            >
              <HardDrive className="h-3.5 w-3.5" />
              Sao lưu ngay
            </button>
          )}
        </div>
      </div>

      {diagnostics ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 text-xs">
          <div className="rounded-2xl border border-slate-200 p-3 dark:border-[#405070]">
            <div className="flex items-center gap-2 font-bold">
              {diagnostics.status === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-amber-500" />
              )}
              Trạng thái: {diagnostics.status === 'ok' ? 'Ổn định' : 'Cần kiểm tra'}
            </div>
            <p className="mt-1 text-slate-500 dark:text-[#9fb0cc]">Phiên bản {diagnostics.app_version}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 p-3 dark:border-[#405070]">
            <div className="font-bold">Cơ sở dữ liệu</div>
            <p className="mt-1 text-slate-500 dark:text-[#9fb0cc]">
              {diagnostics.database?.connected ? 'Đã kết nối' : 'Mất kết nối'} · {diagnostics.database?.engine}
            </p>
          </div>
          <div
            className={`rounded-2xl border p-3 dark:border-[#405070] ${
              diagnostics.storage?.backup_stale ? 'border-amber-300 bg-amber-50/60 dark:bg-amber-950/20' : 'border-slate-200'
            }`}
          >
            <div className="font-bold">Bản sao trên máy</div>
            <p className="mt-1 text-slate-500 dark:text-[#9fb0cc]">
              {diagnostics.storage?.backup_count || 0} bản · còn {Math.round((diagnostics.storage?.free_bytes || 0) / 1024 / 1024)} MB
            </p>
            <p
              className={`mt-1 font-semibold ${
                diagnostics.storage?.backup_stale
                  ? 'text-amber-700 dark:text-amber-300'
                  : 'text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {diagnostics.storage?.backup_stale
                ? 'Cần tạo bản sao mới'
                : `Mới nhất ${Number(diagnostics.storage?.latest_backup_age_hours || 0).toFixed(1)} giờ trước`}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-[#9fb0cc]">
              {diagnostics.storage?.scheduled_backup_enabled
                ? `Tự động mỗi ${diagnostics.storage?.scheduled_backup_interval_hours || 0} giờ`
                : 'Chưa bật lịch tự động'}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 p-3 dark:border-[#405070]">
            <div className="font-bold">Bản sao ngoài máy</div>
            <p className="mt-1 text-slate-500 dark:text-[#9fb0cc]">
              {diagnostics.storage?.offsite_backup_count || 0} bản mã hóa
            </p>
            {diagnostics.storage?.invalid_offsite_backup_count > 0 && (
              <p className="mt-1 font-bold text-rose-600 dark:text-rose-400">Có bản lỗi cần kiểm tra</p>
            )}
          </div>
          <div className="rounded-2xl border border-slate-200 p-3 dark:border-[#405070]">
            <div className="font-bold">Hiệu năng API</div>
            <p className="mt-1 text-slate-500 dark:text-[#9fb0cc]">
              {diagnostics.metrics?.requests || 0} yêu cầu · TB {diagnostics.metrics?.average_duration_ms || 0} ms
            </p>
            <p className="mt-1 text-slate-500 dark:text-[#9fb0cc]">
              Tỉ lệ lỗi {diagnostics.metrics?.error_rate_percent || 0}%
            </p>
          </div>
        </div>
      ) : (
        <p className="text-xs text-slate-400">Bấm “Kiểm tra” để xem chẩn đoán hiện tại.</p>
      )}
    </div>
  );
};
