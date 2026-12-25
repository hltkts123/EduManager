import React, { useId } from 'react';
import { Check, Search, X } from 'lucide-react';
import { Modal } from '../../../components/Modal';
import { Subject, Teacher } from '../../../types';
import { SUBJECT_COLOR_PALETTE } from '../../../utils/subjectColors';
import { formatVndPreview } from '../../../utils/vietnameseSearch';

interface TeacherFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingTeacher: Teacher | null;
  formData: any;
  setFormData: React.Dispatch<React.SetStateAction<any>>;
  onSubmit: (e: React.FormEvent) => void;
  submitting: boolean;
  canManageTeachers: boolean;
  subjects: Subject[];
  filteredModalSubjects: Subject[];
  subjectFilterText: string;
  setSubjectFilterText: (value: string) => void;
  toggleSubject: (subjectId: number) => void;
  toggleGrade: (grade: number) => void;
}

export const TeacherFormModal: React.FC<TeacherFormModalProps> = ({
  isOpen,
  onClose,
  editingTeacher,
  formData,
  setFormData,
  onSubmit,
  submitting,
  canManageTeachers,
  subjects,
  filteredModalSubjects,
  subjectFilterText,
  setSubjectFilterText,
  toggleSubject,
  toggleGrade,
}) => {
  const idPrefix = useId();
  const titleId = `${idPrefix}-title`;
  const fullNameId = `${idPrefix}-full-name`;
  const phoneId = `${idPrefix}-phone`;
  const emailId = `${idPrefix}-email`;
  const teachingModeId = `${idPrefix}-teaching-mode`;
  const statusId = `${idPrefix}-status`;
  const genderId = `${idPrefix}-gender`;
  const birthdayId = `${idPrefix}-birthday`;
  const hourlyRateId = `${idPrefix}-hourly-rate`;
  const colorId = `${idPrefix}-calendar-color`;
  const subjectSearchId = `${idPrefix}-subject-search`;
  const notesId = `${idPrefix}-notes`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      closeOnBackdrop={false}
      ariaLabelledBy={titleId}
      backdropClassName="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs overflow-y-auto animate-in fade-in duration-150"
      panelClassName="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-3xl shadow-2xl max-w-xl w-full p-6 space-y-5 my-8"
    >
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#30415f] pb-4">
        <div>
          <h3 id={titleId} className="text-base font-bold text-slate-900 dark:text-[#f4f7ff]">
            {editingTeacher ? 'Chỉnh sửa giáo viên' : 'Thêm giáo viên mới'}
          </h3>
          <p className="text-xs text-slate-400">
            {editingTeacher ? `Mã: ${editingTeacher.code}` : 'Mã giáo viên sẽ được tự động sinh (VD: GV006)'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          aria-label="Đóng"
          className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-[#eef4ff] rounded-lg disabled:opacity-50"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <form onSubmit={onSubmit} className="space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5 sm:col-span-2">
            <label htmlFor={fullNameId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
              Họ và tên <span className="text-rose-500">*</span>
            </label>
            <input
              id={fullNameId}
              type="text"
              value={formData.full_name || ''}
              onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
              placeholder="VD: Nguyễn Văn Hưng"
              className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor={phoneId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
              Số điện thoại
            </label>
            <input
              id={phoneId}
              type="tel"
              value={formData.phone || ''}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              placeholder="VD: 0912345678"
              className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor={emailId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
              Email
            </label>
            <input
              id={emailId}
              type="email"
              value={formData.email || ''}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              placeholder="VD: hung.nv@gmail.com"
              className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor={teachingModeId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
              Hình thức dạy
            </label>
            <select
              id={teachingModeId}
              value={formData.teaching_mode}
              onChange={(e) => setFormData({ ...formData, teaching_mode: e.target.value })}
              className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
            >
              <option value="both">Cả Online & Offline</option>
              <option value="online">Chỉ Online</option>
              <option value="offline">Chỉ Offline</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor={statusId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
              Trạng thái
            </label>
            <select
              id={statusId}
              value={formData.status}
              onChange={(e) => setFormData({ ...formData, status: e.target.value })}
              className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
            >
              <option value="active">Đang dạy</option>
              <option value="paused">Tạm nghỉ</option>
              <option value="inactive">Đã nghỉ</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor={genderId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
              Giới tính
            </label>
            <select
              id={genderId}
              value={formData.gender}
              onChange={(e) => setFormData({ ...formData, gender: e.target.value })}
              className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
            >
              <option value="male">Nam</option>
              <option value="female">Nữ</option>
              <option value="other">Khác</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor={birthdayId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
              Ngày sinh
            </label>
            <input
              id={birthdayId}
              type="date"
              value={formData.birthday || ''}
              onChange={(e) => setFormData({ ...formData, birthday: e.target.value })}
              className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
            />
          </div>

          {canManageTeachers && (
            <div className="space-y-1.5">
              <label htmlFor={hourlyRateId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
                Mức lương giờ (VNĐ/giờ)
              </label>
              <input
                id={hourlyRateId}
                type="number"
                min="0"
                step="1000"
                value={formData.hourly_rate ?? ''}
                onChange={(e) => setFormData({ ...formData, hourly_rate: e.target.value })}
                placeholder="VD: 250000"
                className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
              />
              {formatVndPreview(formData.hourly_rate) && (
                <p className="text-[11px] font-semibold text-blue-600 dark:text-[#8fa9ff]" aria-live="polite">
                  ≈ {formatVndPreview(formData.hourly_rate)} / giờ
                </p>
              )}
            </div>
          )}

          <div className="space-y-1.5 sm:col-span-2">
            <label htmlFor={colorId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
              Màu hiển thị trên lịch
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id={colorId}
                type="color"
                value={formData.calendar_color || SUBJECT_COLOR_PALETTE[0]}
                onChange={(e) => setFormData({ ...formData, calendar_color: e.target.value })}
                className="h-9 w-11 cursor-pointer rounded-xl border border-slate-200 dark:border-[#3b4f72] p-0.5"
                aria-label="Chọn màu hiển thị trên lịch"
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
        </div>

        {/* Môn có thể dạy (multi-select) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-700 dark:text-[#c1d0e8]">Môn có thể dạy (chọn nhiều)</span>
            <span className="text-[11px] font-semibold text-blue-600 dark:text-[#8fa9ff]">
              Đã chọn {formData.subject_ids?.length || 0} môn
            </span>
          </div>

          <div className="bg-slate-50 dark:bg-[#1c2944]/75 rounded-2xl border border-slate-200 dark:border-[#3b4f72] p-2.5 space-y-2">
            {subjects.length > 8 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  id={subjectSearchId}
                  type="search"
                  aria-label="Tìm môn học"
                  placeholder="Tìm môn học..."
                  value={subjectFilterText}
                  onChange={(e) => setSubjectFilterText(e.target.value)}
                  className="w-full pl-8 pr-2.5 py-1 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-lg text-xs focus:outline-hidden"
                />
              </div>
            )}

            <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
              <div className="flex flex-wrap gap-1.5">
                {filteredModalSubjects.length === 0 ? (
                  <div className="text-center w-full py-2 text-xs text-slate-400 italic">
                    Không tìm thấy môn học nào.
                  </div>
                ) : (
                  filteredModalSubjects.map((sbj) => {
                    const isSelected = formData.subject_ids?.includes(sbj.id);
                    return (
                      <button
                        type="button"
                        key={sbj.id}
                        aria-pressed={Boolean(isSelected)}
                        onClick={() => toggleSubject(sbj.id)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition flex items-center gap-1 max-w-full truncate cursor-pointer ${
                          isSelected
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-white dark:bg-[#1c2944] text-slate-600 dark:text-[#c1d0e8] border border-slate-200 dark:border-[#3b4f72] hover:bg-slate-100 dark:hover:bg-[#2b3b5c]/80'
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3 shrink-0" />}
                        <span className="truncate">{sbj.name}</span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Khối có thể dạy (multi-select 1-12) */}
        <div className="space-y-1.5">
          <span className="font-semibold text-slate-700 dark:text-[#c1d0e8] block">Khối lớp phụ trách (1 - 12)</span>
          <div className="flex flex-wrap gap-1 p-2 bg-slate-50 dark:bg-[#1c2944]/75 rounded-xl border border-slate-200 dark:border-[#3b4f72]">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((g) => {
              const isSelected = formData.grades?.includes(g);
              return (
                <button
                  type="button"
                  key={g}
                  aria-pressed={Boolean(isSelected)}
                  onClick={() => toggleGrade(g)}
                  className={`w-7 h-7 rounded-lg text-xs font-bold transition flex items-center justify-center cursor-pointer ${
                    isSelected
                      ? 'bg-blue-600 text-white'
                      : 'bg-white dark:bg-[#1c2944] text-slate-600 dark:text-[#9fb0cc] border border-slate-200 dark:border-[#3b4f72]'
                  }`}
                >
                  {g}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor={notesId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
            Ghi chú chuyên môn
          </label>
          <textarea
            id={notesId}
            rows={2}
            value={formData.notes}
            onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
            placeholder="Kinh nghiệm luyện thi, bằng cấp, ghi chú nội bộ..."
            className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
          />
        </div>

        <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-[#30415f]">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 rounded-xl text-slate-600 dark:text-[#9fb0cc] hover:bg-slate-100 dark:hover:bg-[#26395d] font-semibold disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-xs transition disabled:opacity-50"
          >
            {submitting ? 'Đang lưu...' : editingTeacher ? 'Lưu thay đổi' : 'Tạo giáo viên'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
