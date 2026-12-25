import React, { useId } from 'react';
import { AlertCircle, Check, Users, X } from 'lucide-react';
import { DatePicker } from '../../../components/DatePicker';
import { Modal } from '../../../components/Modal';
import { ClassItem, Student, Subject, Teacher } from '../../../types';
import { formatVndPreview } from '../../../utils/vietnameseSearch';

interface ClassFormModalProps {
  isOpen: boolean;
  editingClass: ClassItem | null;
  formData: any;
  setFormData: React.Dispatch<React.SetStateAction<any>>;
  setIsFormDirty: (dirty: boolean) => void;
  fieldErrors: Record<string, string>;
  setFieldErrors: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  formErrorMessage: string | null;
  submitting: boolean;
  isFormReallyDirty: boolean;
  duplicateClassName: ClassItem | null;
  handleCloseForm: () => void;
  handleSaveForm: (e: React.FormEvent) => void;
  teachers: Teacher[];
  subjects: Subject[];
  allStudents: Student[];
  studentSearchInClass: string;
  setStudentSearchInClass: (v: string) => void;
  filteredStudentsForClass: Student[];
}

export const ClassFormModal: React.FC<ClassFormModalProps> = ({
  isOpen,
  editingClass,
  formData,
  setFormData,
  setIsFormDirty,
  fieldErrors,
  setFieldErrors,
  formErrorMessage,
  submitting,
  isFormReallyDirty,
  duplicateClassName,
  handleCloseForm,
  handleSaveForm,
  teachers,
  subjects,
  allStudents,
  studentSearchInClass,
  setStudentSearchInClass,
  filteredStudentsForClass,
}) => {
  const idPrefix = useId();
  const titleId = `${idPrefix}-title`;
  const cid = (name: string) => `${idPrefix}-${name}`;
  if (!isOpen) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleCloseForm}
      closeOnBackdrop={false}
      disableClose={submitting}
      ariaLabelledBy={titleId}
      backdropClassName="fixed inset-0 flex items-center justify-center p-3 sm:p-6 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150"
      panelClassName="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-3xl shadow-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden my-auto"
    >
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#30415f] px-6 py-4 shrink-0">
          <div>
            <h3 id={titleId} className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
              {editingClass ? 'Chỉnh sửa lớp học' : 'Tạo lớp học mới'}
            </h3>
            <p className="text-xs text-slate-400">
              {editingClass ? `Mã: ${editingClass.code}` : 'Mã lớp sẽ tự động sinh (VD: LH006)'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            onClick={handleCloseForm}
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSaveForm} noValidate className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 text-xs">
          {formErrorMessage && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-2xl text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2.5 animate-in fade-in duration-200">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <span className="flex-1 font-medium leading-relaxed">{formErrorMessage}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor={cid('name')} className="font-semibold text-slate-700 dark:text-slate-300">
                Tên lớp học <span className="text-rose-500">*</span>
              </label>
              <input
                id={cid('name')}
                type="text"
                value={formData.name}
                onChange={(e) => {
                  setFormData({ ...formData, name: e.target.value });
                  setIsFormDirty(true);
                  if (fieldErrors.name) setFieldErrors((prev) => ({ ...prev, name: '' }));
                }}
                placeholder="VD: Toán 9A - Luyện thi Chuyên"
                className={`w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border rounded-xl focus:ring-2 focus:outline-hidden transition ${
                  fieldErrors.name
                    || duplicateClassName
                    ? 'border-rose-400 dark:border-rose-500 focus:ring-rose-400 bg-rose-50/20'
                    : 'border-slate-200 dark:border-[#3b4f72] focus:ring-blue-500'
                }`}
                required
              />
              {fieldErrors.name && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1 mt-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.name}</span>
                </p>
              )}
              {!fieldErrors.name && duplicateClassName && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1 mt-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Tên lớp học này đã tồn tại. Vui lòng chọn tên khác.</span>
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor={cid('mode')} className="font-semibold text-slate-700 dark:text-slate-300">Hình thức</label>
              <select
                id={cid('mode')}
                value={formData.mode}
                onChange={(e) => {
                  setFormData({ ...formData, mode: e.target.value });
                  setIsFormDirty(true);
                  if (fieldErrors.mode) setFieldErrors((prev) => ({ ...prev, mode: '' }));
                }}
                className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
              >
                <option value="offline">Học tại trung tâm (Offline)</option>
                <option value="online">Học trực tuyến (Online)</option>
                <option value="hybrid">Kết hợp (Hybrid)</option>
              </select>
              {fieldErrors.mode && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1 mt-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.mode}</span>
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor={cid('status')} className="font-semibold text-slate-700 dark:text-slate-300">Trạng thái</label>
              <select
                id={cid('status')}
                value={formData.status}
                onChange={(e) => {
                  setFormData({ ...formData, status: e.target.value });
                  setIsFormDirty(true);
                  if (fieldErrors.status) setFieldErrors((prev) => ({ ...prev, status: '' }));
                }}
                className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
              >
                <option value="active">Đang hoạt động</option>
                <option value="paused">Tạm dừng</option>
                <option value="ended">Đã kết thúc</option>
              </select>
              {fieldErrors.status && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1 mt-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.status}</span>
                </p>
              )}
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor={cid('subject')} className="font-semibold text-slate-700 dark:text-slate-300">
                Môn học của lớp <span className="text-rose-500">*</span>
              </label>
              <select
                id={cid('subject')}
                value={formData.subject_ids?.[0] ?? ''}
                onChange={(e) => {
                  const subjectId = e.target.value ? Number(e.target.value) : null;
                  setFormData((prev: any) => ({
                    ...prev,
                    subject_ids: subjectId ? [subjectId] : [],
                  }));
                  setIsFormDirty(true);
                  if (fieldErrors.subject_ids) setFieldErrors((prev) => ({ ...prev, subject_ids: '' }));
                }}
                className={`w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border rounded-xl focus:ring-2 focus:outline-hidden transition ${
                  fieldErrors.subject_ids
                    ? 'border-rose-400 dark:border-rose-500 focus:ring-rose-400 bg-rose-50/20'
                    : 'border-slate-200 dark:border-[#3b4f72] focus:ring-blue-500'
                }`}
                required
              >
                <option value="">Chọn môn học cho lớp...</option>
                {subjects.map((subject) => (
                  <option key={subject.id} value={subject.id}>
                    {subject.name}
                  </option>
                ))}
              </select>
              <p className="text-[10px] text-slate-400">
                Các buổi học của lớp sẽ tự động lấy môn học và màu lịch từ lựa chọn này.
              </p>
              {fieldErrors.subject_ids && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1 mt-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.subject_ids}</span>
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor={cid('default-fee')} className="font-semibold text-slate-700 dark:text-slate-300">
                Học phí mặc định (VNĐ) <span className="text-rose-500">*</span>
              </label>
              <input
                id={cid('default-fee')}
                type="number"
                value={formData.default_fee ?? ''}
                placeholder="Nhập mức học phí (> 0)"
                required
                min="1"
                onChange={(e) => {
                  const val = e.target.value;
                  setFormData({ ...formData, default_fee: val === '' ? '' : Number(val) });
                  setIsFormDirty(true);
                  if (fieldErrors.default_fee) setFieldErrors((prev) => ({ ...prev, default_fee: '' }));
                }}
                className={`w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border rounded-xl focus:ring-2 focus:outline-hidden transition ${
                  fieldErrors.default_fee
                    ? 'border-rose-400 dark:border-rose-500 focus:ring-rose-400 bg-rose-50/20'
                    : 'border-slate-200 dark:border-[#3b4f72] focus:ring-blue-500'
                }`}
              />
              {formatVndPreview(formData.default_fee) && (
                <p className="text-[11px] font-semibold text-blue-600 dark:text-blue-400" aria-live="polite">
                  ≈ {formatVndPreview(formData.default_fee)}
                </p>
              )}
              {fieldErrors.default_fee && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1 mt-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.default_fee}</span>
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor={cid('fee-type')} className="font-semibold text-slate-700 dark:text-slate-300">Loại học phí</label>
              <select
                id={cid('fee-type')}
                value={formData.fee_type}
                onChange={(e) => {
                  setFormData({ ...formData, fee_type: e.target.value });
                  setIsFormDirty(true);
                  if (fieldErrors.fee_type) setFieldErrors((prev) => ({ ...prev, fee_type: '' }));
                }}
                className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
              >
                <option value="monthly">Theo tháng (Cố định)</option>
                <option value="per_session">Theo buổi dạy thực tế</option>
                <option value="per_period">Theo tiết học</option>
              </select>
              {fieldErrors.fee_type && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1 mt-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.fee_type}</span>
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor={cid('sessions-month')} className="font-semibold text-slate-700 dark:text-slate-300">
                Số buổi học/tháng <span className="text-slate-400 font-normal">(Tùy chọn)</span>
              </label>
              <input
                id={cid('sessions-month')}
                type="number"
                min="0"
                step="1"
                placeholder="Để trống nếu không áp dụng"
                value={formData.expected_sessions_month ?? ''}
                onChange={(e) => {
                  const val = e.target.value;
                  setFormData({ ...formData, expected_sessions_month: val === '' ? '' : val });
                  setIsFormDirty(true);
                  if (fieldErrors.expected_sessions_month) setFieldErrors((prev) => ({ ...prev, expected_sessions_month: '' }));
                }}
                className={`w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border rounded-xl focus:ring-2 focus:outline-hidden transition ${
                  fieldErrors.expected_sessions_month
                    ? 'border-rose-400 dark:border-rose-500 focus:ring-rose-400 bg-rose-50/20'
                    : 'border-slate-200 dark:border-[#3b4f72] focus:ring-blue-500'
                }`}
              />
              {fieldErrors.expected_sessions_month && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1 mt-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.expected_sessions_month}</span>
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor={cid('max-students')} className="font-semibold text-slate-700 dark:text-slate-300">
                Sĩ số tối đa <span className="text-slate-400 font-normal">(Tùy chọn)</span>
              </label>
              <input
                id={cid('max-students')}
                type="number"
                min="1"
                step="1"
                placeholder="Để trống = không giới hạn"
                value={formData.max_students ?? ''}
                onChange={(e) => {
                  const val = e.target.value;
                  setFormData({ ...formData, max_students: val === '' ? '' : val });
                  setIsFormDirty(true);
                  if (fieldErrors.max_students) setFieldErrors((prev) => ({ ...prev, max_students: '' }));
                }}
                className={`w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border rounded-xl focus:ring-2 focus:outline-hidden transition ${
                  fieldErrors.max_students
                    ? 'border-rose-400 dark:border-rose-500 focus:ring-rose-400 bg-rose-50/20'
                    : 'border-slate-200 dark:border-[#3b4f72] focus:ring-blue-500'
                }`}
              />
              {fieldErrors.max_students && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1 mt-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.max_students}</span>
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="font-semibold text-slate-700 dark:text-slate-300">Ngày bắt đầu</label>
              <DatePicker
                value={formData.start_date || ''}
                onChange={(iso) => {
                  setFormData({ ...formData, start_date: iso });
                  setIsFormDirty(true);
                  if (fieldErrors.start_date) setFieldErrors((prev) => ({ ...prev, start_date: '' }));
                }}
                error={fieldErrors.start_date}
                inputClassName={`p-2.5 bg-slate-50 dark:bg-[#1c2944] border rounded-xl focus:ring-2 focus:outline-hidden transition ${
                  fieldErrors.start_date
                    ? 'border-rose-400 dark:border-rose-500 focus:ring-rose-400 bg-rose-50/20'
                    : 'border-slate-200 dark:border-[#3b4f72] focus:ring-blue-500'
                }`}
              />
              {fieldErrors.start_date && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1 mt-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.start_date}</span>
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor={cid('location')} className="font-semibold text-slate-700 dark:text-slate-300">Địa điểm / Phòng học</label>
              <input
                id={cid('location')}
                type="text"
                value={formData.location}
                onChange={(e) => {
                  setFormData({ ...formData, location: e.target.value });
                  setIsFormDirty(true);
                  if (fieldErrors.location) setFieldErrors((prev) => ({ ...prev, location: '' }));
                }}
                placeholder="VD: Phòng 101, Cơ sở 1"
                className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
              />
              {fieldErrors.location && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1 mt-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.location}</span>
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor={cid('online-link')} className="font-semibold text-slate-700 dark:text-slate-300">Link học online</label>
              <input
                id={cid('online-link')}
                type="url"
                value={formData.online_link}
                onChange={(e) => {
                  setFormData({ ...formData, online_link: e.target.value });
                  setIsFormDirty(true);
                  if (fieldErrors.online_link) setFieldErrors((prev) => ({ ...prev, online_link: '' }));
                }}
                placeholder="https://teams.microsoft.com/..."
                className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
              />
              {fieldErrors.online_link && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1 mt-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.online_link}</span>
                </p>
              )}
            </div>
          </div>

          {/* Giáo viên (multi-select) */}
          <div className="space-y-1.5">
            <label className="font-semibold text-slate-700 dark:text-slate-300">Giáo viên (chọn nhiều)</label>
            <div className={`flex flex-wrap gap-1.5 p-2 rounded-xl border transition ${
              fieldErrors.teacher_ids
                ? 'bg-rose-50/20 border-rose-400 dark:border-rose-500'
                : 'bg-slate-50 dark:bg-[#1c2944]/75 border-slate-200 dark:border-[#3b4f72]'
            }`}>
              {teachers.map((tch) => {
                const isSelected = formData.teacher_ids?.includes(tch.id);
                return (
                  <button
                    type="button"
                    key={tch.id}
                    onClick={() => {
                      setFormData((prev: any) => ({
                        ...prev,
                        teacher_ids: isSelected
                          ? prev.teacher_ids.filter((id: number) => id !== tch.id)
                          : [...prev.teacher_ids, tch.id],
                      }));
                      setIsFormDirty(true);
                      if (fieldErrors.teacher_ids) setFieldErrors((prev) => ({ ...prev, teacher_ids: '' }));
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition flex items-center gap-1 cursor-pointer ${
                      isSelected
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'bg-white dark:bg-[#1c2944] text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-[#3b4f72]'
                    }`}
                  >
                    {isSelected && <Check className="w-3 h-3" />}
                    <span>{tch.full_name}</span>
                  </button>
                );
              })}
            </div>
            {fieldErrors.teacher_ids && (
              <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1 mt-1">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{fieldErrors.teacher_ids}</span>
              </p>
            )}
          </div>

          {/* Học sinh của lớp (multi-select) */}
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-[#30415f]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-blue-600" />
                <span>Học sinh của lớp</span>
              </label>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-blue-600 bg-blue-50 dark:bg-blue-950/40 px-2 py-0.5 rounded-full">
                  Đã chọn {formData.student_ids?.length || 0} học sinh
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setFormData((prev: any) => ({
                      ...prev,
                      student_ids: allStudents.map((s) => s.id),
                    }));
                    setIsFormDirty(true);
                    if (fieldErrors.student_ids) setFieldErrors((prev) => ({ ...prev, student_ids: '' }));
                  }}
                  className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
                >
                  Chọn tất cả
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={() => {
                    setFormData((prev: any) => ({
                      ...prev,
                      student_ids: [],
                    }));
                    setIsFormDirty(true);
                    if (fieldErrors.student_ids) setFieldErrors((prev) => ({ ...prev, student_ids: '' }));
                  }}
                  className="text-[11px] font-semibold text-slate-500 hover:underline cursor-pointer"
                >
                  Bỏ chọn
                </button>
              </div>
            </div>

            {allStudents.length > 5 && (
              <input
                type="text"
                placeholder="Tìm kiếm học sinh theo tên, mã..."
                value={studentSearchInClass}
                onChange={(e) => setStudentSearchInClass(e.target.value)}
                className="w-full p-2 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl text-xs focus:outline-hidden"
              />
            )}

            <div className={`max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-2 rounded-xl border transition ${
              fieldErrors.student_ids
                ? 'bg-rose-50/20 border-rose-400 dark:border-rose-500'
                : 'bg-slate-50 dark:bg-[#1c2944]/75 border-slate-200 dark:border-[#3b4f72]'
            }`}>
              {filteredStudentsForClass.length === 0 ? (
                <div className="col-span-2 text-center py-4 text-slate-400 text-xs italic">
                  Không tìm thấy học sinh nào phù hợp.
                </div>
              ) : (
                filteredStudentsForClass.map((st) => {
                  const isChecked = formData.student_ids?.includes(st.id);
                  return (
                    <label
                      key={st.id}
                      className={`flex items-center gap-2 p-1.5 rounded-lg border text-xs cursor-pointer transition ${
                        isChecked
                          ? 'bg-blue-50/70 border-blue-200 dark:bg-blue-950/40 dark:border-blue-900'
                          : 'bg-white dark:bg-[#151e34] border-slate-200 dark:border-[#30415f]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {
                          setFormData((prev: any) => ({
                            ...prev,
                            student_ids: isChecked
                              ? prev.student_ids.filter((id: number) => id !== st.id)
                              : [...(prev.student_ids || []), st.id],
                          }));
                          setIsFormDirty(true);
                          if (fieldErrors.student_ids) setFieldErrors((prev) => ({ ...prev, student_ids: '' }));
                        }}
                        className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
                      />
                      <div className="truncate">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">{st.full_name}</span>
                        <span className="text-[10px] text-slate-400 font-mono ml-1">({st.code})</span>
                      </div>
                    </label>
                  );
                })
              )}
            </div>
            {fieldErrors.student_ids && (
              <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1 mt-1">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{fieldErrors.student_ids}</span>
              </p>
            )}
          </div>
        </div>

        {/* Fixed Footer */}
          <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-100 dark:border-[#30415f] bg-slate-50/50 dark:bg-[#151e34]/80 shrink-0">
            <button
              type="button"
              onClick={handleCloseForm}
              className="px-4 py-2 rounded-xl text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              title={editingClass && !isFormReallyDirty ? 'Không có thay đổi để lưu' : undefined}
              className={`px-5 py-2 rounded-xl font-bold shadow-xs transition cursor-pointer flex items-center gap-2 ${
                submitting
                  ? 'bg-blue-500 text-white cursor-wait opacity-90'
                  : editingClass && !isFormReallyDirty
                  ? 'bg-slate-300 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-400 dark:hover:bg-slate-600'
                  : 'bg-blue-600 hover:bg-blue-700 text-white'
              }`}
            >
              {submitting && <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />}
              <span>{submitting ? 'Đang lưu...' : editingClass ? 'Lưu thay đổi' : 'Tạo lớp'}</span>
            </button>
          </div>
        </form>
    </Modal>
  );
};
