import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Modal } from './Modal';
import { useToast } from './useToast';
import { api } from '../api/client';
import { ClassFormModal } from '../features/classes/components/ClassFormModal';
import { useClassesData } from '../features/classes/hooks/useClassesData';
import { useClassForm } from '../features/classes/hooks/useClassForm';
import { StudentFormModal } from '../features/students/components/StudentFormModal';
import { QuickClassModal } from '../features/students/components/QuickClassModal';
import { useStudentsData } from '../features/students/hooks/useStudentsData';
import { useStudentForm } from '../features/students/hooks/useStudentForm';
import { LessonFormModal } from '../features/timetable/components/LessonFormModal';
import { useTimetableData } from '../features/timetable/hooks/useTimetableData';
import { useLessonForm } from '../features/timetable/hooks/useLessonForm';
import { useTheme } from '../context/useTheme';

export type GlobalCreateType = 'student' | 'class' | 'teacher' | 'lesson';

interface GlobalQuickCreateProps {
  type: GlobalCreateType;
  onClose: () => void;
}

const LoadingOverlay: React.FC = () => (
  <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs">
    <div className="rounded-2xl bg-white dark:bg-slate-900 px-5 py-4 shadow-2xl text-xs font-semibold text-slate-600 dark:text-slate-300">
      Đang chuẩn bị biểu mẫu...
    </div>
  </div>
);

export const GlobalQuickCreate: React.FC<GlobalQuickCreateProps> = ({ type, onClose }) => {
  const { toast } = useToast();
  const { isDark } = useTheme();

  if (type === 'student') {
    return <GlobalStudentQuickCreate onClose={onClose} toast={toast} />;
  }
  if (type === 'class') {
    return <GlobalClassQuickCreate onClose={onClose} toast={toast} />;
  }
  if (type === 'lesson') {
    return <GlobalLessonQuickCreate onClose={onClose} toast={toast} />;
  }

  // The teacher editor is intentionally kept in the teacher page because it
  // has page-specific subject/grade selection state. It is handled by the
  // lightweight global form below so this action also works from any page.
  return <GlobalTeacherCreate onClose={onClose} toast={toast} dark={isDark} />;
};

interface QuickCreateChildProps {
  onClose: () => void;
  toast: (message: any, type?: any) => void;
}

const GlobalStudentQuickCreate: React.FC<QuickCreateChildProps> = ({ onClose, toast }) => {
  const studentData = useStudentsData();
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const studentForm = useStudentForm({
    toast,
    loadData: studentData.loadData,
    selectedIds,
    setSelectedIds,
    classes: studentData.classes,
    classMap: studentData.classMap,
    getTeachersForClass: studentData.getTeachersForClass,
    searchQuery: '',
    sortedClasses: studentData.sortedClasses,
  });

  const openedRef = useRef(false);
  const hasShownFormRef = useRef(false);

  useEffect(() => {
    if (studentData.loading || openedRef.current) return;
    openedRef.current = true;
    void studentForm.handleOpenCreate();
  }, [studentData.loading, studentForm]);

  useEffect(() => {
    if (studentForm.isFormOpen) {
      hasShownFormRef.current = true;
    } else if (hasShownFormRef.current) {
      onClose();
    }
  }, [studentForm.isFormOpen, onClose]);

  if (studentData.loading) return <LoadingOverlay />;

  return (
    <>
      <StudentFormModal
        isOpen={studentForm.isFormOpen}
        onClose={() => studentForm.setIsFormOpen(false)}
        editingStudent={studentForm.editingStudent}
        formData={studentForm.formData}
        setFormData={studentForm.setFormData}
        onSubmit={studentForm.handleSaveForm}
        onOpenQuickClass={() => studentForm.setIsQuickClassModalOpen(true)}
        classSearchInForm={studentForm.classSearchInForm}
        setClassSearchInForm={studentForm.setClassSearchInForm}
        filteredClassesForForm={studentForm.filteredClassesForForm}
        selectedClassesForForm={studentForm.selectedClassesForForm}
        getTeachersForClass={studentData.getTeachersForClass}
        toggleClassSelect={studentForm.toggleClassSelect}
        onSelectAllClasses={studentForm.handleSelectAllClasses}
        onDeselectAllClasses={studentForm.handleDeselectAllClasses}
      />
      <QuickClassModal
        isOpen={studentForm.isQuickClassModalOpen}
        onClose={() => studentForm.setIsQuickClassModalOpen(false)}
        quickClassData={studentForm.quickClassData}
        setQuickClassData={studentForm.setQuickClassData}
        onSubmit={studentForm.handleQuickCreateClass}
      />
    </>
  );
};

