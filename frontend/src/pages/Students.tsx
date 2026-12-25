import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { GraduationCap, UserPlus } from 'lucide-react';
import { useToast } from '../components/useToast';
import { ViewType } from '../components/ViewSwitcher';
import { Student, StudentSortField } from '../types';
import { api } from '../api/client';
import { BulkToolbar } from '../components/BulkToolbar';
import { ConfirmModal } from '../components/ConfirmModal';
import { EntityEmptyState } from '../components/EntityEmptyState';
import { KpiSummaryStrip } from '../components/KpiSummaryStrip';
import { PaginationBar } from '../components/PaginationBar';
import { ImportModal, FieldDefinition } from '../components/ImportModal';
import { useServerPagination } from '../hooks/useServerPagination';
import { getLocalTodayString } from '../utils/dateUtils';
import { formatClassName, formatDate } from '../utils/formatters';
import { printStudentProfileSheet } from '../utils/printTemplates';
import { useRowSelection } from '../hooks/useRowSelection';
import { usePermissions } from '../utils/permissions';
import { setStorageItem } from '../utils/safeStorage';
import { useSavedViews } from '../hooks/useSavedViews';

import { StudentServerQueryParams, useStudentsData } from '../features/students/hooks/useStudentsData';
import { useStudentFilters } from '../features/students/hooks/useStudentFilters';
import { useStudentForm } from '../features/students/hooks/useStudentForm';
import {
  ENTITY_PROPERTY_STORAGE_KEYS,
  STUDENT_PROPERTY_DEFINITIONS,
  StudentPropertyKey,
  loadEntityProperties,
} from '../utils/entityPropertyVisibility';
import {
  StudentToolbar,
  StudentTableView,
  StudentListView,
  StudentBoardView,
  StudentGalleryView,
  STUDENT_STATUS_BADGES,
  StudentFormModal,
  QuickClassModal,
  StudentDetailModal,
} from '../features/students/components';
import { StudentTransferModal } from '../features/students/components/StudentTransferModal';
import {
  StudentBulkEnrollModal,
  StudentBulkPromoteModal,
} from '../features/students/components/StudentBulkActionsModals';

const studentImportFields: FieldDefinition[] = [
  { key: 'full_name', label: 'Họ và tên', required: true, aliases: ['họ tên', 'tên học sinh', 'name', 'full name', 'fullname'] },
  { key: 'student_phone', label: 'SĐT Học sinh', aliases: ['sđt', 'điện thoại', 'phone', 'mobile', 'sđt học sinh'] },
  { key: 'parent_phone', label: 'SĐT Phụ huynh', aliases: ['sđt bố', 'sđt mẹ', 'sđt phụ huynh', 'parent phone', 'sđt ph'] },
  { key: 'email', label: 'Email', aliases: ['email', 'thư điện tử', 'mail'] },
  { key: 'grade', label: 'Khối lớp', type: 'number', aliases: ['lớp', 'khối', 'grade', 'khoi'] },
  { key: 'gender', label: 'Giới tính', aliases: ['giới tính', 'gender', 'phái'] },
  { key: 'birthday', label: 'Ngày sinh', type: 'date', aliases: ['ngày sinh', 'sinh nhật', 'dob', 'birthday'] },
  { key: 'address', label: 'Địa chỉ', aliases: ['địa chỉ', 'nơi ở', 'address'] },
  { key: 'notes', label: 'Ghi chú', aliases: ['ghi chú', 'notes', 'nhận xét'] },
];

