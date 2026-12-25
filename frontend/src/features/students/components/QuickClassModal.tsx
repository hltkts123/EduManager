import React, { useId } from 'react';
import { GraduationCap, X } from 'lucide-react';
import { Modal } from '../../../components/Modal';
import { Subject } from '../../../types';
import { formatVndPreview } from '../../../utils/vietnameseSearch';

interface QuickClassModalProps {
  isOpen: boolean;
  onClose: () => void;
  quickClassData: {
    name: string;
    mode: string;
    default_fee: number | string;
    fee_type: string;
    location: string;
    expected_sessions_month?: number | string;
    start_date: string;
    subject_ids?: number[];
  };
  setQuickClassData: React.Dispatch<React.SetStateAction<any>>;
  onSubmit: (e: React.FormEvent) => void;
  subjects?: Subject[];
  submitting?: boolean;
}

export const QuickClassModal: React.FC<QuickClassModalProps> = ({
  isOpen,
  onClose,
  quickClassData,
  setQuickClassData,
  onSubmit,
  subjects = [],
  submitting = false,
}) => {
  const idPrefix = useId();
  const titleId = `${idPrefix}-title`;
  const nameId = `${idPrefix}-name`;
  const modeId = `${idPrefix}-mode`;
  const feeId = `${idPrefix}-fee`;
  const sessionsId = `${idPrefix}-sessions`;
  const locationId = `${idPrefix}-location`;
  const activeSubjects = subjects.filter((s) => !s.deleted_at);
  const selectedSubjectIds: number[] = quickClassData.subject_ids || [];
  const feePreview = formatVndPreview(quickClassData.default_fee);

  const toggleSubject = (subjectId: number) => {
    const next = selectedSubjectIds.includes(subjectId)
      ? selectedSubjectIds.filter((id) => id !== subjectId)
      : [...selectedSubjectIds, subjectId];
    setQuickClassData({ ...quickClassData, subject_ids: next });
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      closeOnBackdrop={false}
      ariaLabelledBy={titleId}
      backdropClassName="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-150"
      panelClassName="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-3xl shadow-2xl max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden my-auto"
    >
      {/* Fixed Header */}
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#30415f] px-6 py-4 shrink-0">
        <div className="flex items-center gap-2">
          <GraduationCap className="w-5 h-5 text-blue-600" />
          <h4 id={titleId} className="font-bold text-sm sm:text-base text-slate-900 dark:text-white">
            Tạo lớp học mới nhanh
          </h4>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          aria-label="Đóng"
          className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg cursor-pointer disabled:opacity-50"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Scrollable Form Body */}
      <form onSubmit={onSubmit} className="flex flex-col flex-1 min-h-0">
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3.5 text-xs">
          <div className="space-y-1">
            <label htmlFor={nameId} className="font-semibold text-slate-700 dark:text-slate-300">
              Tên lớp học <span className="text-rose-500">*</span>
            </label>
            <input
              id={nameId}
              type="text"
              value={quickClassData.name}
              onChange={(e) => setQuickClassData({ ...quickClassData, name: e.target.value })}
              placeholder="VD: Toán 8B - Cơ bản"
              className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label className="font-semibold text-slate-700 dark:text-slate-300">
              Môn học <span className="text-rose-500">*</span>
            </label>
            {activeSubjects.length === 0 ? (
              <p className="text-[11px] text-amber-600 dark:text-amber-400 italic">
                Chưa có môn học nào. Vui lòng tạo môn học trước.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5 p-2 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl max-h-28 overflow-y-auto">
                {activeSubjects.map((sub) => {
                  const active = selectedSubjectIds.includes(sub.id);
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => toggleSubject(sub.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                        active
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white dark:bg-[#151e34] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-[#3b4f72] hover:border-blue-400'
                      }`}
                    >
                      {sub.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor={modeId} className="font-semibold text-slate-700 dark:text-slate-300">Hình thức</label>
              <select
                id={modeId}
                value={quickClassData.mode}
                onChange={(e) => setQuickClassData({ ...quickClassData, mode: e.target.value })}
                className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
              >
                <option value="offline">Offline</option>
                <option value="online">Online</option>
                <option value="hybrid">Hybrid</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor={feeId} className="font-semibold text-slate-700 dark:text-slate-300">
                Học phí mặc định (VNĐ) <span className="text-rose-500">*</span>
              </label>
              <input
                id={feeId}
                type="number"
                value={quickClassData.default_fee ?? ''}
                placeholder="Nhập mức học phí (> 0)"
                required
                min="1"
                onChange={(e) => {
                  const v = e.target.value;
                  setQuickClassData({ ...quickClassData, default_fee: v === '' ? '' : Number(v) });
                }}
                className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
              />
              {feePreview && (
                <p className="text-[11px] font-semibold text-blue-600 dark:text-blue-400" aria-live="polite">
                  ≈ {feePreview}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor={sessionsId} className="font-semibold text-slate-700 dark:text-slate-300">
                Số buổi học/tháng <span className="text-slate-400 font-normal">(Tùy chọn)</span>
              </label>
              <input
                id={sessionsId}
                type="number"
                min="0"
                step="1"
                value={quickClassData.expected_sessions_month ?? ''}
                placeholder="Để trống nếu không áp dụng"
                onChange={(e) => {
                  const v = e.target.value;
                  setQuickClassData({ ...quickClassData, expected_sessions_month: v === '' ? '' : v });
                }}
                className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor={locationId} className="font-semibold text-slate-700 dark:text-slate-300">Phòng học / Địa điểm</label>
              <input
                id={locationId}
                type="text"
                value={quickClassData.location}
                onChange={(e) => setQuickClassData({ ...quickClassData, location: e.target.value })}
                placeholder="VD: P.101"
                className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
              />
            </div>
          </div>
        </div>

        {/* Fixed Footer */}
        <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-slate-100 dark:border-[#30415f] bg-slate-50/50 dark:bg-[#151e34]/80 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl font-semibold cursor-pointer disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
          >
            {submitting ? 'Đang tạo...' : 'Tạo và chọn lớp này'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
