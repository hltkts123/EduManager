import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Phone, Mail, Edit2, Trash2, Eye, UserCheck } from 'lucide-react';
import { api } from '../api/client';
import { Teacher, Subject, TeacherSummary } from '../types';
import { ViewType } from '../components/ViewSwitcher';
import { BulkToolbar } from '../components/BulkToolbar';
import { ConfirmModal } from '../components/ConfirmModal';
import { EntityEmptyState } from '../components/EntityEmptyState';
import { KpiSummaryStrip } from '../components/KpiSummaryStrip';
import { PaginationBar } from '../components/PaginationBar';
import { useToast } from '../components/useToast';
import { fetchAllPages } from '../utils/pagination';
import { SUBJECT_COLOR_PALETTE } from '../utils/subjectColors';
import { matchesVietnameseSearch, normalizeVietnameseSearch } from '../utils/vietnameseSearch';
import { ImportModal, FieldDefinition } from '../components/ImportModal';
import { useRowSelection } from '../hooks/useRowSelection';
import { useServerPagination } from '../hooks/useServerPagination';
import { usePermissions } from '../utils/permissions';
import { setStorageItem } from '../utils/safeStorage';
import { useSavedViews } from '../hooks/useSavedViews';
import { EntityToolbar } from '../components/EntityToolbar';
import { MultiSelectSection } from '../components/MultiSelectFilter';
import { SortDirection, SortOption } from '../components/SortDropdown';
import { ResizableTableHeader } from '../components/ResizableTableHeader';
import { useColumnOrder } from '../hooks/useColumnOrder';
import { useColumnWidths, useTableContainerWidth } from '../hooks/useColumnWidths';
import { TeacherFormModal } from '../features/teachers/components/TeacherFormModal';
import { TeacherDetailModal } from '../features/teachers/components/TeacherDetailModal';
import {
  ENTITY_COLUMN_ORDER_STORAGE_KEYS,
  ENTITY_PROPERTY_STORAGE_KEYS,
  TEACHER_PROPERTY_DEFINITIONS,
  TeacherPropertyKey,
  loadEntityProperties,
} from '../utils/entityPropertyVisibility';

const teacherImportFields: FieldDefinition[] = [
  { key: 'full_name', label: 'Họ và tên', required: true, aliases: ['họ tên', 'tên giáo viên', 'name', 'full name', 'giáo viên'] },
  { key: 'phone', label: 'Số điện thoại', aliases: ['sđt', 'điện thoại', 'phone', 'mobile'] },
  { key: 'email', label: 'Email', aliases: ['email', 'thư điện tử', 'mail'] },
  { key: 'teaching_mode', label: 'Hình thức', aliases: ['hình thức', 'mode', 'online/offline'] },
  { key: 'birthday', label: 'Ngày sinh', type: 'date', aliases: ['ngày sinh', 'sinh nhật', 'dob', 'birthday'] },
  { key: 'gender', label: 'Giới tính', aliases: ['giới tính', 'gender', 'phái'] },
  { key: 'notes', label: 'Ghi chú', aliases: ['ghi chú', 'notes', 'nhận xét'] },
];

const TEACHER_PROPERTY_KEYS: TeacherPropertyKey[] = TEACHER_PROPERTY_DEFINITIONS.map((property) => property.key);
const DEFAULT_TEACHER_PROPERTIES: TeacherPropertyKey[] = ['code', 'name', 'phone', 'email', 'mode', 'status'];
type TeacherTableColumnKey = 'select' | TeacherPropertyKey | 'actions';
const TEACHER_TABLE_COLUMN_WIDTHS: Record<TeacherTableColumnKey, number> = {
  select: 48,
  code: 105,
  name: 220,
  phone: 160,
  email: 220,
  subjects: 180,
  grades: 140,
  mode: 150,
  status: 130,
  actions: 112,
};
const TEACHER_TABLE_COLUMN_WIDTH_STORAGE_KEY = 'edumanager.teachers.table-column-widths.v2';
type TeacherSortField = 'code' | 'name' | 'status';
const TEACHER_SORT_OPTIONS: SortOption<TeacherSortField>[] = [
  {
    key: 'code',
    label: 'Mã giáo viên',
    ascShort: 'A → Z',
    descShort: 'Z → A',
    ascLabel: 'A → Z (Tăng dần)',
    descLabel: 'Z → A (Giảm dần)',
  },
  {
    key: 'name',
    label: 'Họ và tên',
    ascShort: 'A → Z',
    descShort: 'Z → A',
    ascLabel: 'A → Z (Tăng dần)',
    descLabel: 'Z → A (Giảm dần)',
  },
  {
    key: 'status',
    label: 'Trạng thái',
    ascShort: 'A → Z',
    descShort: 'Z → A',
    ascLabel: 'A → Z (Tăng dần)',
    descLabel: 'Z → A (Giảm dần)',
  },
];

