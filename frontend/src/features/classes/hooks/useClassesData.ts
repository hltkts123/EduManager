import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { api } from '../../../api/client';
import { ClassItem, Teacher, Subject, Student, ClassSummary, OrganizationSettings } from '../../../types';
import { useToast } from '../../../components/useToast';
import { fetchAllPages } from '../../../utils/pagination';

export interface ClassServerQueryParams {
  skip: number;
  limit: number;
  search?: string;
  statuses?: string[];
  modes?: string[];
  teacher_ids?: number[];
  subject_ids?: number[];
  grades?: number[];
  capacity_state?: 'full' | 'available';
  sort_by?: string;
  sort_order?: string;
}

export const useClassesData = (queryParams?: ClassServerQueryParams) => {
  const { toast } = useToast();
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [totalClasses, setTotalClasses] = useState(0);
  const [summary, setSummary] = useState<ClassSummary | null>(null);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [allStudents, setAllStudents] = useState<Student[]>([]);
  const [orgSettings, setOrgSettings] = useState<OrganizationSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [loadingStudents, setLoadingStudents] = useState(false);
  const mountedRef = useRef(false);
  const dataRequestGeneration = useRef(0);
  const refRequestGeneration = useRef(0);
  const studentRequestGeneration = useRef(0);

  const querySignature = JSON.stringify(queryParams || {});
  const queryParamsRef = useRef(queryParams);
  queryParamsRef.current = queryParams;

  const loadReferenceData = useCallback(async () => {
    const reqId = ++refRequestGeneration.current;
    try {
      const [allTeachers, allSubjects, fetchedStudents, org] = await Promise.all([
        fetchAllPages(({ skip, limit }) => api.teachers.list({ skip, limit })),
        fetchAllPages(({ skip, limit }) => api.subjects.list({ skip, limit })),
        fetchAllPages(({ skip, limit }) => api.students.list({ skip, limit })),
        api.settings.getOrganization().catch(() => null),
      ]);
      if (!mountedRef.current || reqId !== refRequestGeneration.current) return;
      setTeachers(allTeachers);
      setSubjects(allSubjects);
      setAllStudents(fetchedStudents.filter((s) => !s.deleted_at && s.status === 'active'));
      if (org) setOrgSettings(org);
    } catch {
      // Handled by primary list request
    }
  }, []);

  const loadData = useCallback(async () => {
    const requestGeneration = ++dataRequestGeneration.current;
    try {
      if (!mountedRef.current) return;
      setLoading(true);
      setError(null);
      const qp = queryParamsRef.current;
      const [pageRes, summaryRes] = await Promise.all([
        qp
          ? api.classes.list(qp)
          : fetchAllPages(({ skip, limit }) => api.classes.list({ skip, limit })).then((rows) => ({
              data: rows,
              pagination: { total: rows.length, page: 1, size: rows.length || 1, pages: 1 },
            })),
        api.classes.summary().catch(() => null),
      ]);
      if (!mountedRef.current || requestGeneration !== dataRequestGeneration.current) return;
      setClasses(pageRes.data || []);
      setTotalClasses(pageRes.pagination?.total ?? (pageRes.data || []).length);
      if (summaryRes) setSummary(summaryRes);
    } catch (err: any) {
      if (mountedRef.current && requestGeneration === dataRequestGeneration.current) {
        const message = err.message || 'Lỗi khi tải danh sách lớp học';
        setError(message);
        toast(message, 'error');
      }
    } finally {
      if (mountedRef.current && requestGeneration === dataRequestGeneration.current) {
        setLoading(false);
      }
    }
  }, [toast]);

  const reloadAll = useCallback(async () => {
    await Promise.all([loadData(), loadReferenceData()]);
  }, [loadData, loadReferenceData]);

  const loadStudents = async () => {
    if (allStudents.length > 0) return;
    const requestGeneration = ++studentRequestGeneration.current;
    try {
      if (!mountedRef.current) return;
      setLoadingStudents(true);
      const fetchedStudents = await fetchAllPages(({ skip, limit }) => api.students.list({ skip, limit }));
      if (!mountedRef.current || requestGeneration !== studentRequestGeneration.current) return;
      setAllStudents(fetchedStudents.filter((s) => !s.deleted_at && s.status === 'active'));
    } catch (err: any) {
      if (mountedRef.current && requestGeneration === studentRequestGeneration.current) {
        toast('Lỗi khi tải danh sách học sinh: ' + err.message, 'error');
      }
    } finally {
      if (mountedRef.current && requestGeneration === studentRequestGeneration.current) {
        setLoadingStudents(false);
      }
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    void loadReferenceData();
    return () => {
      mountedRef.current = false;
      dataRequestGeneration.current += 1;
      refRequestGeneration.current += 1;
      studentRequestGeneration.current += 1;
    };
  }, [loadReferenceData]);

  useEffect(() => {
    void loadData();
  }, [loadData, querySignature]);

  const teacherMap = useMemo(() => new Map(teachers.map((t) => [t.id, t])), [teachers]);
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const studentMap = useMemo(() => new Map(allStudents.map((s) => [s.id, s])), [allStudents]);

  const getPrimaryTeacherName = (c: ClassItem) => {
    if (!c.teacher_ids || c.teacher_ids.length === 0) return '';
    const t = teacherMap.get(c.teacher_ids[0]);
    return t?.full_name || '';
  };

  const getMinGrade = (c: ClassItem) => {
    if (!c.grades || c.grades.length === 0) return 999;
    return Math.min(...c.grades.map(Number));
  };

  return {
    classes,
    setClasses,
    totalClasses,
    summary,
    teachers,
    setTeachers,
    subjects,
    setSubjects,
    allStudents,
    setAllStudents,
    orgSettings,
    studentMap,
    loading,
    error,
    loadingStudents,
    loadData: reloadAll,
    loadStudents,
    teacherMap,
    subjectMap,
    getPrimaryTeacherName,
    getMinGrade,
  };
};
