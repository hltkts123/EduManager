import React, { useId, useState } from 'react';
import { X, BookOpen, Search, Phone, ChevronDown, UserPlus, StickyNote } from 'lucide-react';
import { Student, ClassItem, Teacher } from '../../../types';
import { Modal } from '../../../components/Modal';
import { formatClassName } from '../../../utils/formatters';

interface StudentFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingStudent: Student | null;
  formData: any;
  setFormData: React.Dispatch<React.SetStateAction<any>>;
  onSubmit: (e: React.FormEvent) => void;
  onOpenQuickClass: () => void;
  classSearchInForm: string;
  setClassSearchInForm: (s: string) => void;
  filteredClassesForForm: ClassItem[];
  selectedClassesForForm: ClassItem[];
  getTeachersForClass: (cls?: ClassItem | null) => Teacher[];
  toggleClassSelect: (classId: number) => void;
  onSelectAllClasses: () => void;
  onDeselectAllClasses: () => void;
  submitting?: boolean;
}

const STATUS_PILLS: Record<string, { label: string; cls: string }> = {
  active: { label: 'Đang học', cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' },
  suspended: { label: 'Bảo lưu', cls: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300' },
  inactive: { label: 'Đã nghỉ', cls: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300' },
};

export const StudentFormModal: React.FC<StudentFormModalProps> = ({
  isOpen,
  onClose,
  editingStudent,
  formData,
  setFormData,
  onSubmit,
  onOpenQuickClass,
  classSearchInForm,
  setClassSearchInForm,
  filteredClassesForForm,
  selectedClassesForForm,
  getTeachersForClass,
  toggleClassSelect,
  onDeselectAllClasses,
  submitting = false,
}) => {
  const idPrefix = useId();
  const titleId = `${idPrefix}-title`;
  const fid = (name: string) => `${idPrefix}-${name}`;

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [onlyMatchingGrade, setOnlyMatchingGrade] = useState(false);

  const selectedCount = formData.class_ids?.length || 0;
  const studentGrade = formData.grade !== '' && formData.grade != null ? Number(formData.grade) : null;
  const displayedClasses =
    onlyMatchingGrade && studentGrade !== null
      ? filteredClassesForForm.filter((cls) => !cls.grades || cls.grades.length === 0 || cls.grades.includes(studentGrade))
      : filteredClassesForForm;

  const currentStatus = formData.status ?? 'active';
  const statusPill = STATUS_PILLS[currentStatus] || STATUS_PILLS.active;
  const showWithdrawalField = currentStatus === 'inactive' || Boolean(formData.withdrawal_date);

  const advancedFilledCount = [
    formData.birthday,
    formData.enrollment_date,
    formData.email,
    formData.father_name,
    formData.mother_name,
    formData.parent_zalo_uid,
    formData.parent_consent_status && formData.parent_consent_status !== 'unknown' ? formData.parent_consent_status : '',
  ].filter(Boolean).length;

  const displayInitial = (formData.full_name || editingStudent?.full_name || '').trim().charAt(0).toUpperCase();

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      closeOnBackdrop={false}
      ariaLabelledBy={titleId}
      backdropClassName="fixed inset-0 flex justify-end p-0 bg-slate-950/55 backdrop-blur-xs animate-in fade-in duration-150"
      panelClassName="bg-white dark:bg-[#151e34] border-l border-slate-200 dark:border-[#30415f] shadow-2xl w-full max-w-2xl h-full flex flex-col overflow-hidden min-w-0 animate-in slide-in-from-right duration-200"
    >
      {/* Header matching StudentDetailModal */}
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#30415f] px-5 py-4 shrink-0 bg-white dark:bg-[#151e34] min-w-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 flex items-center justify-center font-black text-base shrink-0">
            {displayInitial || <UserPlus className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <h3 id={titleId} className="text-base font-bold text-slate-900 dark:text-[#f4f7ff] truncate">
              {editingStudent ? 'Chỉnh sửa hồ sơ' : 'Thêm học sinh'}
            </h3>
            <div className="text-xs text-slate-500 dark:text-[#9fb0cc] mt-0.5 flex flex-wrap items-center gap-2">
              <span className="font-mono">{editingStudent ? editingStudent.code : 'Mã tự động'}</span>
              {studentGrade !== null && <span>• Khối {studentGrade}</span>}
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${statusPill.cls}`}>
                {statusPill.label}
              </span>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng"
          className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <form onSubmit={onSubmit} className="flex flex-col flex-1 min-h-0 text-xs overflow-hidden w-full">
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 [scrollbar-gutter:stable] min-w-0 w-full">
          {/* 1. Thông tin cơ bản */}
          <section className="rounded-2xl border border-slate-200/80 dark:border-[#30415f] bg-slate-50/50 dark:bg-[#1c2944]/40 p-4 space-y-3">
            <div className="space-y-1">
              <label htmlFor={fid('full-name')} className="font-semibold text-slate-700 dark:text-slate-300">
                Họ và tên <span className="text-rose-500">*</span>
              </label>
              <input
                id={fid('full-name')}
                type="text"
                value={formData.full_name ?? ''}
                onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
                placeholder="VD: Nguyễn Tùng Anh"
                className="w-full p-2.5 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label htmlFor={fid('grade')} className="font-semibold text-slate-700 dark:text-slate-300">Khối</label>
                <select
                  id={fid('grade')}
                  value={formData.grade ?? ''}
                  onChange={(e) => setFormData({ ...formData, grade: e.target.value === '' ? '' : Number(e.target.value) })}
                  className="w-full p-2.5 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                >
                  <option value="">Chọn khối...</option>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((g) => (
                    <option key={g} value={g}>
                      Khối {g}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor={fid('gender')} className="font-semibold text-slate-700 dark:text-slate-300">Giới tính</label>
                <select
                  id={fid('gender')}
                  value={formData.gender ?? ''}
                  onChange={(e) => setFormData({ ...formData, gender: e.target.value })}
                  className="w-full p-2.5 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                >
                  <option value="">Chưa chọn</option>
                  <option value="male">Nam</option>
                  <option value="female">Nữ</option>
                  <option value="other">Khác</option>
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor={fid('status')} className="font-semibold text-slate-700 dark:text-slate-300">Trạng thái</label>
                <select
                  id={fid('status')}
                  value={currentStatus}
                  onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                  className="w-full p-2.5 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                >
                  <option value="active">Đang học</option>
                  <option value="suspended">Bảo lưu</option>
                  <option value="inactive">Đã nghỉ</option>
                </select>
              </div>
            </div>

            {showWithdrawalField && (
              <div className="space-y-1 pt-1">
                <label htmlFor={fid('withdrawal')} className="font-semibold text-slate-700 dark:text-slate-300">Ngày nghỉ học</label>
                <input
                  id={fid('withdrawal')}
                  type="date"
                  value={formData.withdrawal_date ?? ''}
                  min={formData.enrollment_date || undefined}
                  onChange={(e) => setFormData({ ...formData, withdrawal_date: e.target.value })}
                  className="w-full sm:w-1/2 p-2.5 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                />
              </div>
            )}
          </section>

          {/* 2. Lớp học tham gia (primary workflow) */}
          <section className="rounded-2xl border border-slate-200/80 dark:border-[#30415f] bg-slate-50/50 dark:bg-[#1c2944]/40 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <BookOpen className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="font-bold text-slate-800 dark:text-slate-200">Lớp học</span>
                <span className="text-[11px] font-bold text-blue-600 bg-blue-100/80 dark:bg-blue-950/60 dark:text-blue-300 px-2 py-0.5 rounded-full">
                  {selectedCount}
                </span>
                <button
                  type="button"
                  onClick={onOpenQuickClass}
                  className="text-xs text-blue-600 dark:text-blue-400 font-semibold hover:underline cursor-pointer"
                >
                  + Tạo lớp
                </button>
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                {studentGrade !== null && (
                  <button
                    type="button"
                    onClick={() => setOnlyMatchingGrade((prev) => !prev)}
                    className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                      onlyMatchingGrade
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-white dark:bg-[#151e34] border-slate-200 dark:border-[#3b4f72] text-slate-600 dark:text-slate-300 hover:border-blue-400'
                    }`}
                  >
                    Cùng khối {studentGrade}
                  </button>
                )}
                {selectedCount > 0 && (
                  <button
                    type="button"
                    onClick={onDeselectAllClasses}
                    className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                  >
                    Bỏ chọn
                  </button>
                )}
              </div>
            </div>

            {/* Selected class chips showing teacher inline */}
            {selectedClassesForForm.length > 0 && (
              <div className="flex flex-wrap gap-1.5 p-2 bg-white dark:bg-[#151e34] rounded-xl border border-blue-100 dark:border-[#3b4f72]/70 max-h-24 overflow-y-auto overscroll-contain">
                {selectedClassesForForm.map((cls) => {
                  const teachers = getTeachersForClass(cls);
                  const teacherLabel = teachers.length > 0 ? teachers.map((t) => t.full_name).join(', ') : '';
                  return (
                    <span
                      key={cls.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 text-blue-700 dark:text-blue-300 text-[11px] font-medium max-w-full min-w-0"
                      title={teacherLabel ? `${formatClassName(cls.name)} — ${teacherLabel}` : formatClassName(cls.name)}
                    >
                      <span className="font-bold truncate max-w-[140px]">{formatClassName(cls.name)}</span>
                      {teacherLabel && (
                        <span className="text-[10px] text-emerald-700 dark:text-emerald-400 truncate max-w-[140px]">
                          · {teacherLabel}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleClassSelect(cls.id)}
                        className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 p-0.5 rounded transition cursor-pointer shrink-0"
                        aria-label={`Bỏ chọn ${formatClassName(cls.name)}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            {/* Class search */}
            <div className="relative w-full">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Tìm lớp theo tên, mã..."
                value={classSearchInForm}
                onChange={(e) => setClassSearchInForm(e.target.value)}
                className="w-full pl-8 pr-8 py-2 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-xl text-xs focus:outline-hidden focus:ring-2 focus:ring-blue-500"
              />
              {classSearchInForm && (
                <button
                  type="button"
                  onClick={() => setClassSearchInForm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 p-0.5 cursor-pointer"
                  aria-label="Xóa tìm kiếm"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Class grid */}
            <div className="h-48 overflow-y-auto overscroll-contain p-2 rounded-xl border bg-white dark:bg-[#151e34] border-slate-200 dark:border-[#3b4f72] [scrollbar-gutter:stable]">
              {displayedClasses.length === 0 ? (
                <div className="h-full flex items-center justify-center text-center py-4 text-slate-400 text-xs italic">
                  Không tìm thấy lớp phù hợp.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {displayedClasses.map((cls) => {
                    const isChecked = (formData.class_ids || []).includes(cls.id);
                    const teachers = getTeachersForClass(cls);
                    const teacherSummary = teachers.length > 0 ? teachers.map((t) => t.full_name).join(', ') : '';
                    return (
                      <label
                        key={cls.id}
                        className={`w-full min-w-0 overflow-hidden flex items-start gap-2.5 p-2.5 rounded-xl border text-xs cursor-pointer transition select-none ${
                          isChecked
                            ? 'bg-blue-50/80 border-blue-300 dark:bg-blue-950/50 dark:border-blue-700 ring-1 ring-blue-400/30'
                            : 'bg-slate-50/40 dark:bg-[#1c2944]/40 border-slate-200 dark:border-[#30415f] hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleClassSelect(cls.id)}
                          className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600 shrink-0 mt-0.5"
                        />
                        <div className="min-w-0 flex-1 overflow-hidden">
                          <div className="font-semibold text-slate-800 dark:text-slate-200 truncate" title={formatClassName(cls.name)}>
                            {formatClassName(cls.name)}
                          </div>
                          <div className="text-[11px] text-slate-400 flex items-center gap-1.5 mt-0.5 min-w-0">
                            <span className="font-mono shrink-0">{cls.code}</span>
                            {cls.grades && cls.grades.length > 0 && (
                              <span className="shrink-0">• Khối {cls.grades.join(', ')}</span>
                            )}
                            {teacherSummary && (
                              <span className="truncate text-emerald-600 dark:text-emerald-400">• {teacherSummary}</span>
                            )}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* 3. Liên hệ & Phụ huynh */}
          <section className="rounded-2xl border border-slate-200/80 dark:border-[#30415f] bg-slate-50/50 dark:bg-[#1c2944]/40 p-4 space-y-3">
            <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200">
              <Phone className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Liên hệ & Phụ huynh</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor={fid('parent-phone')} className="font-semibold text-slate-700 dark:text-slate-300">SĐT Phụ huynh</label>
                <input
                  id={fid('parent-phone')}
                  type="tel"
                  value={formData.parent_phone ?? ''}
                  onChange={(e) => setFormData({ ...formData, parent_phone: e.target.value })}
                  placeholder="VD: 0987654321"
                  className="w-full p-2.5 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={fid('parent-name')} className="font-semibold text-slate-700 dark:text-slate-300">Tên phụ huynh</label>
                <input
                  id={fid('parent-name')}
                  type="text"
                  value={formData.parent_name ?? ''}
                  onChange={(e) => setFormData({ ...formData, parent_name: e.target.value })}
                  placeholder="VD: Nguyễn Văn A"
                  className="w-full p-2.5 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={fid('student-phone')} className="font-semibold text-slate-700 dark:text-slate-300">SĐT Học sinh</label>
                <input
                  id={fid('student-phone')}
                  type="tel"
                  value={formData.student_phone ?? ''}
                  onChange={(e) => setFormData({ ...formData, student_phone: e.target.value })}
                  placeholder="VD: 0387654321"
                  className="w-full p-2.5 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={fid('address')} className="font-semibold text-slate-700 dark:text-slate-300">Địa chỉ</label>
                <input
                  id={fid('address')}
                  type="text"
                  value={formData.address ?? ''}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  placeholder="Số nhà, đường, quận..."
                  className="w-full p-2.5 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                />
              </div>
            </div>
          </section>

          {/* 4. Thông tin bổ sung (collapsible) */}
          <section className="rounded-2xl border border-slate-200/80 dark:border-[#30415f] bg-slate-50/50 dark:bg-[#1c2944]/40 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvanced((prev) => !prev)}
              aria-expanded={showAdvanced}
              className="w-full flex items-center justify-between px-4 py-3 text-left font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-[#1c2944]/70 transition cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <span>Thông tin bổ sung</span>
                {advancedFilledCount > 0 && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200/80 dark:bg-[#30415f] text-slate-600 dark:text-slate-300">
                    {advancedFilledCount}/7
                  </span>
                )}
              </span>
              <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${showAdvanced ? 'rotate-180' : ''}`} />
            </button>

            {showAdvanced && (
              <div className="px-4 pb-4 pt-1 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-slate-200/60 dark:border-[#30415f]">
                <div className="space-y-1">
                  <label htmlFor={fid('birthday')} className="font-semibold text-slate-700 dark:text-slate-300">Ngày sinh</label>
                  <input
                    id={fid('birthday')}
                    type="date"
                    value={formData.birthday ?? ''}
                    onChange={(e) => setFormData({ ...formData, birthday: e.target.value })}
                    className="w-full p-2.5 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor={fid('enrollment')} className="font-semibold text-slate-700 dark:text-slate-300">Ngày nhập học</label>
                  <input
                    id={fid('enrollment')}
                    type="date"
                    value={formData.enrollment_date ?? ''}
                    onChange={(e) => setFormData({ ...formData, enrollment_date: e.target.value })}
                    className="w-full p-2.5 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label htmlFor={fid('email')} className="font-semibold text-slate-700 dark:text-slate-300">Email</label>
                  <input
                    id={fid('email')}
                    type="email"
                    value={formData.email ?? ''}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    placeholder="VD: hocsinh@example.com"
                    className="w-full p-2.5 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor={fid('father-name')} className="font-semibold text-slate-700 dark:text-slate-300">Họ tên Bố</label>
                  <input
                    id={fid('father-name')}
                    type="text"
                    value={formData.father_name ?? ''}
                    onChange={(e) => setFormData({ ...formData, father_name: e.target.value })}
                    placeholder="Họ tên bố"
                    className="w-full p-2.5 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor={fid('mother-name')} className="font-semibold text-slate-700 dark:text-slate-300">Họ tên Mẹ</label>
                  <input
                    id={fid('mother-name')}
                    type="text"
                    value={formData.mother_name ?? ''}
                    onChange={(e) => setFormData({ ...formData, mother_name: e.target.value })}
                    placeholder="Họ tên mẹ"
                    className="w-full p-2.5 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor={fid('zalo-uid')} className="font-semibold text-slate-700 dark:text-slate-300">Zalo UID</label>
                  <input
                    id={fid('zalo-uid')}
                    type="text"
                    value={formData.parent_zalo_uid ?? ''}
                    onChange={(e) => setFormData({ ...formData, parent_zalo_uid: e.target.value })}
                    placeholder="UID Zalo"
                    className="w-full p-2.5 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor={fid('zalo-consent')} className="font-semibold text-slate-700 dark:text-slate-300">Nhận thông báo Zalo</label>
                  <select
                    id={fid('zalo-consent')}
                    value={formData.parent_consent_status ?? 'unknown'}
                    onChange={(e) => setFormData({ ...formData, parent_consent_status: e.target.value })}
                    className="w-full p-2.5 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  >
                    <option value="unknown">Chưa xác nhận</option>
                    <option value="granted">Đã đồng ý</option>
                    <option value="revoked">Đã từ chối</option>
                  </select>
                </div>
              </div>
            )}
          </section>

          {/* 5. Ghi chú */}
          <div className="space-y-1.5">
            <label htmlFor={fid('notes')} className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <StickyNote className="w-3.5 h-3.5 text-slate-400" />
              <span>Ghi chú</span>
            </label>
            <textarea
              id={fid('notes')}
              rows={2}
              value={formData.notes ?? ''}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              placeholder="Học lực, mục tiêu..."
              className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
            />
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="flex items-center justify-end gap-3 px-5 py-3.5 border-t border-slate-100 dark:border-[#30415f] shrink-0 bg-slate-50/50 dark:bg-[#151e34]/80">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 rounded-xl text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-xs transition cursor-pointer disabled:opacity-50"
          >
            {submitting ? 'Đang lưu...' : editingStudent ? 'Lưu thay đổi' : 'Tạo học sinh'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
