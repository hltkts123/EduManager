import { useState, useEffect, useCallback, useRef } from 'react';
import { Calendar, RefreshCw, AlertCircle } from 'lucide-react';
import { api } from '../../../api/client';

interface OutlookCalendarOption {
  id: string;
  name: string;
  is_default: boolean;
}

interface OutlookCalendarSelectorProps {
  onSelect: (id: string, name: string) => void;
  onSkip: () => void;
  onError?: (message: string) => void;
}

export function OutlookCalendarSelector({
  onSelect,
  onSkip,
  onError,
}: OutlookCalendarSelectorProps) {
  const [calendars, setCalendars] = useState<OutlookCalendarOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [selected, setSelected] = useState('');
  const [selectedName, setSelectedName] = useState('');
  const [saving, setSaving] = useState(false);
  const mountedRef = useRef(true);

  const loadCalendars = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.outlook.listCalendars();
      if (!mountedRef.current) return;
      const list = Array.isArray(res?.calendars) ? res.calendars : [];
      setCalendars(list);
      const def = list.find((c: OutlookCalendarOption) => c.is_default) || list[0];
      if (def) {
        setSelected(def.id);
        setSelectedName(def.name);
      }
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      const msg = err instanceof Error ? err.message : 'Không thể tải danh sách calendar. Kiểm tra kết nối.';
      setCalendars([]);
      setLoadError(msg);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadCalendars();
    return () => {
      mountedRef.current = false;
    };
  }, [loadCalendars]);

  const handleSave = async () => {
    if (!selected || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await api.outlook.selectCalendar(selected, selectedName);
      if (!mountedRef.current) return;
      onSelect(selected, selectedName);
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      const msg = err instanceof Error ? err.message : 'Không thể lưu calendar đã chọn.';
      setSaveError(msg);
      onError?.(msg);
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  return (
    <div className="bg-white dark:bg-[#151e34] rounded-xl border border-blue-200 dark:border-blue-800/70 p-6 shadow-sm">
      <h3 className="font-bold text-slate-900 dark:text-slate-100 text-base mb-1 flex items-center gap-2">
        <Calendar className="w-5 h-5 text-blue-500 dark:text-blue-400" />
        Chọn Calendar để đồng bộ
      </h3>
      <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
        Chọn calendar Outlook mà ca dạy sẽ được tạo vào.
      </p>

      {saveError && (
        <div
          role="alert"
          className="mb-4 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{saveError}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400 py-4">
          <RefreshCw className="w-4 h-4 animate-spin" /> Đang tải danh sách calendar...
        </div>
      ) : loadError || calendars.length === 0 ? (
        <div className="py-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 px-4 mb-4">
          <div className="text-sm text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{loadError || 'Không tìm thấy calendar nào trong tài khoản Outlook này.'}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadCalendars()}
            className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1c2944] border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/60 transition cursor-pointer flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Thử lại
          </button>
        </div>
      ) : (
        <div className="space-y-2 mb-4" role="radiogroup" aria-label="Danh sách Calendar Outlook">
          {calendars.map((cal) => (
            <label
              key={cal.id}
              className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition ${
                selected === cal.id
                  ? 'border-blue-400 bg-blue-50 dark:border-blue-500 dark:bg-blue-950/50'
                  : 'border-slate-200 dark:border-[#30415f] hover:border-slate-300 dark:hover:border-slate-500 bg-white dark:bg-[#1c2944]/60'
              }`}
            >
              <input
                type="radio"
                name="outlook-calendar"
                value={cal.id}
                checked={selected === cal.id}
                onChange={() => {
                  setSelected(cal.id);
                  setSelectedName(cal.name);
                  setSaveError(null);
                }}
                className="accent-blue-600"
              />
              <div>
                <div className="font-medium text-sm text-slate-900 dark:text-slate-100">{cal.name}</div>
                {cal.is_default && (
                  <div className="text-xs text-blue-600 dark:text-blue-400">Calendar mặc định</div>
                )}
              </div>
            </label>
          ))}
        </div>
      )}

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={!selected || saving || loading}
          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
        >
          {saving ? 'Đang lưu...' : 'Xác nhận chọn Calendar'}
        </button>
        <button
          type="button"
          onClick={onSkip}
          disabled={saving}
          className="text-sm text-slate-500 dark:text-slate-400 hover:underline cursor-pointer disabled:opacity-50"
        >
          Bỏ qua
        </button>
      </div>
    </div>
  );
}
