import { useState, useMemo } from 'react';
import { ClassItem, Teacher, Subject, Student } from '../../../types';
import { SortDirection } from '../../../components/SortDropdown';
import { MultiSelectOption } from '../../../components/MultiSelectFilter';
import { formatClassName } from '../../../utils/formatters';
import { matchesVietnameseSearch, normalizeVietnameseSearch } from '../../../utils/vietnameseSearch';
import { ClassSortField } from '../types';

interface UseClassFiltersParams {
  classes: ClassItem[];
  allStudents: Student[];
  teacherMap: Map<number, Teacher>;
  subjectMap: Map<number, Subject>;
  searchQuery: string;
  studentSearchInClass: string;
  getPrimaryTeacherName: (c: ClassItem) => string;
  getMinGrade: (c: ClassItem) => number;
}

export const useClassFilters = ({
  classes,
  allStudents,
  teacherMap,
  subjectMap,
  searchQuery,
  studentSearchInClass,
  getPrimaryTeacherName,
  getMinGrade
}: UseClassFiltersParams) => {
  const [selectedGrades, setSelectedGrades] = useState<(number | string)[]>([]);
  const [selectedStudentIds, setSelectedStudentIds] = useState<(number | string)[]>([]);
  const [selectedModes, setSelectedModes] = useState<string[]>([]);
  const [selectedTeacherIds, setSelectedTeacherIds] = useState<(number | string)[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [selectedFeeTypes, setSelectedFeeTypes] = useState<string[]>([]);
  const [sortField, setSortField] = useState<ClassSortField | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

  const gradeOptions = useMemo(() => {
    const list: MultiSelectOption<string | number>[] = Array.from({ length: 12 }, (_, i) => i + 1).map((g) => ({
      value: g,
      label: `Khối ${g}`,
      count: classes.filter((c) => (c.grades || []).map(Number).includes(g)).length,
    }));
    const noneCount = classes.filter((c) => !c.grades || c.grades.length === 0).length;
    if (noneCount > 0) {
      list.push({ value: 'none', label: 'Chưa phân khối', count: noneCount });
    }
    return list;
  }, [classes]);

  const modeOptions = useMemo(() => {
    const list: MultiSelectOption<string>[] = [
      { value: 'offline', label: 'Trực tiếp (Offline)', count: classes.filter((c) => c.mode === 'offline').length },
      { value: 'online', label: 'Trực tuyến (Online)', count: classes.filter((c) => c.mode === 'online').length },
      { value: 'hybrid', label: 'Kết hợp (Hybrid)', count: classes.filter((c) => c.mode === 'hybrid').length },
    ];
    const unassignedCount = classes.filter((c) => !c.mode).length;
    if (unassignedCount > 0) {
      list.push({ value: 'none', label: 'Chưa chọn hình thức', count: unassignedCount });
    }
    return list;
  }, [classes]);

  const studentOptions = useMemo(() => {
    const list: MultiSelectOption<number | string>[] = allStudents
      .filter((student) => !student.deleted_at)
      .map((student) => ({
        value: student.id,
        label: student.full_name,
        subLabel: student.code,
        count: classes.filter((cls) => (cls.student_ids || []).includes(student.id)).length,
      }));
    const unassignedCount = classes.filter((cls) => !(cls.student_ids || []).length).length;
    if (unassignedCount > 0) {
      list.push({ value: 'none', label: 'Chưa có học sinh', count: unassignedCount });
    }
    return list;
  }, [allStudents, classes]);

  const teacherOptions = useMemo(() => {
    const activeTchs = Array.from(teacherMap.values()).filter((t) => !t.deleted_at);
    const list: MultiSelectOption<string | number>[] = activeTchs.map((t) => ({
      value: t.id,
      label: t.full_name,
      subLabel: t.code,
      count: classes.filter((c) => (c.teacher_ids || []).includes(t.id)).length,
    }));
    const unassignedCount = classes.filter((c) => !c.teacher_ids || c.teacher_ids.length === 0).length;
    list.push({ value: 'unassigned', label: 'Chưa phân công GV', count: unassignedCount });
    return list;
  }, [teacherMap, classes]);

  const statusOptions = useMemo(() => [
    { value: 'active', label: 'Đang hoạt động', count: classes.filter((c) => c.status === 'active').length },
    { value: 'paused', label: 'Tạm dừng', count: classes.filter((c) => c.status === 'paused').length },
    { value: 'ended', label: 'Đã kết thúc', count: classes.filter((c) => c.status === 'ended').length },
    { value: 'archived', label: 'Đã lưu trữ', count: classes.filter((c) => c.status === 'archived').length },
  ], [classes]);

  const feeTypeOptions = useMemo(() => {
    const list: MultiSelectOption<string>[] = [
      { value: 'monthly', label: 'Thu theo tháng', count: classes.filter((c) => c.fee_type === 'monthly').length },
      { value: 'per_session', label: 'Thu theo buổi', count: classes.filter((c) => c.fee_type === 'per_session').length },
      { value: 'per_period', label: 'Thu theo kỳ', count: classes.filter((c) => c.fee_type === 'per_period').length },
    ];
    const unassignedCount = classes.filter((c) => !c.fee_type).length;
    if (unassignedCount > 0) {
      list.push({ value: 'none', label: 'Chưa cấu hình phí', count: unassignedCount });
    }
    return list;
  }, [classes]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (selectedGrades.length > 0) count++;
    if (selectedStudentIds.length > 0) count++;
    if (selectedModes.length > 0) count++;
    if (selectedTeacherIds.length > 0) count++;
    if (selectedStatuses.length > 0) count++;
    if (selectedFeeTypes.length > 0) count++;
    return count;
  }, [selectedGrades, selectedStudentIds, selectedModes, selectedTeacherIds, selectedStatuses, selectedFeeTypes]);

  const handleClearAllFilters = () => {
    setSelectedGrades([]);
    setSelectedStudentIds([]);
    setSelectedModes([]);
    setSelectedTeacherIds([]);
    setSelectedStatuses([]);
    setSelectedFeeTypes([]);
  };

  const handleHeaderSort = (field: ClassSortField) => {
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

  const filteredClasses = useMemo(() => {
    const q = normalizeVietnameseSearch(searchQuery);
    return classes
      .filter((c) => {
        // Search
        const matchesSearch =
          !q ||
          matchesVietnameseSearch(formatClassName(c.name), q) ||
          matchesVietnameseSearch(c.name, q) ||
          matchesVietnameseSearch(c.code, q) ||
          matchesVietnameseSearch(c.location, q) ||
          (c.teacher_ids || []).some((tid) => matchesVietnameseSearch(teacherMap.get(tid)?.full_name, q)) ||
          (c.subject_ids || []).some((sid) => matchesVietnameseSearch(subjectMap.get(sid)?.name, q));

        // Status (OR logic within, AND between)
        const matchesStatus = selectedStatuses.length === 0 || selectedStatuses.includes(c.status);

        // Grade (OR logic within, AND between)
        const matchesGrade =
          selectedGrades.length === 0 ||
          selectedGrades.some((g) => {
            if (g === 'none') {
              return !c.grades || c.grades.length === 0;
            }
            return (c.grades || []).map(Number).includes(Number(g));
          });

        // Student (OR logic within, AND between)
        const matchesStudent =
          selectedStudentIds.length === 0 ||
          selectedStudentIds.some((studentId) => {
            if (studentId === 'none') return !(c.student_ids || []).length;
            return (c.student_ids || []).includes(Number(studentId));
          });

        // Mode (OR logic within, AND between)
        const matchesMode =
          selectedModes.length === 0 ||
          selectedModes.some((m) => {
            if (m === 'none') return !c.mode;
            return c.mode === m;
          });

        // Teacher (OR logic within, AND between)
        const matchesTeacher =
          selectedTeacherIds.length === 0 ||
          selectedTeacherIds.some((tid) => {
            if (tid === 'unassigned') {
              return !c.teacher_ids || c.teacher_ids.length === 0;
            }
            return (c.teacher_ids || []).includes(Number(tid));
          });

        // Fee type (OR logic within, AND between)
        const matchesFeeType =
          selectedFeeTypes.length === 0 ||
          selectedFeeTypes.some((ft) => {
            if (ft === 'none') return !c.fee_type;
            return c.fee_type === ft;
          });

        return matchesSearch && matchesStatus && matchesGrade && matchesStudent && matchesMode && matchesTeacher && matchesFeeType;
      })
      .sort((a, b) => {
        const tieBreak = (a.id ?? 0) - (b.id ?? 0);

        if (!sortField) {
          const nameA = formatClassName(a.name) || '';
          const nameB = formatClassName(b.name) || '';
          const comp = nameA.localeCompare(nameB, 'vi', { sensitivity: 'base', numeric: true });
          if (comp !== 0) return comp;
          return tieBreak;
        }

        let comparison = 0;
        if (sortField === 'name') {
          const nameA = formatClassName(a.name) || '';
          const nameB = formatClassName(b.name) || '';
          if (!nameA && !nameB) return tieBreak;
          if (!nameA) return 1;
          if (!nameB) return -1;
          comparison = nameA.localeCompare(nameB, 'vi', { sensitivity: 'base', numeric: true });
        } else if (sortField === 'grade') {
          const hasGradeA = Boolean(a.grades && a.grades.length > 0);
          const hasGradeB = Boolean(b.grades && b.grades.length > 0);
          if (!hasGradeA && !hasGradeB) return tieBreak;
          if (!hasGradeA) return 1;
          if (!hasGradeB) return -1;
          const gA = getMinGrade(a);
          const gB = getMinGrade(b);
          comparison = gA - gB;
        } else if (sortField === 'mode') {
          const mA = a.mode || '';
          const mB = b.mode || '';
          if (!mA && !mB) return tieBreak;
          if (!mA) return 1;
          if (!mB) return -1;
          comparison = mA.localeCompare(mB, 'vi');
        } else if (sortField === 'teacher') {
          const tA = getPrimaryTeacherName(a).trim();
          const tB = getPrimaryTeacherName(b).trim();
          if (!tA && !tB) return tieBreak;
          if (!tA) return 1;
          if (!tB) return -1;
          comparison = tA.localeCompare(tB, 'vi', { sensitivity: 'base' });
        } else if (sortField === 'status') {
          const sA = a.status || '';
          const sB = b.status || '';
          if (!sA && !sB) return tieBreak;
          if (!sA) return 1;
          if (!sB) return -1;
          comparison = sA.localeCompare(sB, 'vi');
        } else if (sortField === 'default_fee') {
          const hasFeeA = a.default_fee !== undefined && a.default_fee !== null;
          const hasFeeB = b.default_fee !== undefined && b.default_fee !== null;
          if (!hasFeeA && !hasFeeB) return tieBreak;
          if (!hasFeeA) return 1;
          if (!hasFeeB) return -1;
          const fA = Number(a.default_fee);
          const fB = Number(b.default_fee);
          comparison = fA - fB;
        } else if (sortField === 'created_at') {
          const hasDateA = Boolean(a.created_at);
          const hasDateB = Boolean(b.created_at);
          if (!hasDateA && !hasDateB) return tieBreak;
          if (!hasDateA) return 1;
          if (!hasDateB) return -1;
          const timeA = new Date(a.created_at).getTime();
          const timeB = new Date(b.created_at).getTime();
          comparison = timeA - timeB;
        }

        if (comparison !== 0) {
          return sortDirection === 'asc' ? comparison : -comparison;
        }
        return tieBreak;
      });
  }, [
    classes,
    searchQuery,
    selectedStatuses,
    selectedGrades,
    selectedStudentIds,
    selectedModes,
    selectedTeacherIds,
    selectedFeeTypes,
    sortField,
    sortDirection,
    teacherMap,
    subjectMap,
    getMinGrade,
    getPrimaryTeacherName,
  ]);

  const filteredStudentsForClass = useMemo(() => {
    const q = normalizeVietnameseSearch(studentSearchInClass);
    if (!q) return allStudents;
    return allStudents.filter(
      (s) =>
        matchesVietnameseSearch(s.full_name, q) ||
        matchesVietnameseSearch(s.code, q) ||
        matchesVietnameseSearch(s.student_phone, q) ||
        matchesVietnameseSearch(s.parent_phone, q)
    );
  }, [allStudents, studentSearchInClass]);

  return {
    selectedGrades, setSelectedGrades,
    selectedStudentIds, setSelectedStudentIds,
    selectedModes, setSelectedModes,
    selectedTeacherIds, setSelectedTeacherIds,
    selectedStatuses, setSelectedStatuses,
    selectedFeeTypes, setSelectedFeeTypes,
    sortField, setSortField,
    sortDirection, setSortDirection,
    gradeOptions, studentOptions, modeOptions, teacherOptions, statusOptions, feeTypeOptions,
    activeFilterCount,
    handleClearAllFilters,
    handleHeaderSort,
    filteredClasses,
    filteredStudentsForClass,
  };
};
