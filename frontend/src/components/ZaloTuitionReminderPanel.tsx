import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle, Eye, MessageCircle, RefreshCw, Send, ShieldAlert } from 'lucide-react';
import { api } from '../api/client';
import { ConfirmModal } from './ConfirmModal';

interface ZaloTuitionReminderPanelProps {
  canManage: boolean;
}

interface ReminderItem {
  id: number;
  student_id: number;
  student_name?: string;
  subject?: string;
  message?: string;
  status?: string;
  error?: string | null;
  scheduled_for?: string;
  recipient?: string | null;
}

interface ZaloPreview {
  reminder: ReminderItem;
  template_data?: Record<string, string>;
  recipient?: string | null;
  recipient_type?: string;
  message?: string;
}

export const ZaloTuitionReminderPanel: React.FC<ZaloTuitionReminderPanelProps> = ({ canManage }) => {
  const [status, setStatus] = useState<{ configured: boolean; message: string } | null>(null);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [totalReminderCount, setTotalReminderCount] = useState(0);
  const [confirmSendTarget, setConfirmSendTarget] = useState<ReminderItem | null>(null);
  const [preview, setPreview] = useState<ZaloPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (!mountedRef.current) return;
    setLoading(true);
    try {
      const [nextStatus, nextReminders] = await Promise.all([
        api.tuition.getZaloStatus(),
        api.tuition.listReminders({ channel: 'zalo' }),
      ]);
      if (!mountedRef.current) return;
      const list = Array.isArray(nextReminders) ? nextReminders : [];
      setStatus(nextStatus);
      setTotalReminderCount(list.length);
      setReminders(list.slice(0, 20));
      setFeedback(null);
    } catch (error: any) {
      if (mountedRef.current) {
        setFeedback({ type: 'error', text: error.message || 'Không tải được hàng đợi Zalo.' });
      }
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (canManage) void load();
  }, [canManage, load]);

  useEffect(() => {
    if (reminders.length > 0) setExpanded(true);
  }, [reminders.length]);

  const handlePreview = async (reminder: ReminderItem) => {
    if (busyId !== null) return;
    setBusyId(reminder.id);
    try {
      const result = await api.tuition.sendReminder(reminder.id, { dry_run: true });
      if (!mountedRef.current) return;
      setPreview({ reminder, ...result });
      setFeedback(null);
    } catch (error: any) {
      if (mountedRef.current) {
        setFeedback({ type: 'error', text: error.message || 'Không thể xem trước thông báo.' });
      }
    } finally {
      if (mountedRef.current) setBusyId(null);
    }
  };

  const requestSend = (reminder: ReminderItem) => {
    if (!status?.configured) {
      setFeedback({ type: 'error', text: 'Zalo chưa được cấu hình gửi thật. Hệ thống chỉ cho phép xem trước.' });
      return;
    }
    setConfirmSendTarget(reminder);
  };

  const handleConfirmSend = async () => {
    if (!confirmSendTarget || busyId !== null) return;
    const target = confirmSendTarget;
    setConfirmSendTarget(null);
    setBusyId(target.id);
    try {
      await api.tuition.sendReminder(target.id);
      if (!mountedRef.current) return;
      setFeedback({ type: 'success', text: 'Đã gửi thông báo Zalo.' });
      await load();
    } catch (error: any) {
      if (mountedRef.current) {
        setFeedback({ type: 'error', text: error.message || 'Không thể gửi thông báo Zalo.' });
      }
    } finally {
      if (mountedRef.current) setBusyId(null);
    }
  };

  if (!canManage) return null;

  const canCollapse = reminders.length === 0 && !preview && !feedback;
  const statusBadgeClass = status?.configured
    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
    : 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300';

  if (!expanded && canCollapse) {
    return (
      <section className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm dark:border-[#34415e] dark:bg-[#141a28]">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div className="shrink-0 rounded-lg bg-blue-50 p-1.5 text-blue-600 dark:bg-indigo-950/50 dark:text-indigo-300">
            <MessageCircle className="h-4 w-4" />
          </div>
          <span className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">Thông báo học phí qua Zalo</span>
          <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600 dark:bg-[#202a3d] dark:text-slate-300">Hàng đợi: 0</span>
          <span className={`hidden shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold sm:inline-flex ${statusBadgeClass}`}>
            {status?.configured ? 'Sẵn sàng gửi' : 'Chế độ xem trước'}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-[#405070] dark:text-slate-200 dark:hover:bg-[#202a3d]">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Làm mới
          </button>
          <button type="button" onClick={() => setExpanded(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-blue-700">
            Chi tiết ▾
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-[#34415e] dark:bg-[#141a28]">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="rounded-lg bg-blue-50 p-2 text-blue-600 dark:bg-indigo-950/50 dark:text-indigo-300">
            <MessageCircle className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-bold text-slate-900 dark:text-slate-100">Thông báo học phí qua Zalo</h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Hàng đợi chống gửi trùng; mặc định chỉ xem trước khi chưa cấu hình OA/template.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${statusBadgeClass}`}>
            {status?.configured ? 'Sẵn sàng gửi' : 'Chế độ xem trước'}
          </span>
          <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-[#405070] dark:text-slate-200 dark:hover:bg-[#202a3d]">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Làm mới
          </button>
          {canCollapse && (
            <button type="button" onClick={() => setExpanded(false)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-[#405070] dark:text-slate-200 dark:hover:bg-[#202a3d]">
              Thu gọn ▴
            </button>
          )}
        </div>
      </div>

      {status && !status.configured && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{status.message}</span>
        </div>
      )}

      {feedback && (
        <div className={`mt-3 rounded-lg border px-3 py-2 text-xs ${feedback.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-200' : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/30 dark:text-rose-200'}`}>
          {feedback.text}
        </div>
      )}

      <div className="mt-4 space-y-2">
        {reminders.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 px-3 py-4 text-center text-xs text-slate-500 dark:border-[#405070] dark:text-slate-400">
            Chưa có thông báo Zalo trong hàng đợi.
          </p>
        ) : reminders.map((reminder) => (
          <div key={reminder.id} className="flex flex-col gap-2 rounded-lg border border-slate-200 px-3 py-2.5 dark:border-[#34415e] sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="truncate text-xs font-bold text-slate-800 dark:text-slate-100">
                {reminder.student_name || `Học sinh #${reminder.student_id}`} · {reminder.subject || 'Nhắc học phí'}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {reminder.scheduled_for || 'Chưa lập lịch'} · {reminder.status || 'queued'}{reminder.error ? ` · ${reminder.error}` : ''}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button type="button" onClick={() => void handlePreview(reminder)} disabled={busyId === reminder.id} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-[#405070] dark:text-slate-200 dark:hover:bg-[#202a3d]">
                <Eye className="h-3.5 w-3.5" /> Xem trước
              </button>
              <button type="button" onClick={() => requestSend(reminder)} disabled={!status?.configured || busyId === reminder.id || reminder.status === 'sent'} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
                <Send className="h-3.5 w-3.5" /> Gửi thật
              </button>
            </div>
          </div>
        ))}
        {totalReminderCount > reminders.length && (
          <p className="text-right text-[11px] text-slate-500 dark:text-slate-400">
            Đang hiển thị {reminders.length} / {totalReminderCount} thông báo gần nhất trong hàng đợi.
          </p>
        )}
      </div>

      {preview && (
        <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-xs dark:border-blue-900/60 dark:bg-blue-950/20">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-bold text-blue-800 dark:text-blue-200"><CheckCircle className="h-4 w-4" /> Bản xem trước</div>
            <button type="button" onClick={() => setPreview(null)} className="text-blue-700 underline dark:text-blue-300">Đóng</button>
          </div>
          <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words font-sans text-blue-900 dark:text-blue-100">{preview.message || JSON.stringify(preview.template_data, null, 2)}</pre>
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(confirmSendTarget)}
        onClose={() => setConfirmSendTarget(null)}
        onConfirm={() => void handleConfirmSend()}
        title="Xác nhận gửi thông báo Zalo?"
        message={
          confirmSendTarget
            ? `Gửi thông báo học phí qua Zalo cho ${confirmSendTarget.student_name || `học sinh #${confirmSendTarget.student_id}`}?`
            : ''
        }
        confirmText="Gửi thông báo"
        isDestructive={false}
      />
    </section>
  );
};
