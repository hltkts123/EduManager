import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { BookOpen, Edit2, Eye, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { ClassItem, Subject, SubjectSummary, Teacher } from '../types';
import { ViewType } from '../components/ViewSwitcher';
import { BulkToolbar } from '../components/BulkToolbar';
import { ConfirmModal } from '../components/ConfirmModal';
import { EntityEmptyState } from '../components/EntityEmptyState';
import { KpiSummaryStrip } from '../components/KpiSummaryStrip';
import { PaginationBar } from '../components/PaginationBar';
import { useToast } from '../components/useToast';
import { fetchAllPages } from '../utils/pagination';
import { useRowSelection } from '../hooks/useRowSelection';
import { useServerPagination } from '../hooks/useServerPagination';
import { SortOption, SortDirection } from '../components/SortDropdown';
import { MultiSelectSection } from '../components/MultiSelectFilter';
import { getDefaultSubjectColor, SUBJECT_COLOR_PALETTE } from '../utils/subjectColors';
import { ResizableTableHeader } from '../components/ResizableTableHeader';
import { useColumnOrder } from '../hooks/useColumnOrder';
import { useColumnWidths, useTableContainerWidth } from '../hooks/useColumnWidths';
import { EntityToolbar } from '../components/EntityToolbar';
import { usePermissions } from '../utils/permissions';
import { setStorageItem } from '../utils/safeStorage';
import { useSavedViews } from '../hooks/useSavedViews';
import { getLocalTodayString } from '../utils/dateUtils';
import { SubjectFormModal } from '../features/subjects/components/SubjectFormModal';
import { SubjectDetailModal } from '../features/subjects/components/SubjectDetailModal';
import {
  ENTITY_COLUMN_ORDER_STORAGE_KEYS,
  ENTITY_PROPERTY_STORAGE_KEYS,
  SUBJECT_PROPERTY_DEFINITIONS,
  SubjectPropertyKey,
  loadEntityProperties,
} from '../utils/entityPropertyVisibility';

export type SubjectSortField = 'name' | 'status';

const SUBJECT_SORT_OPTIONS: SortOption<SubjectSortField>[] = [
  {
    key: 'name',
    label: 'Tên môn học',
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

type SubjectTableColumnKey = 'select' | 'code' | 'name' | 'status' | 'teachers' | 'notes' | 'actions';

const SUBJECT_TABLE_COLUMN_WIDTHS: Record<SubjectTableColumnKey, number> = {
  select: 48,
  code: 105,
  name: 240,
  status: 130,
  teachers: 260,
  notes: 240,
  actions: 112,
};

const SUBJECT_TABLE_COLUMN_WIDTH_STORAGE_KEY = 'edumanager.subjects.table-column-widths.v1';
const SUBJECT_PROPERTY_KEYS: SubjectPropertyKey[] = SUBJECT_PROPERTY_DEFINITIONS.map((property) => property.key);
const formatSubjectCode = (id: number) => `MH${String(id).padStart(3, '0')}`;

export const Subjects: React.FC = () => {
  const { toast } = useToast();
  const { user } = usePermissions();
  const canManageSubjects = user?.role === 'admin';
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [summary, setSummary] = useState<SubjectSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const [currentView, setCurrentView] = useState<ViewType>('table');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [sortField, setSortField] = useState<SubjectSortField | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [visibleProperties, setVisibleProperties] = useState<SubjectPropertyKey[]>(() => loadEntityProperties(
    ENTITY_PROPERTY_STORAGE_KEYS.subjects,
    SUBJECT_PROPERTY_KEYS,
    SUBJECT_PROPERTY_KEYS,
  ));

  useEffect(() => {
    setStorageItem(ENTITY_PROPERTY_STORAGE_KEYS.subjects, JSON.stringify(visibleProperties));
  }, [visibleProperties]);

  const { orderedVisibleProperties, getDragProps, dragClassName } = useColumnOrder(
    ENTITY_COLUMN_ORDER_STORAGE_KEYS.subjects,
    SUBJECT_PROPERTY_KEYS,
    visibleProperties,
  );
  const { getWidth: getStoredWidth, startResize } = useColumnWidths(
    SUBJECT_TABLE_COLUMN_WIDTH_STORAGE_KEY,
    SUBJECT_TABLE_COLUMN_WIDTHS,
  );
  const subjectTableColumns: SubjectTableColumnKey[] = ['select', ...orderedVisibleProperties, 'actions'];
  const baseTableWidth = subjectTableColumns.reduce((total, key) => total + getStoredWidth(key), 0);
  const { containerRef, containerWidth } = useTableContainerWidth();
  const widthScale = containerWidth > 0 && baseTableWidth > 0 ? containerWidth / baseTableWidth : 1;
  const getWidth = (key: SubjectTableColumnKey) => getStoredWidth(key) * widthScale;
  const getResizeCompanionKey = (key: SubjectTableColumnKey): SubjectTableColumnKey | undefined => {
    const index = subjectTableColumns.indexOf(key);
    if (index === -1) return undefined;
    return subjectTableColumns[index + 1] ?? subjectTableColumns[index - 1];
  };
  const startColumnResize = (key: SubjectTableColumnKey, event: React.PointerEvent<HTMLElement>) => (
    startResize(key, event, undefined, getResizeCompanionKey(key), widthScale)
  );

  const {
    selectedIds,
    setSelectedIds,
    handleRowClick,
    handleSelectAll,
    isAllSelected,
    isSomeSelected,
  } = useRowSelection<Subject>();
  const [isBulkDeleteConfirm, setIsBulkDeleteConfirm] = useState(false);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isDiscardConfirmOpen, setIsDiscardConfirmOpen] = useState(false);
  const [initialFormSnapshot, setInitialFormSnapshot] = useState<string>('');
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [viewingSubject, setViewingSubject] = useState<Subject | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const statusBadges = useMemo<Record<string, { label: string; class: string }>>(() => ({
    active: { label: 'Đang dùng', class: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' },
    inactive: { label: 'Tạm ngưng', class: 'bg-slate-100 text-slate-800 dark:bg-[#1c2944] dark:text-[#c1d0e8]' },
  }), []);

  const renderSubjectPropertyHeader = (property: SubjectPropertyKey) => {
    const dragProps = getDragProps(property);
    const sortableHeader = (label: string, field: SubjectSortField) => (
      <ResizableTableHeader
        key={property}
        width={getWidth(property)}
        onResizeStart={(event) => startColumnResize(property, event)}
        onClick={() => handleHeaderSort(field)}
        {...dragProps}
        className={dragClassName(property, 'p-3.5 cursor-pointer hover:bg-slate-100/80 dark:hover:bg-[#1c2944]/75 transition select-none')}
      >
        <div className="flex items-center gap-1">
          <span>{label}</span>
          {sortField === field && (
            <span className="text-blue-600 font-bold">{sortDirection === 'asc' ? '↑' : '↓'}</span>
          )}
        </div>
      </ResizableTableHeader>
    );

    switch (property) {
      case 'code':
        return (
          <ResizableTableHeader
            key={property}
            width={getWidth(property)}
            onResizeStart={(event) => startColumnResize(property, event)}
            {...dragProps}
            className={dragClassName(property, 'p-3.5')}
          >Mã môn</ResizableTableHeader>
        );
      case 'name':
        return sortableHeader('Tên môn học', 'name');
      case 'status':
        return sortableHeader('Trạng thái', 'status');
      case 'teachers':
        return (
          <ResizableTableHeader
            key={property}
            width={getWidth(property)}
            onResizeStart={(event) => startColumnResize(property, event)}
            {...dragProps}
            className={dragClassName(property, 'p-3.5')}
          >Giáo viên</ResizableTableHeader>
        );
      case 'notes':
        return (
          <ResizableTableHeader
            key={property}
            width={getWidth(property)}
            onResizeStart={(event) => startColumnResize(property, event)}
            {...dragProps}
            className={dragClassName(property, 'p-3.5')}
          >Ghi chú</ResizableTableHeader>
        );
    }
  };

  const renderSubjectPropertyCell = (property: SubjectPropertyKey, subject: Subject, assignedTeachers: Teacher[]) => {
    switch (property) {
      case 'code':
        return <td key={property} className="p-3.5 font-mono font-bold text-slate-400">{formatSubjectCode(subject.id)}</td>;
      case 'name':
        return (
          <td key={property} className="p-3.5">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-blue-100 dark:bg-blue-950 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold text-xs shrink-0">
                <BookOpen className="w-3.5 h-3.5" />
              </div>
              <span className="font-bold text-slate-900 dark:text-white">
                <span
                  className="mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle"
                  style={{ backgroundColor: subject.calendar_color || getDefaultSubjectColor(subject.id) }}
                  title="Màu môn học"
                />
                {subject.name}
              </span>
            </div>
          </td>
        );
      case 'status':
        return (
          <td key={property} className="p-3.5">
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
              statusBadges[subject.status]?.class || 'bg-slate-100 text-slate-800'
            }`}>
              {statusBadges[subject.status]?.label || subject.status}
            </span>
          </td>
        );
      case 'teachers':
        return (
          <td key={property} className="p-3.5">
            {assignedTeachers.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {assignedTeachers.map((teacher) => (
                  <span
                    key={teacher.id}
                    onClick={canManageSubjects ? (event) => {
                      event.stopPropagation();
                      handleOpenEdit(subject);
                    } : undefined}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold inline-flex items-center bg-slate-100 dark:bg-[#1c2944] text-slate-900 dark:text-[#dbe5f5] ${canManageSubjects ? 'hover:bg-slate-200 dark:hover:bg-[#26395d] cursor-pointer' : ''}`}
                    title={canManageSubjects ? 'Nhấn để chỉnh sửa môn học' : teacher.full_name}
                  >
                    {teacher.full_name}
                  </span>
                ))}
              </div>
            ) : (
              <span className="text-slate-400 text-[11px] italic">Chưa phân công</span>
            )}
          </td>
        );
      case 'notes':
        return <td key={property} className="p-3.5 text-slate-500 dark:text-slate-400 max-w-xs truncate">{subject.notes || '-'}</td>;
    }
  };

  const statusOptions = useMemo(() => [
    { value: 'active', label: 'Đang dùng', count: summary?.active ?? 0 },
    { value: 'inactive', label: 'Tạm ngưng', count: summary?.inactive ?? 0 },
  ], [summary]);

  const [formData, setFormData] = useState<any>({
    name: '',
    status: 'active',
    calendar_color: SUBJECT_COLOR_PALETTE[0],
    notes: '',
    grades: [6, 7, 8, 9, 10, 11, 12],
    teacher_ids: [],
  });
  const mountedRef = useRef(false);
  const dataRequestGeneration = useRef(0);
  const formRequestGeneration = useRef(0);
  const mutationGeneration = useRef(0);

  const paginationResetKey = useMemo(
    () => JSON.stringify([searchQuery, selectedStatuses, unassignedOnly, sortField, sortDirection]),
    [searchQuery, selectedStatuses, unassignedOnly, sortField, sortDirection],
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
      const [allTeachers, allClasses, summaryRes] = await Promise.all([
        fetchAllPages(({ skip: s, limit: l }) => api.teachers.list({ skip: s, limit: l })),
        fetchAllPages(({ skip: s, limit: l }) => api.classes.list({ skip: s, limit: l })),
        api.subjects.summary().catch(() => null),
      ]);
      if (!mountedRef.current) return;
      setTeachers(allTeachers);
      setClasses(allClasses);
      if (summaryRes) setSummary(summaryRes);
    } catch {
      // Reference lookup errors are handled cleanly by main data fetch
    }
  }, []);

  const loadData = useCallback(async () => {
    const requestGeneration = ++dataRequestGeneration.current;
    try {
      if (!mountedRef.current) return;
      setLoading(true);
      setError(null);
      const isBoard = currentView === 'board';
      const [res, summaryRes] = await Promise.all([
        api.subjects.list({
          skip: isBoard ? 0 : skip,
          limit: isBoard ? 200 : pageSize,
          search: searchQuery.trim() || undefined,
          statuses: selectedStatuses.length > 0 ? selectedStatuses : undefined,
          unassigned_only: unassignedOnly || undefined,
          sort_by: sortField || 'name',
          sort_order: sortDirection,
        }),
        api.subjects.summary().catch(() => null),
      ]);
      if (!mountedRef.current || requestGeneration !== dataRequestGeneration.current) return;
      setSubjects(res.data || []);
      setTotalItems(res.pagination?.total ?? (res.data || []).length);
      if (summaryRes) setSummary(summaryRes);
    } catch (err: any) {
      if (mountedRef.current && requestGeneration === dataRequestGeneration.current) {
        const message = err.message || 'Lỗi khi tải dữ liệu môn học';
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
    pageSize,
    searchQuery,
    selectedStatuses,
    setTotalItems,
    skip,
    sortDirection,
    sortField,
    toast,
    unassignedOnly,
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

  const activeFilterCount = (selectedStatuses.length > 0 ? 1 : 0) + (unassignedOnly ? 1 : 0);
  const handleClearAllFilters = () => {
    setSelectedStatuses([]);
    setUnassignedOnly(false);
  };

  const handleHeaderSort = (field: SubjectSortField) => {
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

  const filteredSubjects = subjects;
  const paginatedSubjects = subjects;

  const viewingSubjectTeachers = useMemo(
    () => (viewingSubject ? teachers.filter((t) => t.subject_ids?.includes(viewingSubject.id)) : []),
    [viewingSubject, teachers],
  );
  const viewingSubjectClasses = useMemo(
    () => (viewingSubject ? classes.filter((c) => !c.deleted_at && c.subject_ids?.includes(viewingSubject.id)) : []),
    [viewingSubject, classes],
  );

  type SubjectViewConfig = {
    currentView: ViewType;
    searchQuery: string;
    selectedStatuses: string[];
    sortField: SubjectSortField | null;
    sortDirection: SortDirection;
    visibleProperties: SubjectPropertyKey[];
  };

  const subjectViewConfig: SubjectViewConfig = {
    currentView,
    searchQuery,
    selectedStatuses,
    sortField,
    sortDirection,
    visibleProperties,
  };
  const applySubjectView = useCallback((config: Partial<SubjectViewConfig>) => {
    if (config.currentView) setCurrentView(config.currentView);
    if (typeof config.searchQuery === 'string') setSearchQuery(config.searchQuery);
    if (Array.isArray(config.selectedStatuses)) setSelectedStatuses(config.selectedStatuses);
    if ('sortField' in config) setSortField(config.sortField ?? null);
    if (config.sortDirection === 'asc' || config.sortDirection === 'desc') setSortDirection(config.sortDirection);
    if (Array.isArray(config.visibleProperties)) setVisibleProperties(config.visibleProperties);
  }, []);
  const savedViewState = useSavedViews({
    module: 'subjects',
    config: subjectViewConfig,
    applyConfig: applySubjectView,
    toast,
  });

  const serializeSubjectForm = (data: any) =>
    JSON.stringify({
      name: String(data.name || ''),
      status: String(data.status || 'active'),
      calendar_color: String(data.calendar_color || ''),
      notes: String(data.notes || ''),
      grades: [...(data.grades || [])].map(Number).sort((a, b) => a - b),
    });

  const isFormDirty = useMemo(() => {
    if (!isFormOpen || !initialFormSnapshot) return false;
    return serializeSubjectForm(formData) !== initialFormSnapshot;
  }, [formData, initialFormSnapshot, isFormOpen]);

  const handleOpenCreate = () => {
    formRequestGeneration.current += 1;
    setEditingSubject(null);
    const nextData = {
      name: '',
      status: 'active',
      calendar_color: getDefaultSubjectColor(subjects.length + 1),
      notes: '',
      grades: [6, 7, 8, 9, 10, 11, 12],
      teacher_ids: teachers.length > 0 ? [teachers[0].id] : [],
    };
    setFormData(nextData);
    setInitialFormSnapshot(serializeSubjectForm(nextData));
    setIsDiscardConfirmOpen(false);
    setIsFormOpen(true);
  };

  const handleOpenEdit = (s: Subject) => {
    formRequestGeneration.current += 1;
    setEditingSubject(s);
    const nextData = {
      name: s.name,
      status: s.status || 'active',
      calendar_color: s.calendar_color || getDefaultSubjectColor(s.id),
      notes: s.notes || '',
      grades: s.grades || [6, 7, 8, 9, 10, 11, 12],
      teacher_ids: s.teacher_ids || [],
    };
    setFormData(nextData);
    setInitialFormSnapshot(serializeSubjectForm(nextData));
    setIsDiscardConfirmOpen(false);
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
    const trimmedName = formData.name.trim();
    if (!trimmedName) {
      toast('Vui lòng nhập tên môn học', 'error');
      return;
    }

    const isDuplicate = subjects.some(
      (s) => s.name.trim().toLowerCase() === trimmedName.toLowerCase() && s.id !== editingSubject?.id
    );
    if (isDuplicate) {
      toast(`Môn học "${trimmedName}" đã tồn tại trong hệ thống`, 'error');
      return;
    }

    const payload = {
      name: trimmedName,
      status: formData.status || 'active',
      calendar_color: formData.calendar_color || SUBJECT_COLOR_PALETTE[0],
      notes: formData.notes?.trim() || null,
      grades: formData.grades || [],
    };

    setSubmitting(true);
    try {
      if (editingSubject) {
        await api.subjects.update(editingSubject.id, payload);
        if (!mountedRef.current || requestGeneration !== formRequestGeneration.current) return;
        toast('Cập nhật môn học thành công!', 'success');
      } else {
        await api.subjects.create(payload);
        if (!mountedRef.current || requestGeneration !== formRequestGeneration.current) return;
        toast('Thêm môn học mới thành công!', 'success');
      }
      if (!mountedRef.current || requestGeneration !== formRequestGeneration.current) return;
      setIsFormOpen(false);
      loadData();
    } catch (err: any) {
      if (mountedRef.current && requestGeneration === formRequestGeneration.current) {
        toast(err.message || 'Lỗi khi lưu môn học', 'error');
      }
    } finally {
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  const handleDelete = async (id: number) => {
    const requestGeneration = ++mutationGeneration.current;
    try {
      await api.subjects.delete(id);
      if (!mountedRef.current || requestGeneration !== mutationGeneration.current) return;
      toast('Đã chuyển môn học vào Thùng rác!', 'success');
      setSelectedIds((prev) => prev.filter((i) => i !== id));
      loadData();
    } catch (err: any) {
      if (mountedRef.current && requestGeneration === mutationGeneration.current) {
        toast(err.message || 'Lỗi khi xóa môn học', 'error');
      }
    }
  };

  const handleBulkDelete = async () => {
    const requestGeneration = ++mutationGeneration.current;
    try {
      await api.subjects.bulkDelete(selectedIds);
      if (!mountedRef.current || requestGeneration !== mutationGeneration.current) return;
      toast(`Đã chuyển ${selectedIds.length} môn học vào Thùng rác!`, 'success');
      setSelectedIds([]);
      setIsBulkDeleteConfirm(false);
      loadData();
    } catch (err: any) {
      if (mountedRef.current && requestGeneration === mutationGeneration.current) {
        toast(err.message || 'Lỗi khi xóa hàng loạt', 'error');
      }
    }
  };

  const handleExportExcel = async () => {
    const targetSubjects = subjects.filter((s) => selectedIds.includes(s.id));
    const data = targetSubjects.map((s) => {
      const assignedTeachers = teachers
        .filter((t) => t.subject_ids?.includes(s.id))
        .map((t) => t.full_name)
        .join(', ');
      return {
        'Mã môn': formatSubjectCode(s.id),
        'Tên môn học': s.name,
        'Trạng thái': s.status === 'active' ? 'Đang dùng' : 'Tạm ngưng',
        'Giáo viên': assignedTeachers || 'Chưa phân công',
        'Ghi chú': s.notes || '',
      };
    });
    const { exportRowsToXlsx } = await import('../utils/excelExport');
    await exportRowsToXlsx(data, `DanhSachMonHoc_${getLocalTodayString()}.xlsx`, 'MonHoc');
    if (mountedRef.current) {
      toast(`Đã xuất ${data.length} môn học sang file Excel!`, 'success');
    }
  };

  return (
    <div className="space-y-5">
      <EntityToolbar<SubjectSortField, SubjectPropertyKey>
        title="Môn học"
        icon={<BookOpen className="h-5 w-5 text-blue-600" />}
        currentView={currentView}
        onViewChange={setCurrentView}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Tìm kiếm môn học..."
        onOpenCreate={canManageSubjects ? handleOpenCreate : undefined}
        filter={{
          activeCount: activeFilterCount,
          onClearAll: handleClearAllFilters,
          title: 'Bộ lọc môn học',
          widthClass: 'w-72 sm:w-80',
          children: (
            <MultiSelectSection
              label="Trạng thái"
              options={statusOptions}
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
          options: SUBJECT_SORT_OPTIONS,
          title: 'Sắp xếp môn học',
        }}
        properties={{
          entityLabel: 'môn học',
          definitions: SUBJECT_PROPERTY_DEFINITIONS,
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
            label: 'Tổng môn học',
            value: summary?.total ?? totalItems,
            accent: 'slate',
            active: selectedStatuses.length === 0 && !unassignedOnly,
            onClick: () => {
              setSelectedStatuses([]);
              setUnassignedOnly(false);
            },
          },
          {
            id: 'active',
            label: 'Đang dùng',
            value: summary?.active ?? 0,
            accent: 'emerald',
            active: selectedStatuses.length === 1 && selectedStatuses[0] === 'active' && !unassignedOnly,
            onClick: () => {
              setUnassignedOnly(false);
              setSelectedStatuses((prev) => (prev.length === 1 && prev[0] === 'active' ? [] : ['active']));
            },
          },
          {
            id: 'inactive',
            label: 'Tạm ngưng',
            value: summary?.inactive ?? 0,
            accent: 'amber',
            active: selectedStatuses.length === 1 && selectedStatuses[0] === 'inactive' && !unassignedOnly,
            onClick: () => {
              setUnassignedOnly(false);
              setSelectedStatuses((prev) => (prev.length === 1 && prev[0] === 'inactive' ? [] : ['inactive']));
            },
          },
          {
            id: 'unassigned',
            label: 'Chưa có giáo viên',
            value: summary?.unassigned_teachers ?? 0,
            accent: 'rose',
            active: unassignedOnly,
            onClick: () => setUnassignedOnly((prev) => !prev),
          },
        ]}
      />

      {loading ? (
        <div className="text-center py-20 text-xs text-slate-400">Đang tải danh mục môn học...</div>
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
      ) : filteredSubjects.length === 0 ? (
        <EntityEmptyState
          entityName="môn học"
          hasAnyRecords={(summary?.total ?? 0) > 0}
          hasActiveFilters={activeFilterCount > 0 || searchQuery.trim().length > 0}
          onClearFilters={() => {
            setSearchQuery('');
            handleClearAllFilters();
          }}
          onCreate={canManageSubjects ? handleOpenCreate : undefined}
          createLabel="Thêm môn học mới"
        />
      ) : (
        <>
          {/* VIEW 1: TABLE VIEW */}
          {currentView === 'table' && (
            <div className="w-full bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-2xl overflow-hidden shadow-xs">
              <div
                ref={containerRef}
                role="region"
                aria-label="Bảng danh sách môn học"
                tabIndex={0}
                className="w-full overflow-x-auto focus-visible:outline-2 focus-visible:outline-blue-500"
              >
                <table className="w-full table-fixed text-left text-xs" style={{ width: '100%', minWidth: '100%' }}>
                  <thead className="bg-slate-50 dark:bg-[#1c2944]/75 border-b border-slate-200 dark:border-[#30415f] text-slate-500 font-bold uppercase tracking-wider text-[10px]">
                    <tr>
                      <ResizableTableHeader
                        width={getWidth('select')}
                        onResizeStart={(event) => startColumnResize('select', event)}
                        className="p-3.5"
                      >
                        <input
                          type="checkbox"
                          aria-label="Chọn tất cả môn học trong trang hiện tại"
                          checked={isAllSelected(paginatedSubjects)}
                          ref={(element) => {
                            if (element) element.indeterminate = isSomeSelected(paginatedSubjects);
                          }}
                          onChange={(e) => handleSelectAll(e.target.checked, paginatedSubjects)}
                          className="select-all-checkbox w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
                        />
                      </ResizableTableHeader>
                      {orderedVisibleProperties.map(renderSubjectPropertyHeader)}
                      <ResizableTableHeader
                        width={getWidth('actions')}
                        onResizeStart={(event) => startColumnResize('actions', event)}
                        className="p-3.5 text-center"
                      >Thao tác</ResizableTableHeader>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#30415f] font-medium">
                    {paginatedSubjects.map((sbj) => {
                      const isSelected = selectedIds.includes(sbj.id);
                      const assignedTeachers = teachers.filter((t) => t.subject_ids?.includes(sbj.id));

                      return (
                        <tr
                          key={sbj.id}
                          tabIndex={0}
                          onClick={() => setViewingSubject(sbj)}
                          onKeyDown={(event) => {
                            if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                              event.preventDefault();
                              setViewingSubject(sbj);
                            }
                          }}
                          className={`cursor-pointer hover:bg-slate-50/80 dark:hover:bg-[#1c2944]/70 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue-500 transition ${
                            isSelected ? 'bg-blue-50/50 dark:bg-[#1d3263]/30' : ''
                          }`}
                        >
                          <td className="p-3.5">
                            <input
                              type="checkbox"
                              aria-label={`Chọn môn học ${sbj.name}`}
                              checked={isSelected}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRowClick(sbj.id, e, paginatedSubjects);
                              }}
                              onChange={() => {}}
                              className="row-selection-checkbox w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
                            />
                          </td>
                          {orderedVisibleProperties.map((property) => renderSubjectPropertyCell(property, sbj, assignedTeachers))}
                          <td className="p-3.5 text-center space-x-1">
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                setViewingSubject(sbj);
                              }}
                              className="p-1 text-slate-400 hover:text-blue-600 rounded-lg hover:bg-slate-100 dark:hover:bg-[#26395d]"
                              title="Xem chi tiết"
                              aria-label={`Xem chi tiết ${sbj.name}`}
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            {canManageSubjects && (
                              <>
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    handleOpenEdit(sbj);
                                  }}
                                  className="p-1 text-slate-400 hover:text-amber-600 rounded-lg hover:bg-slate-100 dark:hover:bg-[#26395d]"
                                  title="Chỉnh sửa"
                                  aria-label={`Chỉnh sửa ${sbj.name}`}
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setDeleteConfirmId(sbj.id);
                                  }}
                                  className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-slate-100 dark:hover:bg-[#26395d]"
                                  title="Xóa vào thùng rác"
                                  aria-label={`Xóa ${sbj.name}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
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
              {paginatedSubjects.map((sbj) => {
                const isSelected = selectedIds.includes(sbj.id);
                const assignedTeachers = teachers.filter((t) => t.subject_ids?.includes(sbj.id));

                return (
                  <div
                    key={sbj.id}
                    className={`bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-xl p-3.5 flex items-center justify-between shadow-xs hover:border-blue-300 dark:hover:border-indigo-400 transition ${
                      isSelected ? 'bg-blue-50/50 dark:bg-[#1d3263]/30 border-blue-400' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        aria-label={`Chọn môn học ${sbj.name}`}
                        checked={isSelected}
                        onChange={() => {
                          setSelectedIds((prev) =>
                            prev.includes(sbj.id) ? prev.filter((i) => i !== sbj.id) : [...prev, sbj.id]
                          );
                        }}
                        className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
                      />
                      <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-950 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold text-xs shrink-0">
                        <BookOpen className="w-4 h-4" />
                      </div>
                      <button
                        type="button"
                        onClick={() => setViewingSubject(sbj)}
                        className="text-left focus-visible:outline-2 focus-visible:outline-blue-500 rounded-md"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono font-bold text-slate-400">{formatSubjectCode(sbj.id)}</span>
                          <h4 className="text-xs font-bold text-slate-900 dark:text-[#f4f7ff] hover:text-blue-600 dark:hover:text-[#b0c1ff]">{sbj.name}</h4>
                          <span
                            className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
                              statusBadges[sbj.status]?.class || 'bg-slate-100 text-slate-800'
                            }`}
                          >
                            {statusBadges[sbj.status]?.label || sbj.status}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 mt-1 text-[11px] text-slate-500 dark:text-[#9fb0cc]">
                          {assignedTeachers.length > 0 ? (
                            <span>GV: {assignedTeachers.map((t) => t.full_name).join(', ')}</span>
                          ) : (
                            <span className="italic">Chưa phân công giáo viên</span>
                          )}
                          {sbj.notes && <span>• {sbj.notes}</span>}
                        </div>
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setViewingSubject(sbj)}
                        className="p-1.5 text-slate-400 hover:text-blue-600 rounded-lg hover:bg-slate-100 dark:hover:bg-[#26395d] text-xs"
                        title="Xem chi tiết"
                        aria-label={`Xem chi tiết ${sbj.name}`}
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      {canManageSubjects && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(sbj)}
                            className="p-1.5 text-slate-400 hover:text-amber-600 rounded-lg hover:bg-slate-100 dark:hover:bg-[#26395d] text-xs"
                            title="Sửa"
                            aria-label={`Chỉnh sửa ${sbj.name}`}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmId(sbj.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-slate-100 dark:hover:bg-[#26395d] text-xs"
                            title="Xóa"
                            aria-label={`Xóa ${sbj.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* VIEW 3: KANBAN / BOARD VIEW */}
          {currentView === 'board' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[
                { status: 'active', title: 'Đang sử dụng', color: 'border-emerald-500' },
                { status: 'inactive', title: 'Ngừng sử dụng', color: 'border-slate-400' },
              ].map((col) => {
                const colSubjects = paginatedSubjects.filter((s) => s.status === col.status);
                return (
                  <div
                    key={col.status}
                    className="bg-slate-100/70 dark:bg-[#151e34]/85 border border-slate-200 dark:border-[#30415f] rounded-2xl p-3.5 space-y-3"
                  >
                    <div className="flex items-center justify-between px-1">
                      <div className="flex items-center gap-2">
                        <span className={`w-2.5 h-2.5 rounded-full ${col.status === 'active' ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                        <h3 className="text-xs font-bold text-slate-800 dark:text-[#eef4ff] uppercase tracking-wider">
                          {col.title}
                        </h3>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white dark:bg-[#1c2944] text-slate-500 dark:text-[#9fb0cc] shadow-2xs">
                          {colSubjects.length}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2 min-h-[160px]">
                      {colSubjects.map((sbj) => {
                        const isSelected = selectedIds.includes(sbj.id);
                        const assignedTeachers = teachers.filter((t) => t.subject_ids?.includes(sbj.id));

                        return (
                          <div
                            key={sbj.id}
                            className={`bg-white dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl p-3 shadow-xs space-y-2 transition hover:shadow-md ${
                              isSelected ? 'ring-2 ring-blue-500' : ''
                            }`}
                          >
                            <div className="flex items-start justify-between">
                              <div className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  aria-label={`Chọn môn học ${sbj.name}`}
                                  checked={isSelected}
                                  onChange={() => {
                                    setSelectedIds((prev) =>
                                      prev.includes(sbj.id) ? prev.filter((i) => i !== sbj.id) : [...prev, sbj.id]
                                    );
                                  }}
                                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
                                />
                                <button
                                  type="button"
                                  onClick={() => setViewingSubject(sbj)}
                                  className="text-xs font-bold text-slate-900 dark:text-[#f4f7ff] hover:text-blue-600 dark:hover:text-[#b0c1ff] text-left cursor-pointer"
                                >
                                  {sbj.name}
                                </button>
                              </div>
                              {canManageSubjects && (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEdit(sbj)}
                                    title="Chỉnh sửa"
                                    aria-label={`Chỉnh sửa ${sbj.name}`}
                                    className="p-1 text-slate-400 hover:text-amber-500"
                                  >
                                    <Edit2 className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeleteConfirmId(sbj.id)}
                                    title="Xóa"
                                    aria-label={`Xóa ${sbj.name}`}
                                    className="p-1 text-slate-400 hover:text-rose-500"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                            </div>

                            <p className="text-[11px] text-slate-500 dark:text-[#9fb0cc] line-clamp-2">
                              {sbj.notes || 'Không có ghi chú.'}
                            </p>

                            {assignedTeachers.length > 0 && (
                              <div className="flex flex-wrap gap-1 pt-1">
                                {assignedTeachers.map((t) => (
                                  <span
                                    key={t.id}
                                    style={{
                                      backgroundColor: `${t.calendar_color || '#2563EB'}18`,
                                      color: t.calendar_color || '#2563EB',
                                    }}
                                    className="px-1.5 py-0.5 rounded text-[9px] font-bold"
                                  >
                                    {t.full_name}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {colSubjects.length === 0 && (
                        <div className="text-center py-8 text-xs text-slate-400 italic">Không có môn nào</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* VIEW 4: GALLERY / CARDS VIEW */}
          {currentView === 'gallery' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
              {paginatedSubjects.map((sbj) => {
                const isSelected = selectedIds.includes(sbj.id);
                const assignedTeachers = teachers.filter((t) => t.subject_ids?.includes(sbj.id));

                return (
                  <div
                    key={sbj.id}
                    className={`bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-2xl p-4 shadow-xs hover:shadow-md transition space-y-3 flex flex-col justify-between ${
                      isSelected ? 'ring-2 ring-blue-500 bg-blue-50/20 dark:bg-[#1d3263]/30' : ''
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            aria-label={`Chọn môn học ${sbj.name}`}
                            checked={isSelected}
                            onChange={() => {
                              setSelectedIds((prev) =>
                                prev.includes(sbj.id) ? prev.filter((i) => i !== sbj.id) : [...prev, sbj.id]
                              );
                            }}
                            className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
                          />
                          <div className="w-8 h-8 rounded-xl bg-blue-100 dark:bg-blue-950 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold">
                            <BookOpen className="w-4 h-4" />
                          </div>
                        </div>
                        <span
                          className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${
                            statusBadges[sbj.status]?.class || 'bg-slate-100 text-slate-800'
                          }`}
                        >
                          {statusBadges[sbj.status]?.label || sbj.status}
                        </span>
                      </div>

                      <div>
                        <button
                          type="button"
                          onClick={() => setViewingSubject(sbj)}
                          className="text-sm font-bold text-slate-900 dark:text-[#f4f7ff] hover:text-blue-600 dark:hover:text-[#b0c1ff] text-left cursor-pointer"
                        >
                          <span
                            className="mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle"
                            style={{ backgroundColor: sbj.calendar_color || getDefaultSubjectColor(sbj.id) }}
                            title="Màu môn học"
                          />
                          {sbj.name}
                        </button>
                        <p className="text-[11px] text-slate-500 dark:text-[#9fb0cc] mt-1 line-clamp-2">
                          {sbj.notes || 'Không có ghi chú.'}
                        </p>
                      </div>

                      {assignedTeachers.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {assignedTeachers.map((t) => (
                            <span
                              key={t.id}
                              style={{
                                backgroundColor: `${t.calendar_color || '#2563EB'}18`,
                                color: t.calendar_color || '#2563EB',
                              }}
                              className="px-1.5 py-0.5 rounded text-[9px] font-bold"
                            >
                              {t.full_name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {canManageSubjects && (
                      <div className="flex items-center justify-end gap-1 pt-2 border-t border-slate-100 dark:border-[#30415f]">
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(sbj)}
                          className="px-2.5 py-1 text-xs font-semibold text-slate-600 dark:text-[#c1d0e8] hover:bg-slate-100 dark:hover:bg-[#26395d] rounded-lg"
                        >
                          Sửa
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmId(sbj.id)}
                          className="px-2.5 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg"
                        >
                          Xóa
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {currentView === 'board' && totalItems > subjects.length && (
            <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-[#1c2944] border border-blue-200 dark:border-[#3b4f72] text-[11px] text-blue-700 dark:text-[#b0c1ff] text-center">
              Đang hiển thị {subjects.length}/{totalItems} môn học đầu tiên ở chế độ Bảng Kanban.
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
              itemLabel="môn học"
            />
          )}
        </>
      )}

      {/* Floating Bulk Action Toolbar */}
      {canManageSubjects && (
        <BulkToolbar
          selectedCount={selectedIds.length}
          onClearSelection={() => setSelectedIds([])}
          onExport={handleExportExcel}
          onDelete={() => setIsBulkDeleteConfirm(true)}
        />
      )}

      {/* Bulk Delete Confirm Modal */}
      <ConfirmModal
        isOpen={isBulkDeleteConfirm}
        title={`Xóa ${selectedIds.length} môn học vào Thùng rác?`}
        message="Các môn học đã chọn sẽ được chuyển vào Thùng rác và có thể khôi phục lại sau."
        confirmText="Xác nhận xóa tất cả"
        isDestructive={true}
        onConfirm={handleBulkDelete}
        onClose={() => setIsBulkDeleteConfirm(false)}
      />

      {/* Single Delete Modal */}
      <ConfirmModal
        isOpen={deleteConfirmId !== null}
        title="Xóa môn học vào Thùng rác?"
        message="Môn học sẽ được chuyển vào Thùng rác và có thể khôi phục lại sau."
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

      {/* Discard Unsaved Form Changes Modal */}
      <ConfirmModal
        isOpen={isDiscardConfirmOpen}
        title="Hủy thay đổi chưa lưu?"
        message="Bạn có thay đổi chưa lưu trong biểu mẫu môn học. Bạn có chắc chắn muốn đóng?"
        confirmText="Hủy thay đổi"
        cancelText="Tiếp tục sửa"
        isDestructive={true}
        onConfirm={closeFormImmediately}
        onClose={() => setIsDiscardConfirmOpen(false)}
      />

      {/* Form Modal */}
      <SubjectFormModal
        isOpen={isFormOpen}
        onClose={handleCloseForm}
        editingSubject={editingSubject}
        formData={formData}
        setFormData={setFormData}
        onSubmit={handleSaveForm}
        submitting={submitting}
      />

      {/* Detail Modal */}
      <SubjectDetailModal
        subject={viewingSubject}
        onClose={() => setViewingSubject(null)}
        onEdit={
          canManageSubjects
            ? (subject) => {
                setViewingSubject(null);
                handleOpenEdit(subject);
              }
            : undefined
        }
        assignedTeachers={viewingSubjectTeachers}
        assignedClasses={viewingSubjectClasses}
        statusBadges={statusBadges}
        formatSubjectCode={formatSubjectCode}
      />
    </div>
  );
};
