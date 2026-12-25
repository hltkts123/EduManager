import { Calendar, Link2, RefreshCw } from 'lucide-react';

interface OutlookConnectPanelProps {
  onInitiate: () => void;
  loading: boolean;
  configured: boolean;
}

export function OutlookConnectPanel({ onInitiate, loading, configured }: OutlookConnectPanelProps) {
  return (
    <div className="bg-white dark:bg-[#151e34] rounded-xl border-2 border-dashed border-blue-200 dark:border-blue-800/60 p-10 text-center shadow-sm">
      <div className="flex justify-center mb-4">
        <div className="p-4 bg-blue-50 dark:bg-blue-950/50 rounded-full border border-blue-100 dark:border-blue-800/60">
          <Calendar className="w-10 h-10 text-blue-500 dark:text-blue-400" />
        </div>
      </div>
      <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 mb-2">
        Kết nối Microsoft Outlook Calendar
      </h2>
      <p className="text-slate-500 dark:text-slate-400 text-sm mb-6 max-w-md mx-auto">
        Đồng bộ lịch học EduManager sang tài khoản Outlook / Microsoft 365 của bạn. Ca dạy sẽ tự động xuất hiện trong lịch Outlook.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-left mb-8 max-w-lg mx-auto">
        <div className="bg-blue-50 dark:bg-blue-950/40 p-3 rounded-lg border border-blue-100 dark:border-blue-900/60">
          <div className="font-semibold text-blue-800 dark:text-blue-200 mb-1">📅 Tự động đồng bộ</div>
          <div className="text-blue-700 dark:text-blue-300">Tạo / sửa / xóa ca dạy → Outlook cập nhật ngay</div>
        </div>
        <div className="bg-emerald-50 dark:bg-emerald-950/40 p-3 rounded-lg border border-emerald-100 dark:border-emerald-900/60">
          <div className="font-semibold text-emerald-800 dark:text-emerald-200 mb-1">🔒 Bảo mật</div>
          <div className="text-emerald-700 dark:text-emerald-300">OAuth2 PKCE + token mã hoá, không lưu mật khẩu</div>
        </div>
        <div className="bg-purple-50 dark:bg-purple-950/40 p-3 rounded-lg border border-purple-100 dark:border-purple-900/60">
          <div className="font-semibold text-purple-800 dark:text-purple-200 mb-1">⚡ Múi giờ đúng</div>
          <div className="text-purple-700 dark:text-purple-300">Asia/Ho_Chi_Minh — không bị lệch giờ</div>
        </div>
      </div>

      <button
        type="button"
        onClick={onInitiate}
        disabled={loading || !configured}
        className="inline-flex items-center gap-2 px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl shadow-sm transition disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
      >
        {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
        {loading ? 'Đang mở...' : 'Kết nối Microsoft Outlook'}
      </button>

      <p className="text-xs text-slate-400 dark:text-slate-500 mt-3">
        Bạn sẽ được chuyển đến trang đăng nhập Microsoft để cấp quyền.
      </p>
    </div>
  );
}
