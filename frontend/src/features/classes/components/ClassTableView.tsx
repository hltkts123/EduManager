import React from 'react';
import { GraduationCap, Eye, Edit2, Trash2, Users, Copy } from 'lucide-react';
import { ClassItem, Student } from '../../../types';
import { ClassSortField } from '../types';
import { SortDirection } from '../../../components/SortDropdown';
import { formatClassName } from '../../../utils/formatters';
import { ClassPropertyKey } from '../../../utils/entityPropertyVisibility';
import { ResizableTableHeader } from '../../../components/ResizableTableHeader';
import { useColumnWidths, useTableContainerWidth } from '../../../hooks/useColumnWidths';

type ClassTableColumnKey = 'select' | ClassPropertyKey | 'actions';

const CLASS_TABLE_COLUMN_WIDTHS: Record<ClassTableColumnKey, number> = {
  select: 48,
  code: 100,
  name: 220,
  grade: 120,
  mode: 145,
  fee: 150,
  students: 240,
  status: 120,
  actions: 112,
};

const CLASS_TABLE_COLUMN_WIDTH_STORAGE_KEY = 'edumanager.classes.table-column-widths.v2';

interface ClassTableViewProps {
  classes: ClassItem[];
  allStudents?: Student[];
  studentMap?: Map<number, Student>;
  selectedIds: number[];
  onSelectRow: (id: number, e: { shiftKey?: boolean }, all: ClassItem[]) => void;
  onSelectAll: (checked: boolean, all: ClassItem[]) => void;
  isAllSelected: (all: ClassItem[]) => boolean;
  sortField: ClassSortField | null;
  sortDirection: SortDirection;
  onHeaderSort: (field: ClassSortField) => void;
  onViewDetail: (c: ClassItem) => void;
  onEdit?: (c: ClassItem) => void;
  onClone?: (c: ClassItem) => void;
  onDelete?: (id: number) => void;
  formatMoney: (amount: number) => string;
  statusBadges: Record<string, { label: string; class: string }>;
  visibleProperties: ClassPropertyKey[];
  columnOrder: ClassPropertyKey[];
  onColumnOrderChange: (order: ClassPropertyKey[]) => void;
}

