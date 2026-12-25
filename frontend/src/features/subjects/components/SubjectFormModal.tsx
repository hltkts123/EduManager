import React, { useId } from 'react';
import { X } from 'lucide-react';
import { Modal } from '../../../components/Modal';
import { Subject } from '../../../types';
import { SUBJECT_COLOR_PALETTE } from '../../../utils/subjectColors';

interface SubjectFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingSubject: Subject | null;
  formData: any;
  setFormData: React.Dispatch<React.SetStateAction<any>>;
  onSubmit: (e: React.FormEvent) => void;
  submitting: boolean;
}

export const SubjectFormModal: React.FC<SubjectFormModalProps> = ({
  isOpen,
  onClose,
  editingSubject,
  formData,
  setFormData,
  onSubmit,
  submitting,
}) => {
  const idPrefix = useId();
  const titleId = `${idPrefix}-title`;
  const nameId = `${idPrefix}-name`;
  const statusId = `${idPrefix}-status`;
  const colorId = `${idPrefix}-color`;
  const notesId = `${idPrefix}-notes`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      closeOnBackdrop={false}
      ariaLabelledBy={titleId}
      panelClassName="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4"
    >
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#30415f] pb-3">
        <h3 id={titleId} className="font-bold text-sm text-slate-900 dark:text-[#f4f7ff]">
          {editingSubject ? 'Chỉnh sửa môn học' : 'Thêm môn học mới'}
        </h3>
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          aria-label="Đóng"
          className="text-slate-400 hover:text-slate-600 disabled:opacity-50"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <form onSubmit={onSubmit} className="space-y-3 text-xs">
        <div className="space-y-1">
          <label htmlFor={nameId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
            Tên môn học <span className="text-rose-500">*</span>
          </label>
          <input
            id={nameId}
            type="text"
            value={formData.name}
            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            placeholder="VD: Toán học, Tiếng Anh..."
            className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
            required
          />
        </div>

        <div className="space-y-1">
          <label htmlFor={statusId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
            Trạng thái
          </label>
          <select
            id={statusId}
            value={formData.status}
            onChange={(e) => setFormData({ ...formData, status: e.target.value })}
            className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:outline-hidden focus:ring-2 focus:ring-blue-500"
          >
            <option value="active">Đang sử dụng</option>
            <option value="inactive">Ngừng sử dụng</option>
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor={colorId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
            Màu môn học trên lịch
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id={colorId}
              type="color"
              value={formData.calendar_color || SUBJECT_COLOR_PALETTE[0]}
              onChange={(e) => setFormData({ ...formData, calendar_color: e.target.value })}
              className="h-10 w-12 cursor-pointer rounded-xl border border-slate-200 dark:border-[#3b4f72] p-0.5"
              aria-label="Chọn màu môn học"
            />
            {SUBJECT_COLOR_PALETTE.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={`Chọn màu ${color}`}
                onClick={() => setFormData({ ...formData, calendar_color: color })}
                className={`h-6 w-6 rounded-full border-2 transition cursor-pointer ${
                  formData.calendar_color === color
                    ? 'scale-110 border-slate-900 dark:border-white'
                    : 'border-white dark:border-slate-800'
                }`}
                style={{ backgroundColor: color }}
              />
            ))}
            <span className="font-mono text-xs text-slate-500">{formData.calendar_color}</span>
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor={notesId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
            Ghi chú môn học
          </label>
          <textarea
            id={notesId}
            rows={2}
            value={formData.notes}
            onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
            placeholder="Mô tả nội dung môn học..."
            className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:outline-hidden focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-[#30415f]">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 rounded-xl text-slate-500 dark:text-[#9fb0cc] hover:bg-slate-100 dark:hover:bg-[#26395d] disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold disabled:opacity-50"
          >
            {submitting ? 'Đang lưu...' : editingSubject ? 'Lưu' : 'Tạo môn học'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