const GlobalClassQuickCreate: React.FC<QuickCreateChildProps> = ({ onClose, toast }) => {
  const classData = useClassesData();
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [studentSearchInClass, setStudentSearchInClass] = useState('');
  const classForm = useClassForm({
    toast,
    loadData: classData.loadData,
    loadStudents: classData.loadStudents,
    classes: classData.classes,
    selectedIds,
    setSelectedIds,
    subjects: classData.subjects,
    teachers: classData.teachers,
    setStudentSearchInClass,
  });

  const openedRef = useRef(false);
  const hasShownFormRef = useRef(false);

  useEffect(() => {
    if (classData.loading || openedRef.current) return;
    openedRef.current = true;
    void classForm.handleOpenCreate();
  }, [classData.loading, classForm]);

  useEffect(() => {
    if (classForm.isFormOpen) {
      hasShownFormRef.current = true;
    } else if (hasShownFormRef.current) {
      onClose();
    }
  }, [classForm.isFormOpen, onClose]);

  const filteredStudentsForClass = useMemo(() => {
    const q = studentSearchInClass.trim().toLowerCase();
    if (!q) return classData.allStudents;
    return classData.allStudents.filter((student) =>
      student.full_name.toLowerCase().includes(q) ||
      student.code.toLowerCase().includes(q),
    );
  }, [classData.allStudents, studentSearchInClass]);

  if (classData.loading) return <LoadingOverlay />;

  return (
    <ClassFormModal
      isOpen={classForm.isFormOpen}
      editingClass={classForm.editingClass}
      formData={classForm.formData}
      setFormData={classForm.setFormData}
      setIsFormDirty={classForm.setIsFormDirty}
      fieldErrors={classForm.fieldErrors}
      setFieldErrors={classForm.setFieldErrors}
      formErrorMessage={classForm.formErrorMessage}
      submitting={classForm.submitting}
      isFormReallyDirty={classForm.isFormReallyDirty}
      duplicateClassName={classForm.duplicateClassName}
      handleCloseForm={classForm.handleCloseForm}
      handleSaveForm={classForm.handleSaveForm}
      teachers={classData.teachers}
      subjects={classData.subjects}
      allStudents={classData.allStudents}
      studentSearchInClass={studentSearchInClass}
      setStudentSearchInClass={setStudentSearchInClass}
      filteredStudentsForClass={filteredStudentsForClass}
    />
  );
};

const GlobalLessonQuickCreate: React.FC<QuickCreateChildProps> = ({ onClose, toast }) => {
  const timetableData = useTimetableData({ skipLessons: true, skipStudents: true });
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [, setIsBulkDeleteConfirm] = useState(false);
  const lessonForm = useLessonForm({
    toast,
    loadData: timetableData.loadData,
    selectedIds,
    setSelectedIds,
    lessons: timetableData.lessons,
    classes: timetableData.classes,
    setClasses: timetableData.setClasses,
    setTeachers: timetableData.setTeachers,
    currentDate: new Date(),
    activeClasses: timetableData.activeClasses,
    setIsBulkDeleteConfirm,
  });

  const openedRef = useRef(false);
  const hasShownFormRef = useRef(false);

  useEffect(() => {
    if (timetableData.loading || openedRef.current) return;
    openedRef.current = true;
    void lessonForm.handleOpenCreate();
  }, [timetableData.loading, lessonForm]);

  useEffect(() => {
    if (lessonForm.isFormOpen) {
      hasShownFormRef.current = true;
    } else if (hasShownFormRef.current) {
      onClose();
    }
  }, [lessonForm.isFormOpen, onClose]);

  if (timetableData.loading) return <LoadingOverlay />;

  return (
    <LessonFormModal
      isOpen={lessonForm.isFormOpen}
      editingLesson={lessonForm.editingLesson}
      isSubmitting={lessonForm.isSubmitting}
      isFormDirty={lessonForm.isFormDirty}
      onClose={lessonForm.handleCloseLessonForm}
      onSave={lessonForm.handleSaveLesson}
      recurrenceType={lessonForm.recurrenceType}
      setRecurrenceType={lessonForm.setRecurrenceType}
      repeatStartDate={lessonForm.repeatStartDate}
      setRepeatStartDate={lessonForm.setRepeatStartDate}
      setRepeatStartDateChanged={lessonForm.setRepeatStartDateChanged}
      repeatInterval={lessonForm.repeatInterval}
      setRepeatInterval={lessonForm.setRepeatInterval}
      repeatDays={lessonForm.repeatDays}
      setRepeatDays={lessonForm.setRepeatDays}
      endType={lessonForm.endType}
      setEndType={lessonForm.setEndType}
      repeatUntil={lessonForm.repeatUntil}
      setRepeatUntil={lessonForm.setRepeatUntil}
      repeatCount={lessonForm.repeatCount}
      setRepeatCount={lessonForm.setRepeatCount}
      updateScope={lessonForm.updateScope}
      setUpdateScope={lessonForm.setUpdateScope}
      previewDates={lessonForm.previewDates}
      isPreviewLoading={lessonForm.isPreviewLoading}
      onPreviewRecurrence={lessonForm.handlePreviewRecurrence}
      formData={lessonForm.formData}
      setFormData={lessonForm.setFormData}
      scheduleConflicts={lessonForm.scheduleConflicts}
      conflictLoading={lessonForm.conflictLoading}
      setIsFormDirty={lessonForm.setIsFormDirty}
      activeClasses={timetableData.activeClasses}
      classes={timetableData.classes}
      subjects={timetableData.subjects}
      activeTeachers={timetableData.activeTeachers}
      allTeachers={timetableData.teachers}
      onClassChange={lessonForm.handleClassChange}
      getSubjectColor={timetableData.getSubjectColor}
      classStudents={lessonForm.classStudents}
      loadingStudents={lessonForm.loadingStudents}
      selectedStudentIds={lessonForm.selectedStudentIds}
      setSelectedStudentIds={lessonForm.setSelectedStudentIds}
      studentSearch={lessonForm.studentSearch}
      setStudentSearch={lessonForm.setStudentSearch}
      onSyncStudents={lessonForm.handleSyncStudents}
      confirmDialog={lessonForm.confirmDialog}
      onCloseConfirmDialog={lessonForm.closeConfirmDialog}
    />
  );
};

