import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, DatabaseBackup, Download, RefreshCw, ShieldCheck, Upload } from 'lucide-react';
import { api } from '../api/client';
import { useToast } from './useToast';
import { ConfirmModal } from './ConfirmModal';
import { getLocalTodayString } from '../utils/dateUtils';
import { formatDateTime } from '../utils/formatters';

const MAX_BACKUP_SIZE = 10 * 1024 * 1024;

interface DataTransferPanelProps {
  disabled?: boolean;
}

const TABLE_LABELS: Record<string, string> = {
  subjects: 'Môn học',
  teachers: 'Giáo viên',
  students: 'Học sinh',
  classes: 'Lớp học',
  class_subjects: 'Môn của lớp',
  class_teachers: 'GV phụ trách lớp',
  student_classes: 'Ghi danh HS',
  schedule_patterns: 'Lịch định kỳ',
  lessons: 'Buổi học',
  attendances: 'Điểm danh',
  tuitions: 'Học phí',
  payments: 'Thanh toán',
  payment_items: 'Chi tiết thanh toán',
  teacher_payrolls: 'Bảng lương GV',
  organization_settings: 'Cài đặt đơn vị',
};

const formatCounts = (counts: Record<string, number> | undefined) => {
  if (!counts) return '';
  return Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(([table, count]) => `${TABLE_LABELS[table] || table}: ${count}`)
    .join(' · ');
};

interface PendingJsonImport {
  file: File;
  message: string;
}

