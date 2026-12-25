import React, { useId } from 'react';
import { Trash2, Repeat } from 'lucide-react';
import { Modal } from '../../../components/Modal';
import { Lesson } from '../../../types';

interface LessonDeleteModalProps {
  deleteModalLesson: Lesson | null;
  deleteScope: 'single' | 'following' | 'all_series';
  setDeleteScope: (scope: 'single' | 'following' | 'all_series') => void;
  deleting?: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
}

export const LessonDeleteModal: React.FC<LessonDeleteModalProps> = ({
  deleteModalLesson,
  deleteScope,
  setDeleteScope,
  deleting = false,
  onClose,
  onConfirm,
}) => {
  const titleId = useId();
  if (!deleteModalLesson) return null;

  return (
    <Modal
      isOpen={Boolean(deleteModalLesson)}
      onClose={deleting ? () => {} : onClose}
      ariaLabelledBy={titleId}
      zIndexClass="z-[60]"
      backdropClassName="fixed inset-0 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      panelClassName="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-3xl p-6 max-w-md w-full space-y-4 shadow-2xl"
    >
        <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-950/50 text-rose-600 flex items-center justify-center mx-auto">
          <Trash2 className="w-6 h-6" />
        </div>
        <div className="text-center space-y-1">
          <h3 id={titleId} className="font-black text-slate-900 dark:text-white text-base">Xác nhận xóa buổi học?</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Các buổi chưa điểm danh sẽ chuyển vào Thùng rác. Buổi đã điểm danh/hoàn tất trong chuỗi được bảo vệ.
          </p>
        </div>

        {/* Recurring series delete scope options */}
        {deleteModalLesson.series_id && (
          <div className="p-3 bg-rose-50/50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 rounded-2xl space-y-2">
            <div className="text-xs font-bold text-rose-900 dark:text-rose-300 flex items-center gap-1.5">
              <Repeat className="w-3.5 h-3.5 text-rose-600" />
              <span>Ca học thuộc chuỗi lặp. Chọn phạm vi xóa:</span>
            </div>
            <div className="space-y-1.5" role="radiogroup" aria-label="Phạm vi xóa buổi học">
              {[
                { id: 'single', label: 'Chỉ xóa ca học này' },
                { id: 'following', label: 'Xóa ca này và các ca tiếp theo' },
                { id: 'all_series', label: 'Xóa toàn bộ chuỗi lặp' },
              ].map((opt) => (
                <label
                  key={opt.id}
                  className={`flex items-center gap-2 p-2 rounded-xl border cursor-pointer transition text-xs font-semibold focus-within:ring-2 focus-within:ring-rose-500 ${
                    deleteScope === opt.id
                      ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                      : 'bg-white dark:bg-[#1c2944] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-[#3b4f72] hover:bg-slate-50 dark:hover:bg-[#26395d]'
                  }`}
                >
                  <input
                    type="radio"
                    name="delete_scope"
                    value={opt.id}
                    checked={deleteScope === opt.id}
                    onChange={() => setDeleteScope(opt.id as 'single' | 'following' | 'all_series')}
                    className="sr-only"
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>
          </div>
        )}

        <div className="flex gap-2 pt-2">
          <button
            type="button"
            disabled={deleting}
            onClick={onClose}
            className="flex-1 py-2.5 bg-slate-100 dark:bg-[#1c2944] text-slate-700 dark:text-slate-300 rounded-xl font-bold text-xs hover:bg-slate-200 dark:hover:bg-[#26395d] transition cursor-pointer disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={() => void onConfirm()}
            className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-xs transition shadow-xs cursor-pointer disabled:opacity-50"
          >
            {deleting ? 'Đang xóa...' : 'Xóa ngay'}
          </button>
        </div>
    </Modal>
  );
};
