import { useState, useMemo, useRef, useEffect } from 'react';
import { api } from '../../../api/client';
import { Student, ClassItem, Teacher } from '../../../types';
import { getLocalTodayString } from '../../../utils/dateUtils';
import { matchesVietnameseSearch, normalizeVietnameseSearch } from '../../../utils/vietnameseSearch';

interface UseStudentFormParams {
  toast: any;
  loadData: () => Promise<void>;
  selectedIds: number[];
  setSelectedIds: React.Dispatch<React.SetStateAction<number[]>>;
  classes: ClassItem[];
  classMap: Map<number, ClassItem>;
  getTeachersForClass: (cls?: ClassItem | null) => Teacher[];
  searchQuery: string;
  sortedClasses: ClassItem[];
}

export const useStudentForm = ({
  toast,
  loadData,
  selectedIds,
  setSelectedIds,
  classes: _classes,
  classMap: _classMap,
  getTeachersForClass: _getTeachersForClass,
  searchQuery: _searchQuery,
  sortedClasses,
}: UseStudentFormParams) => {
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isDiscardConfirmOpen, setIsDiscardConfirmOpen] = useState(false);
  const [initialFormSnapshot, setInitialFormSnapshot] = useState<string>('');
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [viewingStudent, setViewingStudent] = useState<Student | null>(null);
  
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);
  const [isBulkDeleteConfirm, setIsBulkDeleteConfirm] = useState(false);

  const [isQuickClassModalOpen, setIsQuickClassModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [quickClassSubmitting, setQuickClassSubmitting] = useState(false);
  const [quickClassData, setQuickClassData] = useState<any>({
    name: '',
    mode: 'online',
    default_fee: '',
    fee_type: 'per_session',
    location: '',
    expected_sessions_month: '',
    start_date: getLocalTodayString(),
    subject_ids: [] as number[],
  });

  const [formData, setFormData] = useState<any>({
    full_name: '',
    birthday: '',
    gender: '',
    grade: '',
    status: 'active',
    father_name: '',
    mother_name: '',
    student_phone: '',
    parent_phone: '',
    parent_name: '',
    parent_zalo_uid: '',
    parent_consent_status: 'unknown',
    parent_preferred_channel: 'zalo',
    email: '',
    address: '',
    enrollment_date: getLocalTodayString(),
    withdrawal_date: '',
    notes: '',
    class_ids: [],
  });

  const [classSearchInForm, setClassSearchInForm] = useState('');
  const mountedRef = useRef(false);
  const formRequestGeneration = useRef(0);
  const mutationGeneration = useRef(0);

  const filteredClassesForForm = useMemo(() => {
    const q = normalizeVietnameseSearch(classSearchInForm);
    if (!q) return sortedClasses;
    return sortedClasses.filter((cls) => {
      const grades = (cls.grades || []).map((g) => String(g));
      const gradeStrings = grades.flatMap((g) => [g, `khối ${g}`, `lớp ${g}`]);
      const matchesName =
        matchesVietnameseSearch(cls.name, q) ||
        matchesVietnameseSearch(cls.code, q);
      const matchesGrade = gradeStrings.some((gStr) => matchesVietnameseSearch(gStr, q));
      return matchesName || matchesGrade;
    });
  }, [sortedClasses, classSearchInForm]);

  const serializeStudentForm = (data: any) =>
    JSON.stringify({
      ...data,
      class_ids: [...(data.class_ids || [])].map(Number).sort((a, b) => a - b),
    });

  const isFormDirty = useMemo(() => {
    if (!isFormOpen || !initialFormSnapshot) return false;
    return serializeStudentForm(formData) !== initialFormSnapshot;
  }, [formData, initialFormSnapshot, isFormOpen]);

  const selectedClassesForForm = useMemo(() => {
    const selectedIdSet = new Set(formData.class_ids || []);
    return sortedClasses.filter((cls) => selectedIdSet.has(cls.id));
  }, [sortedClasses, formData.class_ids]);

  const toggleClassSelect = (classId: number) => {
    setFormData((prev: any) => {
      const current = prev.class_ids || [];
      if (current.includes(classId)) {
        return { ...prev, class_ids: current.filter((id: number) => id !== classId) };
      } else {
        return { ...prev, class_ids: [...current, classId] };
      }
    });
  };

  const handleSelectAllClasses = () => {
    const ids = filteredClassesForForm.map((c) => c.id);
    setFormData((prev: any) => {
      const current = new Set(prev.class_ids || []);
      ids.forEach((id) => current.add(id));
      return { ...prev, class_ids: Array.from(current) };
    });
  };

  const handleDeselectAllClasses = () => {
    const idsToDrop = new Set(filteredClassesForForm.map((c) => c.id));
    setFormData((prev: any) => {
      const current = prev.class_ids || [];
      return { ...prev, class_ids: current.filter((id: number) => !idsToDrop.has(id)) };
    });
  };

  const handleOpenCreate = () => {
    formRequestGeneration.current += 1;
    setEditingStudent(null);
    const nextData = {
      full_name: '',
      birthday: '',
      gender: '',
      grade: '',
      status: 'active',
      father_name: '',
      mother_name: '',
      student_phone: '',
      parent_phone: '',
      parent_name: '',
      parent_zalo_uid: '',
      parent_consent_status: 'unknown',
      parent_preferred_channel: 'zalo',
      email: '',
      address: '',
      enrollment_date: getLocalTodayString(),
      withdrawal_date: '',
      notes: '',
      class_ids: [],
    };
    setFormData(nextData);
    setInitialFormSnapshot(serializeStudentForm(nextData));
    setIsDiscardConfirmOpen(false);
    setClassSearchInForm('');
    setIsFormOpen(true);
  };

  const handleOpenEdit = (student: Student) => {
    formRequestGeneration.current += 1;
    setEditingStudent(student);
    const nextData = {
      ...student,
      full_name: student.full_name ?? '',
      father_name: student.father_name ?? '',
      mother_name: student.mother_name ?? '',
      student_phone: student.student_phone ?? '',
      parent_phone: student.parent_phone ?? '',
      parent_name: student.parent_name ?? '',
      parent_zalo_uid: student.parent_zalo_uid ?? '',
      parent_consent_status: student.parent_consent_status ?? 'unknown',
      parent_preferred_channel: student.parent_preferred_channel ?? 'zalo',
      email: student.email ?? '',
      address: student.address ?? '',
      notes: student.notes ?? '',
      birthday: student.birthday ? student.birthday.slice(0, 10) : '',
      enrollment_date: student.enrollment_date ? student.enrollment_date.slice(0, 10) : '',
      withdrawal_date: student.withdrawal_date ? student.withdrawal_date.slice(0, 10) : '',
      class_ids: student.class_ids || [],
    };
    setFormData(nextData);
    setInitialFormSnapshot(serializeStudentForm(nextData));
    setIsDiscardConfirmOpen(false);
    setClassSearchInForm('');
    setIsFormOpen(true);
  };

  const closeFormImmediately = () => {
    formRequestGeneration.current += 1;
    setIsDiscardConfirmOpen(false);
    setIsFormOpen(false);
  };

  const handleCloseForm = () => {
    if (isFormDirty && !submitting) {
      setIsDiscardConfirmOpen(true);
      return;
    }
    closeFormImmediately();
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const trimmedName = String(formData.full_name || '').trim();
    if (!trimmedName) {
      toast('Họ và tên học sinh không được để trống', 'error');
      return;
    }

    const phonePattern = /^\+?[0-9][0-9\s.()-]{7,19}$/;
    for (const [label, raw] of [
      ['SĐT Phụ huynh', formData.parent_phone],
      ['SĐT Học sinh', formData.student_phone],
    ] as const) {
      const val = String(raw || '').trim();
      if (val) {
        const digits = val.replace(/\D/g, '');
        if (!phonePattern.test(val) || digits.length < 9 || digits.length > 15) {
          toast(`${label} không hợp lệ (cần từ 9 đến 15 chữ số)`, 'error');
          return;
        }
      }
    }

    if (
      formData.enrollment_date &&
      formData.withdrawal_date &&
      formData.withdrawal_date < formData.enrollment_date
    ) {
      toast('Ngày nghỉ học không được nhỏ hơn ngày nhập học', 'error');
      return;
    }

    const payload = {
      ...formData,
      full_name: trimmedName,
      status: formData.status || 'active',
    };

    const requestGeneration = ++formRequestGeneration.current;
    setSubmitting(true);
    try {
      if (editingStudent) {
        await api.students.update(editingStudent.id, payload);
        if (!mountedRef.current || requestGeneration !== formRequestGeneration.current) return;
        toast('Đã cập nhật học sinh thành công!', 'success');
      } else {
        await api.students.create(payload);
        if (!mountedRef.current || requestGeneration !== formRequestGeneration.current) return;
        toast('Đã thêm học sinh thành công!', 'success');
      }
      if (!mountedRef.current || requestGeneration !== formRequestGeneration.current) return;
      setIsFormOpen(false);
      loadData();
    } catch (err: any) {
      if (mountedRef.current && requestGeneration === formRequestGeneration.current) {
        toast(err.message || 'Lỗi khi lưu học sinh', 'error');
      }
    } finally {
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  const handleQuickCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (quickClassSubmitting) return;
    const trimmedClassName = String(quickClassData.name || '').trim();
    if (!trimmedClassName) {
      toast('Tên lớp học không được để trống', 'error');
      return;
    }
    if (!Array.isArray(quickClassData.subject_ids) || quickClassData.subject_ids.length === 0) {
      toast('Vui lòng chọn ít nhất 1 môn học cho lớp mới', 'error');
      return;
    }
    if (quickClassData.default_fee === '' || quickClassData.default_fee === null || quickClassData.default_fee === undefined) {
      toast('Học phí mặc định không được để trống', 'error');
      return;
    }
    const feeNum = Number(quickClassData.default_fee);
    if (isNaN(feeNum)) {
      toast('Học phí mặc định phải là số hợp lệ', 'error');
      return;
    }
    if (feeNum <= 0) {
      toast('Học phí mặc định phải lớn hơn 0', 'error');
      return;
    }

    let sessionsMonth: number | null = null;
    if (quickClassData.expected_sessions_month !== '' && quickClassData.expected_sessions_month !== null && quickClassData.expected_sessions_month !== undefined) {
      const val = Number(quickClassData.expected_sessions_month);
      if (isNaN(val) || !Number.isInteger(val)) {
        toast('Số buổi học/tháng phải là số nguyên', 'error');
        return;
      }
      if (val < 0) {
        toast('Số buổi học/tháng không được là số âm', 'error');
        return;
      }
      sessionsMonth = val;
    }

    const requestGeneration = ++mutationGeneration.current;
    setQuickClassSubmitting(true);
    try {
      const payload: any = {
        ...quickClassData,
        name: trimmedClassName,
        mode: quickClassData.mode || 'online',
        fee_type: quickClassData.fee_type || 'per_session',
        default_fee: feeNum,
        location: quickClassData.location && String(quickClassData.location).trim() ? String(quickClassData.location).trim() : null,
        status: 'active',
        expected_sessions_month: sessionsMonth,
        subject_ids: quickClassData.subject_ids,
      };
      delete payload.end_date;

      const newClass = await api.classes.create(payload);
      if (!mountedRef.current || requestGeneration !== mutationGeneration.current) return;
      toast(`Đã tạo lớp ${newClass.name} thành công!`, 'success');
      
      setFormData((prev: any) => ({
        ...prev,
        class_ids: [...(prev.class_ids || []), newClass.id],
      }));
      setQuickClassData({
        name: '',
        mode: 'online',
        default_fee: '',
        fee_type: 'per_session',
        location: '',
        expected_sessions_month: '',
        start_date: getLocalTodayString(),
        subject_ids: [],
      });
      setIsQuickClassModalOpen(false);
      loadData(); // To fetch the newly created class
    } catch (err: any) {
      if (mountedRef.current && requestGeneration === mutationGeneration.current) {
        toast(err.message || 'Lỗi khi tạo lớp mới', 'error');
      }
    } finally {
      if (mountedRef.current) {
        setQuickClassSubmitting(false);
      }
    }
  };

  const handleDelete = async (id: number) => {
    const requestGeneration = ++mutationGeneration.current;
    try {
      await api.students.delete(id);
      if (!mountedRef.current || requestGeneration !== mutationGeneration.current) return;
      toast('Đã chuyển học sinh vào Thùng rác!', 'success');
      setSelectedIds((prev) => prev.filter((i) => i !== id));
      loadData();
    } catch (err: any) {
      if (mountedRef.current && requestGeneration === mutationGeneration.current) {
        toast(err.message || 'Lỗi khi xóa học sinh', 'error');
      }
    }
  };

  const handleBulkDelete = async () => {
    const requestGeneration = ++mutationGeneration.current;
    try {
      await api.students.bulkDelete(selectedIds);
      if (!mountedRef.current || requestGeneration !== mutationGeneration.current) return;
      toast(`Đã chuyển ${selectedIds.length} học sinh vào Thùng rác!`, 'success');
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
    };
  }, []);

  return {
    isFormOpen, setIsFormOpen,
    isDiscardConfirmOpen, setIsDiscardConfirmOpen,
    closeFormImmediately,
    editingStudent, setEditingStudent,
    viewingStudent, setViewingStudent,
    deleteConfirmId, setDeleteConfirmId,
    isBulkDeleteConfirm, setIsBulkDeleteConfirm,
    isQuickClassModalOpen, setIsQuickClassModalOpen,
    quickClassData, setQuickClassData,
    submitting,
    quickClassSubmitting,
    formData, setFormData,
    classSearchInForm, setClassSearchInForm,
    filteredClassesForForm,
    selectedClassesForForm,
    handleOpenCreate,
    handleOpenEdit,
    handleCloseForm,
    handleSaveForm,
    handleQuickCreateClass,
    handleDelete,
    handleBulkDelete,
    handleSelectAllClasses,
    handleDeselectAllClasses,
    toggleClassSelect,
  };
};
