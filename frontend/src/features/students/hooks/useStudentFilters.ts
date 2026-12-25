import { useState, useMemo } from 'react';
import { Student, ClassItem, StudentSortField } from '../../../types';
import { SortDirection } from '../../../components/SortDropdown';
import { MultiSelectOption } from '../../../components/MultiSelectFilter';
import { formatClassName } from '../../../utils/formatters';
import { matchesVietnameseSearch, normalizeVietnameseSearch } from '../../../utils/vietnameseSearch';

interface UseStudentFiltersParams {
  students: Student[];
  classMap: Map<number, ClassItem>;
  searchQuery: string;
}

export const useStudentFilters = ({ students, classMap, searchQuery }: UseStudentFiltersParams) => {
  const [selectedGrades, setSelectedGrades] = useState<(number | string)[]>([]);
  const [selectedClassIds, setSelectedClassIds] = useState<(number | string)[]>([]);
  const [selectedStudentIds, setSelectedStudentIds] = useState<number[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [sortField, setSortField] = useState<StudentSortField | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

  const handleHeaderSort = (field: StudentSortField) => {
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

  const gradeOptions = useMemo(() => {
    const list: MultiSelectOption<string | number>[] = Array.from({ length: 12 }, (_, i) => i + 1).map((g) => ({
      value: g,
      label: `Khối ${g}`,
      count: students.filter((s) => s.grade === g).length,
    }));
    const noneCount = students.filter((s) => !s.grade).length;
    if (noneCount > 0) {
      list.push({ value: 'none', label: 'Chưa phân khối', count: noneCount });
    }
    return list;
  }, [students]);

  const statusOptions = useMemo(() => [
    { value: 'active', label: 'Đang học', count: students.filter((s) => s.status === 'active').length },
    { value: 'suspended', label: 'Bảo lưu', count: students.filter((s) => s.status === 'suspended').length },
    { value: 'inactive', label: 'Đã nghỉ', count: students.filter((s) => s.status === 'inactive').length },
  ], [students]);

  const studentOptions = useMemo(() => {
    return students
      .filter((student) => !student.deleted_at)
      .map((student) => ({
        value: student.id,
        label: student.full_name,
        subLabel: student.code,
        count: 1,
      }));
  }, [students]);

  const classOptions = useMemo(() => {
    const counts = new Map<number, number>();
    let unassignedCount = 0;
    students.forEach((student) => {
      const classIds = (student.class_ids || []).map(Number).filter(Boolean);
      if (classIds.length === 0) unassignedCount++;
      classIds.forEach((classId) => counts.set(classId, (counts.get(classId) || 0) + 1));
    });

    const options: MultiSelectOption<number | string>[] = Array.from(classMap.values())
      .filter((classItem) => !classItem.deleted_at)
      .map((classItem) => ({
        value: classItem.id,
        label: formatClassName(classItem.name),
        subLabel: classItem.code,
        count: counts.get(classItem.id) || 0,
      }))
      .sort((a, b) => a.label.localeCompare(b.label, 'vi', { numeric: true, sensitivity: 'base' }));

    if (unassignedCount > 0) {
      options.push({ value: 'none' as const, label: 'Chưa xếp lớp', count: unassignedCount });
    }
    return options;
  }, [classMap, students]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (selectedGrades.length > 0) count++;
    if (selectedClassIds.length > 0) count++;
    if (selectedStudentIds.length > 0) count++;
    if (selectedStatuses.length > 0) count++;
    return count;
  }, [selectedGrades, selectedClassIds, selectedStudentIds, selectedStatuses]);

  const handleClearAllFilters = () => {
    setSelectedGrades([]);
    setSelectedClassIds([]);
    setSelectedStudentIds([]);
    setSelectedStatuses([]);
  };

  const filteredStudents = useMemo(() => {
    const normalizedQuery = normalizeVietnameseSearch(searchQuery);
    return students
      .filter((st) => {
        const matchesClassSearch =
          normalizedQuery !== '' &&
          (st.class_ids || []).some((cid) => matchesVietnameseSearch(formatClassName(classMap.get(cid)?.name), normalizedQuery));

        const matchesSearch =
          !normalizedQuery ||
          matchesVietnameseSearch(st.full_name, normalizedQuery) ||
          matchesVietnameseSearch(st.code, normalizedQuery) ||
          matchesVietnameseSearch(st.student_phone, normalizedQuery) ||
          matchesVietnameseSearch(st.parent_phone, normalizedQuery) ||
          matchesVietnameseSearch(st.email, normalizedQuery) ||
          matchesClassSearch;

        // Status (OR logic within, AND between)
        const matchesStatus = selectedStatuses.length === 0 || selectedStatuses.includes(st.status);
        const matchesStudent = selectedStudentIds.length === 0 || selectedStudentIds.includes(st.id);
        const studentClassIds = (st.class_ids || []).map(Number);
        const matchesSelectedClass =
          selectedClassIds.length === 0 ||
          selectedClassIds.some((classId) => {
            if (classId === 'none') return studentClassIds.length === 0;
            return studentClassIds.includes(Number(classId));
          });

        // Grade (OR logic within, AND between)
        const matchesGrade =
          selectedGrades.length === 0 ||
          selectedGrades.some((g) => {
            if (g === 'none') {
              return !st.grade;
            }
            return Number(st.grade) === Number(g);
          });

        return matchesSearch && matchesStatus && matchesGrade && matchesStudent && matchesSelectedClass;
      })
      .sort((a, b) => {
        const tieBreak = (a.id ?? 0) - (b.id ?? 0);

        if (!sortField) {
          return tieBreak;
        }

        const isValEmpty = (val: any) =>
          val === null || val === undefined || (typeof val === 'string' && val.trim() === '');

        const valA = (a as any)[sortField];
        const valB = (b as any)[sortField];
        const emptyA = isValEmpty(valA);
        const emptyB = isValEmpty(valB);

        if (emptyA && emptyB) return tieBreak;
        if (emptyA) return 1;
        if (emptyB) return -1;

        let comp = 0;
        if (sortField === 'grade') {
          comp = Number(valA) - Number(valB);
        } else if (sortField === 'status') {
          const statusLabels: Record<string, string> = {
            active: 'Đang học',
            suspended: 'Bảo lưu',
            inactive: 'Đã nghỉ',
          };
          const labelA = statusLabels[String(valA)] || String(valA);
          const labelB = statusLabels[String(valB)] || String(valB);
          comp = labelA.localeCompare(labelB, 'vi');
        } else if (sortField === 'code' || sortField === 'parent_phone' || sortField === 'student_phone') {
          comp = String(valA).localeCompare(String(valB), 'vi', { numeric: true });
        } else {
          // full_name, address
          comp = String(valA).localeCompare(String(valB), 'vi');
        }

        if (comp !== 0) {
          return sortDirection === 'asc' ? comp : -comp;
        }
        return tieBreak;
      });
  }, [students, searchQuery, selectedStatuses, selectedGrades, selectedClassIds, selectedStudentIds, sortField, sortDirection, classMap]);

  return {
    selectedGrades,
    setSelectedGrades,
    selectedClassIds,
    setSelectedClassIds,
    selectedStudentIds,
    setSelectedStudentIds,
    selectedStatuses,
    setSelectedStatuses,
    sortField,
    setSortField,
    sortDirection,
    setSortDirection,
    gradeOptions,
    classOptions,
    studentOptions,
    statusOptions,
    activeFilterCount,
    handleClearAllFilters,
    handleHeaderSort,
    filteredStudents
  };
};