export const DataTransferPanel: React.FC<DataTransferPanelProps> = ({ disabled = false }) => {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'export' | 'import' | null>(null);
  const [lastImport, setLastImport] = useState<{
    total_rows: number;
    created: Record<string, number>;
    updated: Record<string, number>;
  } | null>(null);
  const [backups, setBackups] = useState<
    Array<{ filename: string; size_bytes: number; modified_at: string; valid: boolean; integrity: string; encrypted?: boolean }>
  >([]);
  const [backupsError, setBackupsError] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<PendingJsonImport | null>(null);
  const [pendingRestoreFilename, setPendingRestoreFilename] = useState<string | null>(null);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadBackups = useCallback(async () => {
    try {
      setBackupsError(null);
      const result = await api.dataTransfer.listBackups();
      if (mountedRef.current) setBackups(result.data);
    } catch (error: any) {
      if (mountedRef.current) {
        setBackupsError(error?.message || 'Không thể tải danh sách bản sao lưu tự động.');
      }
    }
  }, []);

  useEffect(() => {
    void loadBackups();
  }, [loadBackups]);

  const handleExport = async () => {
    try {
      setBusy('export');
      const { blob, filename } = await api.dataTransfer.export();
      if (!mountedRef.current) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename || `edumanager-backup-${getLocalTodayString()}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast('Đã xuất bản sao dữ liệu thành công.', 'success');
      await loadBackups();
    } catch (error: any) {
      if (mountedRef.current) toast(error.message || 'Không thể xuất dữ liệu.', 'error');
    } finally {
      if (mountedRef.current) setBusy(null);
    }
  };

  const handleSelectImportFile = async (file: File) => {
    if (file.size > MAX_BACKUP_SIZE) {
      toast('Tệp sao lưu vượt quá dung lượng tối đa 10 MB.', 'error');
      if (inputRef.current) inputRef.current.value = '';
      return;
    }
    if (!file.name.toLowerCase().endsWith('.json')) {
      toast('Vui lòng chọn tệp sao lưu .json của EduManager.', 'error');
      if (inputRef.current) inputRef.current.value = '';
      return;
    }
    try {
      setBusy('import');
      const preview = await api.dataTransfer.preview(file);
      if (!mountedRef.current) return;
      const tableSummary = formatCounts(preview.tables);
      const impact = preview.table_details
        ? ` Dự kiến: tạo mới ${preview.would_create || 0}, cập nhật ${preview.would_update || 0}.`
        : '';
      setPendingImport({
        file,
        message: `Tệp hợp lệ và có ${preview.total_rows} dòng dữ liệu (${tableSummary || 'không có dòng'}).${impact} Dữ liệu sẽ được nhập theo ID; bản ghi hiện có không bị xóa. Bạn có muốn tiếp tục không?`,
      });
    } catch (error: any) {
      if (mountedRef.current) toast(error.message || 'Không thể kiểm tra tệp sao lưu.', 'error');
    } finally {
      if (mountedRef.current) {
        setBusy(null);
        if (inputRef.current) inputRef.current.value = '';
      }
    }
  };

  const confirmJsonImport = async () => {
    if (!pendingImport) return;
    try {
      setBusy('import');
      const result = await api.dataTransfer.import(pendingImport.file);
      if (!mountedRef.current) return;
      setLastImport(result);
      toast(result.message || 'Đã nhập dữ liệu thành công.', 'success');
      await loadBackups();
    } catch (error: any) {
      if (mountedRef.current) toast(error.message || 'Không thể nhập dữ liệu.', 'error');
      throw error;
    } finally {
      if (mountedRef.current) setBusy(null);
    }
  };

  const handleVerifyBackup = async (filename: string) => {
    try {
      setBackupBusy(filename);
      await api.dataTransfer.verifyBackup(filename);
      if (mountedRef.current) toast('Bản sao hợp lệ.', 'success');
    } catch (error: any) {
      if (mountedRef.current) toast(error.message || 'Bản sao không hợp lệ.', 'error');
    } finally {
      if (mountedRef.current) setBackupBusy(null);
    }
  };

  const handleRestoreCheck = async (filename: string) => {
    try {
      setBackupBusy(filename);
      const result = await api.dataTransfer.restoreCheck(filename);
      if (mountedRef.current) {
        toast(
          result.ready
            ? `Mô phỏng khôi phục thành công: ${result.table_count || result.tables.length} bảng.`
            : 'Bản sao mở được nhưng chưa có bảng dữ liệu.',
          result.ready ? 'success' : 'info',
        );
      }
    } catch (error: any) {
      if (mountedRef.current) toast(error.message || 'Không thể mô phỏng khôi phục.', 'error');
    } finally {
      if (mountedRef.current) setBackupBusy(null);
    }
  };

  const confirmRestoreBackup = async () => {
    if (!pendingRestoreFilename) return;
    const filename = pendingRestoreFilename;
    try {
      setBackupBusy(filename);
      const result = await api.dataTransfer.restoreBackup(filename);
      if (mountedRef.current) {
        toast(`Đã khôi phục. Bản sao an toàn: ${result.safety_backup || 'đã tạo'}.`, 'success');
        window.location.reload();
      }
    } catch (error: any) {
      if (mountedRef.current) toast(error.message || 'Không thể khôi phục.', 'error');
      throw error;
    } finally {
      if (mountedRef.current) setBackupBusy(null);
    }
  };

  return (
    <section className="space-y-4 rounded-3xl border border-emerald-200 bg-white p-6 shadow-xs dark:border-emerald-900/60 dark:bg-[#141a28]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="rounded-2xl bg-emerald-100 p-2.5 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
            <DatabaseBackup className="h-5 w-5" />
          </div>
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-indigo-50">
              Xuất / nhập dữ liệu
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
            </h3>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-500 dark:text-[#aab8d0]">
              Sao lưu và khôi phục dữ liệu lớp học, học sinh, giáo viên, lịch học, điểm danh và học phí bằng tệp JSON.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={() => void handleExport()}
            disabled={disabled || busy !== null}
            className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
          >
            {busy === 'export' ? (
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            Xuất dữ liệu
          </button>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={disabled || busy !== null}
            className="flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-bold text-blue-700 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-indigo-800 dark:bg-indigo-950/30 dark:text-indigo-300 dark:hover:bg-indigo-950/50 cursor-pointer"
          >
            {busy === 'import' ? (
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            Nhập dữ liệu
          </button>
          <input
            ref={inputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void handleSelectImportFile(file);
            }}
          />
        </div>
      </div>

      <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50/70 p-3 text-[11px] leading-relaxed text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          Chỉ quản trị viên được sử dụng. Mật khẩu, token Microsoft, nhật ký hoạt động và tùy chọn giao diện không nằm
          trong tệp sao lưu.
        </span>
      </div>

      {lastImport && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3 text-[11px] text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/20 dark:text-emerald-200">
          <div className="font-bold">Lần nhập gần nhất: {lastImport.total_rows} dòng</div>
          <div className="mt-1">
            Tạo mới: {formatCounts(lastImport.created) || '0'} · Cập nhật: {formatCounts(lastImport.updated) || '0'}
          </div>
        </div>
      )}

      <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-[#34415e] dark:bg-[#0d1322]/40">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-xs font-bold text-slate-700 dark:text-[#d8e0ef]">
              Bản sao tự động trên máy {backups.length > 0 ? `(${backups.length} bản)` : ''}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-[#9fb0cc]">
              Kiểm tra toàn vẹn trước khi khôi phục.
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadBackups()}
            className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" /> Làm mới
          </button>
        </div>

        {backupsError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300"
          >
            {backupsError}
          </div>
        )}

        {!backupsError && backups.length === 0 ? (
          <p className="text-[11px] text-slate-400">Chưa có bản sao SQLite tự động.</p>
        ) : (
          <>
            {backups.slice(0, 5).map((backup) => (
              <div
                key={backup.filename}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-white p-2.5 text-[11px] dark:border-[#2a3550] dark:bg-[#141a28]"
              >
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {backup.filename}
                  </span>
                  {backup.encrypted && (
                    <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                      Đã mã hóa
                    </span>
                  )}
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-bold ${
                      backup.valid
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                    }`}
                  >
                    {backup.valid ? 'Toàn vẹn' : 'Lỗi'}
                  </span>
                  <span className="text-slate-500 dark:text-[#9fb0cc]">
                    {Math.round(backup.size_bytes / 1024)} KB · {formatDateTime(backup.modified_at)}
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={backupBusy !== null}
                    onClick={() => void handleVerifyBackup(backup.filename)}
                    className="font-bold text-blue-600 hover:underline dark:text-blue-400 disabled:opacity-50 cursor-pointer"
                  >
                    Kiểm tra
                  </button>
                  <button
                    type="button"
                    disabled={!backup.valid || backupBusy !== null}
                    onClick={() => void handleRestoreCheck(backup.filename)}
                    className="font-bold text-emerald-600 hover:underline dark:text-emerald-400 disabled:opacity-50 cursor-pointer"
                  >
                    Mô phỏng
                  </button>
                  <button
                    type="button"
                    disabled={!backup.valid || backupBusy !== null}
                    onClick={() => setPendingRestoreFilename(backup.filename)}
                    className="font-bold text-rose-600 hover:underline dark:text-rose-400 disabled:opacity-50 cursor-pointer"
                  >
                    Khôi phục
                  </button>
                </div>
              </div>
            ))}
            {backups.length > 5 && (
              <p className="text-[11px] text-slate-500 dark:text-[#9fb0cc]">
                Đang hiển thị 5 bản sao gần nhất trong tổng số {backups.length} bản.
              </p>
            )}
          </>
        )}
      </div>

      <ConfirmModal
        isOpen={Boolean(pendingImport)}
        title="Xác nhận nhập tệp dữ liệu JSON"
        message={pendingImport?.message || ''}
        confirmText="Tiến hành nhập"
        onConfirm={confirmJsonImport}
        onClose={() => setPendingImport(null)}
      />

      <ConfirmModal
        isOpen={Boolean(pendingRestoreFilename)}
        title="Khôi phục cơ sở dữ liệu SQLite"
        message={`Bạn có chắc chắn muốn khôi phục từ bản sao “${pendingRestoreFilename || ''}”? Toàn bộ dữ liệu hiện tại sẽ được thay thế bằng bản sao này (hệ thống sẽ tự tạo bản sao an toàn trước khi ghi đè và tải lại ứng dụng).`}
        confirmText="Khôi phục ngay"
        isDestructive
        onConfirm={confirmRestoreBackup}
        onClose={() => setPendingRestoreFilename(null)}
      />
    </section>
  );
};
