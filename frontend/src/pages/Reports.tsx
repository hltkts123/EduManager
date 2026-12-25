import React, { useMemo, useState, useEffect, useRef, useId, useCallback } from 'react';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Activity,
  ChevronDown,
  FileSpreadsheet,
  GraduationCap,
  ListFilter,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Calendar,
  User,
} from 'lucide-react';
import { api } from '../api/client';
import { useToast } from '../components/useToast';
import { formatClassName, formatDate } from '../utils/formatters';
import { OrganizationSettings, Student, StudentProgressReportResponse } from '../types';
import { DatePicker } from '../components/DatePicker';
import { MonthPicker } from '../components/MonthPicker';
import { usePermissions } from '../utils/permissions';
import { WeeklyReportPanel } from '../features/reports/WeeklyReportPanel';
import { exportFullCenterReport } from '../features/reports/reportExport';
import { getMonthBounds, getPeriodBounds } from '../features/payroll/payrollUtils';
import { formatPeriod } from '../features/tuition/tuitionUtils';
import { matchesVietnameseSearch, normalizeVietnameseSearch } from '../utils/vietnameseSearch';

type AttendanceFilter = 'all' | 'present' | 'late' | 'excused' | 'absent' | 'unrecorded';

const ATTENDANCE_FILTER_OPTIONS: Array<{ value: AttendanceFilter; label: string }> = [
  { value: 'all', label: 'Tất cả điểm danh' },
  { value: 'present', label: 'Có mặt' },
  { value: 'late', label: 'Đi trễ' },
  { value: 'excused', label: 'Có phép' },
  { value: 'absent', label: 'Vắng mặt' },
  { value: 'unrecorded', label: 'Chưa điểm danh' },
];

