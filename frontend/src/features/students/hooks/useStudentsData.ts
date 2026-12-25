import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { api } from '../../../api/client';
import { Student, ClassItem, Teacher, Subject, StudentSummary, OrganizationSettings } from '../../../types';
import { useToast } from '../../../components/useToast';
import { formatClassName } from '../../../utils/formatters';
import { fetchAllPages } from '../../../utils/pagination';

export interface StudentServerQueryParams {
  skip: number;
  limit: number;
  search?: string;
  statuses?: string[];
  grades?: number[];
  class_ids?: number[];
  student_ids?: number[];
  unassigned_class?: boolean;
  enrolled_this_month?: boolean;
  sort_by?: string;
  sort_order?: string;
}

export const useStudentsData = (queryParams?: StudentServerQueryParams) => {
  const { toast } = useToast();
  const [students, setStudents] = useState<Student[]>([]);
  const [totalStudents, setTotalStudents] = useState(0);
  const [summary, setSummary] = useState<StudentSummary | null>(null);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [orgSettings, setOrgSettings] = useState<OrganizationSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(false);
  const requestGeneration = useRef(0);
  const refGeneration = useRef(0);

  const querySignature = JSON.stringify(queryParams || {});
  const queryParamsRef = useRef(queryParams);
  queryParamsRef.current = queryParams;

  const loadReferenceData = useCallback(async () => {
    const reqId = ++refGeneration.current;
    try {
      const [allClasses, allTeachers, allSubjects, org] = await Promise.all([
        fetchAllPages(({ skip, limit }) => api.classes.list({ skip, limit })),
        fetchAllPages(({ skip, limit }) => api.teachers.list({ skip, limit })),
        fetchAllPages(({ skip, limit }) => api.subjects.list({ skip, limit })),
        api.settings.getOrganization().catch(() => null),
      ]);
      if (!mountedRef.current || refGeneration.current !== reqId) return;
      setClasses(allClasses);
      setTeachers(allTeachers);
      setSubjects(allSubjects);
      if (org) setOrgSettings(org);
    } catch {
      // Reference errors surface via primary list call if server is unreachable
    }
  }, []);

  const loadData = useCallback(async () => {
    if (!mountedRef.current) return;

    const requestId = ++requestGeneration.current;
    const isCurrentRequest = () => mountedRef.current && requestGeneration.current === requestId;

    try {
      setLoading(true);
      setError(null);
      const qp = queryParamsRef.current;
      const [pageRes, summaryRes] = await Promise.all([
        qp
          ? api.students.list(qp)
          : fetchAllPages(({ skip, limit }) => api.students.list({ skip, limit })).then((rows) => ({
              data: rows,
              pagination: { total: rows.length, page: 1, size: rows.length || 1, pages: 1 },
            })),
        api.students.summary().catch(() => null),
      ]);
      if (isCurrentRequest()) {
        setStudents(pageRes.data || []);
        setTotalStudents(pageRes.pagination?.total ?? (pageRes.data || []).length);
        if (summaryRes) setSummary(summaryRes);
      }
    } catch (err: any) {
      if (isCurrentRequest()) {
        const message = err.message || 'Lỗi khi tải dữ liệu học sinh';
        setError(message);
        toast(message, 'error');
      }
    } finally {
      if (isCurrentRequest()) {
        setLoading(false);
      }
    }
  }, [toast]);

  const reloadAll = useCallback(async () => {
    await Promise.all([loadData(), loadReferenceData()]);
  }, [loadData, loadReferenceData]);

  useEffect(() => {
    mountedRef.current = true;
    void loadReferenceData();
    return () => {
      mountedRef.current = false;
      requestGeneration.current += 1;
      refGeneration.current += 1;
    };
  }, [loadReferenceData]);

  useEffect(() => {
    void loadData();
  }, [loadData, querySignature]);

  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const teacherMap = useMemo(() => new Map(teachers.map((t) => [t.id, t])), [teachers]);

  const getTeachersForClass = (cls?: ClassItem | null): Teacher[] => {
    if (!cls || !cls.teacher_ids || cls.teacher_ids.length === 0) return [];
    return cls.teacher_ids
      .map((tid) => teacherMap.get(tid))
      .filter((t): t is Teacher => !!t && !t.deleted_at);
  };

  const sortedClasses = useMemo(() => {
    return [...classes]
      .filter((c) => !c.deleted_at && c.status !== 'ended')
      .sort((a, b) => {
        const nameA = formatClassName(a.name);
        const nameB = formatClassName(b.name);
        return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base', numeric: true });
      });
  }, [classes]);

  return {
    students,
    setStudents,
    totalStudents,
    summary,
    classes,
    setClasses,
    teachers,
    setTeachers,
    subjects,
    orgSettings,
    loading,
    error,
    loadData: reloadAll,
    classMap,
    teacherMap,
    getTeachersForClass,
    sortedClasses,
  };
};
