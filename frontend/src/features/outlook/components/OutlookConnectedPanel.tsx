import { useState } from 'react';
import { Link2Off, RefreshCw, RotateCcw, Send, Eye } from 'lucide-react';
import { formatDateTime } from '../../../utils/formatters';

export interface OutlookStatusData {
  configured?: boolean;
  connected?: boolean;
  account_email?: string | null;
  calendar_id?: string | null;
  calendar_name?: string | null;
  synced_lessons?: number;
  total_lessons?: number;
  failed_lessons?: number;
  last_synced_at?: string | null;
  last_sync_result?: any;
}

interface OutlookConnectedPanelProps {
  status: OutlookStatusData;
  canManageOutlook: boolean;
  onDisconnect: () => void;
  onSync: () => void;
  onRetry: () => void;
  onChangeCalendar: () => void;
  syncing: boolean;
  retrying: boolean;
  disconnecting: boolean;
}

export function OutlookConnectedPanel({
  status,
  canManageOutlook,
  onDisconnect,
  onSync,
  onRetry,
  onChangeCalendar,
  syncing,
  retrying,
  disconnecting,
}: OutlookConnectedPanelProps) {
  const [showDisconnectConfirm, setShowDisconnectConfirm] = useState(false);

  return (
    <div className="bg-white dark:bg-[#151e34] rounded-xl border border-slate-200 dark:border-[#30415f] p-6 shadow-sm">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        {/* Account */}
        <div className="space-y-1">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Tài khoản kết nối
          </div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
            <span
              className="font-semibold text-slate-900 dark:text-slate-100 text-sm truncate"
              title={status.account_email || undefined}
            >
              {status.account_email || '—'}
            </span>
          </div>
          <div className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
            Đã kết nối OAuth2 (Graph API)
          </div>
        </div>

        {/* Calendar */}
        <div className="space-y-1">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Calendar đồng bộ
          </div>
          <div className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
            {status.calendar_name || (
              <span className="text-amber-600 dark:text-amber-400 font-normal">Chưa chọn calendar</span>
            )}
          </div>
          {canManageOutlook && (
            <button
              type="button"
              onClick={onChangeCalendar}
              disabled={syncing || disconnecting}
              className="text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer disabled:opacity-50"
            >
              Đổi Calendar
            </button>
          )}
        </div>

        {/* Stats */}
        <div className="space-y-1">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Tiến trình sync
          </div>
          <div className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
            {status.synced_lessons ?? 0} / {status.total_lessons ?? 0} ca học
          </div>
          {(status.failed_lessons ?? 0) > 0 && (
            <div className="text-xs text-rose-600 dark:text-rose-400 font-medium">
              {status.failed_lessons} ca lỗi
            </div>
          )}
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Đồng bộ gần nhất: {status.last_synced_at ? formatDateTime(status.last_synced_at) : 'Chưa đồng bộ'}
          </div>
        </div>

        {/* Actions */}
        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Thao tác
          </div>
          {canManageOutlook ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onSync}
                disabled={syncing || disconnecting}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg transition disabled:opacity-50 flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
              >
                {syncing ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                Sync ngay
              </button>
              {(status.failed_lessons ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={onRetry}
                  disabled={retrying || syncing || disconnecting}
                  className="px-3 py-1.5 bg-orange-500 hover:bg-orange-600 text-white text-xs font-medium rounded-lg transition disabled:opacity-50 flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                >
                  <RotateCcw className={`w-3 h-3 ${retrying ? 'animate-spin' : ''}`} />
                  {retrying ? 'Đang thử lại...' : 'Thử lại lỗi'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowDisconnectConfirm(true)}
                disabled={disconnecting || syncing}
                className="px-3 py-1.5 border border-rose-200 dark:border-rose-800/70 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-medium rounded-lg transition disabled:opacity-50 flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
              >
                <Link2Off className="w-3 h-3" />
                {disconnecting ? 'Đang ngắt...' : 'Ngắt kết nối'}
              </button>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#1c2944] text-slate-600 dark:text-slate-300 text-xs font-medium border border-slate-200 dark:border-[#30415f]">
              <Eye className="w-3.5 h-3.5" />
              Chế độ chỉ xem
            </div>
          )}
        </div>
      </div>

      {/* Disconnect confirmation inline */}
      {canManageOutlook && showDisconnectConfirm && (
        <div
          role="alertdialog"
          aria-label="Xác nhận ngắt kết nối Outlook"
          className="mt-4 p-4 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-lg flex flex-wrap items-center justify-between gap-3"
        >
          <div className="text-sm text-rose-800 dark:text-rose-200">
            <strong>Xác nhận ngắt kết nối?</strong> Token sẽ bị xóa. Bạn cần kết nối lại để sync tiếp.
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setShowDisconnectConfirm(false)}
              disabled={disconnecting}
              className="px-3 py-1.5 border border-slate-300 dark:border-[#30415f] bg-white dark:bg-[#1c2944] text-slate-700 dark:text-slate-200 rounded-lg text-xs font-medium hover:bg-slate-50 dark:hover:bg-[#243456] cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={disconnecting}
              onClick={() => {
                setShowDisconnectConfirm(false);
                onDisconnect();
              }}
              className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-medium disabled:opacity-50 cursor-pointer"
            >
              Ngắt kết nối
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