export const Reports: React.FC = () => {
  const { toast } = useToast();
  const { user, can } = usePermissions();
  const canViewAcademic = can('VIEW_ACADEMIC');
  const canViewFinancial = can('VIEW_FINANCIAL');
  const canViewFinanceSummary = canViewFinancial && (user?.role === 'admin' || user?.role === 'accountant');

  const studentSelectId = useId();
  const studentSearchId = useId();

  const [activeTab, setActiveTab] = useState<'center' | 'weekly' | 'student'>('center');

  // Center overview stats
  const [stats, setStats] = useState<any>(null);
  const [financeSummary, setFinanceSummary] = useState<any>(null);
  const [teacherPerformance, setTeacherPerformance] = useState<any[]>([]);
  const [managementOverview, setManagementOverview] = useState<any>(null);
  const [organizationSettings, setOrganizationSettings] = useState<OrganizationSettings | null>(null);
  const [showAllManagementClasses, setShowAllManagementClasses] = useState(false);
  const [loadingStats, setLoadingStats] = useState(true);
  const [centerError, setCenterError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  // Student progress report state
  const [students, setStudents] = useState<Student[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [studentSearch, setStudentSearch] = useState('');

  // Default dates: the current month to today.
  const formatDateISO = (d: Date) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const todayStr = formatDateISO(new Date());
  const currentBounds = useMemo(() => getMonthBounds(), []);
  const currentPeriod = currentBounds.period;
  const monthStartStr = currentBounds.startDate;

  // Center overview period filter
  const [centerMonth, setCenterMonth] = useState(currentPeriod);
  const [centerStartDate, setCenterStartDate] = useState(monthStartStr);
  const [centerEndDate, setCenterEndDate] = useState(todayStr);

  // Student progress period filter
  const [selectedMonth, setSelectedMonth] = useState(currentPeriod);
  const [startDate, setStartDate] = useState(monthStartStr);
  const [endDate, setEndDate] = useState(todayStr);
  const [reportData, setReportData] = useState<StudentProgressReportResponse | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [classFilter, setClassFilter] = useState('all');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [attendanceFilter, setAttendanceFilter] = useState<AttendanceFilter>('all');
  const [makeupOnly, setMakeupOnly] = useState(false);
  const mountedRef = useRef(false);
  const centerRequestGeneration = useRef(0);
  const studentRequestGeneration = useRef(0);
  const reportRequestGeneration = useRef(0);
  const exportingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
      centerRequestGeneration.current += 1;
      studentRequestGeneration.current += 1;
      reportRequestGeneration.current += 1;
    };
  }, []);

  useEffect(() => {
    const loadOrg = async () => {
      try {
        const org = await api.settings.getOrganization();
        if (mountedRef.current) setOrganizationSettings(org);
      } catch {
        // Fallback center name handles missing settings cleanly.
      }
    };
    void loadOrg();
  }, []);

  const handleCenterMonthChange = (period: string) => {
    const bounds = getPeriodBounds(period, todayStr);
    if (!bounds) return;
    setCenterMonth(period);
    setCenterStartDate(bounds.startDate);
    setCenterEndDate(bounds.endDate);
  };

  const handleMonthChange = (period: string) => {
    const bounds = getPeriodBounds(period, todayStr);
    if (!bounds) return;
    setSelectedMonth(period);
    setStartDate(bounds.startDate);
    setEndDate(bounds.endDate);
    setReportData(null);
  };

  const loadCenterStats = useCallback(async () => {
    if (!mountedRef.current) return;
    if (centerStartDate > centerEndDate) {
      const msg = 'Ngày bắt đầu kỳ báo cáo không được lớn hơn ngày kết thúc.';
      setCenterError(msg);
      toast(msg, 'error');
      return;
    }

    const requestId = ++centerRequestGeneration.current;
    const isCurrentRequest = () => mountedRef.current && centerRequestGeneration.current === requestId;

    try {
      setLoadingStats(true);
      setCenterError(null);
      const [statsRes, financeRes, performanceRes, overviewRes] = await Promise.allSettled([
        api.dashboard.getStats(),
        canViewFinanceSummary
          ? api.reports.getFinanceSummary({ start_date: centerStartDate, end_date: centerEndDate })
          : Promise.resolve(null),
        api.reports.getTeacherPerformance({ start_date: centerStartDate, end_date: centerEndDate }),
        api.reports.getManagementOverview({ start_date: centerStartDate, end_date: centerEndDate }),
      ]);
      if (!isCurrentRequest()) return;

      if (statsRes.status === 'fulfilled') setStats(statsRes.value);
      if (financeRes.status === 'fulfilled') setFinanceSummary(financeRes.value);
      else setFinanceSummary(null);
      if (performanceRes.status === 'fulfilled') setTeacherPerformance(performanceRes.value?.data || []);
      if (overviewRes.status === 'fulfilled') setManagementOverview(overviewRes.value);

      const coreFailed =
        statsRes.status === 'rejected' &&
        overviewRes.status === 'rejected' &&
        performanceRes.status === 'rejected';
      if (coreFailed) {
        const reason = statsRes.reason;
        const msg = reason instanceof Error ? reason.message : 'Lỗi khi tải báo cáo trung tâm';
        setCenterError(msg);
        toast(msg, 'error');
      }
    } catch (err: any) {
      if (isCurrentRequest()) {
        const msg = err.message || 'Lỗi khi tải báo cáo trung tâm';
        setCenterError(msg);
        toast(msg, 'error');
      }
    } finally {
      if (isCurrentRequest()) {
        setLoadingStats(false);
      }
    }
  }, [canViewFinanceSummary, centerEndDate, centerStartDate, toast]);

  useEffect(() => {
    void loadCenterStats();
  }, [loadCenterStats]);

  // Load students when switching to student tab
  useEffect(() => {
    if (activeTab === 'student' && students.length === 0) {
      const requestId = ++studentRequestGeneration.current;
      const isCurrentRequest = () => mountedRef.current && studentRequestGeneration.current === requestId;
      const loadStudents = async () => {
        try {
          setLoadingStudents(true);
          const res = await api.reports.listStudents({ limit: 1000 });
          if (isCurrentRequest()) {
            setStudents(res.data || []);
          }
        } catch (err: any) {
          if (isCurrentRequest()) {
            toast(err.message || 'Lỗi khi tải danh sách học sinh', 'error');
          }
        } finally {
          if (isCurrentRequest()) {
            setLoadingStudents(false);
          }
        }
      };
      loadStudents();
    }
  }, [activeTab, students.length, toast]);

  const visibleStudents = useMemo(() => {
    const normalizedQuery = normalizeVietnameseSearch(studentSearch);
    const filtered = [...students]
      .filter((student) => {
        if (!normalizedQuery) return true;
        return (
          matchesVietnameseSearch(student.code, normalizedQuery) ||
          matchesVietnameseSearch(student.full_name, normalizedQuery)
        );
      })
      .sort((a, b) => {
        const gradeA = typeof a.grade === 'number' ? a.grade : Number.POSITIVE_INFINITY;
        const gradeB = typeof b.grade === 'number' ? b.grade : Number.POSITIVE_INFINITY;
        return gradeA - gradeB
          || a.full_name.localeCompare(b.full_name, 'vi')
          || a.code.localeCompare(b.code, 'vi');
      });

    const selected = students.find((student) => String(student.id) === selectedStudentId);
    if (selected && !filtered.some((student) => student.id === selected.id)) {
      return [selected, ...filtered];
    }
    return filtered;
  }, [selectedStudentId, studentSearch, students]);

  const reportClasses = useMemo(() => {
    if (!reportData) return [];
    return Array.from(new Set(reportData.sessions.map((session) => formatClassName(session.class_name)).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [reportData]);

  const reportSubjects = useMemo(() => {
    if (!reportData) return [];
    return Array.from(new Set(reportData.sessions.map((session) => session.subject_name || 'Chưa cập nhật'))).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [reportData]);

  const filteredSessions = useMemo(() => {
    if (!reportData) return [];
    return reportData.sessions.filter((session) => {
      const className = formatClassName(session.class_name);
      const subjectName = session.subject_name || 'Chưa cập nhật';
      const matchesClass = classFilter === 'all' || className === classFilter;
      const matchesSubject = subjectFilter === 'all' || subjectName === subjectFilter;
      const matchesAttendance = attendanceFilter === 'all'
        ? true
        : attendanceFilter === 'unrecorded'
          ? !session.attendance_status
          : session.attendance_status === attendanceFilter;
      const matchesMakeup = !makeupOnly || Boolean(session.is_makeup);
      return matchesClass && matchesSubject && matchesAttendance && matchesMakeup;
    });
  }, [attendanceFilter, classFilter, makeupOnly, reportData, subjectFilter]);

  const displayedSummary = useMemo(() => {
    const total = filteredSessions.length;
    const present = filteredSessions.filter((session) => session.attendance_status === 'present').length;
    const late = filteredSessions.filter((session) => session.attendance_status === 'late').length;
    const excused = filteredSessions.filter((session) => session.attendance_status === 'excused').length;
    const absent = filteredSessions.filter((session) => session.attendance_status === 'absent').length;
    const recorded = present + late + excused + absent;
    const unrecorded = total - recorded;
    const attendanceRate = recorded > 0 ? Math.round(((present + late) / recorded) * 1000) / 10 : null;
    return { total, recorded, unrecorded, present, late, excused, absent, attendanceRate };
  }, [filteredSessions]);

  const attendanceChart = [
    { label: 'Có mặt', value: displayedSummary.present, color: 'bg-emerald-500' },
    { label: 'Đi trễ', value: displayedSummary.late, color: 'bg-amber-500' },
    { label: 'Có phép', value: displayedSummary.excused, color: 'bg-blue-500' },
    { label: 'Vắng mặt', value: displayedSummary.absent, color: 'bg-rose-500' },
    { label: 'Chưa điểm danh', value: displayedSummary.unrecorded, color: 'bg-slate-400' },
  ];

  const classChart = useMemo(() => {
    const counts = new Map<string, number>();
    filteredSessions.forEach((session) => {
      const name = formatClassName(session.class_name) || 'Chưa cập nhật';
      counts.set(name, (counts.get(name) || 0) + 1);
    });
    return Array.from(counts.entries())
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, 'vi'))
      .slice(0, 6);
  }, [filteredSessions]);

  const weeklyChart = useMemo(() => {
    const weeks = new Map<string, { total: number; recorded: number; attended: number }>();
    filteredSessions.forEach((session) => {
      const current = new Date(`${session.date}T00:00:00`);
      const mondayOffset = (current.getDay() + 6) % 7;
      current.setDate(current.getDate() - mondayOffset);
      const weekStart = formatDateISO(current);
      const item = weeks.get(weekStart) || { total: 0, recorded: 0, attended: 0 };
      item.total += 1;
      if (session.attendance_status) item.recorded += 1;
      if (session.attendance_status === 'present' || session.attendance_status === 'late') item.attended += 1;
      weeks.set(weekStart, item);
    });
    return Array.from(weeks.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([weekStart, item]) => ({
      weekStart,
      ...item,
      rate: item.recorded > 0 ? Math.round((item.attended / item.recorded) * 1000) / 10 : null,
    }));
  }, [filteredSessions]);

  const resetReportFilters = () => {
    setClassFilter('all');
    setSubjectFilter('all');
    setAttendanceFilter('all');
    setMakeupOnly(false);
  };

  const formatMoney = (val: number) => {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val || 0);
  };

  const handleExportFullReport = async () => {
    if (exportingRef.current) return;
    exportingRef.current = true;
    setExporting(true);
    try {
      await exportFullCenterReport({
        canViewAcademic,
        canViewFinancial,
      });
      if (mountedRef.current) {
        toast('Đã xuất báo cáo tổng hợp Excel thành công!', 'success');
      }
    } catch (err: any) {
      if (mountedRef.current) {
        toast(err.message || 'Lỗi khi xuất file Excel', 'error');
      }
    } finally {
      exportingRef.current = false;
      if (mountedRef.current) {
        setExporting(false);
      }
    }
  };

  const handleGenerateStudentReport = async () => {
    if (!selectedStudentId) {
      toast('Vui lòng chọn học sinh để tạo báo cáo', 'error');
      return;
    }
    if (startDate > endDate) {
      toast('Ngày bắt đầu không được lớn hơn ngày kết thúc', 'error');
      return;
    }

    if (!mountedRef.current) return;
    const requestId = ++reportRequestGeneration.current;
    const isCurrentRequest = () => mountedRef.current && reportRequestGeneration.current === requestId;

    try {
      setLoadingReport(true);
      resetReportFilters();
      const res = await api.reports.getStudentProgress({
        student_id: Number(selectedStudentId),
        start_date: startDate,
        end_date: endDate,
      });
      if (isCurrentRequest()) {
        setReportData(res);
        toast('Đã tạo báo cáo tiến độ học sinh thành công', 'success');
      }
    } catch (err: any) {
      if (isCurrentRequest()) {
        toast(err.message || 'Lỗi khi tạo báo cáo tiến độ học sinh', 'error');
      }
    } finally {
      if (isCurrentRequest()) {
        setLoadingReport(false);
      }
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const getAttendanceBadge = (status?: string | null) => {
    switch (status) {
      case 'present':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
            Có mặt
          </span>
        );
      case 'late':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
            Đi trễ
          </span>
        );
      case 'excused':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800 dark:bg-indigo-950 dark:text-indigo-300">
            Có phép
          </span>
        );
      case 'absent':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300">
            Vắng mặt
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 dark:bg-[#202a3d] dark:text-[#aab8d0]">
            Chưa điểm danh
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* PAGE HEADER - HIDDEN IN PRINT */}
      <div className="flex flex-wrap items-center justify-between gap-4 print:hidden">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-indigo-50 flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-blue-600" />
            Báo cáo & Thống kê
          </h1>
        </div>

        {activeTab === 'center' && (
          <button
            type="button"
            onClick={() => void handleExportFullReport()}
            disabled={exporting}
            className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-xl transition shadow-xs cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>{exporting ? 'Đang xuất Excel...' : 'Xuất báo cáo tổng hợp (Excel)'}</span>
          </button>
        )}
      </div>

      {/* TABS SELECTOR - HIDDEN IN PRINT */}
      <div className="flex border-b border-slate-200 dark:border-[#34415e] gap-6 print:hidden">
        <button
          onClick={() => setActiveTab('center')}
          className={`pb-3 text-sm font-bold border-b-2 transition flex items-center gap-2 cursor-pointer ${
            activeTab === 'center'
              ? 'border-blue-600 text-blue-600 dark:border-indigo-300 dark:text-indigo-300'
              : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-[#aab8d0]'
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          Tổng quan trung tâm
        </button>
        <button
          onClick={() => setActiveTab('student')}
          className={`pb-3 text-sm font-bold border-b-2 transition flex items-center gap-2 cursor-pointer ${
            activeTab === 'student'
              ? 'border-blue-600 text-blue-600 dark:border-indigo-300 dark:text-indigo-300'
              : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-[#aab8d0]'
          }`}
        >
          <GraduationCap className="w-4 h-4" />
          Báo cáo tiến độ học sinh
        </button>
        <button
          onClick={() => setActiveTab('weekly')}
          className={`pb-3 text-sm font-bold border-b-2 transition flex items-center gap-2 cursor-pointer ${
            activeTab === 'weekly'
              ? 'border-blue-600 text-blue-600 dark:border-indigo-300 dark:text-indigo-300'
              : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-[#aab8d0]'
          }`}
        >
          <Calendar className="w-4 h-4" />
          Báo cáo theo tuần
        </button>
      </div>

      {/* TAB 2: WEEKLY SUMMARY REPORTS */}
      {activeTab === 'weekly' && <WeeklyReportPanel />}

      {/* TAB 1: CENTER OVERVIEW */}
      {activeTab === 'center' && (
        <div className="space-y-6 print:hidden">
          {/* Center period filter bar */}
          <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-4 shadow-xs flex flex-wrap items-end gap-4">
            <div className="w-44">
              <span className="block text-xs font-bold text-slate-700 dark:text-[#c0cbe0] mb-1">Kỳ báo cáo (Tháng)</span>
              <MonthPicker
                value={centerMonth}
                onChange={handleCenterMonthChange}
                maxPeriod={currentPeriod}
                ariaLabel="Chọn tháng tổng quan trung tâm"
              />
            </div>
            <div className="w-40">
              <span className="block text-xs font-bold text-slate-700 dark:text-[#c0cbe0] mb-1">Từ ngày</span>
              <DatePicker
                value={centerStartDate}
                max={todayStr}
                onChange={setCenterStartDate}
                ariaLabel="Từ ngày báo cáo trung tâm"
                inputClassName="h-9 px-3 border-slate-300 dark:border-[#405070] rounded-xl text-xs"
              />
            </div>
            <div className="w-40">
              <span className="block text-xs font-bold text-slate-700 dark:text-[#c0cbe0] mb-1">Đến ngày</span>
              <DatePicker
                value={centerEndDate}
                max={todayStr}
                onChange={setCenterEndDate}
                ariaLabel="Đến ngày báo cáo trung tâm"
                inputClassName="h-9 px-3 border-slate-300 dark:border-[#405070] rounded-xl text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => void loadCenterStats()}
              disabled={loadingStats || centerStartDate > centerEndDate}
              className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-[#3b4f72] bg-slate-50 dark:bg-[#1c2944] text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#243456] disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingStats ? 'animate-spin' : ''}`} />
              Cập nhật
            </button>
          </div>

          {centerError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-800 dark:text-rose-200"
            >
              <div className="flex items-center gap-2 font-medium">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-300" />
                <span>{centerError}</span>
              </div>
              <button
                type="button"
                onClick={() => void loadCenterStats()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-[#1c2944] px-3 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-200 hover:bg-rose-100 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Thử lại
              </button>
            </div>
          )}

          {loadingStats && !stats ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
              {[1, 2, 3, 4].map((idx) => (
                <div key={idx} className="h-28 rounded-2xl border border-slate-200 dark:border-[#34415e] bg-white dark:bg-[#141a28] p-5" />
              ))}
            </div>
          ) : (
            <>
          {/* Summary report cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {canViewFinancial && (
              <>
                <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-5 shadow-xs">
                  <span className="text-xs font-semibold text-slate-500 dark:text-[#8190ad]">Tổng doanh thu kỳ hiện tại</span>
                  <p className="text-2xl font-black text-slate-900 dark:text-indigo-50 mt-1">
                    {formatMoney(stats?.total_due || 0)}
                  </p>
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold mt-1">
                    Đã thu: {formatMoney(stats?.total_paid || 0)} ({stats?.collection_rate || 0}%)
                  </p>
                </div>

                <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-5 shadow-xs">
                  <span className="text-xs font-semibold text-slate-500 dark:text-[#8190ad]">Tổng công nợ chưa thu</span>
                  <p className="text-2xl font-black text-rose-600 dark:text-rose-300 mt-1">
                    {formatMoney(stats?.total_unpaid || 0)}
                  </p>
                  <p className="text-[11px] text-slate-400 dark:text-[#70809f] mt-1">Cần theo dõi đôn đốc</p>
                </div>
              </>
            )}

            <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-5 shadow-xs">
              <span className="text-xs font-semibold text-slate-500 dark:text-[#8190ad]">Quy mô học sinh</span>
              <p className="text-2xl font-black text-slate-900 dark:text-indigo-50 mt-1">
                {stats?.total_students || 0} học sinh
              </p>
              <p className="text-[11px] text-slate-400 dark:text-[#70809f] mt-1">{stats?.active_classes || 0} lớp đang hoạt động</p>
            </div>

            <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-5 shadow-xs">
              <span className="text-xs font-semibold text-slate-500 dark:text-[#8190ad]">Buổi dạy tuần này</span>
              <p className="text-2xl font-black text-blue-600 dark:text-indigo-300 mt-1">
                {stats?.week_lessons || 0} ca dạy
              </p>
              <p className="text-[11px] text-slate-400 dark:text-[#70809f] mt-1">
                {stats?.attendance_rate == null
                  ? 'Chưa có dữ liệu điểm danh'
                  : `Tỷ lệ chuyên cần tháng này: ${stats.attendance_rate}%`}
              </p>
            </div>
          </div>

          <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-6 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-indigo-50">
                  <Activity className="h-4 w-4 text-blue-600 dark:text-indigo-400" />
                  Chỉ số vận hành kỳ báo cáo
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-[#8190ad]">
                  Dữ liệu từ {formatDate(managementOverview?.start_date || centerStartDate)} đến {formatDate(managementOverview?.end_date || centerEndDate)}
                </p>
              </div>
              <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700 dark:bg-indigo-950/50 dark:text-indigo-300">
                {managementOverview?.lessons?.total || 0} ca trong kỳ
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-[#34415e] dark:bg-[#202a3d]">
                <p className="text-[11px] text-slate-500">Ca đã diễn ra</p>
                <p className="mt-1 text-xl font-black text-slate-900 dark:text-indigo-50">{managementOverview?.lessons?.completed || 0}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-[#34415e] dark:bg-[#202a3d]">
                <p className="text-[11px] text-slate-500">Ca sắp diễn ra</p>
                <p className="mt-1 text-xl font-black text-slate-900 dark:text-indigo-50">{managementOverview?.lessons?.upcoming || 0}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-emerald-50 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                <p className="text-[11px] text-emerald-700 dark:text-emerald-300">Tỷ lệ điểm danh</p>
                <p className="mt-1 text-xl font-black text-emerald-700 dark:text-emerald-300">
                  {managementOverview?.attendance?.rate == null ? '—' : `${managementOverview.attendance.rate}%`}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-[#34415e] dark:bg-[#202a3d]">
                <p className="text-[11px] text-slate-500">Hóa đơn quá hạn</p>
                <p className="mt-1 text-xl font-black text-rose-600 dark:text-rose-300">{managementOverview?.finance?.overdue_count || 0}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="overflow-x-auto">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-slate-700 dark:text-[#d8e0ef]">Theo lớp học</h4>
                  {(managementOverview?.classes || []).length > 6 && (
                    <button
                      type="button"
                      onClick={() => setShowAllManagementClasses((value) => !value)}
                      className="shrink-0 text-[11px] font-bold text-blue-600 transition hover:text-blue-700 hover:underline dark:text-indigo-300 dark:hover:text-indigo-200"
                    >
                      {showAllManagementClasses ? 'Thu gọn' : `Xem tất cả (${managementOverview.classes.length})`}
                    </button>
                  )}
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-[10px] uppercase text-slate-500 dark:border-[#34415e]"><tr><th className="py-2">Lớp</th><th className="py-2">Học sinh</th><th className="py-2 text-right">Tổng ca</th><th className="py-2 text-right">Đã diễn ra</th></tr></thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#34415e]">
                    {(showAllManagementClasses ? managementOverview?.classes || [] : (managementOverview?.classes || []).slice(0, 6)).map((item: any) => (
                      <tr key={item.class_id}><td className="py-2 font-semibold text-slate-800 dark:text-[#d8e0ef]">{formatClassName(item.class_name)}</td><td className="max-w-[22rem] py-2 text-slate-600 dark:text-[#c0cbe0]">{item.student_names?.length ? item.student_names.join(', ') : 'Chưa có học sinh'}</td><td className="py-2 text-right">{item.lesson_count}</td><td className="py-2 text-right">{item.completed_lessons}</td></tr>
                    ))}
                    {(managementOverview?.classes || []).length === 0 && <tr><td colSpan={4} className="py-4 text-center text-slate-400">Chưa có dữ liệu</td></tr>}
                  </tbody>
                </table>
              </div>
              <div className="overflow-x-auto">
                <h4 className="mb-2 text-xs font-bold text-slate-700 dark:text-[#d8e0ef]">Theo giáo viên</h4>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-[10px] uppercase text-slate-500 dark:border-[#34415e]"><tr><th className="py-2">Giáo viên</th><th className="py-2 text-right">Ca</th><th className="py-2 text-right">Giờ</th></tr></thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#34415e]">
                    {(managementOverview?.teachers || []).slice(0, 6).map((item: any) => (
                      <tr key={item.teacher_id}><td className="py-2 font-semibold text-slate-800 dark:text-[#d8e0ef]">{item.teacher_name}</td><td className="py-2 text-right">{item.lesson_count}</td><td className="py-2 text-right">{item.total_hours}</td></tr>
                    ))}
                    {(managementOverview?.teachers || []).length === 0 && <tr><td colSpan={3} className="py-4 text-center text-slate-400">Chưa có dữ liệu</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Revenue progress breakdown */}
          {canViewFinancial && (
            <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-6 shadow-xs space-y-4">
              <h3 className="text-sm font-bold text-slate-900 dark:text-indigo-50">
                Bảng kê khai chi tiết doanh thu theo từng tháng
              </h3>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-[#202a3d] border-b border-slate-200 dark:border-[#34415e] text-[10px] uppercase font-bold text-slate-500 dark:text-[#9fb0cc]">
                    <tr>
                      <th className="p-3.5">Tháng</th>
                      <th className="p-3.5">Khoản phải thu</th>
                      <th className="p-3.5">Đã thu thực tế</th>
                      <th className="p-3.5">Công nợ tồn đọng</th>
                      <th className="p-3.5">Tiến độ thu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#34415e] font-medium">
                    {(stats?.revenue_chart || []).map((item: any) => {
                      const pct = item.due > 0 ? Math.round((item.paid / item.due) * 100) : 0;
                      return (
                        <tr key={item.period} className="hover:bg-slate-50 dark:hover:bg-[#2a3550]/40">
                          <td className="p-3.5 font-bold text-slate-900 dark:text-indigo-50">{formatPeriod(item.period)}</td>
                          <td className="p-3.5 font-semibold text-slate-700 dark:text-[#c0cbe0]">
                            {formatMoney(item.due)}
                          </td>
                          <td className="p-3.5 font-bold text-emerald-600 dark:text-emerald-400">{formatMoney(item.paid)}</td>
                          <td className="p-3.5 font-bold text-rose-600 dark:text-rose-400">{formatMoney(item.debt)}</td>
                          <td className="p-3.5">
                            <div className="flex items-center gap-2">
                              <div className="w-28 bg-slate-100 dark:bg-[#202a3d] h-2 rounded-full overflow-hidden">
                                <div
                                  className="bg-blue-600 h-full rounded-full"
                                  style={{ width: `${Math.min(100, pct)}%` }}
                                />
                              </div>
                              <span className="font-mono text-[11px]">{pct}%</span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className={`grid grid-cols-1 gap-6 ${canViewFinanceSummary ? 'xl:grid-cols-2' : ''}`}>
            {canViewFinanceSummary && (
              <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-6 shadow-xs space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-indigo-50">Tổng hợp học phí kỳ báo cáo</h3>
                    <p className="text-xs text-slate-500 dark:text-[#8190ad] mt-1">
                      Từ {formatDate(financeSummary?.start_date || centerStartDate)} đến {formatDate(financeSummary?.end_date || centerEndDate)}
                    </p>
                  </div>
                  <span className="text-xs font-bold text-blue-600 dark:text-indigo-300">{financeSummary?.invoice_count || 0} hóa đơn</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-xl bg-slate-50 dark:bg-[#202a3d] p-3">
                    <p className="text-[11px] text-slate-500 dark:text-[#8190ad]">Phải thu kỳ</p>
                    <p className="mt-1 text-sm font-black text-slate-900 dark:text-indigo-50">{formatMoney(financeSummary?.total_due || 0)}</p>
                  </div>
                  <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 p-3">
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-300">Đã thu hóa đơn kỳ</p>
                    <p className="mt-1 text-sm font-black text-emerald-700 dark:text-emerald-300">{formatMoney(financeSummary?.total_paid || 0)}</p>
                  </div>
                  <div className="rounded-xl bg-sky-50 dark:bg-sky-950/30 p-3">
                    <p className="text-[11px] text-sky-700 dark:text-sky-300">Thực thu trong kỳ</p>
                    <p className="mt-1 text-sm font-black text-sky-700 dark:text-sky-300">
                      {formatMoney(financeSummary?.collected_cash_in_range ?? financeSummary?.total_paid ?? 0)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 p-3">
                    <p className="text-[11px] text-rose-700 dark:text-rose-300">Còn nợ</p>
                    <p className="mt-1 text-sm font-black text-rose-700 dark:text-rose-300">{formatMoney(financeSummary?.total_remaining || 0)}</p>
                  </div>
                </div>
                <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-[#8190ad]">
                  <span>Tỷ lệ thu: {financeSummary?.collection_rate || 0}%</span>
                  <span>Quá hạn: {(financeSummary?.periods || []).reduce((total: number, item: any) => total + Number(item.overdue_count || 0), 0)} hóa đơn</span>
                </div>
              </div>
            )}

            <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-indigo-50">Hiệu suất giáo viên trong kỳ</h3>
                  <p className="text-xs text-slate-500 dark:text-[#8190ad] mt-1">Số ca, số giờ và mức hoàn tất điểm danh</p>
                </div>
                <span className="text-xs font-bold text-blue-600 dark:text-indigo-300">{teacherPerformance.length} giáo viên</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 dark:border-[#34415e] text-[10px] uppercase font-bold text-slate-500 dark:text-[#9fb0cc]">
                    <tr>
                      <th className="py-2 pr-2">Giáo viên</th>
                      <th className="py-2 px-2">Ca</th>
                      <th className="py-2 px-2">Giờ</th>
                      <th className="py-2 pl-2 text-right">Điểm danh</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#34415e]">
                    {teacherPerformance.slice(0, 8).map((teacher) => (
                      <tr key={teacher.teacher_id}>
                        <td className="py-2 pr-2 font-semibold text-slate-800 dark:text-[#d8e0ef]">{teacher.teacher_name}</td>
                        <td className="py-2 px-2">{teacher.lesson_count}</td>
                        <td className="py-2 px-2">{teacher.total_hours}</td>
                        <td className="py-2 pl-2 text-right font-bold text-blue-600 dark:text-indigo-300">{teacher.attendance_completion_rate}%</td>
                      </tr>
                    ))}
                    {teacherPerformance.length === 0 && (
                      <tr><td colSpan={4} className="py-5 text-center text-slate-400 dark:text-[#8190ad]">Chưa có dữ liệu trong kỳ báo cáo</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: STUDENT PROGRESS REPORT */}
      {activeTab === 'student' && (
        <div className="space-y-6">
          {/* FILTER CONTROLS BAR - HIDDEN IN PRINT */}
          <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-5 shadow-xs print:hidden space-y-4">
            {/* Month and date range */}
            <div className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2">
              <div className="min-w-0 space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-[#c0cbe0] flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-blue-600" />
                  <span>Chọn tháng</span>
                </label>
                <MonthPicker
                  value={selectedMonth}
                  onChange={handleMonthChange}
                  maxPeriod={currentPeriod}
                  ariaLabel="Chọn tháng báo cáo"
                />
              </div>

              <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-[#c0cbe0] flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-blue-600" />
                    <span>Từ ngày</span>
                  </label>
                  <DatePicker
                    dataTestId="report-start-date"
                    value={startDate}
                    max={todayStr}
                    onChange={(val) => {
                      setStartDate(val);
                      setReportData(null);
                    }}
                    inputClassName="box-border h-10 px-3 py-2 text-sm bg-slate-50 dark:bg-[#202a3d] border-slate-200 dark:border-[#405070] rounded-xl text-slate-900 dark:text-indigo-50"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-[#c0cbe0] flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-blue-600" />
                    <span>Đến ngày</span>
                  </label>
                  <DatePicker
                    dataTestId="report-end-date"
                    value={endDate}
                    max={todayStr}
                    onChange={(val) => {
                      setEndDate(val);
                      setReportData(null);
                    }}
                    inputClassName="box-border h-10 px-3 py-2 text-sm bg-slate-50 dark:bg-[#202a3d] border-slate-200 dark:border-[#405070] rounded-xl text-slate-900 dark:text-indigo-50"
                  />
                </div>
              </div>
            </div>

            {/* Student selector and search */}
            <div className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2">
              <div className="min-w-0 space-y-1.5">
                <label htmlFor={studentSelectId} className="text-xs font-bold text-slate-700 dark:text-[#c0cbe0] flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-blue-600 dark:text-indigo-400" />
                  <span>Chọn học sinh</span>
                </label>
                <select
                  id={studentSelectId}
                  data-testid="student-select"
                  value={selectedStudentId}
                  onChange={(e) => {
                    setSelectedStudentId(e.target.value);
                    setReportData(null);
                  }}
                  disabled={loadingStudents}
                  className="box-border h-10 w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#202a3d] border border-slate-200 dark:border-[#405070] rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-indigo-50"
                >
                  <option value="">-- Chọn học sinh cần xem báo cáo --</option>
                  {visibleStudents.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} - {s.full_name} {s.grade ? `(Khối ${s.grade})` : ''}
                    </option>
                  ))}
                </select>
                {!loadingStudents && visibleStudents.length === 0 && (
                  <p className="text-[11px] text-amber-600 dark:text-amber-300">Không tìm thấy học sinh phù hợp.</p>
                )}
              </div>

              <div className="min-w-0 space-y-1.5">
                <label htmlFor={studentSearchId} className="text-xs font-bold text-slate-700 dark:text-[#c0cbe0] flex items-center gap-1.5">
                  <Search className="w-3.5 h-3.5 text-blue-600 dark:text-indigo-400" />
                  <span>Tìm theo mã hoặc tên</span>
                </label>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    id={studentSearchId}
                    value={studentSearch}
                    onChange={(event) => setStudentSearch(event.target.value)}
                    placeholder="Nhập mã hoặc tên học sinh..."
                    disabled={loadingStudents}
                    className="box-border h-10 w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-[#202a3d] border border-slate-200 dark:border-[#405070] rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-indigo-50"
                  />
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-end pt-2 border-t border-slate-100 dark:border-[#34415e]">
              <div className="flex gap-2">
                <button
                  onClick={handleGenerateStudentReport}
                  disabled={loadingReport || !selectedStudentId}
                  data-testid="generate-report-btn"
                  className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition shadow-xs cursor-pointer"
                >
                  <Search className="w-4 h-4" />
                  <span>{loadingReport ? 'Đang tạo báo cáo...' : 'Xem báo cáo'}</span>
                </button>

                {reportData && (
                  <button
                    onClick={handlePrint}
                    data-testid="print-report-btn"
                    className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition shadow-xs cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>In báo cáo</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {reportData && (
            <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-4 shadow-xs print:hidden space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ListFilter className="w-4 h-4 text-blue-600" />
                  <h3 className="text-sm font-bold text-slate-800 dark:text-indigo-50">Lọc chi tiết báo cáo</h3>
                </div>
                <button
                  type="button"
                  onClick={resetReportFilters}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-blue-600 transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Đặt lại bộ lọc
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <label className="relative">
                  <span className="sr-only">Lọc theo lớp</span>
                  <select
                    value={classFilter}
                    onChange={(event) => setClassFilter(event.target.value)}
                    className="appearance-none w-full px-3 pr-9 py-2 text-xs bg-slate-50 dark:bg-[#202a3d] border border-slate-200 dark:border-[#405070] rounded-xl text-slate-800 dark:text-indigo-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="all">Tất cả lớp học</option>
                    {reportClasses.map((className) => <option key={className} value={className}>{className}</option>)}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                </label>

                <label className="relative">
                  <span className="sr-only">Lọc theo môn học</span>
                  <select
                    value={subjectFilter}
                    onChange={(event) => setSubjectFilter(event.target.value)}
                    className="appearance-none w-full px-3 pr-9 py-2 text-xs bg-slate-50 dark:bg-[#202a3d] border border-slate-200 dark:border-[#405070] rounded-xl text-slate-800 dark:text-indigo-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="all">Tất cả môn học</option>
                    {reportSubjects.map((subject) => <option key={subject} value={subject}>{subject}</option>)}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                </label>

                <label className="relative">
                  <span className="sr-only">Lọc theo trạng thái điểm danh</span>
                  <select
                    value={attendanceFilter}
                    onChange={(event) => setAttendanceFilter(event.target.value as AttendanceFilter)}
                    className="appearance-none w-full px-3 pr-9 py-2 text-xs bg-slate-50 dark:bg-[#202a3d] border border-slate-200 dark:border-[#405070] rounded-xl text-slate-800 dark:text-indigo-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {ATTENDANCE_FILTER_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                </label>

                <label className="flex items-center gap-2 px-3 py-2 text-xs bg-slate-50 dark:bg-[#202a3d] border border-slate-200 dark:border-[#405070] rounded-xl cursor-pointer text-slate-700 dark:text-[#d8e0ef]">
                  <input
                    type="checkbox"
                    checked={makeupOnly}
                    onChange={(event) => setMakeupOnly(event.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>Chỉ xem ca học bù</span>
                </label>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-[#aab8d0]">
                Đang hiển thị <span className="font-bold text-slate-700 dark:text-[#d8e0ef]">{filteredSessions.length}</span>/{reportData.sessions.length} ca học.
              </p>
            </div>
          )}

          {/* REPORT PREVIEW / PRINT AREA */}
          {reportData ? (
            <div
              data-testid="student-report-print-area"
              className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-8 shadow-xs print:border-none print:shadow-none print:p-0 text-slate-900 dark:text-indigo-50 space-y-6"
            >
              {/* Center & Report Title Header */}
              <div className="text-center space-y-1 pb-4 border-b border-slate-200 dark:border-[#34415e]">
                <h2 className="text-xs uppercase font-bold tracking-wider text-slate-500 dark:text-[#aab8d0]">
                  {organizationSettings?.center_name || 'Trung tâm đào tạo EduManager'}
                </h2>
                <h1 className="text-xl font-black uppercase text-slate-900 dark:text-indigo-50 pt-1">
                  BÁO CÁO TIẾN ĐỘ & HOẠT ĐỘNG HỌC TẬP
                </h1>
                <p className="text-xs text-slate-500 dark:text-[#aab8d0]">
                  Giai đoạn: Từ ngày <span className="font-semibold">{formatDate(reportData.start_date)}</span> đến ngày{' '}
                  <span className="font-semibold">{formatDate(reportData.end_date)}</span>
                </p>
              </div>

              {/* Student Metadata Information */}
              <div className="bg-slate-50 dark:bg-[#202a3d]/40 rounded-xl p-4 border border-slate-200 dark:border-[#34415e] grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-[#aab8d0]">Họ và tên học sinh: </span>
                  <span className="font-bold text-slate-900 dark:text-indigo-50 text-sm" data-testid="report-student-name">
                    {reportData.student_name}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-[#aab8d0]">Mã học sinh: </span>
                  <span className="font-bold font-mono text-slate-900 dark:text-indigo-50">
                    {reportData.student_code}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-[#aab8d0]">Khối lớp: </span>
                  <span className="font-semibold text-slate-900 dark:text-indigo-50">
                    {reportData.grade ? `Khối ${reportData.grade}` : 'Chưa cập nhật'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-[#aab8d0]">SĐT phụ huynh: </span>
                  <span className="font-semibold text-slate-900 dark:text-indigo-50">
                    {reportData.parent_phone || 'Chưa cập nhật'}
                  </span>
                </div>
                <div className="md:col-span-2">
                  <span className="text-slate-500 dark:text-[#aab8d0]">Lớp học tham gia: </span>
                  <span className="font-semibold text-slate-900 dark:text-indigo-50">
                    {reportData.classes.length > 0 ? reportData.classes.join(', ') : 'Chưa phân lớp'}
                  </span>
                </div>
              </div>

              {/* Factual Attendance Summary Cards */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#aab8d0] mb-3">
                  1. Thống kê chuyên cần
                </h3>
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-3">
                  <div className="p-3.5 bg-slate-50 dark:bg-[#202a3d]/60 rounded-xl border border-slate-200 dark:border-[#405070]/60 text-center">
                    <span className="text-[11px] font-medium text-slate-500 dark:text-[#aab8d0]">Tổng ca đã diễn ra</span>
                    <p className="text-xl font-black text-slate-900 dark:text-indigo-50 mt-1" data-testid="metric-total-sessions">
                      {displayedSummary.total}
                    </p>
                  </div>
                  <div className="p-3.5 bg-cyan-50 dark:bg-cyan-950/40 rounded-xl border border-cyan-200 dark:border-cyan-800/60 text-center">
                    <span className="text-[11px] font-medium text-cyan-700 dark:text-cyan-200">Đã điểm danh</span>
                    <p className="text-xl font-black text-cyan-700 dark:text-cyan-200 mt-1" data-testid="metric-recorded-sessions">
                      {displayedSummary.recorded}
                    </p>
                  </div>
                  <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/40 rounded-xl border border-emerald-200 dark:border-emerald-800/60 text-center">
                    <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">Có mặt</span>
                    <p className="text-xl font-black text-emerald-700 dark:text-emerald-300 mt-1" data-testid="metric-present">
                      {displayedSummary.present}
                    </p>
                  </div>
                  <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 rounded-xl border border-amber-200 dark:border-amber-800/60 text-center">
                    <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300">Đi trễ</span>
                    <p className="text-xl font-black text-amber-700 dark:text-amber-300 mt-1" data-testid="metric-late">
                      {displayedSummary.late}
                    </p>
                  </div>
                  <div className="p-3.5 bg-blue-50 dark:bg-indigo-950/40 rounded-xl border border-blue-200 dark:border-indigo-800/60 text-center">
                    <span className="text-[11px] font-medium text-blue-700 dark:text-indigo-300">Có phép</span>
                    <p className="text-xl font-black text-blue-700 dark:text-indigo-300 mt-1" data-testid="metric-excused">
                      {displayedSummary.excused}
                    </p>
                  </div>
                  <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 rounded-xl border border-rose-200 dark:border-rose-800/60 text-center">
                    <span className="text-[11px] font-medium text-rose-700 dark:text-rose-300">Vắng mặt</span>
                    <p className="text-xl font-black text-rose-700 dark:text-rose-300 mt-1" data-testid="metric-absent">
                      {displayedSummary.absent}
                    </p>
                  </div>
                  <div className="p-3.5 bg-slate-100 dark:bg-[#202a3d] rounded-xl border border-slate-200 dark:border-[#405070] text-center">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-[#c0cbe0]">Chưa điểm danh</span>
                    <p className="text-xl font-black text-slate-700 dark:text-[#d8e0ef] mt-1" data-testid="metric-unrecorded-sessions">
                      {displayedSummary.unrecorded}
                    </p>
                  </div>
                  <div className="p-3.5 bg-purple-50 dark:bg-purple-950/40 rounded-xl border border-purple-200 dark:border-purple-800/60 text-center">
                    <span className="text-[11px] font-medium text-purple-700 dark:text-purple-300">Tỷ lệ chuyên cần</span>
                    <p className="text-xl font-black text-purple-700 dark:text-purple-300 mt-1" data-testid="metric-attendance-rate">
                      {displayedSummary.attendanceRate !== null
                        ? `${displayedSummary.attendanceRate}%`
                        : 'N/A'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Visual breakdowns */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-xl border border-slate-200 dark:border-[#34415e] p-4">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#aab8d0]">Phân bổ điểm danh</h3>
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  </div>
                  <div className="space-y-3">
                    {attendanceChart.map((item) => {
                      const maxValue = Math.max(...attendanceChart.map((entry) => entry.value), 1);
                      return (
                        <div key={item.label} className="flex items-center gap-3 text-xs">
                          <span className="w-28 shrink-0 text-slate-600 dark:text-[#c0cbe0]">{item.label}</span>
                          <div className="h-2 flex-1 rounded-full bg-slate-100 dark:bg-[#202a3d] overflow-hidden">
                            <div className={`h-full rounded-full ${item.color}`} style={{ width: `${(item.value / maxValue) * 100}%` }} />
                          </div>
                          <span className="w-7 text-right font-bold text-slate-700 dark:text-[#d8e0ef]">{item.value}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-[#34415e] p-4">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#aab8d0]">Số ca theo lớp</h3>
                    <BarChart3 className="w-4 h-4 text-blue-500" />
                  </div>
                  {classChart.length > 0 ? (
                    <div className="space-y-3">
                      {classChart.map((item) => {
                        const maxValue = Math.max(...classChart.map((entry) => entry.value), 1);
                        return (
                          <div key={item.label} className="flex items-center gap-3 text-xs">
                            <span className="w-28 shrink-0 truncate text-slate-600 dark:text-[#c0cbe0]" title={item.label}>{item.label}</span>
                            <div className="h-2 flex-1 rounded-full bg-slate-100 dark:bg-[#202a3d] overflow-hidden">
                              <div className="h-full rounded-full bg-blue-500" style={{ width: `${(item.value / maxValue) * 100}%` }} />
                            </div>
                            <span className="w-7 text-right font-bold text-slate-700 dark:text-[#d8e0ef]">{item.value}</span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400">Chưa có dữ liệu theo lớp.</p>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-[#34415e] p-4">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#aab8d0]">Tỷ lệ chuyên cần theo tuần</h3>
                  <Calendar className="w-4 h-4 text-purple-500" />
                </div>
                {weeklyChart.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {weeklyChart.map((item) => (
                      <div key={item.weekStart} className="rounded-lg bg-slate-50 dark:bg-[#202a3d]/60 p-3">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-slate-500 dark:text-[#aab8d0]">Tuần từ {formatDate(item.weekStart)}</span>
                          <span className="font-bold text-purple-600 dark:text-purple-300">
                            {item.rate === null ? 'N/A' : `${item.rate}%`}
                          </span>
                        </div>
                        <div className="mt-2 h-2 rounded-full bg-slate-200 dark:bg-[#2c3850] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-purple-500"
                            style={{ width: `${item.rate === null ? 0 : item.rate}%` }}
                          />
                        </div>
                        <p className="mt-2 text-[11px] text-slate-400">
                          {item.total} ca · {item.recorded} đã điểm danh
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">Chưa có dữ liệu theo tuần.</p>
                )}
              </div>

              {/* Factual Sessions Table */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#aab8d0] mb-3">
                  2. Nhật ký chi tiết các ca học đã diễn ra
                </h3>

                {filteredSessions.length > 0 ? (
                  <div className="overflow-x-auto border border-slate-200 dark:border-[#34415e] rounded-xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-[#202a3d]/80 border-b border-slate-200 dark:border-[#34415e] text-[10px] uppercase font-bold text-slate-500">
                        <tr>
                          <th className="p-3 w-10 text-center">STT</th>
                          <th className="p-3">Ngày & Giờ</th>
                          <th className="p-3">Lớp học</th>
                          <th className="p-3">Môn học</th>
                          <th className="p-3">Giáo viên</th>
                          <th className="p-3 text-center">Điểm danh</th>
                          <th className="p-3">Ghi chú buổi học</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-[#34415e] font-medium">
                        {filteredSessions.map((sess, idx) => (
                          <tr key={sess.lesson_id} className="hover:bg-slate-50/50 dark:hover:bg-[#2a3550]/30">
                            <td className="p-3 text-center text-slate-400">{idx + 1}</td>
                            <td className="p-3 whitespace-nowrap">
                              <div className="font-bold text-slate-900 dark:text-indigo-50">{formatDate(sess.date)}</div>
                              <div className="text-[11px] text-slate-400">{sess.time}</div>
                            </td>
                            <td className="p-3 font-semibold text-slate-800 dark:text-[#d8e0ef]">
                              {formatClassName(sess.class_name)}
                            </td>
                            <td className="p-3 text-slate-600 dark:text-[#c0cbe0]">
                              {sess.subject_name || '-'}
                            </td>
                            <td className="p-3 text-slate-600 dark:text-[#c0cbe0]">
                              {sess.teacher_name || '-'}
                            </td>
                            <td className="p-3 text-center">
                              {getAttendanceBadge(sess.attendance_status)}
                            </td>
                            <td className="p-3 text-slate-500 max-w-xs truncate">
                              {sess.lesson_notes || '-'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="p-6 text-center border border-dashed border-slate-200 dark:border-[#34415e] rounded-xl text-slate-400 text-xs">
                    {reportData.sessions.length === 0
                      ? 'Không có ca học nào đã diễn ra trong khoảng thời gian này.'
                      : 'Không có ca học phù hợp với bộ lọc hiện tại.'}
                  </div>
                )}
              </div>

              {/* Signatures and Verification Footer */}
              <div className="pt-8 border-t border-slate-200 dark:border-[#34415e] space-y-8">
                <div className="grid grid-cols-2 gap-8 text-center text-xs">
                  <div className="space-y-16">
                    <p className="font-bold uppercase text-slate-700 dark:text-[#c0cbe0]">
                      Phụ huynh học sinh
                    </p>
                    <p className="text-slate-400 italic text-[11px]">(Ký và ghi rõ họ tên)</p>
                  </div>
                  <div className="space-y-16">
                    <div>
                      <p className="text-slate-400 italic text-[11px]">
                        Ngày in: {formatDate(new Date())}
                      </p>
                      <p className="font-bold uppercase text-slate-700 dark:text-[#c0cbe0] mt-1">
                        Người lập báo cáo
                      </p>
                    </div>
                    <p className="text-slate-400 italic text-[11px]">(Ký và ghi rõ họ tên)</p>
                  </div>
                </div>

                <div className="text-center text-[10px] text-slate-400 italic pt-4">
                  Báo cáo này được kết xuất tự động từ hệ thống quản lý đào tạo EduManager v2.0.
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-2xl p-12 text-center shadow-xs">
              <GraduationCap className="w-12 h-12 text-slate-300 dark:text-[#6f7e9d] mx-auto mb-3" />
              <h3 className="text-sm font-bold text-slate-800 dark:text-[#d8e0ef]">
                Chưa có dữ liệu báo cáo
              </h3>
              <p className="text-xs text-slate-400 max-w-sm mx-auto mt-1">
                Vui lòng chọn học sinh và khoảng thời gian ở thanh điều khiển phía trên, sau đó bấm "Xem báo cáo" để kết xuất thông tin chi tiết.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