export const ClassTableView: React.FC<ClassTableViewProps> = ({
  classes,
  allStudents,
  studentMap,
  selectedIds,
  onSelectRow,
  onSelectAll,
  isAllSelected,
  sortField,
  sortDirection,
  onHeaderSort,
  onViewDetail,
  onEdit,
  onClone,
  onDelete,
  formatMoney,
  statusBadges,
  visibleProperties,
  columnOrder,
  onColumnOrderChange,
}) => {
  const [draggedProperty, setDraggedProperty] = React.useState<ClassPropertyKey | null>(null);
  const [dragOverProperty, setDragOverProperty] = React.useState<ClassPropertyKey | null>(null);
  const { getWidth: getStoredWidth, startResize } = useColumnWidths(CLASS_TABLE_COLUMN_WIDTH_STORAGE_KEY, CLASS_TABLE_COLUMN_WIDTHS);
  const orderedVisibleProperties = React.useMemo(() => {
    const completeOrder = Array.from(new Set([...columnOrder, ...visibleProperties]));
    return completeOrder.filter((property) => visibleProperties.includes(property));
  }, [columnOrder, visibleProperties]);
  const visibleColumnKeys: ClassTableColumnKey[] = ['select', ...orderedVisibleProperties, 'actions'];
  const baseTableWidth = visibleColumnKeys.reduce((total, key) => total + getStoredWidth(key), 0);
  const { containerRef, containerWidth } = useTableContainerWidth();
  const widthScale = containerWidth > 0 && baseTableWidth > 0 ? containerWidth / baseTableWidth : 1;
  const getWidth = (key: ClassTableColumnKey) => getStoredWidth(key) * widthScale;
  const getResizeCompanionKey = (key: ClassTableColumnKey): ClassTableColumnKey | undefined => {
    const index = visibleColumnKeys.indexOf(key);
    if (index === -1) return undefined;
    return visibleColumnKeys[index + 1] ?? visibleColumnKeys[index - 1];
  };
  const startColumnResize = (key: ClassTableColumnKey, event: React.PointerEvent<HTMLElement>) => (
    startResize(key, event, undefined, getResizeCompanionKey(key), widthScale)
  );
  const isAllClassesSelected = isAllSelected(classes);
  const isSomeClassSelected = classes.some((cls) => selectedIds.includes(cls.id)) && !isAllClassesSelected;
  const effectiveStudentMap = React.useMemo(() => {
    if (studentMap) return studentMap;
    if (allStudents) return new Map(allStudents.map((s) => [s.id, s]));
    return new Map<number, Student>();
  }, [studentMap, allStudents]);

  const clearDragState = () => {
    setDraggedProperty(null);
    setDragOverProperty(null);
  };

  const reorderProperty = (targetProperty: ClassPropertyKey) => {
    if (!draggedProperty || draggedProperty === targetProperty) {
      clearDragState();
      return;
    }

    const nextVisibleOrder = orderedVisibleProperties.filter((property) => property !== draggedProperty);
    const targetIndex = nextVisibleOrder.indexOf(targetProperty);
    if (targetIndex === -1) {
      clearDragState();
      return;
    }
    nextVisibleOrder.splice(targetIndex, 0, draggedProperty);

    const completeOrder = Array.from(new Set([...columnOrder, ...visibleProperties]));
    onColumnOrderChange([
      ...nextVisibleOrder,
      ...completeOrder.filter((property) => !nextVisibleOrder.includes(property)),
    ]);
    clearDragState();
  };

  const getDragProps = (property: ClassPropertyKey) => ({
    draggable: true,
    title: 'Kéo để di chuyển cột',
    onDragStart: (event: React.DragEvent<HTMLTableCellElement>) => {
      setDraggedProperty(property);
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', property);
    },
    onDragOver: (event: React.DragEvent<HTMLTableCellElement>) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      setDragOverProperty(property);
    },
    onDrop: (event: React.DragEvent<HTMLTableCellElement>) => {
      event.preventDefault();
      reorderProperty(property);
    },
    onDragEnd: clearDragState,
  });

  const dragClassName = (property: ClassPropertyKey, className: string) => [
    className,
    'cursor-grab active:cursor-grabbing',
    draggedProperty === property ? 'opacity-60' : '',
    dragOverProperty === property ? 'bg-blue-100 dark:bg-[#263f73]/60' : '',
  ].filter(Boolean).join(' ');

  const sortIndicator = (field: ClassSortField) => sortField === field && (
    <span className="text-blue-600 font-bold">{sortDirection === 'asc' ? '↑' : '↓'}</span>
  );

  const renderPropertyHeader = (property: ClassPropertyKey) => {
    const dragProps = getDragProps(property);
    switch (property) {
      case 'code':
        return (
          <ResizableTableHeader
            key={property}
            width={getWidth(property)}
            onResizeStart={(event) => startColumnResize(property, event)}
            {...dragProps}
            className={dragClassName(property, 'py-3.5 pl-1.5 pr-2.5 text-left whitespace-nowrap')}
          >Mã lớp</ResizableTableHeader>
        );
      case 'name':
        return (
          <ResizableTableHeader
            key={property}
            width={getWidth(property)}
            onResizeStart={(event) => startColumnResize(property, event)}
            onClick={() => onHeaderSort('name')}
            {...dragProps}
            className={dragClassName(property, 'py-3.5 pl-1.5 pr-3 cursor-pointer hover:bg-slate-100/80 dark:hover:bg-[#1c2944]/75 transition select-none text-left')}
          >
            <div className="flex items-center gap-1">
              <span>Tên lớp học</span>
              {sortIndicator('name')}
            </div>
          </ResizableTableHeader>
        );
      case 'grade':
        return (
          <ResizableTableHeader
            key={property}
            width={getWidth(property)}
            onResizeStart={(event) => startColumnResize(property, event)}
            onClick={() => onHeaderSort('grade')}
            {...dragProps}
            className={dragClassName(property, 'p-3.5 cursor-pointer hover:bg-slate-100/80 dark:hover:bg-[#1c2944]/75 transition select-none')}
          >
            <div className="flex items-center gap-1">
              <span>Khối</span>
              {sortIndicator('grade')}
            </div>
          </ResizableTableHeader>
        );
      case 'mode':
        return (
          <ResizableTableHeader
            key={property}
            width={getWidth(property)}
            onResizeStart={(event) => startColumnResize(property, event)}
            onClick={() => onHeaderSort('mode')}
            {...dragProps}
            className={dragClassName(property, 'p-3.5 cursor-pointer hover:bg-slate-100/80 dark:hover:bg-[#1c2944]/75 transition select-none')}
          >
            <div className="flex items-center gap-1">
              <span>Hình thức</span>
              {sortIndicator('mode')}
            </div>
          </ResizableTableHeader>
        );
      case 'fee':
        return (
          <ResizableTableHeader
            key={property}
            width={getWidth(property)}
            onResizeStart={(event) => startColumnResize(property, event)}
            onClick={() => onHeaderSort('default_fee')}
            {...dragProps}
            className={dragClassName(property, 'p-3.5 cursor-pointer hover:bg-slate-100/80 dark:hover:bg-[#1c2944]/75 transition select-none')}
          >
            <div className="flex items-center gap-1">
              <span>Học phí</span>
              {sortIndicator('default_fee')}
            </div>
          </ResizableTableHeader>
        );
      case 'students':
        return (
          <ResizableTableHeader
            key={property}
            width={getWidth(property)}
            onResizeStart={(event) => startColumnResize(property, event)}
            {...dragProps}
            className={dragClassName(property, 'p-3.5 text-left')}
          >Học sinh của lớp</ResizableTableHeader>
        );
      case 'status':
        return (
          <ResizableTableHeader
            key={property}
            width={getWidth(property)}
            onResizeStart={(event) => startColumnResize(property, event)}
            onClick={() => onHeaderSort('status')}
            {...dragProps}
            className={dragClassName(property, 'p-3.5 cursor-pointer hover:bg-slate-100/80 dark:hover:bg-[#1c2944]/75 transition select-none')}
          >
            <div className="flex items-center gap-1">
              <span>Trạng thái</span>
              {sortIndicator('status')}
            </div>
          </ResizableTableHeader>
        );
    }
  };

  const renderPropertyCell = (property: ClassPropertyKey, cls: ClassItem, count: number, studentNames: string[]) => {
    switch (property) {
      case 'code':
        return <td key={property} className="py-3.5 pl-1.5 pr-2.5 font-mono font-bold text-slate-500 whitespace-nowrap">{cls.code}</td>;
      case 'name':
        return (
          <td key={property} className="py-3.5 pl-1.5 pr-3">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold text-xs shrink-0">
                <GraduationCap className="w-4 h-4" />
              </div>
              <span
                className="font-bold text-slate-900 dark:text-[#f4f7ff] hover:text-blue-600 dark:hover:text-[#b0c1ff]"
              >
                {formatClassName(cls.name)}
              </span>
            </div>
          </td>
        );
      case 'grade':
        return (
          <td key={property} className="p-3.5">
            {cls.grades && cls.grades.length > 0 ? (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-blue-50 dark:bg-[#1d3263]/60 text-blue-700 dark:text-[#a9bcff] border border-blue-200/60 dark:border-[#38518a]/70">
                Khối {cls.grades.join(', ')}
              </span>
            ) : (
              <span className="text-slate-400 italic text-[11px]">-</span>
            )}
          </td>
        );
      case 'mode':
        return (
          <td key={property} className="p-3.5">
            <span className="capitalize text-[11px] font-semibold text-slate-600 dark:text-[#9fb0cc]">
              {cls.mode === 'hybrid' ? 'Online + Offline' : cls.mode === 'online' ? 'Online' : 'Offline'}
            </span>
          </td>
        );
      case 'fee':
        return (
          <td key={property} className="p-3.5 font-mono font-bold text-blue-600 dark:text-[#8fa9ff]">
            {formatMoney(cls.default_fee || 0)}
            <span className="text-[10px] text-slate-400 font-normal">
              /{cls.fee_type === 'per_session' ? 'buổi' : cls.fee_type === 'per_period' ? 'tiết' : 'tháng'}
            </span>
          </td>
        );
      case 'students': {
        const isFull = cls.max_students != null && count >= cls.max_students;
        return (
          <td key={property} className="p-3.5 text-slate-600 dark:text-[#c1d0e8]">
            {count === 0 && cls.max_students == null ? (
              <span className="text-slate-400 italic text-[11px]">0 học sinh</span>
            ) : (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                    isFull
                      ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200/70 dark:border-rose-800/60'
                      : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200/60 dark:border-emerald-800/60'
                  }`}
                >
                  <Users className="w-3 h-3 shrink-0" />
                  <span>
                    {cls.max_students != null ? `${count}/${cls.max_students} HS` : `${count} học sinh`}
                    {isFull ? ' • Đầy' : ''}
                  </span>
                </span>
                {studentNames.length > 0 && (
                  <span
                    className="text-[11px] text-slate-600 dark:text-[#c1d0e8] truncate max-w-[140px] inline-block cursor-help"
                    title={`Danh sách học sinh (${count}):\n• ${studentNames.join('\n• ')}`}
                  >
                    {studentNames.slice(0, 2).join(', ')}{studentNames.length > 2 ? `, +${studentNames.length - 2}` : ''}
                  </span>
                )}
              </div>
            )}
          </td>
        );
      }
      case 'status':
        return (
          <td key={property} className="p-3.5">
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                statusBadges[cls.status]?.class || 'bg-slate-100 text-slate-800'
              }`}
            >
              {statusBadges[cls.status]?.label || cls.status}
            </span>
          </td>
        );
    }
  };

  return (
    <div className="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-2xl overflow-hidden shadow-xs">
      <div
        ref={containerRef}
        role="region"
        aria-label="Bảng danh sách lớp học"
        tabIndex={0}
        className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-blue-500"
      >
        <table className="w-full table-fixed text-left text-xs" style={{ width: '100%', minWidth: '100%' }}>
          <thead className="bg-slate-50 dark:bg-[#1c2944]/75 border-b border-slate-200 dark:border-[#30415f] text-slate-500 font-bold uppercase tracking-wider text-[10px]">
            <tr>
              <ResizableTableHeader
                width={getWidth('select')}
                onResizeStart={(event) => startColumnResize('select', event)}
                className="py-3.5 pl-3.5 pr-1.5"
              >
                <input
                  type="checkbox"
                  aria-label="Chọn tất cả lớp học trên trang hiện tại"
                  checked={isAllClassesSelected}
                  ref={(element) => {
                    if (element) element.indeterminate = isSomeClassSelected;
                  }}
                  onChange={(e) => onSelectAll(e.target.checked, classes)}
                  className="select-all-checkbox w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
                />
              </ResizableTableHeader>
              {orderedVisibleProperties.map(renderPropertyHeader)}
              <ResizableTableHeader
                width={getWidth('actions')}
                onResizeStart={(event) => startColumnResize('actions', event)}
                className="p-3.5 text-center"
              >Thao tác</ResizableTableHeader>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-[#30415f] font-medium">
            {classes.map((cls) => {
              const isSelected = selectedIds.includes(cls.id);
              const count = cls.student_count ?? cls.student_ids?.length ?? cls.students?.length ?? 0;
              const studentNames = (
                cls.students?.map((s) => s.full_name) ||
                (cls.student_ids || []).map((id) => effectiveStudentMap.get(id)?.full_name)
              ).filter(Boolean) as string[];

              return (
                <tr
                  key={cls.id}
                  tabIndex={0}
                  onClick={() => onViewDetail(cls)}
                  onKeyDown={(event) => {
                    if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                      event.preventDefault();
                      onViewDetail(cls);
                    }
                  }}
                  className={`cursor-pointer hover:bg-slate-50/80 dark:hover:bg-[#1c2944]/70 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-blue-500 transition ${
                    isSelected ? 'bg-blue-50/50 dark:bg-[#1d3263]/30' : ''
                  }`}
                >
                  <td className="py-3.5 pl-3.5 pr-1.5">
                    <input
                      type="checkbox"
                      aria-label={`Chọn lớp ${formatClassName(cls.name)}`}
                      checked={isSelected}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        e.stopPropagation();
                        onSelectRow(cls.id, e.nativeEvent as unknown as { shiftKey?: boolean }, classes);
                      }}
                      className="row-selection-checkbox w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
                    />
                  </td>
                  {orderedVisibleProperties.map((property) => renderPropertyCell(property, cls, count, studentNames))}
                  <td className="p-3.5 text-center space-x-1">
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onViewDetail(cls);
                      }}
                      className="p-1 text-slate-400 hover:text-blue-600 rounded-lg hover:bg-slate-100 dark:hover:bg-[#26395d]"
                      title="Xem chi tiết lớp"
                      aria-label={`Xem chi tiết ${formatClassName(cls.name)}`}
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    {onClone && (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          onClone(cls);
                        }}
                        className="p-1 text-slate-400 hover:text-indigo-600 rounded-lg hover:bg-slate-100 dark:hover:bg-[#26395d]"
                        title="Nhân bản lớp"
                        aria-label={`Nhân bản ${formatClassName(cls.name)}`}
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {onEdit && (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          onEdit(cls);
                        }}
                        className="p-1 text-slate-400 hover:text-amber-600 rounded-lg hover:bg-slate-100 dark:hover:bg-[#26395d]"
                        title="Chỉnh sửa"
                        aria-label={`Chỉnh sửa ${formatClassName(cls.name)}`}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {onDelete && (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          onDelete(cls.id);
                        }}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-slate-100 dark:hover:bg-[#26395d]"
                        title="Xóa vào thùng rác"
                        aria-label={`Xóa ${formatClassName(cls.name)}`}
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
