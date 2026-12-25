import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { previewBulkArchive, bulkArchiveClasses } from '../api/client';
import { ClassItem, Student } from '../types';
import { ViewType } from '../components/ViewSwitcher';
import { BulkToolbar } from '../components/BulkToolbar';
import { ConfirmModal } from '../components/ConfirmModal';
import { EntityEmptyState } from '../components/EntityEmptyState';
import { KpiSummaryStrip } from '../components/KpiSummaryStrip';
import { PaginationBar } from '../components/PaginationBar';
import { useToast } from '../components/useToast';
import { ImportModal, FieldDefinition } from '../components/ImportModal';
import { useRowSelection } from '../hooks/useRowSelection';
import { useServerPagination } from '../hooks/useServerPagination';
import { usePermissions } from '../utils/permissions';
import { setStorageItem } from '../utils/safeStorage';
import { useSavedViews } from '../hooks/useSavedViews';
import { SortOption } from '../components/SortDropdown';
import { ClassServerQueryParams, useClassesData } from '../features/classes/hooks/useClassesData';
import { printClassRosterSheet } from '../utils/printTemplates';
import { useClassFilters } from '../features/classes/hooks/useClassFilters';
import { useClassForm } from '../features/classes/hooks/useClassForm';
import {
  CLASS_PROPERTY_DEFINITIONS,
  ENTITY_COLUMN_ORDER_STORAGE_KEYS,
  ENTITY_PROPERTY_STORAGE_KEYS,
  ClassPropertyKey,
  loadEntityProperties,
} from '../utils/entityPropertyVisibility';
import {
  ClassToolbar,
  ClassTableView,
  ClassListView,
  ClassBoardView,
  ClassGalleryView,
  ClassFormModal,
  ClassDetailModal,
} from '../features/classes/components';
import { ClassCloneModal } from '../features/classes/components/ClassCloneModal';
import { StudentTransferModal } from '../features/students/components/StudentTransferModal';

const classImportFields: FieldDefinition[] = [
  { key: 'name', label: 'Tên lớp học', required: true, aliases: ['tên lớp', 'tên lớp học', 'lớp', 'class name', 'classname'] },
  { key: 'mode', label: 'Hình thức', aliases: ['hình thức', 'mode', 'online/offline/hybrid'] },
  { key: 'location', label: 'Phòng học', aliases: ['phòng học', 'địa điểm', 'location', 'room'] },
  { key: 'default_fee', label: 'Học phí mặc định', type: 'number', aliases: ['học phí', 'học phí mặc định', 'fee', 'tuition'] },
  { key: 'fee_type', label: 'Kiểu tính phí', aliases: ['kiểu tính phí', 'loại học phí', 'fee type'] },
  { key: 'expected_sessions_month', label: 'Số buổi/tháng', type: 'number', aliases: ['số buổi', 'số buổi/tháng', 'sessions'] },
  { key: 'start_date', label: 'Ngày bắt đầu', type: 'date', aliases: ['ngày bắt đầu', 'khai giảng', 'start date'] },
  { key: 'notes', label: 'Ghi chú', aliases: ['ghi chú', 'notes'] },
];
export type { ClassSortField } from '../features/classes/types';
import { ClassSortField } from '../features/classes/types';

