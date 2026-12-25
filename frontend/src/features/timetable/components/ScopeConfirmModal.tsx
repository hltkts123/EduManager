import React, { useEffect, useId, useMemo, useRef, useState, useCallback } from 'react';
import { X, Edit2, AlertCircle, AlertTriangle, CheckCircle, PlusCircle, MinusCircle, Loader2, RefreshCw } from 'lucide-react';
import { Modal } from '../../../components/Modal';
import { Lesson } from '../../../types';
import { api } from '../../../api/client';

export interface ScopeConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (scope: 'single' | 'following' | 'all_series') => void | Promise<void>;
  lesson: Lesson;
  newRepeatDays?: number[];
  newStartDate?: string;
  newDate?: string;
  newStartDateChanged?: boolean;
  newStartTime?: string;
  newEndTime?: string;
  newTeacherId?: number;
  newClassId?: number;
  newRecurrenceType?: 'daily' | 'weekly' | 'monthly' | null;
  newRepeatInterval?: number;
  newEndType?: 'never' | 'until_date' | 'after_count' | null;
  newRepeatUntil?: string;
  newRepeatCount?: number;
}

interface ScopePreviewData {
  scope: string;
  total_existing: number;
  kept_count: number;
  added_count: number;
  removed_count: number;
  detached_count: number;
  has_conflicts: boolean;
  conflict_messages: string[];
}