interface GlobalTeacherCreateProps {
  onClose: () => void;
  toast: (message: any, type?: any) => void;
  dark: boolean;
}

const GlobalTeacherCreate: React.FC<GlobalTeacherCreateProps> = ({ onClose, toast, dark }) => {
  const titleId = useId();
  const [formData, setFormData] = useState({
    full_name: '',
    phone: '',
    email: '',
    teaching_mode: 'both',
    gender: 'male',
    status: 'active',
  });
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!formData.full_name.trim() || saving) return;
    try {
      setSaving(true);
      await api.teachers.create({
        ...formData,
        full_name: formData.full_name.trim(),
        phone: formData.phone.trim() || null,
        email: formData.email.trim() || null,
      });
      toast('Thêm giáo viên mới thành công!', 'success');
      onClose();
    } catch (error: any) {
      toast(error.message || 'Lỗi khi thêm giáo viên', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      disableClose={saving}
      closeOnBackdrop={false}
      ariaLabelledBy={titleId}
      backdropClassName="fixed inset-0 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs overflow-y-auto"
      panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl max-w-xl w-full p-6 space-y-5"
    >
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
        <div>
          <h3 id={titleId} className="text-base font-bold text-slate-900 dark:text-white">Thêm giáo viên mới</h3>
          <p className="text-xs text-slate-400">Mã giáo viên sẽ được tự động sinh</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          aria-label="Đóng hộp thoại thêm giáo viên"
          className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg cursor-pointer disabled:opacity-50"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>
      <form onSubmit={submit} className="space-y-4 text-xs">
        <label className="block space-y-1.5 font-semibold text-slate-700 dark:text-slate-300">
          <span>Họ và tên <span className="text-rose-500">*</span></span>
          <input required autoFocus value={formData.full_name} onChange={(event) => setFormData({ ...formData, full_name: event.target.value })} placeholder="VD: Nguyễn Văn Hưng" className="w-full p-2.5 font-normal bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden" />
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="space-y-1.5 font-semibold text-slate-700 dark:text-slate-300">
            <span>Số điện thoại</span>
            <input value={formData.phone} onChange={(event) => setFormData({ ...formData, phone: event.target.value })} placeholder="VD: 0912345678" className="w-full p-2.5 font-normal bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden" />
          </label>
          <label className="space-y-1.5 font-semibold text-slate-700 dark:text-slate-300">
            <span>Email</span>
            <input type="email" value={formData.email} onChange={(event) => setFormData({ ...formData, email: event.target.value })} placeholder="VD: hung@example.com" className="w-full p-2.5 font-normal bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden" />
          </label>
          <label className="space-y-1.5 font-semibold text-slate-700 dark:text-slate-300">
            <span>Hình thức dạy</span>
            <select value={formData.teaching_mode} onChange={(event) => setFormData({ ...formData, teaching_mode: event.target.value })} className="w-full p-2.5 font-normal bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden">
              <option value="both">Cả Online & Offline</option><option value="online">Chỉ Online</option><option value="offline">Chỉ Offline</option>
            </select>
          </label>
          <label className="space-y-1.5 font-semibold text-slate-700 dark:text-slate-300">
            <span>Giới tính</span>
            <select value={formData.gender} onChange={(event) => setFormData({ ...formData, gender: event.target.value })} className="w-full p-2.5 font-normal bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden">
              <option value="male">Nam</option><option value="female">Nữ</option><option value="other">Khác</option>
            </select>
          </label>
        </div>
        <div className="flex justify-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button type="button" onClick={onClose} disabled={saving} className={`px-4 py-2.5 font-semibold rounded-xl cursor-pointer disabled:opacity-50 ${dark ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-500 hover:bg-slate-100'}`}>Hủy</button>
          <button type="submit" disabled={saving} className="px-5 py-2.5 font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-xl cursor-pointer">{saving ? 'Đang lưu...' : 'Thêm giáo viên'}</button>
        </div>
      </form>
    </Modal>
  );
};
