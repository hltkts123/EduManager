import React from 'react';
import { Users } from 'lucide-react';
import { EntityToolbar } from '../../../components/EntityToolbar';
import type { EntityToolbarSavedViewsConfig } from '../../../components/EntityToolbar';
import { MultiSelectOption, MultiSelectSection } from '../../../components/MultiSelectFilter';
import { SortDirection, SortOption } from '../../../components/SortDropdown';
import { StudentSortField } from '../../../types';
import { StudentPropertyKey, STUDENT_PROPERTY_DEFINITIONS } from '../../../utils/entityPropertyVisibility';

interface StudentToolbarProps {
  onOpenImport?: () => void;
  onOpenCreate?: () => void;
  currentView: 'table' | 'list' | 'board' | 'gallery';
  onViewChange: (view: 'table' | 'list' | 'board' | 'gallery') => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  activeFilterCount: number;
  onClearAllFilters: () => void;
  gradeOptions: MultiSelectOption<string | number>[];
  selectedGrades: (number | string)[];
  onGradesChange: (grades: (number | string)[]) => void;
  classOptions: MultiSelectOption<number | string>[];
  selectedClassIds: (number | string)[];
  onClassIdsChange: (ids: (number | string)[]) => void;
  studentOptions: MultiSelectOption<number>[];
  selectedStudentIds: number[];
  onStudentIdsChange: (ids: number[]) => void;
  statusOptions: { value: string; label: string; count: number }[];
  selectedStatuses: string[];
  onStatusesChange: (statuses: string[]) => void;
  sortField: StudentSortField | null;
  sortDirection: SortDirection;
  onSortChange: (field: StudentSortField | null, direction: SortDirection) => void;
  visibleProperties: StudentPropertyKey[];
  onVisiblePropertiesChange: (properties: StudentPropertyKey[]) => void;
  savedViews?: EntityToolbarSavedViewsConfig;
}

const STUDENT_SORT_OPTIONS: SortOption<StudentSortField>[] = [
  { key: 'full_name', label: 'Họ và tên', ascShort: 'A → Z', descShort: 'Z → A', ascLabel: 'A → Z (Tăng dần)', descLabel: 'Z → A (Giảm dần)' },
  { key: 'grade', label: 'Khối', ascShort: '1 → 12', descShort: '12 → 1', ascLabel: 'Khối 1 → Khối 12 (Tăng dần)', descLabel: 'Khối 12 → Khối 1 (Giảm dần)' },
  { key: 'status', label: 'Trạng thái', ascShort: 'A → Z', descShort: 'Z → A', ascLabel: 'A → Z (Tăng dần)', descLabel: 'Z → A (Giảm dần)' },
];

export const StudentToolbar: React.FC<StudentToolbarProps> = ({
  onOpenImport,
  onOpenCreate,
  currentView,
  onViewChange,
  searchQuery,
  onSearchChange,
  activeFilterCount,
  onClearAllFilters,
  gradeOptions,
  selectedGrades,
  onGradesChange,
  classOptions,
  selectedClassIds,
  onClassIdsChange,
  studentOptions,
  selectedStudentIds,
  onStudentIdsChange,
  statusOptions,
  selectedStatuses,
  onStatusesChange,
  sortField,
  sortDirection,
  onSortChange,
  visibleProperties,
  onVisiblePropertiesChange,
  savedViews,
}) => (
  <EntityToolbar<StudentSortField, StudentPropertyKey>
    title="Học sinh"
    icon={<Users className="h-5 w-5 text-blue-600" />}
    currentView={currentView}
    onViewChange={onViewChange}
    searchQuery={searchQuery}
    onSearchChange={onSearchChange}
    searchPlaceholder="Tìm kiếm học sinh..."
    onOpenImport={onOpenImport}
    onOpenCreate={onOpenCreate}
    filter={{
      activeCount: activeFilterCount,
      onClearAll: onClearAllFilters,
      title: 'Bộ lọc học sinh',
      children: (
        <>
          <MultiSelectSection
            label="Khối lớp"
            options={gradeOptions}
            selectedValues={selectedGrades}
            onChange={onGradesChange}
            itemTypeLabel="khối"
            placeholderAll="Tất cả các khối"
          />
          <MultiSelectSection
            label="Lớp học"
            options={classOptions}
            selectedValues={selectedClassIds}
            onChange={onClassIdsChange}
            itemTypeLabel="lớp học"
            placeholderAll="Tất cả lớp học"
            enableSearch
            searchPlaceholder="Tìm tên hoặc mã lớp..."
          />
          <MultiSelectSection
            label="Học sinh"
            options={studentOptions}
            selectedValues={selectedStudentIds}
            onChange={onStudentIdsChange}
            itemTypeLabel="học sinh"
            placeholderAll="Tất cả học sinh"
            enableSearch
            searchPlaceholder="Tìm mã hoặc tên học sinh..."
          />
          <MultiSelectSection
            label="Trạng thái"
            options={statusOptions}
            selectedValues={selectedStatuses}
            onChange={onStatusesChange}
            itemTypeLabel="trạng thái"
            placeholderAll="Tất cả trạng thái"
          />
        </>
      ),
    }}
    sort={{
      sortField,
      sortDirection,
      onSortChange,
      options: STUDENT_SORT_OPTIONS,
      title: 'Sắp xếp học sinh',
    }}
    properties={{
      entityLabel: 'học sinh',
      definitions: STUDENT_PROPERTY_DEFINITIONS,
      visibleProperties,
      onChange: onVisiblePropertiesChange,
    }}
    savedViews={savedViews}
  />
);