export const ScopeConfirmModal: React.FC<ScopeConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  lesson,
  newRepeatDays,
  newStartDate,
  newDate,
  newStartDateChanged = false,
  newStartTime,
  newEndTime,
  newTeacherId,
  newClassId,
  newRecurrenceType,
  newRepeatInterval,
  newEndType,
  newRepeatUntil,
  newRepeatCount,
}) => {
  const titleId = useId();
  const [scope, setScope] = useState<'single' | 'following' | 'all_series'>('single');
  const [preview, setPreview] = useState<ScopePreviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const mountedRef = useRef(false);
  const previewRequestGeneration = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      previewRequestGeneration.current += 1;
    };
  }, []);

  const fetchPreview = useCallback(async (targetScope: 'single' | 'following' | 'all_series') => {
    if (!lesson.series_id || !mountedRef.current || !isOpen) return;
    const requestGeneration = ++previewRequestGeneration.current;
    const isCurrentRequest = () => mountedRef.current && isOpen && requestGeneration === previewRequestGeneration.current;
    setLoading(true);
    setPreviewError(null);
    try {
      const res = await api.lessons.previewScope(lesson.id, {
        update_scope: targetScope,
        date: targetScope === 'all_series' || newStartDateChanged ? newStartDate : newDate,
        repeat_days: newRepeatDays,
        start_time: newStartTime,
        end_time: newEndTime,
        teacher_id: newTeacherId,
        class_id: newClassId,
        recurrence_type: newRecurrenceType,
        repeat_interval: newRepeatInterval,
        end_type: newEndType,
        repeat_until: newRepeatUntil || null,
        recurrence_end_date: newRepeatUntil || null,
        end_count: newEndType === 'after_count' ? newRepeatCount : null,
        repeat_count: newEndType === 'after_count' ? newRepeatCount : null,
      });
      if (isCurrentRequest()) setPreview(res);
    } catch (err: any) {
      if (isCurrentRequest()) {
        setPreview(null);
        setPreviewError(err?.message || 'Không thể tính toán xem trước tác động. Vui lòng thử lại.');
      }
    } finally {
      if (isCurrentRequest()) setLoading(false);
    }
  }, [
    isOpen,
    lesson.id,
    lesson.series_id,
    newStartDate,
    newDate,
    newStartDateChanged,
    newRepeatDays,
    newStartTime,
    newEndTime,
    newTeacherId,
    newClassId,
    newRecurrenceType,
    newRepeatInterval,
    newEndType,
    newRepeatUntil,
    newRepeatCount,
  ]);

  const defaultScope = useMemo<'single' | 'following' | 'all_series'>(() => {
    const normalizeEndType = (value?: string | null) => {
      if (value === 'date') return 'until_date';
      if (value === 'count') return 'after_count';
      return value || 'never';
    };
    const recurrenceBoundaryChanged = newEndType != null && (
      normalizeEndType(newEndType) !== normalizeEndType(lesson.recurrence_end_type)
      || (normalizeEndType(newEndType) === 'until_date'
        && (newRepeatUntil || '') !== (lesson.recurrence_end_date?.slice(0, 10) || ''))
      || (normalizeEndType(newEndType) === 'after_count'
        && (newRepeatCount || 0) !== (lesson.recurrence_end_count || 0))
    );
    const parts = (lesson.recurrence_rule || '').split(':');
    const origType = lesson.recurrence_type || parts[0] || 'weekly';
    const origInterval = Number(lesson.repeat_interval || parts[1] || 1);
    const origDays = parts.length >= 3 && parts[2]
      ? parts[2].split(',').map((x) => (Number(x) === 7 ? 0 : Number(x))).filter((n) => !Number.isNaN(n)).sort((a, b) => a - b)
      : [];
    const nextDays = newRepeatDays
      ? [...new Set(newRepeatDays.map((d) => (d === 7 ? 0 : d)))].sort((a, b) => a - b)
      : [];

    const ruleChanged = (
      (newRecurrenceType != null && newRecurrenceType !== origType)
      || (newRepeatInterval != null && newRepeatInterval !== origInterval)
      || (origDays.length > 0 && nextDays.length > 0 && origDays.join(',') !== nextDays.join(','))
      || newStartDateChanged
    );

    return recurrenceBoundaryChanged || ruleChanged ? 'all_series' : 'single';
  }, [
    lesson.recurrence_end_count,
    lesson.recurrence_end_date,
    lesson.recurrence_end_type,
    lesson.recurrence_rule,
    lesson.recurrence_type,
    lesson.repeat_interval,
    newEndType,
    newRecurrenceType,
    newRepeatCount,
    newRepeatDays,
    newRepeatInterval,
    newRepeatUntil,
    newStartDateChanged,
  ]);

  useEffect(() => {
    if (isOpen && lesson.series_id) {
      setScope(defaultScope);
      setSubmitting(false);
      void fetchPreview(defaultScope);
    } else {
      setPreview(null);
      setPreviewError(null);
      setLoading(false);
      setSubmitting(false);
      previewRequestGeneration.current += 1;
    }
  }, [isOpen, lesson.series_id, fetchPreview, defaultScope]);

  const handleScopeChange = (newScope: 'single' | 'following' | 'all_series') => {
    setScope(newScope);
    void fetchPreview(newScope);
  };

  const handleConfirmClick = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onConfirm(scope);
    } finally {
      if (mountedRef.current) setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      ariaLabelledBy={titleId}
      zIndexClass="z-[60]"
      backdropClassName="fixed inset-0 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4"
      panelClassName="bg-white dark:bg-slate-900 rounded-2xl shadow-xl w-full max-w-md overflow-hidden"
    >
        <div className="flex items-center justify-between p-4 border-b border-slate-200 dark:border-slate-800">
          <h3 id={titleId} className="text-lg font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <Edit2 className="w-5 h-5 text-blue-500" />
            Áp dụng thay đổi cho
          </h3>
          <button type="button" aria-label="Đóng" onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Ca học này là một phần của chuỗi lặp lại. Bạn muốn áp dụng thay đổi này như thế nào?
          </p>

          <div className="space-y-2">
            {[
              { id: 'single', label: 'Chỉ ca học này', desc: 'Chỉ áp dụng cho buổi học hiện tại.' },
              { id: 'following', label: 'Ca học này và các ca học sau', desc: 'Áp dụng cho buổi này và tất cả các buổi sau trong chuỗi.' },
              { id: 'all_series', label: 'Toàn bộ chuỗi', desc: 'Áp dụng cho tất cả các buổi trong chuỗi (bao gồm quá khứ).' }
            ].map(opt => (
              <label
                key={opt.id}
                className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
                  scope === opt.id
                    ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-900/20'
                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <div className="flex items-center h-5">
                  <input
                    type="radio"
                    name="edit_scope"
                    value={opt.id}
                    checked={scope === opt.id}
                    onChange={() => handleScopeChange(opt.id as any)}
                    className="w-4 h-4 text-blue-600 border-gray-300 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <div className={`font-semibold text-sm ${scope === opt.id ? 'text-blue-700 dark:text-blue-400' : 'text-slate-700 dark:text-slate-300'}`}>
                    {opt.label}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {opt.desc}
                  </div>
                </div>
              </label>
            ))}
          </div>

          {/* Preview impact & conflict warning */}
          {loading ? (
            <div className="flex items-center justify-center p-3 bg-slate-50 dark:bg-[#1c2944]/60 rounded-xl text-xs text-slate-500 dark:text-[#9fb0cc]">
              <Loader2 className="w-4 h-4 animate-spin mr-2 text-blue-500" />
              Đang tính toán tác động thay đổi...
            </div>
          ) : previewError ? (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 rounded-xl text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span className="truncate">{previewError}</span>
              </div>
              <button
                type="button"
                onClick={() => void fetchPreview(scope)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" /> Thử lại
              </button>
            </div>
          ) : preview ? (
            <div className="space-y-3">
              {scope !== 'single' && (
                <div className="p-3 bg-slate-50 dark:bg-[#1c2944]/60 rounded-xl space-y-2 border border-slate-200 dark:border-[#30415f]">
                  <div className="text-xs font-semibold text-slate-500 dark:text-[#9fb0cc] uppercase tracking-wider">
                    Xem trước tác động ({preview.total_existing} buổi hiện có)
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                      <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0" />
                      <span>Giữ lại: <strong>{preview.kept_count}</strong> buổi</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                      <PlusCircle className="w-4 h-4 text-blue-500 shrink-0" />
                      <span>Thêm mới: <strong>{preview.added_count}</strong> buổi</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                      <MinusCircle className="w-4 h-4 text-amber-500 shrink-0" />
                      <span>Bỏ khỏi chuỗi: <strong>{preview.removed_count}</strong> buổi</span>
                    </div>
                    {preview.detached_count > 0 && (
                      <div className="flex items-center gap-1.5 text-purple-700 dark:text-purple-300 col-span-2">
                        <AlertCircle className="w-4 h-4 text-purple-500 shrink-0" />
                        <span>Tách riêng: <strong>{preview.detached_count}</strong> buổi (đã điểm danh/hoàn tất)</span>
                      </div>
                    )}
                  </div>
                  {scope === 'all_series' && newStartDateChanged && preview.added_count === 0 && preview.removed_count === 0 && (
                    <div className="pt-2 border-t border-slate-200 dark:border-[#30415f] text-[11px] leading-relaxed text-amber-700 dark:text-amber-300">
                      Mốc ngày bắt đầu mới không làm thay đổi danh sách các buổi hiện có trong chuỗi.
                    </div>
                  )}
                </div>
              )}

              {preview.has_conflicts && preview.conflict_messages?.length > 0 && (
                <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-xl space-y-1.5 text-xs text-amber-900 dark:text-amber-200">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Cảnh báo trùng lịch ({preview.conflict_messages.length})</span>
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5 text-[11px] max-h-24 overflow-y-auto">
                    {preview.conflict_messages.slice(0, 6).map((msg, idx) => (
                      <li key={idx}>{msg}</li>
                    ))}
                    {preview.conflict_messages.length > 6 && (
                      <li className="list-none font-semibold">+{preview.conflict_messages.length - 6} cảnh báo khác</li>
                    )}
                  </ul>
                </div>
              )}
            </div>
          ) : null}
        </div>

        <div className="p-4 border-t border-slate-200 dark:border-[#30415f] flex justify-end gap-3 bg-slate-50 dark:bg-[#1c2944]/50">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="px-4 py-2 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition disabled:opacity-50 cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleConfirmClick()}
            className="px-4 py-2 text-sm font-semibold bg-blue-600 text-white hover:bg-blue-700 rounded-xl transition shadow-xs shadow-blue-500/30 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{submitting ? 'Đang lưu...' : 'Xác nhận'}</span>
          </button>
        </div>
    </Modal>
  );
};
