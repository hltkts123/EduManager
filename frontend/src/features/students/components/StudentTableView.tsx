import React from 'react';
import { Eye, Edit2, Trash2 } from 'lucide-react';
import { Student, ClassItem, Teacher, StudentSortField } from '../../../types';
import { SortDirection } from '../../../components/SortDropdown';
import { formatClassName } from '../../../utils/formatters';
import { STUDENT_STATUS_BADGES } from './constants';
import { ENTITY_COLUMN_ORDER_STORAGE_KEYS, StudentPropertyKey } from '../../../utils/entityPropertyVisibility';
import { ResizableTableHeader } from '../../../components/ResizableTableHeader';
import { useColumnOrder } from '../../../hooks/useColumnOrder';
import { useColumnWidths, useTableContainerWidth } from '../../../hooks/useColumnWidths';

type StudentTableColumnKey = 'select' | StudentPropertyKey | 'actions';

const STUDENT_PROPERTY_ORDER: StudentPropertyKey[] = [
  'code', 'name', 'grade', 'classes', 'parent_phone', 'student_phone', 'address', 'status',
];

const STUDENT_TABLE_COLUMN_WIDTHS: Record<StudentTableColumnKey, number> = {
  select: 48,
  code: 105,
  name: 240,
  grade: 100,
  classes: 180,
  parent_phone: 150,
  student_phone: 150,
  address: 220,
  status: 130,
  actions: 112,
};

const STUDENT_TABLE_COLUMN_WIDTH_STORAGE_KEY = 'edumanager.students.table-column-widths.v2';

interface StudentTableViewProps {
  students: Student[];
  classMap: Map<number, ClassItem>;
  getTeachersForClass: (cls?: ClassItem | null) => Teacher[];
  selectedIds: number[];
  onSelectRow: (id: number, e: React.MouseEvent, all: Student[]) => void;
  onSelectAll: (checked: boolean, all: Student[]) => void;
  isAllSelected: (all: Student[]) => boolean;
  sortField: StudentSortField | null;
  sortDirection: SortDirection;
  onHeaderSort: (field: StudentSortField) => void;
  onView: (st: Student) => void;
  onEdit?: (st: Student) => void;
  onDelete?: (id: number) => void;
  visibleProperties: StudentPropertyKey[];
}

