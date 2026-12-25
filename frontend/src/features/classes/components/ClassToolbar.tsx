import React from 'react';
import { GraduationCap } from 'lucide-react';
import { EntityToolbar } from '../../../components/EntityToolbar';
import type { EntityToolbarSavedViewsConfig } from '../../../components/EntityToolbar';
import { MultiSelectOption, MultiSelectSection } from '../../../components/MultiSelectFilter';
import { SortDirection, SortOption } from '../../../components/SortDropdown';
import { ClassPropertyKey, CLASS_PROPERTY_DEFINITIONS } from '../../../utils/entityPropertyVisibility';
import { ClassSortField } from '../types';

interface ClassToolbarProps {
  onOpenImport?: () => void;
  onOpenCreate?: () => void;
  currentView: 'table' | 'list' | 'board' | 'gallery';
  onViewChange: (view: 'table' | 'list' | 'board' | 'gallery') => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  activeFilterCount: number;
  onClearAllFilters: () => void;
  gradeOptions: MultiSelectOption<number | string>[];
  selectedGrades: (number | string)[];
  onGradesChange: (grades: (number | string)[]) => void;
  studentOptions: MultiSelectOption<number | string>[];
  selectedStudentIds: (number | string)[];
  onStudentIdsChange: (ids: (number | string)[]) => void;
  modeOptions: MultiSelectOption<string>[];
  selectedModes: string[];
  onModesChange: (modes: string[]) => void;
  teacherOptions: MultiSelectOption<number | string>[];
  selectedTeacherIds: (number | string)[];
  onTeacherIdsChange: (ids: (number | string)[]) => void;
  statusOptions: MultiSelectOption<string>[];
  selectedStatuses: string[];
  onStatusesChange: (statuses: string[]) => void;
  feeTypeOptions: MultiSelectOption<string>[];
  selectedFeeTypes: string[];
  onFeeTypesChange: (types: string[]) => void;
  sortField: ClassSortField | null;
  sortDirection: SortDirection;
  onSortChange: (field: ClassSortField | null, direction: SortDirection) => void;
  sortOptions: SortOption<ClassSortField>[];
  visibleProperties: ClassPropertyKey[];
  onVisiblePropertiesChange: (properties: ClassPropertyKey[]) => void;
  savedViews?: EntityToolbarSavedViewsConfig;
}

export const ClassToolbar: React.FC<ClassToolbarProps> = ({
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
  studentOptions,
  selectedStudentIds,
  onStudentIdsChange,
  modeOptions,
  selectedModes,
  onModesChange,
  teacherOptions,
  selectedTeacherIds,
  onTeacherIdsChange,
  statusOptions,
  selectedStatuses,
  onStatusesChange,
  feeTypeOptions,
  selectedFeeTypes,
  onFeeTypesChange,
  sortField,
  sortDirection,
  onSortChange,
  sortOptions,
  visibleProperties,
  onVisiblePropertiesChange,
  savedViews,
}) => (
  <EntityToolbar<ClassSortField, ClassPropertyKey>
    title="Lớp học"
    icon={<GraduationCap className="h-5 w-5 text-blue-600" />}
    currentView={currentView}
    onViewChange={onViewChange}
    searchQuery={searchQuery}
    onSearchChange={onSearchChange}
    searchPlaceholder="Tìm kiếm lớp học..."
    onOpenImport={onOpenImport}
    onOpenCreate={onOpenCreate}
    filter={{
      activeCount: activeFilterCount,
      onClearAll: onClearAllFilters,
      title: 'Bộ lọc lớp học',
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
            label="Hình thức"
            options={modeOptions}
            selectedValues={selectedModes}
            onChange={onModesChange}
            itemTypeLabel="hình thức"
            placeholderAll="Tất cả hình thức"
          />
          <MultiSelectSection
            label="Giáo viên"
            options={teacherOptions}
            selectedValues={selectedTeacherIds}
            onChange={onTeacherIdsChange}
            itemTypeLabel="giáo viên"
            placeholderAll="Tất cả giáo viên"
            enableSearch
            searchPlaceholder="Tìm giáo viên..."
          />
          <MultiSelectSection
            label="Trạng thái"
            options={statusOptions}
            selectedValues={selectedStatuses}
            onChange={onStatusesChange}
            itemTypeLabel="trạng thái"
            placeholderAll="Tất cả trạng thái"
          />
          <MultiSelectSection
            label="Loại học phí"
            options={feeTypeOptions}
            selectedValues={selectedFeeTypes}
            onChange={onFeeTypesChange}
            itemTypeLabel="loại phí"
            placeholderAll="Tất cả loại học phí"
          />
        </>
      ),
    }}
    sort={{
      sortField,
      sortDirection,
      onSortChange,
      options: sortOptions,
      title: 'Sắp xếp lớp học',
    }}
    properties={{
      entityLabel: 'lớp học',
      definitions: CLASS_PROPERTY_DEFINITIONS,
      visibleProperties,
      onChange: onVisiblePropertiesChange,
    }}
    savedViews={savedViews}
  />
);