export const Teachers: React.FC = () => {
  const { toast } = useToast();
  const { canImport, user } = usePermissions();
  const canManageTeachers = user?.role === 'admin';
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [summary, setSummary] = useState<TeacherSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  // View state
  const [currentView, setCurrentView] = useState<ViewType>('table');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [onlineOnlyFilter, setOnlineOnlyFilter] = useState(false);
  const [sortField, setSortField] = useState<TeacherSortField | null>('name');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [visibleProperties, setVisibleProperties] = useState<TeacherPropertyKey[]>(() => loadEntityProperties(
    ENTITY_PROPERTY_STORAGE_KEYS.teachers,
    TEACHER_PROPERTY_KEYS,
    DEFAULT_TEACHER_PROPERTIES,
  ));

  useEffect(() => {
    setStorageItem(ENTITY_PROPERTY_STORAGE_KEYS.teachers, JSON.stringify(visibleProperties));
  }, [visibleProperties]);

  const { orderedVisibleProperties, getDragProps, dragClassName } = useColumnOrder(
    ENTITY_COLUMN_ORDER_STORAGE_KEYS.teachers,
    TEACHER_PROPERTY_KEYS,
    visibleProperties,
  );
  const { getWidth: getStoredWidth, startResize } = useColumnWidths(TEACHER_TABLE_COLUMN_WIDTH_STORAGE_KEY, TEACHER_TABLE_COLUMN_WIDTHS);
  const visibleColumnKeys: TeacherTableColumnKey[] = ['select', ...orderedVisibleProperties, 'actions'];
  const baseTableWidth = visibleColumnKeys.reduce((total, key) => total + getStoredWidth(key), 0);
  const { containerRef, containerWidth } = useTableContainerWidth();
  const widthScale = containerWidth > 0 && baseTableWidth > 0 ? containerWidth / baseTableWidth : 1;
  const getWidth = (key: TeacherTableColumnKey) => getStoredWidth(key) * widthScale;
  const getResizeCompanionKey = (key: TeacherTableColumnKey): TeacherTableColumnKey | undefined => {
    const index = visibleColumnKeys.indexOf(key);
    if (index === -1) return undefined;
    return visibleColumnKeys[index + 1] ?? visibleColumnKeys[index - 1];
  };
  const startColumnResize = (key: TeacherTableColumnKey, event: React.PointerEvent<HTMLElement>) => (
    startResize(key, event, undefined, getResizeCompanionKey(key), widthScale)
  );

  // Selection state
  const {
    selectedIds,
    setSelectedIds,
    handleRowClick,
    handleSelectAll,
    isAllSelected,
    isSomeSelected,
  } = useRowSelection<Teacher>();

  // Modal state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isDiscardConfirmOpen, setIsDiscardConfirmOpen] = useState(false);
  const [initialFormSnapshot, setInitialFormSnapshot] = useState<string>('');
  const [editingTeacher, setEditingTeacher] = useState<Teacher | null>(null);
  const [viewingTeacher, setViewingTeacher] = useState<Teacher | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);
  const [isBulkDeleteConfirm, setIsBulkDeleteConfirm] = useState(false);
  const [pendingBulkStatus, setPendingBulkStatus] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form fields
  const [formData, setFormData] = useState<any>({
    full_name: '',
    phone: '',
    email: '',
    birthday: '',
    gender: 'male',
    teaching_mode: 'both',
    status: 'active',
    calendar_color: SUBJECT_COLOR_PALETTE[0],
    hourly_rate: '',
    notes: '',
    subject_ids: [],
    grades: [6, 7, 8, 9],
  });

  const [subjectFilterText, setSubjectFilterText] = useState('');
  const mountedRef = useRef(false);
  const dataRequestGeneration = useRef(0);
  const formRequestGeneration = useRef(0);
  const mutationGeneration = useRef(0);

  const filteredModalSubjects = useMemo(() => {
    const q = normalizeVietnameseSearch(subjectFilterText);
    if (!q) return subjects;
    return subjects.filter((s) => matchesVietnameseSearch(s.name, q));
  }, [subjects, subjectFilterText]);

  const serializeTeacherForm = (data: any) =>
    JSON.stringify({
      ...data,
      subject_ids: [...(data.subject_ids || [])].map(Number).sort((a, b) => a - b),
      grades: [...(data.grades || [])].map(Number).sort((a, b) => a - b),
    });

  const isFormDirty = useMemo(() => {
    if (!isFormOpen || !initialFormSnapshot) return false;
    return serializeTeacherForm(formData) !== initialFormSnapshot;
  }, [formData, initialFormSnapshot, isFormOpen]);

  const paginationResetKey = useMemo(
    () => JSON.stringify([searchQuery, selectedStatuses, onlineOnlyFilter, sortField, sortDirection]),
    [searchQuery, selectedStatuses, onlineOnlyFilter, sortField, sortDirection],
  );
  const {
    page,
    setPage,
    pageSize,
    setPageSize,
    totalItems,
    setTotalItems,
    totalPages,
    skip,
    startIndex,
    endIndex,
  } = useServerPagination(paginationResetKey, 25);

  const loadReferenceData = useCallback(async () => {
    try {
      const [allSubjects, summaryRes] = await Promise.all([
        fetchAllPages(({ skip: s, limit: l }) => api.subjects.list({ skip: s, limit: l })),
        api.teachers.summary().catch(() => null),
      ]);
      if (!mountedRef.current) return;
      setSubjects(allSubjects);
      if (summaryRes) setSummary(summaryRes);
    } catch {
      // Keep UI usable even if reference refresh fails silently
    }
  }, []);

  const loadData = useCallback(async () => {
    const requestGeneration = ++dataRequestGeneration.current;
    try {
      if (!mountedRef.current) return;
      setLoading(true);
      setError(null);
      const isBoard = currentView === 'board';
      const backendSortBy = sortField === 'name' ? 'full_name' : sortField || undefined;
      const [res, summaryRes] = await Promise.all([
        api.teachers.list({
          skip: isBoard ? 0 : skip,
          limit: isBoard ? 200 : pageSize,
          search: searchQuery.trim() || undefined,
          statuses: selectedStatuses.length > 0 ? selectedStatuses : undefined,
          teaching_modes: onlineOnlyFilter ? ['online', 'both'] : undefined,
          sort_by: backendSortBy,
          sort_order: sortDirection,
        }),
        api.teachers.summary().catch(() => null),
      ]);
      if (!mountedRef.current || requestGeneration !== dataRequestGeneration.current) return;
      setTeachers(res.data || []);
      setTotalItems(res.pagination?.total ?? (res.data || []).length);
      if (summaryRes) setSummary(summaryRes);
    } catch (err: any) {
      if (mountedRef.current && requestGeneration === dataRequestGeneration.current) {
        const message = err.message || 'Lỗi khi tải danh sách giáo viên';
        setError(message);
        toast(message, 'error');
      }
    } finally {
      if (mountedRef.current && requestGeneration === dataRequestGeneration.current) {
        setLoading(false);
      }
    }
  }, [
    currentView,
    onlineOnlyFilter,
    pageSize,
    searchQuery,
    selectedStatuses,
    setTotalItems,
    skip,
    sortDirection,
    sortField,
    toast,
  ]);

  useEffect(() => {
    mountedRef.current = true;
    void loadReferenceData();
    return () => {
      mountedRef.current = false;
      dataRequestGeneration.current += 1;
      formRequestGeneration.current += 1;
      mutationGeneration.current += 1;
    };
  }, [loadReferenceData]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleHeaderSort = (field: TeacherSortField) => {
    if (sortField !== field) {
      setSortField(field);
      setSortDirection('asc');
    } else if (sortDirection === 'asc') {
      setSortDirection('desc');
    } else {
      setSortField(null);
      setSortDirection('asc');
    }
  };

  const filteredTeachers = teachers;
  const paginatedTeachers = teachers;

  type TeacherViewConfig = {
    currentView: ViewType;
    searchQuery: string;
    selectedStatuses: string[];
    sortField: TeacherSortField | null;
    sortDirection: SortDirection;
    visibleProperties: TeacherPropertyKey[];
  };

  const teacherViewConfig: TeacherViewConfig = {
    currentView,
    searchQuery,
    selectedStatuses,
    sortField,
    sortDirection,
    visibleProperties,
  };
  const applyTeacherView = useCallback((config: Partial<TeacherViewConfig>) => {
    if (config.currentView) setCurrentView(config.currentView);
    if (typeof config.searchQuery === 'string') setSearchQuery(config.searchQuery);
    if (Array.isArray(config.selectedStatuses)) setSelectedStatuses(config.selectedStatuses);
    if ('sortField' in config) setSortField(config.sortField ?? null);
    if (config.sortDirection === 'asc' || config.sortDirection === 'desc') setSortDirection(config.sortDirection);
    if (Array.isArray(config.visibleProperties)) setVisibleProperties(config.visibleProperties);
  }, []);
  const savedViewState = useSavedViews({
    module: 'teachers',
    config: teacherViewConfig,
    applyConfig: applyTeacherView,
    toast,
  });

  // Form open
  const handleOpenCreate = () => {
    formRequestGeneration.current += 1;
    setEditingTeacher(null);
    const nextData = {
      full_name: '',
      phone: '',
      email: '',
      birthday: '',
      gender: 'male',
      teaching_mode: 'both',
      status: 'active',
      calendar_color: SUBJECT_COLOR_PALETTE[teachers.length % SUBJECT_COLOR_PALETTE.length],
      hourly_rate: '',
      notes: '',
      subject_ids: subjects.length > 0 ? [subjects[0].id] : [],
      grades: [8, 9],
    };
    setFormData(nextData);
    setInitialFormSnapshot(serializeTeacherForm(nextData));
    setIsDiscardConfirmOpen(false);
    setSubjectFilterText('');
    setIsFormOpen(true);
  };

  const handleOpenEdit = async (t: Teacher) => {
    const requestGeneration = ++formRequestGeneration.current;
    setEditingTeacher(t);
    let teacherData: Teacher = t;
    try {
      const fullTeacher = await api.teachers.get(t.id);
      if (fullTeacher) {
        teacherData = fullTeacher;
      }
    } catch {
      teacherData = t;
    }
    if (!mountedRef.current || requestGeneration !== formRequestGeneration.current) return;

    const nextData = {
      full_name: teacherData.full_name || '',
      phone: teacherData.phone || '',
      email: teacherData.email || '',
      birthday: teacherData.birthday ? teacherData.birthday.slice(0, 10) : '',
      gender: teacherData.gender || 'male',
      teaching_mode: teacherData.teaching_mode || 'both',
      status: teacherData.status || 'active',
      calendar_color: teacherData.calendar_color || SUBJECT_COLOR_PALETTE[0],
      hourly_rate: teacherData.hourly_rate !== null && teacherData.hourly_rate !== undefined ? String(teacherData.hourly_rate) : '',
      notes: teacherData.notes || '',
      subject_ids: teacherData.subject_ids || [],
      grades: teacherData.grades || [8, 9],
    };
    setFormData(nextData);
    setInitialFormSnapshot(serializeTeacherForm(nextData));
    setIsDiscardConfirmOpen(false);
    setSubjectFilterText('');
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
    const requestGeneration = ++formRequestGeneration.current;
    if (!formData.full_name.trim()) {
      toast('Vui lòng nhập họ và tên giáo viên', 'error');
      return;
    }

    const phoneRegex = /^[0-9+\s\-().]{8,20}$/;
    if (formData.phone && formData.phone.trim()) {
      const p = formData.phone.trim();
      const digits = p.replace(/\D/g, '');
      if (!phoneRegex.test(p) || digits.length < 9 || digits.length > 15) {
        toast('Số điện thoại giáo viên không hợp lệ (phải từ 9-15 chữ số, không chứa chữ cái)', 'error');
        return;
      }
    }

    let hourlyRate: number | null = null;
    if (formData.hourly_rate !== '' && formData.hourly_rate !== null && formData.hourly_rate !== undefined) {
      const parsed = Number(formData.hourly_rate);
      if (!Number.isFinite(parsed) || parsed < 0) {
        toast('Mức lương theo giờ phải là số hợp lệ và không được âm', 'error');
        return;
      }
      hourlyRate = parsed;
    }

    const payload = {
      ...formData,
      full_name: formData.full_name.trim(),
      email: formData.email?.trim() || null,
      phone: formData.phone?.trim() || null,
      birthday: formData.birthday || null,
      calendar_color: formData.calendar_color || SUBJECT_COLOR_PALETTE[0],
      hourly_rate: hourlyRate,
      notes: formData.notes?.trim() || null,
    };

    setSubmitting(true);
    try {
      if (editingTeacher) {
        await api.teachers.update(editingTeacher.id, payload);
        if (!mountedRef.current || requestGeneration !== formRequestGeneration.current) return;
        toast('Cập nhật thông tin giáo viên thành công!', 'success');
      } else {
        await api.teachers.create(payload);
        if (!mountedRef.current || requestGeneration !== formRequestGeneration.current) return;
        toast('Thêm giáo viên mới thành công!', 'success');
      }
      if (!mountedRef.current || requestGeneration !== formRequestGeneration.current) return;
      setIsFormOpen(false);
      loadData();
    } catch (err: any) {
      if (mountedRef.current && requestGeneration === formRequestGeneration.current) {
        toast(err.message || 'Lỗi khi lưu thông tin', 'error');
      }
    } finally {
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  // Delete
  const handleDelete = async (id: number) => {
    const requestGeneration = ++mutationGeneration.current;
    try {
      const res = await api.teachers.delete(id);
      if (!mountedRef.current || requestGeneration !== mutationGeneration.current) return;
      toast('Đã chuyển giáo viên vào Thùng rác!', 'success');
      if (res?.future_scheduled_lessons && res.future_scheduled_lessons > 0) {
        toast(
          res.warning ||
            `Lưu ý: Giáo viên này còn ${res.future_scheduled_lessons} buổi dạy dự kiến từ hôm nay trở đi. Vui lòng phân công thay thế.`,
          'info',
        );
      }
      setSelectedIds((prev) => prev.filter((i) => i !== id));
      loadData();
    } catch (err: any) {
      if (mountedRef.current && requestGeneration === mutationGeneration.current) {
        toast(err.message || 'Lỗi khi xóa giáo viên', 'error');
      }
    }
  };

  // Bulk Delete
  const handleBulkDelete = async () => {
    const requestGeneration = ++mutationGeneration.current;
    try {
      await api.teachers.bulkDelete(selectedIds);
      if (!mountedRef.current || requestGeneration !== mutationGeneration.current) return;
      toast(`Đã chuyển ${selectedIds.length} giáo viên vào Thùng rác!`, 'success');
      setSelectedIds([]);
      loadData();
    } catch (err: any) {
      if (mountedRef.current && requestGeneration === mutationGeneration.current) {
        toast(err.message || 'Lỗi khi xóa hàng loạt', 'error');
      }
    }
  };

  // Bulk Status Change
  const handleConfirmBulkStatus = async () => {
    if (!pendingBulkStatus || selectedIds.length === 0) return;
    const requestGeneration = ++mutationGeneration.current;
    const targetStatus = pendingBulkStatus;
    try {
      const res = await api.teachers.bulkUpdateStatus(selectedIds, targetStatus);
      if (!mountedRef.current || requestGeneration !== mutationGeneration.current) return;
      toast(
        `Đã chuyển trạng thái ${res.count ?? selectedIds.length} giáo viên sang "${statusBadges[targetStatus]?.label || targetStatus}"!`,
        'success',
      );
      setSelectedIds([]);
      setPendingBulkStatus(null);
      loadData();
    } catch (err: any) {
      if (mountedRef.current && requestGeneration === mutationGeneration.current) {
        toast(err.message || 'Lỗi khi đổi trạng thái hàng loạt', 'error');
      }
    }
  };

  const toggleGrade = (grade: number) => {
    setFormData((prev: any) => {
      const current = prev.grades || [];
      return {
        ...prev,
        grades: current.includes(grade) ? current.filter((g: number) => g !== grade) : [...current, grade],
      };
    });
  };

  const toggleSubject = (sbjId: number) => {
    setFormData((prev: any) => {
      const current = prev.subject_ids || [];
      return {
        ...prev,
        subject_ids: current.includes(sbjId) ? current.filter((id: number) => id !== sbjId) : [...current, sbjId],
      };
    });
  };

  const statusBadges: Record<string, { label: string; class: string }> = {
    active: { label: 'Đang dạy', class: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' },
    paused: { label: 'Tạm nghỉ', class: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
    inactive: { label: 'Đã nghỉ', class: 'bg-slate-100 text-slate-800 dark:bg-[#1c2944] dark:text-[#c1d0e8]' },
  };

  const renderTeacherPropertyHeader = (property: TeacherPropertyKey) => {
    const labels: Record<TeacherPropertyKey, string> = {
      code: 'Mã GV',
      name: 'Họ và tên',
      phone: 'Số điện thoại',
      email: 'Email',
      subjects: 'Môn học',
      grades: 'Khối lớp',
      mode: 'Hình thức',
      status: 'Trạng thái',
    };
    const sortableField: TeacherSortField | null =
      property === 'code' || property === 'name' || property === 'status' ? property : null;
    if (sortableField) {
      return (
        <ResizableTableHeader
          key={property}
          width={getWidth(property)}
          onResizeStart={(event) => startColumnResize(property, event)}
          onClick={() => handleHeaderSort(sortableField)}
          {...getDragProps(property)}
          className={dragClassName(
            property,
            'p-3.5 cursor-pointer hover:bg-slate-100/80 dark:hover:bg-[#1c2944]/75 transition select-none',
          )}
        >
          <div className="flex items-center gap-1">
            <span>{labels[property]}</span>
            {sortField === sortableField && (
              <span className="text-blue-600 font-bold">{sortDirection === 'asc' ? '↑' : '↓'}</span>
            )}
          </div>
        </ResizableTableHeader>
      );
    }
    return (
      <ResizableTableHeader
        key={property}
        width={getWidth(property)}
        onResizeStart={(event) => startColumnResize(property, event)}
        {...getDragProps(property)}
        className={dragClassName(property, 'p-3.5')}
      >
        {labels[property]}
      </ResizableTableHeader>
    );
  };

  const renderTeacherPropertyCell = (
    property: TeacherPropertyKey,
    teacher: Teacher,
    teacherSubjectNames: string,
    teacherGrades: string,
  ) => {
    switch (property) {
      case 'code':
        return <td key={property} className="p-3.5 font-mono font-bold text-slate-500">{teacher.code}</td>;
      case 'name':
        return (
          <td key={property} className="p-3.5">
            <span
              className="font-bold text-slate-900 dark:text-[#f4f7ff] hover:text-blue-600 dark:hover:text-[#b0c1ff]"
            >
              {teacher.full_name}
            </span>
          </td>
        );
      case 'phone':
        return <td key={property} className="p-3.5 text-slate-600 dark:text-[#c1d0e8] font-mono">{teacher.phone || '-'}</td>;
      case 'email':
        return <td key={property} className="p-3.5 text-slate-600 dark:text-[#c1d0e8]">{teacher.email || '-'}</td>;
      case 'subjects':
        return <td key={property} className="p-3.5 text-slate-600 dark:text-[#c1d0e8]">{teacherSubjectNames || '-'}</td>;
      case 'grades':
        return <td key={property} className="p-3.5 text-slate-600 dark:text-[#c1d0e8]">{teacherGrades ? `Khối ${teacherGrades}` : '-'}</td>;
      case 'mode':
        return (
          <td key={property} className="p-3.5">
            <span className="capitalize text-[11px] font-semibold text-slate-600 dark:text-[#9fb0cc]">
              {teacher.teaching_mode === 'both' ? 'Online & Offline' : teacher.teaching_mode === 'online' ? 'Online' : 'Offline'}
            </span>
          </td>
        );
      case 'status':
        return (
          <td key={property} className="p-3.5">
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
              statusBadges[teacher.status]?.class || 'bg-slate-100 text-slate-800'
            }`}>
              {statusBadges[teacher.status]?.label || teacher.status}
            </span>
          </td>
        );
    }
  };

  return (
    <div className="space-y-5">
      <EntityToolbar<TeacherSortField, TeacherPropertyKey>
        title="Giáo viên"
        icon={<UserCheck className="h-5 w-5 text-blue-600" />}
        currentView={currentView}
        onViewChange={setCurrentView}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Tìm kiếm giáo viên..."
        onOpenImport={canImport ? () => setIsImportModalOpen(true) : undefined}
        onOpenCreate={canManageTeachers ? handleOpenCreate : undefined}
        filter={{
          activeCount: (selectedStatuses.length > 0 ? 1 : 0) + (onlineOnlyFilter ? 1 : 0),
          onClearAll: () => {
            setSelectedStatuses([]);
            setOnlineOnlyFilter(false);
          },
          title: 'Bộ lọc giáo viên',
          children: (
            <MultiSelectSection
              label="Trạng thái"
              options={[
                { value: 'active', label: 'Đang dạy', count: summary?.active ?? 0 },
                { value: 'paused', label: 'Tạm nghỉ', count: summary?.paused ?? 0 },
                { value: 'inactive', label: 'Đã nghỉ', count: summary?.inactive ?? 0 },
              ]}
              selectedValues={selectedStatuses}
              onChange={setSelectedStatuses}
              itemTypeLabel="trạng thái"
              placeholderAll="Tất cả trạng thái"
            />
          ),
        }}
        sort={{
          sortField,
          sortDirection,
          onSortChange: (field, direction) => {
            setSortField(field);
            setSortDirection(direction);
          },
          options: TEACHER_SORT_OPTIONS,
          title: 'Sắp xếp giáo viên',
        }}
        properties={{
          entityLabel: 'giáo viên',
          definitions: TEACHER_PROPERTY_DEFINITIONS,
          visibleProperties,
          onChange: setVisibleProperties,
        }}
        savedViews={{
          views: savedViewState.savedViews,
          selectedId: savedViewState.selectedViewId,
          onSelect: savedViewState.selectView,
          onSave: savedViewState.saveView,
          onDelete: savedViewState.deleteView,
          onSetDefault: savedViewState.setDefaultView,
          onRename: savedViewState.renameView,
        }}
      />

      <KpiSummaryStrip
        loading={!summary && loading}
        items={[
          {
            id: 'all',
            label: 'Tổng giáo viên',
            value: summary?.total ?? totalItems,
            accent: 'slate',
            active: selectedStatuses.length === 0 && !onlineOnlyFilter,
            onClick: () => {
              setSelectedStatuses([]);
              setOnlineOnlyFilter(false);
            },
          },
          {
            id: 'active',
            label: 'Đang dạy',
            value: summary?.active ?? 0,
            accent: 'emerald',
            active: selectedStatuses.length === 1 && selectedStatuses[0] === 'active' && !onlineOnlyFilter,
            onClick: () => {
              setOnlineOnlyFilter(false);
              setSelectedStatuses((prev) => (prev.length === 1 && prev[0] === 'active' ? [] : ['active']));
            },
          },
          {
            id: 'paused',
            label: 'Tạm nghỉ',
            value: summary?.paused ?? 0,
            accent: 'amber',
            active: selectedStatuses.length === 1 && selectedStatuses[0] === 'paused' && !onlineOnlyFilter,
            onClick: () => {
              setOnlineOnlyFilter(false);
              setSelectedStatuses((prev) => (prev.length === 1 && prev[0] === 'paused' ? [] : ['paused']));
            },
          },
          {
            id: 'inactive',
            label: 'Đã nghỉ',
            value: summary?.inactive ?? 0,
            accent: 'rose',
            active: selectedStatuses.length === 1 && selectedStatuses[0] === 'inactive' && !onlineOnlyFilter,
            onClick: () => {
              setOnlineOnlyFilter(false);
              setSelectedStatuses((prev) => (prev.length === 1 && prev[0] === 'inactive' ? [] : ['inactive']));
            },
          },
          {
            id: 'online',
            label: 'Dạy Online',
            value: summary?.online_capable ?? 0,
            accent: 'blue',
            active: onlineOnlyFilter,
            onClick: () => setOnlineOnlyFilter((prev) => !prev),
          },
        ]}
      />

      {loading ? (
        <div className="text-center py-20 text-xs text-slate-400">Đang tải danh sách giáo viên...</div>
      ) : error ? (
        <div className="bg-white dark:bg-[#151e34] border border-rose-200 dark:border-rose-900/50 rounded-2xl p-10 text-center space-y-3">
          <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{error}</p>
          <button
            type="button"
            onClick={() => void loadData()}
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      ) : filteredTeachers.length === 0 ? (
        <EntityEmptyState
          entityName="giáo viên"
          hasAnyRecords={(summary?.total ?? 0) > 0}
          hasActiveFilters={selectedStatuses.length > 0 || onlineOnlyFilter || searchQuery.trim().length > 0}
          onClearFilters={() => {
            setSearchQuery('');
            setSelectedStatuses([]);
            setOnlineOnlyFilter(false);
          }}
          onCreate={canManageTeachers ? handleOpenCreate : undefined}
          createLabel="Thêm giáo viên mới"
        />
      ) : (
        <>
          {/* VIEW 1: TABLE VIEW */}
          {currentView === 'table' && (
            <div className="w-full bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-2xl overflow-hidden shadow-xs">
              <div
                ref={containerRef}
                role="region"
                aria-label="Bảng danh sách giáo viên"
                tabIndex={0}
                className="w-full overflow-x-auto focus-visible:outline-2 focus-visible:outline-blue-500"
              >
                <table className="w-full table-fixed text-left text-xs" style={{ width: '100%', minWidth: '100%' }}>
                  {/** Property visibility controls the optional data columns below. */}
                  <thead className="bg-slate-50 dark:bg-[#1c2944]/75 border-b border-slate-200 dark:border-[#30415f] text-slate-500 font-bold uppercase tracking-wider text-[10px]">
                    <tr>
                      <ResizableTableHeader
                        width={getWidth('select')}
                        onResizeStart={(event) => startColumnResize('select', event)}
                        className="p-3.5"
                      >
                        <input
                          type="checkbox"
                          aria-label="Chọn tất cả giáo viên trong trang hiện tại"
                          checked={isAllSelected(paginatedTeachers)}
                          ref={(element) => {
                            if (element) element.indeterminate = isSomeSelected(paginatedTeachers);
                          }}
                          onChange={(e) => handleSelectAll(e.target.checked, paginatedTeachers)}
                          className="select-all-checkbox w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
                        />
                      </ResizableTableHeader>
                      {orderedVisibleProperties.map(renderTeacherPropertyHeader)}
                      <ResizableTableHeader
                        width={getWidth('actions')}
                        onResizeStart={(event) => startColumnResize('actions', event)}
                        className="p-3.5 text-center"
                      >Thao tác</ResizableTableHeader>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#30415f] font-medium">
                    {paginatedTeachers.map((teacher) => {
                      const isSelected = selectedIds.includes(teacher.id);
                      const teacherSubjectNames = (teacher.subject_ids || [])
                        .map((subjectId) => subjects.find((subject) => subject.id === subjectId)?.name)
                        .filter(Boolean)
                        .join(', ');
                      const teacherGrades = (teacher.grades || []).join(', ');
                      return (
                        <tr
                          key={teacher.id}
                          tabIndex={0}
                          onClick={() => setViewingTeacher(teacher)}
                          onKeyDown={(event) => {
                            if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                              event.preventDefault();
                              setViewingTeacher(teacher);
                            }
                          }}
                          className={`cursor-pointer hover:bg-slate-50/80 dark:hover:bg-[#1c2944]/70 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue-500 transition ${
                            isSelected ? 'bg-blue-50/50 dark:bg-[#1d3263]/30' : ''
                          }`}
                        >
                          <td className="p-3.5">
                            <input
                              type="checkbox"
                              aria-label={`Chọn giáo viên ${teacher.full_name}`}
                              checked={isSelected}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRowClick(teacher.id, e, paginatedTeachers);
                              }}
                              onChange={() => {}}
                              className="row-selection-checkbox w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
                            />
                          </td>
                          {orderedVisibleProperties.map((property) => renderTeacherPropertyCell(
                            property,
                            teacher,
                            teacherSubjectNames,
                            teacherGrades,
                          ))}
                          <td className="p-3.5 text-center space-x-1">
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                setViewingTeacher(teacher);
                              }}
                              className="p-1 text-slate-400 hover:text-blue-600 rounded-lg hover:bg-slate-100 dark:hover:bg-[#26395d]"
                              title="Xem chi tiết"
                              aria-label={`Xem chi tiết ${teacher.full_name}`}
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            {canManageTeachers && (
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  handleOpenEdit(teacher);
                                }}
                                className="p-1 text-slate-400 hover:text-amber-600 rounded-lg hover:bg-slate-100 dark:hover:bg-[#26395d]"
                                title="Chỉnh sửa"
                                aria-label={`Chỉnh sửa ${teacher.full_name}`}
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canManageTeachers && (
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setDeleteConfirmId(teacher.id);
                                }}
                                className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-slate-100 dark:hover:bg-[#26395d]"
                                title="Xóa vào thùng rác"
                                aria-label={`Xóa ${teacher.full_name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* VIEW 2: LIST VIEW */}
          {currentView === 'list' && (
            <div className="space-y-2">
              {paginatedTeachers.map((teacher) => (
                <div
                  key={teacher.id}
                  className="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-xl p-3.5 flex items-center justify-between shadow-xs hover:border-blue-300 dark:hover:border-indigo-400 transition"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-white font-bold text-xs"
                      style={{ backgroundColor: teacher.calendar_color || '#2563EB' }}
                    >
                      {teacher.full_name?.charAt(0) || 'G'}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono font-bold text-slate-400">{teacher.code}</span>
                        <h4 className="text-xs font-bold text-slate-900 dark:text-[#f4f7ff]">{teacher.full_name}</h4>
                        <span
                          className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
                            statusBadges[teacher.status]?.class
                          }`}
                        >
                          {statusBadges[teacher.status]?.label}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-[#9fb0cc] mt-0.5 flex items-center gap-3">
                        {teacher.phone && <span className="flex items-center gap-1"><Phone className="w-3 h-3" /> {teacher.phone}</span>}
                        {teacher.email && <span className="flex items-center gap-1"><Mail className="w-3 h-3" /> {teacher.email}</span>}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {canManageTeachers && (
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(teacher)}
                        title="Chỉnh sửa"
                        aria-label={`Chỉnh sửa ${teacher.full_name}`}
                        className="p-1.5 text-slate-400 hover:text-amber-600 rounded-lg hover:bg-slate-100 dark:hover:bg-[#26395d] text-xs"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {canManageTeachers && (
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmId(teacher.id)}
                        title="Xóa vào thùng rác"
                        aria-label={`Xóa ${teacher.full_name}`}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-slate-100 dark:hover:bg-[#26395d] text-xs"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* VIEW 3: BOARD / KANBAN VIEW */}
          {currentView === 'board' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {['active', 'paused', 'inactive'].map((statusKey) => {
                const columnTeachers = paginatedTeachers.filter((t) => t.status === statusKey);
                return (
                  <div
                    key={statusKey}
                    className="bg-slate-100/70 dark:bg-[#151e34]/85 border border-slate-200 dark:border-[#30415f] rounded-2xl p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                            statusBadges[statusKey]?.class
                          }`}
                        >
                          {statusBadges[statusKey]?.label}
                        </span>
                        <span className="text-xs font-semibold text-slate-400">({columnTeachers.length})</span>
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      {columnTeachers.map((teacher) => (
                        <button
                          key={teacher.id}
                          type="button"
                          className="w-full text-left bg-white dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl p-3.5 shadow-xs space-y-2 cursor-pointer hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 transition"
                          onClick={() => setViewingTeacher(teacher)}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-mono font-bold text-slate-400">{teacher.code}</span>
                            <div
                              className="w-3 h-3 rounded-full"
                              style={{ backgroundColor: teacher.calendar_color || '#2563EB' }}
                            />
                          </div>
                          <h4 className="text-xs font-bold text-slate-900 dark:text-[#f4f7ff]">{teacher.full_name}</h4>
                          <p className="text-[11px] text-slate-500 dark:text-[#9fb0cc] truncate">
                            {teacher.phone || teacher.email || 'Chưa cập nhật liên hệ'}
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* VIEW 4: GALLERY VIEW */}
          {currentView === 'gallery' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {paginatedTeachers.map((teacher) => (
                <div
                  key={teacher.id}
                  className="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-2xl p-5 shadow-xs hover:shadow-lg transition space-y-4 flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between">
                      <div
                        className="w-12 h-12 rounded-2xl flex items-center justify-center text-white font-black text-lg shadow-sm"
                        style={{ backgroundColor: teacher.calendar_color || '#2563EB' }}
                      >
                        {teacher.full_name?.charAt(0) || 'G'}
                      </div>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          statusBadges[teacher.status]?.class
                        }`}
                      >
                        {statusBadges[teacher.status]?.label}
                      </span>
                    </div>

                    <div>
                      <span className="text-[10px] font-mono font-bold text-slate-400">{teacher.code}</span>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-[#f4f7ff] mt-0.5">
                        {teacher.full_name}
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-[#9fb0cc] mt-1 line-clamp-2">
                        {teacher.notes || 'Không có ghi chú thêm.'}
                      </p>
                    </div>

                    <div className="pt-2 border-t border-slate-100 dark:border-[#30415f] text-[11px] text-slate-600 dark:text-[#c1d0e8] space-y-1">
                      {teacher.phone && (
                        <div className="flex items-center gap-1.5 truncate">
                          <Phone className="w-3 h-3 text-slate-400" />
                          <span>{teacher.phone}</span>
                        </div>
                      )}
                      {teacher.email && (
                        <div className="flex items-center gap-1.5 truncate">
                          <Mail className="w-3 h-3 text-slate-400" />
                          <span>{teacher.email}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {canManageTeachers && (
                    <div className="flex items-center justify-end gap-1 pt-3 border-t border-slate-100 dark:border-[#30415f]">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(teacher)}
                        className="px-2.5 py-1 text-xs font-semibold text-slate-600 dark:text-[#c1d0e8] hover:bg-slate-100 dark:hover:bg-[#26395d] rounded-lg transition"
                      >
                        Sửa
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmId(teacher.id)}
                        className="px-2.5 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition"
                      >
                        Xóa
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {currentView === 'board' && totalItems > teachers.length && (
            <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-[#1c2944] border border-blue-200 dark:border-[#3b4f72] text-[11px] text-blue-700 dark:text-[#b0c1ff] text-center">
              Đang hiển thị {teachers.length}/{totalItems} giáo viên đầu tiên ở chế độ Bảng Kanban. Hãy lọc thêm hoặc chuyển sang dạng Bảng để xem toàn bộ.
            </div>
          )}

          {currentView !== 'board' && (
            <PaginationBar
              page={page}
              totalPages={totalPages}
              pageSize={pageSize}
              totalItems={totalItems}
              startIndex={startIndex}
              endIndex={endIndex}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              itemLabel="giáo viên"
            />
          )}
        </>
      )}

      {/* Bulk Toolbar */}
      {canManageTeachers && (
        <BulkToolbar
          selectedCount={selectedIds.length}
          onClearSelection={() => setSelectedIds([])}
          onStatusChange={(status) => setPendingBulkStatus(status)}
          statusOptions={[
            { value: 'active', label: 'Đang dạy' },
            { value: 'paused', label: 'Tạm nghỉ' },
            { value: 'inactive', label: 'Đã nghỉ' },
          ]}
          onDelete={() => setIsBulkDeleteConfirm(true)}
          exportData={filteredTeachers.filter((t) => selectedIds.includes(t.id))}
          exportFileName="danh-sach-giao-vien.xlsx"
        />
      )}

      {/* Single Delete Confirm Modal */}
      <ConfirmModal
        isOpen={deleteConfirmId !== null}
        title="Xóa giáo viên vào Thùng rác?"
        message="Giáo viên sẽ được chuyển vào Thùng rác. Bạn có thể khôi phục lại bất kỳ lúc nào từ mục Thùng rác."
        confirmText="Xác nhận xóa"
        isDestructive={true}
        onConfirm={async () => {
          if (deleteConfirmId !== null) {
            await handleDelete(deleteConfirmId);
            setDeleteConfirmId(null);
          }
        }}
        onClose={() => setDeleteConfirmId(null)}
      />

      {/* Bulk Delete Confirm Modal */}
      <ConfirmModal
        isOpen={isBulkDeleteConfirm}
        title={`Xóa ${selectedIds.length} giáo viên vào Thùng rác?`}
        message="Các giáo viên đã chọn sẽ được chuyển vào Thùng rác và có thể khôi phục lại."
        confirmText="Xóa tất cả"
        isDestructive={true}
        onConfirm={handleBulkDelete}
        onClose={() => setIsBulkDeleteConfirm(false)}
      />

      {/* Discard Unsaved Form Changes Modal */}
      <ConfirmModal
        isOpen={isDiscardConfirmOpen}
        title="Hủy thay đổi chưa lưu?"
        message="Bạn có thay đổi chưa lưu trong hồ sơ giáo viên. Bạn có chắc chắn muốn đóng?"
        confirmText="Hủy thay đổi"
        cancelText="Tiếp tục sửa"
        isDestructive={true}
        onConfirm={closeFormImmediately}
        onClose={() => setIsDiscardConfirmOpen(false)}
      />

      {/* Bulk Status Change Confirm Modal */}
      <ConfirmModal
        isOpen={pendingBulkStatus !== null}
        title="Đổi trạng thái giáo viên hàng loạt?"
        message={
          pendingBulkStatus
            ? `Chuyển trạng thái của ${selectedIds.length} giáo viên đã chọn sang "${statusBadges[pendingBulkStatus]?.label || pendingBulkStatus}"?`
            : ''
        }
        confirmText="Xác nhận cập nhật"
        onConfirm={handleConfirmBulkStatus}
        onClose={() => setPendingBulkStatus(null)}
      />

      {/* Add / Edit Teacher Modal */}
      <TeacherFormModal
        isOpen={isFormOpen}
        onClose={handleCloseForm}
        editingTeacher={editingTeacher}
        formData={formData}
        setFormData={setFormData}
        onSubmit={handleSaveForm}
        submitting={submitting}
        canManageTeachers={canManageTeachers}
        subjects={subjects}
        filteredModalSubjects={filteredModalSubjects}
        subjectFilterText={subjectFilterText}
        setSubjectFilterText={setSubjectFilterText}
        toggleSubject={toggleSubject}
        toggleGrade={toggleGrade}
      />

      {/* Teacher Detail View Modal */}
      <TeacherDetailModal
        teacher={viewingTeacher}
        onClose={() => setViewingTeacher(null)}
        onEdit={
          canManageTeachers
            ? (teacher) => {
                setViewingTeacher(null);
                handleOpenEdit(teacher);
              }
            : undefined
        }
        statusBadges={statusBadges}
      />

      {/* Import Modal */}
      {canImport && (
        <ImportModal
          isOpen={isImportModalOpen}
          onClose={() => setIsImportModalOpen(false)}
          onSuccess={() => {
            setIsImportModalOpen(false);
            loadData();
          }}
          module="teachers"
          title="Nhập Giáo viên từ File (PDF, HTML, MD, CSV, Excel)"
          fields={teacherImportFields}
        />
      )}
    </div>
  );
};