export const StudentTableView: React.FC<StudentTableViewProps> = ({
  students,
  classMap,
  getTeachersForClass,
  selectedIds,
  onSelectRow,
  onSelectAll,
  isAllSelected,
  sortField,
  sortDirection,
  onHeaderSort,
  onView,
  onEdit,
  onDelete,
  visibleProperties,
}) => {
  const { orderedVisibleProperties, getDragProps, dragClassName } = useColumnOrder(
    ENTITY_COLUMN_ORDER_STORAGE_KEYS.students,
    STUDENT_PROPERTY_ORDER,
    visibleProperties,
  );
  const { getWidth: getStoredWidth, startResize } = useColumnWidths(STUDENT_TABLE_COLUMN_WIDTH_STORAGE_KEY, STUDENT_TABLE_COLUMN_WIDTHS);
  const tableProperties = orderedVisibleProperties;
  const visibleColumnKeys: StudentTableColumnKey[] = ['select', ...tableProperties, 'actions'];
  const baseTableWidth = visibleColumnKeys.reduce((total, key) => total + getStoredWidth(key), 0);
  const { containerRef, containerWidth } = useTableContainerWidth();
  const widthScale = containerWidth > 0 && baseTableWidth > 0 ? containerWidth / baseTableWidth : 1;
  const getWidth = (key: StudentTableColumnKey) => getStoredWidth(key) * widthScale;
  const getResizeCompanionKey = (key: StudentTableColumnKey): StudentTableColumnKey | undefined => {
    const index = visibleColumnKeys.indexOf(key);
    if (index === -1) return undefined;
    return visibleColumnKeys[index + 1] ?? visibleColumnKeys[index - 1];
  };
  const startColumnResize = (key: StudentTableColumnKey, event: React.PointerEvent<HTMLElement>) => (
    startResize(key, event, undefined, getResizeCompanionKey(key), widthScale)
  );
  const isAllStudentsSelected = isAllSelected(students);
  const isSomeStudentSelected = students.some((student) => selectedIds.includes(student.id)) && !isAllStudentsSelected;

  const sortIndicator = (field: StudentSortField) => sortField === field && (
    <span className="text-blue-600 dark:text-blue-400 font-bold text-xs">
      {sortDirection === 'asc' ? '↑' : '↓'}
    </span>
  );

  const renderPropertyHeader = (property: StudentPropertyKey) => {
    const dragProps = getDragProps(property);
    const sortableHeader = (label: string, field: StudentSortField, title: string) => (
      <ResizableTableHeader
        key={property}
        width={getWidth(property)}
        onResizeStart={(event) => startColumnResize(property, event)}
        onClick={() => onHeaderSort(field)}
        {...dragProps}
        className={dragClassName(property, 'p-3.5 cursor-pointer hover:bg-slate-100/80 dark:hover:bg-[#1c2944]/75 transition select-none')}
        title={title}
      >
        <div className="flex items-center gap-1">
          <span>{label}</span>
          {sortIndicator(field)}
        </div>
      </ResizableTableHeader>
    );

    switch (property) {
      case 'code':
        return sortableHeader('Mã HS', 'code', 'Nhấn để sắp xếp theo Mã HS');
      case 'name':
        return sortableHeader('Họ và tên', 'full_name', 'Nhấn để sắp xếp theo Họ và tên');
      case 'grade':
        return sortableHeader('Khối', 'grade', 'Nhấn để sắp xếp theo Khối');
      case 'parent_phone':
        return sortableHeader('SĐT Phụ huynh', 'parent_phone', 'Nhấn để sắp xếp theo SĐT Phụ huynh');
      case 'student_phone':
        return sortableHeader('SĐT Học sinh', 'student_phone', 'Nhấn để sắp xếp theo SĐT Học sinh');
      case 'address':
        return sortableHeader('Địa chỉ', 'address', 'Nhấn để sắp xếp theo Địa chỉ');
      case 'status':
        return sortableHeader('Trạng thái', 'status', 'Nhấn để sắp xếp theo Trạng thái');
      case 'classes':
        return (
          <ResizableTableHeader
            key={property}
            width={getWidth(property)}
            onResizeStart={(event) => startColumnResize(property, event)}
            {...dragProps}
            className={dragClassName(property, 'p-3.5')}
          >Lớp học</ResizableTableHeader>
        );
    }
  };

  const renderStudentClasses = (student: Student) => {
    if (!student.class_ids || student.class_ids.length === 0) {
      return <span className="text-[11px] text-slate-400 dark:text-slate-500 italic">Chưa tham gia lớp</span>;
    }

    const studentClasses = (student.class_ids || [])
      .map((classId) => classMap.get(classId))
      .filter((cls): cls is ClassItem => !!cls && !cls.deleted_at);
    if (studentClasses.length === 0) {
      return <span className="text-[11px] text-slate-400 dark:text-slate-500 italic">Chưa tham gia lớp</span>;
    }

    const sortedClasses = [...studentClasses].sort((a, b) =>
      formatClassName(a.name).localeCompare(formatClassName(b.name), 'vi', { sensitivity: 'base', numeric: true })
    );
    return (
      <div className="space-y-0.5">
        {sortedClasses.slice(0, 3).map((cls) => {
          const teachers = getTeachersForClass(cls);
          const teacherTitle = teachers.length > 0
            ? `Giáo viên: ${teachers.map((teacher) => teacher.full_name).join(', ')}`
            : 'Chưa phân công giáo viên';
          return (
            <div
              key={cls.id}
              className="text-[11px] text-slate-600 dark:text-slate-300 flex items-center gap-1 font-medium"
              title={`${formatClassName(cls.name)} — ${teacherTitle}`}
            >
              <span className="text-slate-400">-</span>
              <span className="text-slate-900 dark:text-white font-semibold">{formatClassName(cls.name)}</span>
            </div>
          );
        })}
        {sortedClasses.length > 3 && (
          <span
            className="text-[10px] text-slate-400 dark:text-slate-500 font-medium block hover:text-blue-600 cursor-help"
            title={sortedClasses.slice(3).map((cls) => formatClassName(cls.name)).join(', ')}
          >
            + {sortedClasses.length - 3} lớp khác...
          </span>
        )}
      </div>
    );
  };

  const renderPropertyCell = (property: StudentPropertyKey, student: Student) => {
    switch (property) {
      case 'code':
        return <td key={property} className="p-3.5 font-mono font-bold text-slate-500">{student.code}</td>;
      case 'name':
        return (
          <td key={property} className="p-3.5">
            <span
                className="font-bold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 block"
            >
              {student.full_name}
            </span>
          </td>
        );
      case 'grade':
        return (
          <td key={property} className="p-3.5">
            {student.grade != null ? (
              <span className="px-2 py-0.5 bg-slate-100 dark:bg-[#1c2944] rounded-md font-bold text-[11px]">
                Lớp {student.grade}
              </span>
            ) : (
              <span className="text-slate-400">-</span>
            )}
          </td>
        );
      case 'parent_phone':
        return <td key={property} className="p-3.5 text-slate-600 dark:text-slate-300 font-mono">{student.parent_phone || '-'}</td>;
      case 'student_phone':
        return <td key={property} className="p-3.5 text-slate-600 dark:text-slate-300 font-mono">{student.student_phone || '-'}</td>;
      case 'address':
        return <td key={property} className="p-3.5 text-slate-500 max-w-xs truncate">{student.address || '-'}</td>;
      case 'status':
        return (
          <td key={property} className="p-3.5">
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
              STUDENT_STATUS_BADGES[student.status]?.class || 'bg-slate-100 text-slate-800'
            }`}>
              {STUDENT_STATUS_BADGES[student.status]?.label || student.status}
            </span>
          </td>
        );
      case 'classes':
        return <td key={property} className="p-3.5">{renderStudentClasses(student)}</td>;
    }
  };

  return (
    <div className="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-2xl overflow-hidden shadow-xs">
      <div
        ref={containerRef}
        role="region"
        aria-label="Bảng danh sách học sinh"
        tabIndex={0}
        className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-blue-500"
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
                  aria-label="Chọn tất cả học sinh trên trang hiện tại"
                  checked={isAllStudentsSelected}
                  ref={(element) => {
                    if (element) element.indeterminate = isSomeStudentSelected;
                  }}
                  onChange={(event) => onSelectAll(event.target.checked, students)}
                  className="select-all-checkbox w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
                />
              </ResizableTableHeader>
              {tableProperties.map(renderPropertyHeader)}
              <ResizableTableHeader
                width={getWidth('actions')}
                onResizeStart={(event) => startColumnResize('actions', event)}
                className="p-3.5 text-center"
              >Thao tác</ResizableTableHeader>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-[#30415f] font-medium">
            {students.map((student) => {
              const isSelected = selectedIds.includes(student.id);
              return (
                <tr
                  key={student.id}
                  tabIndex={0}
                  onClick={() => onView(student)}
                  onKeyDown={(event) => {
                    if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                      event.preventDefault();
                      onView(student);
                    }
                  }}
                  className={`cursor-pointer hover:bg-slate-50/80 dark:hover:bg-[#1c2944]/70 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-blue-500 transition ${
                    isSelected ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''
                  }`}
                >
                  <td className="p-3.5">
                    <input
                      type="checkbox"
                      aria-label={`Chọn học sinh ${student.full_name}`}
                      checked={isSelected}
                      onClick={(event) => {
                        event.stopPropagation();
                        onSelectRow(student.id, event, students);
                      }}
                      onChange={() => {}}
                      className="row-selection-checkbox w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
                    />
                  </td>
                  {tableProperties.map((property) => renderPropertyCell(property, student))}
                  <td className="p-3.5 text-center space-x-1">
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onView(student);
                      }}
                      className="p-1 text-slate-400 hover:text-blue-600 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Xem chi tiết"
                      aria-label={`Xem chi tiết ${student.full_name}`}
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    {onEdit && (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          onEdit(student);
                        }}
                        className="p-1 text-slate-400 hover:text-amber-600 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                        title="Chỉnh sửa"
                        aria-label={`Chỉnh sửa ${student.full_name}`}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {onDelete && (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          onDelete(student.id);
                        }}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                        title="Xóa vào thùng rác"
                        aria-label={`Xóa ${student.full_name}`}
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
  );
};