const CLASS_SORT_OPTIONS: SortOption<ClassSortField>[] = [
  {
    key: 'name',
    label: 'Tên lớp',
    ascShort: 'A → Z',
    descShort: 'Z → A',
    ascLabel: 'A → Z (Tăng dần)',
    descLabel: 'Z → A (Giảm dần)',
  },
  {
    key: 'grade',
    label: 'Khối',
    ascShort: '1 → 12',
    descShort: '12 → 1',
    ascLabel: 'Khối 1 → Khối 12 (Tăng dần)',
    descLabel: 'Khối 12 → Khối 1 (Giảm dần)',
  },
  {
    key: 'mode',
    label: 'Hình thức',
    ascShort: 'A → Z',
    descShort: 'Z → A',
    ascLabel: 'A → Z (Tăng dần)',
    descLabel: 'Z → A (Giảm dần)',
  },
  {
    key: 'teacher',
    label: 'Giáo viên',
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
  {
    key: 'default_fee',
    label: 'Học phí',
    ascShort: 'Thấp → Cao',
    descShort: 'Cao → Thấp',
    ascLabel: 'Thấp → Cao (Tăng dần)',
    descLabel: 'Cao → Thấp (Giảm dần)',
  },
  {
    key: 'created_at',
    label: 'Ngày tạo',
    ascShort: 'Cũ → Mới',
    descShort: 'Mới → Cũ',
    ascLabel: 'Cũ nhất → Mới nhất (Tăng dần)',
    descLabel: 'Mới nhất → Cũ nhất (Giảm dần)',
  },
];

const CLASS_PROPERTY_KEYS: ClassPropertyKey[] = CLASS_PROPERTY_DEFINITIONS.map((property) => property.key);

export const Classes: React.FC = () => {
  const { toast } = useToast();
  const { canImport, user } = usePermissions();
  const isAdmin = user?.role === 'admin';
  const canManageClasses = user?.role === 'admin' || user?.role === 'staff';
  const [serverQuery, setServerQuery] = useState<ClassServerQueryParams>({ skip: 0, limit: 25 });
  const [capacityFilter, setCapacityFilter] = useState<'full' | null>(null);

  const {
    classes,
    totalClasses,
    summary,
    teachers,
    subjects,
    allStudents,
    orgSettings,
    studentMap,
    loading,
    error,
    loadData,
    loadStudents,
    teacherMap,
    subjectMap,
    getPrimaryTeacherName,
    getMinGrade,
  } = useClassesData(serverQuery);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  const [currentView, setCurrentView] = useState<ViewType>('table');
  const [searchQuery, setSearchQuery] = useState('');
  const [studentSearchInClass, setStudentSearchInClass] = useState('');
  const [visibleProperties, setVisibleProperties] = useState<ClassPropertyKey[]>(() => loadEntityProperties(
    ENTITY_PROPERTY_STORAGE_KEYS.classes,
    CLASS_PROPERTY_KEYS,
    CLASS_PROPERTY_KEYS,
  ));
  const [columnOrder, setColumnOrder] = useState<ClassPropertyKey[]>(() => loadEntityProperties(
    ENTITY_COLUMN_ORDER_STORAGE_KEYS.classes,
    CLASS_PROPERTY_KEYS,
    CLASS_PROPERTY_KEYS,
  ));

  useEffect(() => {
    setStorageItem(ENTITY_PROPERTY_STORAGE_KEYS.classes, JSON.stringify(visibleProperties));
  }, [visibleProperties]);

  useEffect(() => {
    setStorageItem(ENTITY_COLUMN_ORDER_STORAGE_KEYS.classes, JSON.stringify(columnOrder));
  }, [columnOrder]);

  const {
    selectedGrades, setSelectedGrades,
    selectedStudentIds, setSelectedStudentIds,
    selectedModes, setSelectedModes,
    selectedTeacherIds, setSelectedTeacherIds,
    selectedStatuses, setSelectedStatuses,
    selectedFeeTypes, setSelectedFeeTypes,
    sortField, setSortField,
    sortDirection, setSortDirection,
    gradeOptions, studentOptions, modeOptions, teacherOptions, statusOptions, feeTypeOptions,
    activeFilterCount, handleClearAllFilters, handleHeaderSort,
    filteredClasses, filteredStudentsForClass,
  } = useClassFilters({ classes, allStudents, teacherMap, subjectMap, searchQuery, studentSearchInClass, getPrimaryTeacherName, getMinGrade });

  type ClassViewConfig = {
    currentView: ViewType;
    searchQuery: string;
    selectedGrades: (number | string)[];
    selectedStudentIds: (number | string)[];
    selectedModes: string[];
    selectedTeacherIds: (number | string)[];
    selectedStatuses: string[];
    selectedFeeTypes: string[];
    sortField: ClassSortField | null;
    sortDirection: 'asc' | 'desc';
    visibleProperties: ClassPropertyKey[];
    columnOrder: ClassPropertyKey[];
  };

  const classViewConfig: ClassViewConfig = {
    currentView,
    searchQuery,
    selectedGrades,
    selectedStudentIds,
    selectedModes,
    selectedTeacherIds,
    selectedStatuses,
    selectedFeeTypes,
    sortField,
    sortDirection,
    visibleProperties,
    columnOrder,
  };
  const applyClassView = useCallback((config: Partial<ClassViewConfig>) => {
    if (config.currentView) setCurrentView(config.currentView);
    if (typeof config.searchQuery === 'string') setSearchQuery(config.searchQuery);
    if (Array.isArray(config.selectedGrades)) setSelectedGrades(config.selectedGrades);
    if (Array.isArray(config.selectedStudentIds)) setSelectedStudentIds(config.selectedStudentIds);
    if (Array.isArray(config.selectedModes)) setSelectedModes(config.selectedModes);
    if (Array.isArray(config.selectedTeacherIds)) setSelectedTeacherIds(config.selectedTeacherIds);
    if (Array.isArray(config.selectedStatuses)) setSelectedStatuses(config.selectedStatuses);
    if (Array.isArray(config.selectedFeeTypes)) setSelectedFeeTypes(config.selectedFeeTypes);
    if ('sortField' in config) setSortField(config.sortField ?? null);
    if (config.sortDirection === 'asc' || config.sortDirection === 'desc') setSortDirection(config.sortDirection);
    if (Array.isArray(config.visibleProperties)) setVisibleProperties(config.visibleProperties);
    if (Array.isArray(config.columnOrder)) setColumnOrder(config.columnOrder);
  }, [setSelectedFeeTypes, setSelectedGrades, setSelectedModes, setSelectedStatuses, setSelectedStudentIds, setSelectedTeacherIds, setSortDirection, setSortField]);
  const savedViewState = useSavedViews({
    module: 'classes',
    config: classViewConfig,
    applyConfig: applyClassView,
    toast,
  });

  const { selectedIds, setSelectedIds, handleRowClick, handleSelectAll, isAllSelected } = useRowSelection<ClassItem>();
  const paginationResetKey = JSON.stringify([
    searchQuery,
    selectedGrades,
    selectedStudentIds,
    selectedModes,
    selectedTeacherIds,
    selectedStatuses,
    selectedFeeTypes,
    capacityFilter,
    sortField,
    sortDirection,
  ]);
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

  useEffect(() => {
    setTotalItems(totalClasses);
  }, [totalClasses, setTotalItems]);

  const nextServerQuery = useMemo<ClassServerQueryParams>(() => {
    const isBoard = currentView === 'board';
    const numericGrades = selectedGrades.filter((g): g is number => typeof g === 'number');
    const numericTeacherIds = selectedTeacherIds.filter((t): t is number => typeof t === 'number');
    const validModes = selectedModes.filter((m) => m !== 'none');
    const backendSort =
      sortField === 'name' ||
      sortField === 'status' ||
      sortField === 'mode' ||
      sortField === 'default_fee' ||
      sortField === 'created_at'
        ? sortField
        : undefined;
    return {
      skip: isBoard ? 0 : skip,
      limit: isBoard ? 200 : pageSize,
      search: searchQuery.trim() || undefined,
      statuses: selectedStatuses.length > 0 ? selectedStatuses : undefined,
      modes: validModes.length > 0 ? validModes : undefined,
      teacher_ids: numericTeacherIds.length > 0 ? numericTeacherIds : undefined,
      grades: numericGrades.length > 0 ? numericGrades : undefined,
      capacity_state: capacityFilter || undefined,
      sort_by: backendSort,
      sort_order: sortDirection,
    };
  }, [
    capacityFilter,
    currentView,
    pageSize,
    searchQuery,
    selectedGrades,
    selectedModes,
    selectedStatuses,
    selectedTeacherIds,
    skip,
    sortDirection,
    sortField,
  ]);

  const nextServerQuerySig = JSON.stringify(nextServerQuery);
  useEffect(() => {
    setServerQuery((prev) => (JSON.stringify(prev) === nextServerQuerySig ? prev : nextServerQuery));
  }, [nextServerQuery, nextServerQuerySig]);

  const needsClientRefinement =
    selectedFeeTypes.length > 0 ||
    selectedStudentIds.length > 0 ||
    selectedGrades.includes('none') ||
    selectedModes.includes('none') ||
    selectedTeacherIds.includes('unassigned');

  const paginatedClasses = needsClientRefinement ? filteredClasses : classes;
  const [isArchivePreviewOpen, setIsArchivePreviewOpen] = useState(false);
  const [archivePreviewData, setArchivePreviewData] = useState<{selected_classes: number, affected_memberships: number, affected_future_lessons: number} | null>(null);
  const [isArchiving, setIsArchiving] = useState(false);
  const [cloningClass, setCloningClass] = useState<ClassItem | null>(null);
  const [transferTarget, setTransferTarget] = useState<{ student: Student; fromClassId: number } | null>(null);

  const handleOpenBulkArchive = async () => {
    try {
      const data = await previewBulkArchive(selectedIds);
      setArchivePreviewData(data);
      setIsArchivePreviewOpen(true);
    } catch (err: any) {
      toast(err.message || 'Lỗi khi lấy thông tin lưu trữ', 'error');
    }
  };

  const handleConfirmBulkArchive = async () => {
    try {
      setIsArchiving(true);
      const res = await bulkArchiveClasses(selectedIds);
      if (res.ok) {
        toast(`Đã lưu trữ ${res.archived_count} lớp học`, 'success');
        setSelectedIds([]);
        setIsArchivePreviewOpen(false);
        loadData();
      }
    } catch (err: any) {
      toast(err.message || 'Lỗi khi lưu trữ lớp học', 'error');
    } finally {
      setIsArchiving(false);
    }
  };

  const {
    isFormOpen,
    isDiscardConfirmOpen, setIsDiscardConfirmOpen,
    closeFormImmediately,
    editingClass,
    viewingClass, setViewingClass,
    classStudents,
    loadingStudents,
    deleteConfirmId, setDeleteConfirmId,
    isBulkDeleteConfirm, setIsBulkDeleteConfirm,
    fieldErrors, setFieldErrors,
    formErrorMessage,
    capacityConflict, setCapacityConflict,
    confirmSaveOverCapacity,
    submitting,
    formData, setFormData,
    duplicateClassName,
    isFormReallyDirty,
    setIsFormDirty,
    handleOpenCreate,
    handleOpenEdit,
    handleCloseForm,
    handleSaveForm,
    handleViewDetail,
    handleDelete,
    handleBulkDelete,
    formatMoney,
    statusBadges,
  } = useClassForm({ toast, loadData, loadStudents, classes, selectedIds, setSelectedIds: setSelectedIds as any, subjects, teachers, setStudentSearchInClass });

  return (
    <div className="space-y-5">
      <ClassToolbar
        onOpenImport={canImport ? () => setIsImportModalOpen(true) : undefined}
        onOpenCreate={canManageClasses ? handleOpenCreate : undefined}
        currentView={currentView}
        onViewChange={setCurrentView}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        activeFilterCount={activeFilterCount}
        onClearAllFilters={handleClearAllFilters}
        gradeOptions={gradeOptions}
        selectedGrades={selectedGrades}
        onGradesChange={setSelectedGrades}
        studentOptions={studentOptions}
        selectedStudentIds={selectedStudentIds}
        onStudentIdsChange={setSelectedStudentIds}
        modeOptions={modeOptions}
        selectedModes={selectedModes}
        onModesChange={setSelectedModes}
        teacherOptions={teacherOptions}
        selectedTeacherIds={selectedTeacherIds}
        onTeacherIdsChange={setSelectedTeacherIds}
        statusOptions={statusOptions}
        selectedStatuses={selectedStatuses}
        onStatusesChange={setSelectedStatuses}
        feeTypeOptions={feeTypeOptions}
        selectedFeeTypes={selectedFeeTypes}
        onFeeTypesChange={setSelectedFeeTypes}
        sortField={sortField}
        sortDirection={sortDirection}
        onSortChange={(field, direction) => {
          setSortField(field);
          setSortDirection(direction);
        }}
        sortOptions={CLASS_SORT_OPTIONS}
        visibleProperties={visibleProperties}
        onVisiblePropertiesChange={setVisibleProperties}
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
            label: 'Tổng lớp học',
            value: summary?.total ?? totalItems,
            sublabel: summary ? `${summary.total_active_enrollments} lượt ghi danh` : undefined,
            accent: 'slate',
            active: selectedStatuses.length === 0 && capacityFilter === null,
            onClick: () => {
              setSelectedStatuses([]);
              setCapacityFilter(null);
            },
          },
          {
            id: 'active',
            label: 'Đang mở',
            value: summary?.active ?? 0,
            accent: 'emerald',
            active: selectedStatuses.length === 1 && selectedStatuses[0] === 'active' && capacityFilter === null,
            onClick: () => {
              setCapacityFilter(null);
              setSelectedStatuses((prev) => (prev.length === 1 && prev[0] === 'active' ? [] : ['active']));
            },
          },
          {
            id: 'paused',
            label: 'Tạm dừng',
            value: summary?.paused ?? 0,
            accent: 'amber',
            active: selectedStatuses.length === 1 && selectedStatuses[0] === 'paused' && capacityFilter === null,
            onClick: () => {
              setCapacityFilter(null);
              setSelectedStatuses((prev) => (prev.length === 1 && prev[0] === 'paused' ? [] : ['paused']));
            },
          },
          {
            id: 'full',
            label: 'Đầy sĩ số',
            value: summary?.full_classes ?? 0,
            accent: 'rose',
            active: capacityFilter === 'full',
            onClick: () => {
              setSelectedStatuses([]);
              setCapacityFilter((prev) => (prev === 'full' ? null : 'full'));
            },
          },
          {
            id: 'archived',
            label: 'Đã lưu trữ',
            value: summary?.archived ?? 0,
            accent: 'purple',
            active: selectedStatuses.length === 1 && selectedStatuses[0] === 'archived' && capacityFilter === null,
            onClick: () => {
              setCapacityFilter(null);
              setSelectedStatuses((prev) => (prev.length === 1 && prev[0] === 'archived' ? [] : ['archived']));
            },
          },
        ]}
      />

      {loading ? (
        <div className="text-center py-20 text-xs text-slate-400">Đang tải danh sách lớp học...</div>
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
      ) : paginatedClasses.length === 0 ? (
        <EntityEmptyState
          entityName="lớp học"
          hasAnyRecords={(summary?.total ?? 0) > 0}
          hasActiveFilters={activeFilterCount > 0 || capacityFilter !== null || searchQuery.trim().length > 0}
          onClearFilters={() => {
            setSearchQuery('');
            setCapacityFilter(null);
            handleClearAllFilters();
          }}
          onCreate={canManageClasses ? handleOpenCreate : undefined}
          createLabel="Tạo lớp học mới"
        />
      ) : (
        <>
          {currentView === 'table' && (
            <ClassTableView
              classes={paginatedClasses}
              allStudents={allStudents}
              studentMap={studentMap}
              selectedIds={canManageClasses ? selectedIds : []}
              onSelectRow={canManageClasses ? handleRowClick : () => {}}
              onSelectAll={canManageClasses ? handleSelectAll : () => {}}
              isAllSelected={canManageClasses ? isAllSelected : () => false}
              sortField={sortField}
              sortDirection={sortDirection}
              onHeaderSort={handleHeaderSort}
              onViewDetail={handleViewDetail}
              onEdit={canManageClasses ? handleOpenEdit : undefined}
              onClone={canManageClasses ? setCloningClass : undefined}
              onDelete={canManageClasses ? setDeleteConfirmId : undefined}
              formatMoney={formatMoney}
              statusBadges={statusBadges}
              visibleProperties={visibleProperties}
              columnOrder={columnOrder}
              onColumnOrderChange={setColumnOrder}
            />
          )}

          {currentView === 'list' && (
            <ClassListView
              classes={paginatedClasses}
              onViewDetail={handleViewDetail}
              onEdit={canManageClasses ? handleOpenEdit : undefined}
              onDelete={canManageClasses ? setDeleteConfirmId : undefined}
              formatMoney={formatMoney}
              statusBadges={statusBadges}
            />
          )}

          {currentView === 'board' && (
            <ClassBoardView
              classes={paginatedClasses}
              onViewDetail={handleViewDetail}
              formatMoney={formatMoney}
              statusBadges={statusBadges}
            />
          )}

          {currentView === 'gallery' && (
            <ClassGalleryView
              classes={paginatedClasses}
              onViewDetail={handleViewDetail}
              onEdit={canManageClasses ? handleOpenEdit : undefined}
              onDelete={canManageClasses ? setDeleteConfirmId : undefined}
              formatMoney={formatMoney}
              statusBadges={statusBadges}
            />
          )}

          {currentView === 'board' && totalItems > paginatedClasses.length && (
            <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-[#1c2944] border border-blue-200 dark:border-[#3b4f72] text-[11px] text-blue-700 dark:text-[#b0c1ff] text-center">
              Đang hiển thị {paginatedClasses.length}/{totalItems} lớp học đầu tiên ở chế độ Bảng Kanban. Hãy lọc thêm hoặc chuyển sang dạng Bảng để xem toàn bộ.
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
              itemLabel="lớp học"
            />
          )}
        </>
      )}

      {/* Bulk Toolbar */}
      {canManageClasses && (
        <BulkToolbar
          selectedCount={selectedIds.length}
          onClearSelection={() => setSelectedIds([])}
          onDelete={() => setIsBulkDeleteConfirm(true)}
          onArchive={isAdmin ? handleOpenBulkArchive : undefined}
          exportData={filteredClasses.filter((c) => selectedIds.includes(c.id))}
          exportFileName="danh-sach-lop-hoc.xlsx"
        />
      )}

      {/* Single Delete Confirm Modal */}
      <ConfirmModal
        isOpen={deleteConfirmId !== null}
        title="Xóa lớp học vào Thùng rác?"
        message="Lớp học sẽ được chuyển vào Thùng rác. Bạn có thể khôi phục lại bất cứ lúc nào."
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
        message="Bạn có thay đổi chưa lưu trong biểu mẫu lớp học. Bạn có chắc chắn muốn đóng?"
        confirmText="Hủy thay đổi"
        cancelText="Tiếp tục sửa"
        isDestructive={true}
        onConfirm={closeFormImmediately}
        onClose={() => setIsDiscardConfirmOpen(false)}
      />

      {/* Archive Preview Modal */}
      <ConfirmModal
        isOpen={isArchivePreviewOpen}
        title={`Lưu trữ ${archivePreviewData?.selected_classes || 0} lớp học (Đóng học kỳ)?`}
        message={
          `Hành động này sẽ:\n- Chuyển trạng thái các lớp đã chọn thành "Đã lưu trữ".\n- Kết thúc trạng thái học của ${archivePreviewData?.affected_memberships || 0} học sinh (giữ nguyên lịch sử).\n- Hủy bỏ ${archivePreviewData?.affected_future_lessons || 0} buổi học trong tương lai (từ hôm nay trở đi).\n- Toàn bộ lịch sử điểm danh, học phí và các buổi học cũ đều được giữ nguyên an toàn.\n\nBạn có chắc chắn muốn tiếp tục?`
        }
        confirmText={isArchiving ? "Đang xử lý..." : "Xác nhận lưu trữ"}
        isDestructive={true}
        onConfirm={handleConfirmBulkArchive}
        onClose={() => setIsArchivePreviewOpen(false)}
      />

      {/* Bulk Delete Confirm Modal */}
      <ConfirmModal
        isOpen={isBulkDeleteConfirm}
        title={`Xóa ${selectedIds.length} lớp học vào Thùng rác?`}
        message="Các lớp học đã chọn sẽ được chuyển vào Thùng rác và có thể khôi phục lại."
        confirmText="Xóa tất cả"
        isDestructive={true}
        onConfirm={handleBulkDelete}
        onClose={() => setIsBulkDeleteConfirm(false)}
      />

      {/* Add / Edit Class Modal */}
      <ClassFormModal
        isOpen={isFormOpen}
        editingClass={editingClass}
        formData={formData}
        setFormData={setFormData}
        setIsFormDirty={setIsFormDirty}
        fieldErrors={fieldErrors}
        setFieldErrors={setFieldErrors}
        formErrorMessage={formErrorMessage}
        submitting={submitting}
        isFormReallyDirty={isFormReallyDirty}
        duplicateClassName={duplicateClassName}
        handleCloseForm={handleCloseForm}
        handleSaveForm={handleSaveForm}
        teachers={teachers}
        subjects={subjects}
        allStudents={allStudents}
        studentSearchInClass={studentSearchInClass}
        setStudentSearchInClass={setStudentSearchInClass}
        filteredStudentsForClass={filteredStudentsForClass}
      />

      {/* Class Detail Drawer */}
      <ClassDetailModal
        viewingClass={viewingClass}
        onClose={() => setViewingClass(null)}
        onEdit={canManageClasses ? (cls) => {
          setViewingClass(null);
          handleOpenEdit(cls);
        } : undefined}
        onClone={canManageClasses ? (cls) => setCloningClass(cls) : undefined}
        onPrint={(cls, studentsList) => {
          printClassRosterSheet({
            cls,
            students: studentsList,
            teachers,
            subjects,
            orgSettings,
          });
        }}
        onTransferStudent={canManageClasses ? (st, fromClassId) => setTransferTarget({ student: st, fromClassId }) : undefined}
        onRefresh={() => {
          void loadData();
          if (viewingClass) void handleViewDetail(viewingClass);
        }}
        classStudents={classStudents}
        loadingStudents={loadingStudents}
        allStudents={allStudents}
        teachers={teachers}
        subjects={subjects}
        canManageClasses={canManageClasses}
        formatMoney={formatMoney}
      />

      {/* Clone Class Modal */}
      <ClassCloneModal
        sourceClass={cloningClass}
        onClose={() => setCloningClass(null)}
        onCloned={() => void loadData()}
      />

      {/* Transfer Student Modal (triggered from Class Drawer) */}
      <StudentTransferModal
        isOpen={transferTarget !== null}
        onClose={() => setTransferTarget(null)}
        student={transferTarget?.student ?? null}
        initialFromClassId={transferTarget?.fromClassId ?? null}
        classes={classes}
        onTransferred={() => {
          void loadData();
          if (viewingClass) void handleViewDetail(viewingClass);
        }}
      />

      {/* Soft Capacity Confirm Modal for Class Create/Edit */}
      <ConfirmModal
        isOpen={capacityConflict !== null}
        title="Sĩ số lớp vượt mức tối đa"
        message={capacityConflict?.message || ''}
        confirmText="Vẫn lưu vượt sĩ số"
        cancelText="Quay lại chỉnh sửa"
        onConfirm={confirmSaveOverCapacity}
        onClose={() => setCapacityConflict(null)}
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
          module="classes"
          title="Nhập Lớp học từ File (PDF, HTML, MD, CSV, Excel)"
          fields={classImportFields}
        />
      )}
    </div>
  );
};
