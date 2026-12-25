import { useState, useMemo, useRef, useEffect } from 'react';
import { api } from '../../../api/client';
import { ClassItem, Student, Teacher, Subject } from '../../../types';
import { parseApiError } from '../../../utils/errorHandler';
import { CapacityConflictInfo, extractCapacityConflict } from '../../../utils/parentContact';

import { parseDateToISO } from '../../../utils/formatters';
import { getLocalTodayString } from '../../../utils/dateUtils';

interface UseClassFormParams {
  toast: any;
  loadData: () => Promise<void>;
  loadStudents: () => Promise<void>;
  classes: ClassItem[];
  selectedIds: number[];
  setSelectedIds: React.Dispatch<React.SetStateAction<number[]>>;
  subjects: Subject[];
  teachers: Teacher[];
  setStudentSearchInClass: (v: string) => void;
}

export const useClassForm = ({
  toast,
  loadData,
  loadStudents,
  classes,
  selectedIds,
  setSelectedIds,
  subjects: _subjects,
  teachers,
  setStudentSearchInClass
}: UseClassFormParams) => {
  const [initialForm, setInitialForm] = useState<any>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassItem | null>(null);
  const [viewingClass, setViewingClass] = useState<ClassItem | null>(null);
  const [classStudents, setClassStudents] = useState<Student[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);
  const [isBulkDeleteConfirm, setIsBulkDeleteConfirm] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formErrorMessage, setFormErrorMessage] = useState<string | null>(null);
  const [capacityConflict, setCapacityConflict] = useState<CapacityConflictInfo | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const mountedRef = useRef(false);
  const formRequestGeneration = useRef(0);
  const mutationGeneration = useRef(0);
  const detailRequestGeneration = useRef(0);

  // Form fields
  const [formData, setFormData] = useState<any>({
    name: '',
    mode: 'online',
    status: 'active',
    default_fee: '',
    fee_type: 'per_session',
    expected_sessions_month: '',
    max_students: '',
    start_date: getLocalTodayString(),
    location: '',
    online_link: '',
    notes: '',
    grades: [8],
    subject_ids: [],
    teacher_ids: [],
    student_ids: [],
  });

  const duplicateClassName = useMemo(() => {
    const normalizedName = String(formData.name || '').trim().toLocaleLowerCase('vi-VN');
    if (!normalizedName) return null;
    return classes.find((candidate) =>
      !candidate.deleted_at &&
      candidate.id !== editingClass?.id &&
      String(candidate.name || '').trim().toLocaleLowerCase('vi-VN') === normalizedName,
    ) || null;
  }, [classes, editingClass?.id, formData.name]);

  const isFormReallyDirty = useMemo(() => {
    if (!editingClass) {
      return Boolean(
        (formData.name && formData.name.trim().length > 0) ||
        String(formData.default_fee ?? '').trim().length > 0 ||
        String(formData.expected_sessions_month ?? '').trim().length > 0 ||
        String(formData.max_students ?? '').trim().length > 0 ||
        (formData.location && formData.location.trim().length > 0) ||
        (formData.online_link && formData.online_link.trim().length > 0) ||
        (formData.notes && formData.notes.trim().length > 0) ||
        (formData.subject_ids && formData.subject_ids.length > 0) ||
        (formData.teacher_ids && formData.teacher_ids.length > 0) ||
        (formData.student_ids && formData.student_ids.length > 0)
      );
    }
    const init = initialForm;
    if (!init) return false;

    if ((formData.name || '').trim() !== (init.name || '').trim()) return true;
    if ((formData.mode || 'online') !== (init.mode || 'online')) return true;
    if ((formData.status || 'active') !== (init.status || 'active')) return true;
    if (String(formData.default_fee ?? '') !== String(init.default_fee ?? '')) return true;
    if ((formData.fee_type || 'per_session') !== (init.fee_type || 'per_session')) return true;
    if (String(formData.expected_sessions_month ?? '') !== String(init.expected_sessions_month ?? '')) return true;
    if (String(formData.max_students ?? '') !== String(init.max_students ?? '')) return true;
    if ((formData.start_date || '') !== (init.start_date || '')) return true;
    if ((formData.location || '').trim() !== (init.location || '').trim()) return true;
    if ((formData.online_link || '').trim() !== (init.online_link || '').trim()) return true;
    if ((formData.notes || '').trim() !== (init.notes || '').trim()) return true;

    const curGrades = [...(formData.grades || [])].map(Number).sort((a, b) => a - b).join(',');
    const initGrades = [...(init.grades || [])].map(Number).sort((a, b) => a - b).join(',');
    if (curGrades !== initGrades) return true;

    const curSubjects = [...(formData.subject_ids || [])].map(Number).sort((a, b) => a - b).join(',');
    const initSubjects = [...(init.subject_ids || [])].map(Number).sort((a, b) => a - b).join(',');
    if (curSubjects !== initSubjects) return true;

    const curTeachers = [...(formData.teacher_ids || [])].map(Number).sort((a, b) => a - b).join(',');
    const initTeachers = [...(init.teacher_ids || [])].map(Number).sort((a, b) => a - b).join(',');
    if (curTeachers !== initTeachers) return true;

    const curStudents = [...(formData.student_ids || [])].map(Number).sort((a, b) => a - b).join(',');
    const initStudents = [...(init.student_ids || [])].map(Number).sort((a, b) => a - b).join(',');
    if (curStudents !== initStudents) return true;

    return false;
  }, [formData, editingClass, initialForm]);

  const isFormDirty = isFormReallyDirty;
  const setIsFormDirty = (_val: boolean) => {};

  const handleOpenCreate = async () => {
    const requestGeneration = ++formRequestGeneration.current;
    setEditingClass(null);
    setStudentSearchInClass('');
    setFieldErrors({});
    setFormErrorMessage(null);
    await loadStudents();
    if (!mountedRef.current || requestGeneration !== formRequestGeneration.current) return;
    const initData = {
      name: '',
      mode: 'online',
      status: 'active',
      default_fee: '',
      fee_type: 'per_session',
      expected_sessions_month: '',
      max_students: '',
      start_date: getLocalTodayString(),
      location: '',
      online_link: '',
      notes: '',
      grades: [8],
      // Do not silently choose the first subject. The class creator must make
      // an explicit choice, while existing classes keep their saved subject.
      subject_ids: [],
      teacher_ids: teachers.length > 0 ? [teachers[0].id] : [],
      student_ids: [],
    };
    setInitialForm(initData);
    setFormData(initData);
    setIsFormOpen(true);
  };

  const handleOpenEdit = async (c: ClassItem) => {
    const requestGeneration = ++formRequestGeneration.current;
    setEditingClass(c);
    setStudentSearchInClass('');
    setFieldErrors({});
    setFormErrorMessage(null);
    await loadStudents();
    if (!mountedRef.current || requestGeneration !== formRequestGeneration.current) return;
    let initialStudentIds: number[] = c.student_ids || [];
    try {
      const enrolled = await api.classes.getStudents(c.id);
      if (enrolled && Array.isArray(enrolled)) {
        initialStudentIds = enrolled.map((s: any) => s.id);
      }
    } catch (err) {
      console.error(err);
    }
    if (!mountedRef.current || requestGeneration !== formRequestGeneration.current) return;
    const initData = {
      name: (c.name || '').trim(),
      mode: c.mode || 'offline',
      status: c.status || 'active',
      default_fee: c.default_fee !== undefined && c.default_fee !== null ? Number(c.default_fee) : '',
      fee_type: c.fee_type || 'monthly',
      expected_sessions_month: c.expected_sessions_month !== undefined && c.expected_sessions_month !== null ? c.expected_sessions_month : '',
      max_students: c.max_students !== undefined && c.max_students !== null ? c.max_students : '',
      start_date: c.start_date || getLocalTodayString(),
      end_date: c.end_date || undefined,
      location: (c.location || '').trim(),
      online_link: (c.online_link || '').trim(),
      notes: (c.notes || '').trim(),
      grades: [...(c.grades || [8])].map(Number).sort((a, b) => a - b),
      subject_ids: [...(c.subject_ids || [])].map(Number).sort((a, b) => a - b),
      teacher_ids: [...(c.teacher_ids || [])].map(Number).sort((a, b) => a - b),
      student_ids: [...initialStudentIds].map(Number).sort((a, b) => a - b),
    };
    setInitialForm(initData);
    setFormData(initData);
    setIsFormOpen(true);
  };

  const [isDiscardConfirmOpen, setIsDiscardConfirmOpen] = useState(false);

  const closeFormImmediately = () => {
    formRequestGeneration.current += 1;
    setIsDiscardConfirmOpen(false);
    setIsFormOpen(false);
    setEditingClass(null);
    setInitialForm(null);
    setFieldErrors({});
    setFormErrorMessage(null);
  };

  const handleCloseForm = () => {
    if (isFormReallyDirty) {
      setIsDiscardConfirmOpen(true);
      return;
    }
    closeFormImmediately();
  };

  const submitClassForm = async (forceOverCapacity = false) => {
    const requestGeneration = ++formRequestGeneration.current;
    setFieldErrors({});
    setFormErrorMessage(null);
    setCapacityConflict(null);

    // Check if editing and no changes were made
    if (editingClass && !isFormReallyDirty) {
      toast('Không có thay đổi để lưu', 'info');
      return;
    }

    const errors: Record<string, string> = {};
    if (!formData.name || !formData.name.trim()) {
      errors.name = 'Vui lòng nhập tên lớp học';
    } else {
      if (duplicateClassName) {
        errors.name = `Tên lớp học "${String(formData.name).trim()}" đã tồn tại. Vui lòng chọn tên khác.`;
      }
    }

    if (!formData.subject_ids || formData.subject_ids.length === 0) {
      errors.subject_ids = 'Vui lòng chọn môn học cho lớp';
    }

    if (formData.default_fee === '' || formData.default_fee === null || formData.default_fee === undefined) {
      errors.default_fee = 'Học phí mặc định không được để trống';
    } else {
      const feeNum = Number(formData.default_fee);
      if (isNaN(feeNum)) {
        errors.default_fee = 'Học phí mặc định phải là số hợp lệ';
      } else if (feeNum <= 0) {
        errors.default_fee = 'Học phí mặc định phải lớn hơn 0';
      }
    }

    if (formData.expected_sessions_month !== '' && formData.expected_sessions_month !== null && formData.expected_sessions_month !== undefined) {
      const val = Number(formData.expected_sessions_month);
      if (isNaN(val) || !Number.isInteger(val)) {
        errors.expected_sessions_month = 'Số buổi học/tháng phải là số nguyên';
      } else if (val < 0) {
        errors.expected_sessions_month = 'Số buổi học/tháng không được là số âm';
      }
    }

    let maxStudentsVal: number | null = null;
    if (formData.max_students !== '' && formData.max_students !== null && formData.max_students !== undefined) {
      const val = Number(formData.max_students);
      if (isNaN(val) || !Number.isInteger(val) || val < 1) {
        errors.max_students = 'Sĩ số tối đa phải là số nguyên lớn hơn 0';
      } else {
        maxStudentsVal = val;
      }
    }

    let parsedStartDate: string | null = null;
    if (formData.start_date && String(formData.start_date).trim()) {
      parsedStartDate = parseDateToISO(String(formData.start_date));
      if (!parsedStartDate) {
        errors.start_date = 'Ngày bắt đầu phải có định dạng hợp lệ (dd/mm/yyyy hoặc yyyy-mm-dd)';
      }
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      const firstError = Object.values(errors)[0];
      setFormErrorMessage(firstError);
      toast(firstError, 'error');
      return;
    }

    let sessionsMonth: number | null = null;
    if (formData.expected_sessions_month !== '' && formData.expected_sessions_month !== null && formData.expected_sessions_month !== undefined) {
      sessionsMonth = Number(formData.expected_sessions_month);
    }

    const payload: any = {
      ...formData,
      mode: formData.mode || 'online',
      fee_type: formData.fee_type || 'per_session',
      default_fee: Number(formData.default_fee),
      location: formData.location && String(formData.location).trim() ? String(formData.location).trim() : null,
      start_date: parsedStartDate,
      expected_sessions_month: sessionsMonth,
      max_students: maxStudentsVal,
      force_over_capacity: forceOverCapacity,
    };

    if (editingClass) {
      if (editingClass.end_date) {
        payload.end_date = editingClass.end_date;
      } else {
        delete payload.end_date;
      }
    } else {
      delete payload.end_date;
    }

    try {
      setSubmitting(true);
      if (editingClass) {
        await api.classes.update(editingClass.id, payload);
        if (!mountedRef.current || requestGeneration !== formRequestGeneration.current) return;
        toast('Cập nhật lớp học thành công!', 'success');
      } else {
        await api.classes.create(payload);
        if (!mountedRef.current || requestGeneration !== formRequestGeneration.current) return;
        toast('Tạo lớp học mới thành công!', 'success');
      }
      if (!mountedRef.current || requestGeneration !== formRequestGeneration.current) return;
      setIsFormOpen(false);
      setEditingClass(null);
      setInitialForm(null);
      setFieldErrors({});
      setFormErrorMessage(null);
      setCapacityConflict(null);
      loadData();
    } catch (err: any) {
      if (!mountedRef.current || requestGeneration !== formRequestGeneration.current) return;
      const conflict = extractCapacityConflict(err);
      if (conflict) {
        setCapacityConflict(conflict);
        return;
      }
      const parsed = parseApiError(err);
      setFieldErrors(parsed.fieldErrors);
      setFormErrorMessage(parsed.message);
      toast(parsed.message, 'error');
    } finally {
      if (mountedRef.current && requestGeneration === formRequestGeneration.current) {
        setSubmitting(false);
      }
    }
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitClassForm(false);
  };

  const confirmSaveOverCapacity = async () => {
    await submitClassForm(true);
  };

  const handleViewDetail = async (c: ClassItem) => {
    const requestGeneration = ++detailRequestGeneration.current;
    setViewingClass(c);
    try {
      setLoadingStudents(true);
      const res = await api.classes.getStudents(c.id);
      if (!mountedRef.current || requestGeneration !== detailRequestGeneration.current) return;
      setClassStudents(res || []);
    } catch {
      if (!mountedRef.current || requestGeneration !== detailRequestGeneration.current) return;
      setClassStudents([]);
    } finally {
      if (mountedRef.current && requestGeneration === detailRequestGeneration.current) {
        setLoadingStudents(false);
      }
    }
  };

  const handleDelete = async (id: number) => {
    const requestGeneration = ++mutationGeneration.current;
    try {
      await api.classes.delete(id);
      if (!mountedRef.current || requestGeneration !== mutationGeneration.current) return;
      toast('Đã chuyển lớp học vào Thùng rác!', 'success');
      setSelectedIds((prev) => prev.filter((i) => i !== id));
      loadData();
    } catch (err: any) {
      if (mountedRef.current && requestGeneration === mutationGeneration.current) {
        toast(err.message || 'Lỗi khi xóa lớp học', 'error');
      }
    }
  };

  const handleBulkDelete = async () => {
    const requestGeneration = ++mutationGeneration.current;
    try {
      await api.classes.bulkDelete(selectedIds);
      if (!mountedRef.current || requestGeneration !== mutationGeneration.current) return;
      toast(`Đã chuyển ${selectedIds.length} lớp học vào Thùng rác!`, 'success');
      setSelectedIds([]);
      loadData();
    } catch (err: any) {
      if (mountedRef.current && requestGeneration === mutationGeneration.current) {
        toast(err.message || 'Lỗi khi xóa hàng loạt', 'error');
      }
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      formRequestGeneration.current += 1;
      mutationGeneration.current += 1;
      detailRequestGeneration.current += 1;
    };
  }, []);

  const formatMoney = (val: number) => {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val || 0);
  };

  const statusBadges: Record<string, { label: string; class: string }> = {
    active: { label: 'Đang hoạt động', class: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' },
    paused: { label: 'Tạm dừng', class: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
    ended: { label: 'Đã kết thúc', class: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300' },
    archived: { label: 'Đã lưu trữ', class: 'bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300' },
  };


  return {
    isFormOpen, setIsFormOpen,
    isDiscardConfirmOpen, setIsDiscardConfirmOpen,
    closeFormImmediately,
    editingClass, setEditingClass,
    viewingClass, setViewingClass,
    classStudents, setClassStudents,
    loadingStudents, setLoadingStudents,
    deleteConfirmId, setDeleteConfirmId,
    isBulkDeleteConfirm, setIsBulkDeleteConfirm,
    fieldErrors, setFieldErrors,
    formErrorMessage, setFormErrorMessage,
    capacityConflict, setCapacityConflict,
    confirmSaveOverCapacity,
    submitting, setSubmitting,
    formData, setFormData,
    duplicateClassName,
    isFormReallyDirty,
    isFormDirty, setIsFormDirty,
    handleOpenCreate,
    handleOpenEdit,
    handleCloseForm,
    handleSaveForm,
    handleViewDetail,
    handleDelete,
    handleBulkDelete,
    formatMoney,
    statusBadges,
  };
};