export const Students: React.FC = () => {
  const { toast } = useToast();

  const [serverQuery, setServerQuery] = useState<StudentServerQueryParams>({ skip: 0, limit: 25 });
  const [kpiSpecialFilter, setKpiSpecialFilter] = useState<'unassigned' | 'new_this_month' | null>(null);

  const {
    students,
    totalStudents,
    summary,
    classes,
    subjects,
    orgSettings,
    loading,
    error,
    loadData,
    classMap,
    getTeachersForClass,
    sortedClasses,
  } = useStudentsData(serverQuery);

  const { canImport, user } = usePermissions();
  const canManageStudents = user?.role === 'admin' || user?.role === 'staff';
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [currentView, setCurrentView] = useState<ViewType>('table');
  const [searchQuery, setSearchQuery] = useState('');
  const studentPropertyKeys: StudentPropertyKey[] = STUDENT_PROPERTY_DEFINITIONS.map((property) => property.key);
  const [visibleProperties, setVisibleProperties] = useState<StudentPropertyKey[]>(() => loadEntityProperties(
    ENTITY_PROPERTY_STORAGE_KEYS.students,
    studentPropertyKeys,
    studentPropertyKeys,
  ));

  useEffect(() => {
    setStorageItem(ENTITY_PROPERTY_STORAGE_KEYS.students, JSON.stringify(visibleProperties));
  }, [visibleProperties]);

  const {
    selectedGrades, setSelectedGrades,
    selectedClassIds, setSelectedClassIds,
    selectedStudentIds, setSelectedStudentIds,
    selectedStatuses, setSelectedStatuses,
    sortField, setSortField,
    sortDirection, setSortDirection,
    handleHeaderSort,
    gradeOptions,
    classOptions,
    studentOptions,
    statusOptions,
    activeFilterCount,
    handleClearAllFilters,
    filteredStudents,
  } = useStudentFilters({
    students,
    classMap,
    searchQuery,
  });

  const { selectedIds, setSelectedIds, handleRowClick, handleSelectAll, isAllSelected } = useRowSelection<typeof students[0]>();
  const [pendingBulkStatus, setPendingBulkStatus] = useState<string | null>(null);

  const paginationResetKey = JSON.stringify([
    searchQuery,
    selectedGrades,
    selectedClassIds,
    selectedStudentIds,
    selectedStatuses,
    kpiSpecialFilter,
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
    setTotalItems(totalStudents);
  }, [totalStudents, setTotalItems]);

  const nextServerQuery = useMemo<StudentServerQueryParams>(() => {
    const isBoard = currentView === 'board';
    const numericGrades = selectedGrades.filter((g): g is number => typeof g === 'number');
    const numericClassIds = selectedClassIds.filter((c): c is number => typeof c === 'number');
    const wantsUnassigned = kpiSpecialFilter === 'unassigned' || selectedClassIds.includes('none');
    const backendSort =
      sortField === 'full_name' ||
      sortField === 'code' ||
      sortField === 'grade' ||
      sortField === 'status' ||
      sortField === 'parent_phone' ||
      sortField === 'student_phone' ||
      sortField === 'address'
        ? sortField
        : undefined;
    return {
      skip: isBoard ? 0 : skip,
      limit: isBoard ? 200 : pageSize,
      search: searchQuery.trim() || undefined,
      statuses: selectedStatuses.length > 0 ? selectedStatuses : undefined,
      grades: numericGrades.length > 0 ? numericGrades : undefined,
      class_ids: numericClassIds.length > 0 ? numericClassIds : undefined,
      student_ids: selectedStudentIds.length > 0 ? selectedStudentIds : undefined,
      unassigned_class: wantsUnassigned || undefined,
      enrolled_this_month: kpiSpecialFilter === 'new_this_month' || undefined,
      sort_by: backendSort,
      sort_order: sortDirection,
    };
  }, [
    currentView,
    kpiSpecialFilter,
    pageSize,
    searchQuery,
    selectedClassIds,
    selectedGrades,
    selectedStatuses,
    selectedStudentIds,
    skip,
    sortDirection,
    sortField,
  ]);

  const nextServerQuerySig = JSON.stringify(nextServerQuery);
  useEffect(() => {
    setServerQuery((prev) => (JSON.stringify(prev) === nextServerQuerySig ? prev : nextServerQuery));
  }, [nextServerQuery, nextServerQuerySig]);

  // Keep client-side special 'none' grade filter compatible if user picks "Chưa phân khối"
  const displayedStudents = useMemo(() => {
    if (selectedGrades.includes('none')) {
      return filteredStudents;
    }
    return students;
  }, [filteredStudents, selectedGrades, students]);
  const paginatedStudents = displayedStudents;

  const handleConfirmBulkStatus = async () => {
    if (!pendingBulkStatus || selectedIds.length === 0) return;
    try {
      await api.students.bulkUpdateStatus(selectedIds, pendingBulkStatus);
      toast(
        `Đã chuyển trạng thái ${selectedIds.length} học sinh sang "${STUDENT_STATUS_BADGES[pendingBulkStatus]?.label || pendingBulkStatus}"!`,
        'success',
      );
      setSelectedIds([]);
      setPendingBulkStatus(null);
      await loadData();
    } catch (err: any) {
      toast(err.message || 'Lỗi khi cập nhật trạng thái hàng loạt', 'error');
    }
  };

  type StudentViewConfig = {
    currentView: ViewType;
    searchQuery: string;
    selectedGrades: (number | string)[];
    selectedClassIds: (number | string)[];
    selectedStudentIds: number[];
    selectedStatuses: string[];
    sortField: StudentSortField | null;
    sortDirection: 'asc' | 'desc';
    visibleProperties: StudentPropertyKey[];
  };

  const studentViewConfig: StudentViewConfig = {
    currentView,
    searchQuery,
    selectedGrades,
    selectedClassIds,
    selectedStudentIds,
    selectedStatuses,
    sortField,
    sortDirection,
    visibleProperties,
  };
  const applyStudentView = useCallback((config: Partial<StudentViewConfig>) => {
    if (config.currentView) setCurrentView(config.currentView);
    if (typeof config.searchQuery === 'string') setSearchQuery(config.searchQuery);
    if (Array.isArray(config.selectedGrades)) setSelectedGrades(config.selectedGrades);
    if (Array.isArray(config.selectedClassIds)) setSelectedClassIds(config.selectedClassIds);
    if (Array.isArray(config.selectedStudentIds)) setSelectedStudentIds(config.selectedStudentIds);
    if (Array.isArray(config.selectedStatuses)) setSelectedStatuses(config.selectedStatuses);
    if ('sortField' in config) setSortField(config.sortField ?? null);
    if (config.sortDirection === 'asc' || config.sortDirection === 'desc') setSortDirection(config.sortDirection);
    if (Array.isArray(config.visibleProperties)) setVisibleProperties(config.visibleProperties);
  }, [setSelectedClassIds, setSelectedGrades, setSelectedStatuses, setSelectedStudentIds, setSortDirection, setSortField]);
  const savedViewState = useSavedViews({
    module: 'students',
    config: studentViewConfig,
    applyConfig: applyStudentView,
    toast,
  });

  const {
    isFormOpen,
    isDiscardConfirmOpen, setIsDiscardConfirmOpen,
    closeFormImmediately,
    editingStudent,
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
  } = useStudentForm({
    toast,
    loadData,
    selectedIds,
    setSelectedIds: setSelectedIds as any,
    classes,
    classMap,
    getTeachersForClass,
    searchQuery,
    sortedClasses,
  });

  const statusBadges = STUDENT_STATUS_BADGES;
  const [transferTarget, setTransferTarget] = useState<{ student: Student; fromClassId?: number } | null>(null);
  const [isBulkEnrollOpen, setIsBulkEnrollOpen] = useState(false);
  const [isBulkPromoteOpen, setIsBulkPromoteOpen] = useState(false);

  const handleExportExcel = async () => {
    const targetStudents = students.filter((s) => selectedIds.includes(s.id));
    if (targetStudents.length === 0) return;
    const rows = targetStudents.map((st) => {
      const classNames = (st.class_ids || [])
        .map((cid) => classMap.get(cid))
        .filter((c) => !!c && !c.deleted_at)
        .map((c) => formatClassName(c!.name))
        .join(', ');
      return {
        'Mã HS': st.code,
        'Họ và tên': st.full_name,
        'Khối': st.grade != null ? `Khối ${st.grade}` : '',
        'Giới tính': st.gender === 'female' ? 'Nữ' : st.gender === 'male' ? 'Nam' : st.gender === 'other' ? 'Khác' : '',
        'Lớp học': classNames || 'Chưa xếp lớp',
        'SĐT Phụ huynh': st.parent_phone || '',
        'SĐT Học sinh': st.student_phone || '',
        'Email': st.email || '',
        'Địa chỉ': st.address || '',
        'Ngày sinh': st.birthday ? formatDate(st.birthday) : '',
        'Ngày nhập học': st.enrollment_date ? formatDate(st.enrollment_date) : '',
        'Trạng thái': statusBadges[st.status]?.label || st.status,
        'Ghi chú': st.notes || '',
      };
    });
    const { exportRowsToXlsx } = await import('../utils/excelExport');
    await exportRowsToXlsx(rows, `DanhSachHocSinh_${getLocalTodayString()}.xlsx`, 'HocSinh');
    toast(`Đã xuất ${rows.length} học sinh sang file Excel!`, 'success');
  };

  return (
    <div className="space-y-5">
      <StudentToolbar
        onOpenImport={canImport ? () => setIsImportModalOpen(true) : undefined}
        onOpenCreate={canManageStudents ? handleOpenCreate : undefined}
        currentView={currentView}
        onViewChange={setCurrentView}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        activeFilterCount={activeFilterCount}
        onClearAllFilters={handleClearAllFilters}
        gradeOptions={gradeOptions}
        selectedGrades={selectedGrades}
        onGradesChange={setSelectedGrades}
        classOptions={classOptions}
        selectedClassIds={selectedClassIds}
        onClassIdsChange={setSelectedClassIds}
        studentOptions={studentOptions}
        selectedStudentIds={selectedStudentIds}
        onStudentIdsChange={setSelectedStudentIds}
        statusOptions={statusOptions}
        selectedStatuses={selectedStatuses}
        onStatusesChange={setSelectedStatuses}
        sortField={sortField}
        sortDirection={sortDirection}
        onSortChange={(field, direction) => {
          setSortField(field);
          setSortDirection(direction);
        }}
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
            label: 'Tổng học sinh',
            value: summary?.total ?? totalItems,
            accent: 'slate',
            active: selectedStatuses.length === 0 && kpiSpecialFilter === null,
            onClick: () => {
              setSelectedStatuses([]);
              setKpiSpecialFilter(null);
            },
          },
          {
            id: 'active',
            label: 'Đang học',
            value: summary?.active ?? 0,
            accent: 'emerald',
            active: selectedStatuses.length === 1 && selectedStatuses[0] === 'active' && kpiSpecialFilter === null,
            onClick: () => {
              setKpiSpecialFilter(null);
              setSelectedStatuses((prev) => (prev.length === 1 && prev[0] === 'active' ? [] : ['active']));
            },
          },
          {
            id: 'suspended',
            label: 'Bảo lưu',
            value: summary?.suspended ?? 0,
            accent: 'amber',
            active: selectedStatuses.length === 1 && selectedStatuses[0] === 'suspended' && kpiSpecialFilter === null,
            onClick: () => {
              setKpiSpecialFilter(null);
              setSelectedStatuses((prev) => (prev.length === 1 && prev[0] === 'suspended' ? [] : ['suspended']));
            },
          },
          {
            id: 'new_this_month',
            label: 'Nhập học tháng này',
            value: summary?.new_this_month ?? 0,
            accent: 'blue',
            active: kpiSpecialFilter === 'new_this_month',
            onClick: () => {
              setSelectedStatuses([]);
              setKpiSpecialFilter((prev) => (prev === 'new_this_month' ? null : 'new_this_month'));
            },
          },
          {
            id: 'unassigned',
            label: 'Chưa xếp lớp',
            value: summary?.unassigned_class ?? 0,
            accent: 'rose',
            active: kpiSpecialFilter === 'unassigned',
            onClick: () => {
              setSelectedStatuses([]);
              setKpiSpecialFilter((prev) => (prev === 'unassigned' ? null : 'unassigned'));
            },
          },
        ]}
      />

      {loading ? (
        <div className="text-center py-20 text-xs text-slate-400">Đang tải danh sách học sinh...</div>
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
      ) : paginatedStudents.length === 0 ? (
        <EntityEmptyState
          entityName="học sinh"
          hasAnyRecords={(summary?.total ?? 0) > 0}
          hasActiveFilters={activeFilterCount > 0 || kpiSpecialFilter !== null || searchQuery.trim().length > 0}
          onClearFilters={() => {
            setSearchQuery('');
            setKpiSpecialFilter(null);
            handleClearAllFilters();
          }}
          onCreate={canManageStudents ? handleOpenCreate : undefined}
          createLabel="Thêm học sinh mới"
        />
      ) : (
        <>
          {currentView === 'table' && (
            <StudentTableView
              students={paginatedStudents}
              classMap={classMap}
              getTeachersForClass={getTeachersForClass}
              selectedIds={canManageStudents ? selectedIds : []}
              onSelectRow={canManageStudents ? handleRowClick : () => {}}
              onSelectAll={canManageStudents ? handleSelectAll : () => {}}
              isAllSelected={canManageStudents ? isAllSelected : () => false}
              sortField={sortField}
              sortDirection={sortDirection}
              onHeaderSort={handleHeaderSort}
              onView={setViewingStudent}
              onEdit={canManageStudents ? handleOpenEdit : undefined}
              onDelete={canManageStudents ? setDeleteConfirmId : undefined}
              visibleProperties={visibleProperties}
            />
          )}

          {currentView === 'list' && (
            <StudentListView
              students={paginatedStudents}
              classMap={classMap}
              getTeachersForClass={getTeachersForClass}
              onView={setViewingStudent}
              onEdit={canManageStudents ? handleOpenEdit : undefined}
              onDelete={canManageStudents ? setDeleteConfirmId : undefined}
            />
          )}

          {currentView === 'board' && (
            <StudentBoardView
              students={paginatedStudents}
              classMap={classMap}
              onView={setViewingStudent}
            />
          )}

          {currentView === 'gallery' && (
            <StudentGalleryView
              students={paginatedStudents}
              classMap={classMap}
              onView={setViewingStudent}
              onEdit={canManageStudents ? handleOpenEdit : undefined}
              onDelete={canManageStudents ? setDeleteConfirmId : undefined}
            />
          )}

          {currentView === 'board' && totalItems > paginatedStudents.length && (
            <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-[#1c2944] border border-blue-200 dark:border-[#3b4f72] text-[11px] text-blue-700 dark:text-[#b0c1ff] text-center">
              Đang hiển thị {paginatedStudents.length}/{totalItems} học sinh đầu tiên ở chế độ Bảng Kanban. Hãy lọc thêm hoặc chuyển sang dạng Bảng để xem toàn bộ.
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
              itemLabel="học sinh"
            />
          )}
        </>
      )}

      {/* Detail Drawer 360° */}
      <StudentDetailModal
        student={viewingStudent}
        onClose={() => setViewingStudent(null)}
        onEdit={canManageStudents ? handleOpenEdit : undefined}
        onTransferClass={
          canManageStudents
            ? (st, fromClassId) => setTransferTarget({ student: st, fromClassId })
            : undefined
        }
        onPrint={(st, profile) => {
          printStudentProfileSheet({ student: st, profile, classMap, orgSettings });
        }}
        classMap={classMap}
        getTeachersForClass={getTeachersForClass}
        statusBadges={statusBadges}
      />

      {/* Transfer Class Modal */}
      <StudentTransferModal
        isOpen={transferTarget !== null}
        onClose={() => setTransferTarget(null)}
        student={transferTarget?.student ?? null}
        initialFromClassId={transferTarget?.fromClassId ?? null}
        classes={classes}
        onTransferred={() => {
          void loadData();
          setViewingStudent(null);
        }}
      />

      {/* Bulk Enroll Modal */}
      <StudentBulkEnrollModal
        isOpen={isBulkEnrollOpen}
        onClose={() => setIsBulkEnrollOpen(false)}
        selectedStudentIds={selectedIds}
        classes={classes}
        onSuccess={() => {
          setSelectedIds([]);
          void loadData();
        }}
      />

      {/* Bulk Promote (+1 Grade) Modal */}
      <StudentBulkPromoteModal
        isOpen={isBulkPromoteOpen}
        onClose={() => setIsBulkPromoteOpen(false)}
        selectedStudentIds={selectedIds}
        selectedStudents={students.filter((s) => selectedIds.includes(s.id))}
        onSuccess={() => {
          setSelectedIds([]);
          void loadData();
        }}
      />

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={deleteConfirmId !== null}
        title="Xóa học sinh vào Thùng rác?"
        message="Học sinh này sẽ được chuyển vào Thùng rác và có thể khôi phục lại sau."
        confirmText="Xóa học sinh"
        isDestructive={true}
        onConfirm={async () => {
          if (deleteConfirmId) {
            await handleDelete(deleteConfirmId);
            setDeleteConfirmId(null);
          }
        }}
        onClose={() => setDeleteConfirmId(null)}
      />

      {/* Bulk Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={isBulkDeleteConfirm}
        title={`Xóa ${selectedIds.length} học sinh vào Thùng rác?`}
        message="Các học sinh đã chọn sẽ được chuyển vào Thùng rác và có thể khôi phục lại."
        confirmText="Xóa tất cả"
        isDestructive={true}
        onConfirm={handleBulkDelete}
        onClose={() => setIsBulkDeleteConfirm(false)}
      />

      {/* Form Modal */}
      <StudentFormModal
        isOpen={isFormOpen}
        onClose={handleCloseForm}
        editingStudent={editingStudent}
        formData={formData}
        setFormData={setFormData}
        onSubmit={handleSaveForm}
        onOpenQuickClass={() => setIsQuickClassModalOpen(true)}
        classSearchInForm={classSearchInForm}
        setClassSearchInForm={setClassSearchInForm}
        filteredClassesForForm={filteredClassesForForm}
        selectedClassesForForm={selectedClassesForForm}
        getTeachersForClass={getTeachersForClass}
        toggleClassSelect={toggleClassSelect}
        onSelectAllClasses={handleSelectAllClasses}
        onDeselectAllClasses={handleDeselectAllClasses}
        submitting={submitting}
      />

      {/* Quick Class Modal */}
      <QuickClassModal
        isOpen={isQuickClassModalOpen}
        onClose={() => setIsQuickClassModalOpen(false)}
        quickClassData={quickClassData}
        setQuickClassData={setQuickClassData}
        onSubmit={handleQuickCreateClass}
        subjects={subjects}
        submitting={quickClassSubmitting}
      />

      {/* Discard Unsaved Form Changes Modal */}
      <ConfirmModal
        isOpen={isDiscardConfirmOpen}
        title="Hủy thay đổi chưa lưu?"
        message="Bạn có thay đổi chưa lưu trong hồ sơ học sinh. Bạn có chắc chắn muốn đóng?"
        confirmText="Hủy thay đổi"
        cancelText="Tiếp tục sửa"
        isDestructive={true}
        onConfirm={closeFormImmediately}
        onClose={() => setIsDiscardConfirmOpen(false)}
      />

      {/* Bulk Status Change Confirmation Modal */}
      <ConfirmModal
        isOpen={pendingBulkStatus !== null}
        title="Đổi trạng thái học sinh hàng loạt?"
        message={
          pendingBulkStatus
            ? `Chuyển trạng thái của ${selectedIds.length} học sinh đã chọn sang "${statusBadges[pendingBulkStatus]?.label || pendingBulkStatus}"?`
            : ''
        }
        confirmText="Xác nhận cập nhật"
        onConfirm={handleConfirmBulkStatus}
        onClose={() => setPendingBulkStatus(null)}
      />

      {/* Bulk Action Toolbar */}
      {canManageStudents && (
        <BulkToolbar
          selectedCount={selectedIds.length}
          onClearSelection={() => setSelectedIds([])}
          onStatusChange={(status) => setPendingBulkStatus(status)}
          statusOptions={[
            { value: 'active', label: 'Đang học' },
            { value: 'suspended', label: 'Bảo lưu' },
            { value: 'inactive', label: 'Đã nghỉ' },
          ]}
          extraActions={
            <>
              <button
                type="button"
                onClick={() => setIsBulkEnrollOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl transition shadow-xs cursor-pointer"
                title="Xếp các học sinh đã chọn vào một lớp học"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Xếp lớp</span>
              </button>
              <button
                type="button"
                onClick={() => setIsBulkPromoteOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white rounded-xl transition shadow-xs cursor-pointer"
                title="Tăng +1 khối cho học sinh đã chọn"
              >
                <GraduationCap className="w-3.5 h-3.5" />
                <span>Lên khối (+1)</span>
              </button>
            </>
          }
          onExport={handleExportExcel}
          onDelete={() => setIsBulkDeleteConfirm(true)}
        />
      )}

      {/* Import Modal */}
      {canImport && (
        <ImportModal
          isOpen={isImportModalOpen}
          onClose={() => setIsImportModalOpen(false)}
          onSuccess={() => {
            setIsImportModalOpen(false);
            loadData();
          }}
          module="students"
          title="Nhập Học sinh từ File (PDF, HTML, MD, CSV, Excel)"
          fields={studentImportFields}
        />
      )}
    </div>
  );
};
