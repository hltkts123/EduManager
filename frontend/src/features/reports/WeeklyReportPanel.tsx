import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  MessageCircle,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import { api } from '../../api/client';
import { useToast } from '../../components/useToast';
import { DatePicker } from '../../components/DatePicker';
import { Modal } from '../../components/Modal';
import { Student } from '../../types';
import { formatClassName, formatDate } from '../../utils/formatters';
import { fetchAllPages } from '../../utils/pagination';
import { copyTextToClipboard } from '../../utils/clipboard';
import {
  buildZaloChatUrl,
  copyAndOpenZaloChat,
  formatZaloActionFeedback,
  normalizePhoneDigits,
} from '../../utils/parentContact';
import { matchesVietnameseSearch, normalizeVietnameseSearch } from '../../utils/vietnameseSearch';
import { buildZaloWeeklyNotice, getWeekRange, WeekRange, WeeklyStudentReport } from './weeklyReportUtils';

type WeeklySubMode = 'center' | 'student';

const WEEKLY_ATTENDANCE_BADGES: Record<string, { label: string; className: string }> = {
  present: { label: 'Có mặt', className: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' },
  late: { label: 'Đi trễ', className: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' },
  excused: { label: 'Nghỉ có phép', className: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300' },
  absent: { label: 'Vắng không phép', className: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300' },
  unrecorded: { label: 'Chưa điểm danh', className: 'bg-slate-100 text-slate-600 dark:bg-[#202a3d] dark:text-[#aab8d0]' },
};

const attendanceBadge = (status?: string | null) => {
  const key = status || 'unrecorded';
  const badge = WEEKLY_ATTENDANCE_BADGES[key] || WEEKLY_ATTENDANCE_BADGES.unrecorded;
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${badge.className}`}>
      {badge.label}
    </span>
  );
};

const shiftWeek = (range: WeekRange, weeks: number): WeekRange => {
  const base = new Date(`${range.startDate}T00:00:00`);
  base.setDate(base.getDate() + weeks * 7);
  return getWeekRange(base);
};

// Tuần chưa có ca học nào (completed_lessons === 0) KHÔNG được tính là 0% hay 100% chuyên cần.
const getAttendanceRateDisplay = (rate: number | null | undefined, completedLessons: number) => {
  if (completedLessons === 0 || rate == null) {
    return {
      text: '—',
      colorClass: 'text-slate-400 dark:text-slate-500',
      bgClass: 'bg-slate-300 dark:bg-slate-700',
      tooltip: 'Chưa có ca học nào hoàn thành trong tuần',
    };
  }
  if (rate >= 80) {
    return {
      text: `${rate}%`,
      colorClass: 'text-emerald-600 dark:text-emerald-400',
      bgClass: 'bg-emerald-500',
      tooltip: 'Tỷ lệ chuyên cần tốt (≥ 80%)',
    };
  }
  if (rate >= 50) {
    return {
      text: `${rate}%`,
      colorClass: 'text-amber-600 dark:text-amber-400',
      bgClass: 'bg-amber-500',
      tooltip: 'Tỷ lệ chuyên cần trung bình (50% - 79%)',
    };
  }
  return {
    text: `${rate}%`,
    colorClass: 'text-rose-600 dark:text-rose-400',
    bgClass: 'bg-rose-500',
    tooltip: 'Tỷ lệ chuyên cần thấp (< 50%)',
  };
};

export const WeeklyReportPanel: React.FC = () => {
  const { toast } = useToast();
  const zaloModalTitleId = useId();
  const [weekRange, setWeekRange] = useState<WeekRange>(() => getWeekRange(new Date()));
  const [subMode, setSubMode] = useState<WeeklySubMode>('center');
  const mountedRef = useRef(false);
  const centerRequestGeneration = useRef(0);
  const studentRequestGeneration = useRef(0);

  // Center weekly state
  const [centerData, setCenterData] = useState<any>(null);
  const [loadingCenter, setLoadingCenter] = useState(false);
  const [centerError, setCenterError] = useState<string | null>(null);
  const [centerReloadTick, setCenterReloadTick] = useState(0);

  // Student weekly state
  const [students, setStudents] = useState<Student[]>([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [studentReport, setStudentReport] = useState<WeeklyStudentReport | null>(null);
  const [loadingStudentReport, setLoadingStudentReport] = useState(false);
  const [studentError, setStudentError] = useState<string | null>(null);
  const [studentReloadTick, setStudentReloadTick] = useState(0);
  const [zaloModalOpen, setZaloModalOpen] = useState(false);
  const [zaloDraft, setZaloDraft] = useState('');
  const [zaloCopied, setZaloCopied] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      centerRequestGeneration.current += 1;
      studentRequestGeneration.current += 1;
    };
  }, []);

  // Tải danh sách học sinh một lần cho bộ chọn học sinh.
  // Request one-shot này chỉ guard bằng mountedRef: nếu dùng chung biến chặn
  // requestGeneration với các effect tải báo cáo, các effect chạy ngay sau đó
  // trên cùng lần mount sẽ làm response danh sách học sinh bị coi là lỗi thời.
  useEffect(() => {
    (async () => {
      try {
        const allStudents = await fetchAllPages(({ skip, limit }) => api.reports.listStudents({ skip, limit }));
        if (mountedRef.current) setStudents(allStudents);
      } catch (err: any) {
        if (mountedRef.current) toast(err.message || 'Lỗi khi tải danh sách học sinh', 'error');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tải báo cáo tuần toàn trung tâm khi đổi tuần
  useEffect(() => {
    const requestId = ++centerRequestGeneration.current;
    const isCurrent = () => mountedRef.current && centerRequestGeneration.current === requestId;
    (async () => {
      try {
        setLoadingCenter(true);
        setCenterError(null);
        const data = await api.reports.getWeeklyCenterReport({
          start_date: weekRange.startDate,
          end_date: weekRange.endDate,
        });
        if (isCurrent()) setCenterData(data);
      } catch (err: any) {
        if (isCurrent()) {
          const msg = err.message || 'Lỗi khi tải báo cáo tuần của trung tâm';
          setCenterData(null);
          setCenterError(msg);
          toast(msg, 'error');
        }
      } finally {
        if (isCurrent()) setLoadingCenter(false);
      }
    })();
    return () => {
      centerRequestGeneration.current += 1;
    };
  }, [weekRange, centerReloadTick, toast]);

  // Tải báo cáo tuần học sinh khi đổi học sinh / tuần
  useEffect(() => {
    if (!selectedStudentId) {
      studentRequestGeneration.current += 1;
      setStudentReport(null);
      setStudentError(null);
      setLoadingStudentReport(false);
      return;
    }
    const requestId = ++studentRequestGeneration.current;
    const isCurrent = () => mountedRef.current && studentRequestGeneration.current === requestId;
    (async () => {
      try {
        setLoadingStudentReport(true);
        setStudentError(null);
        const data = await api.reports.getWeeklyStudentReport({
          student_id: Number(selectedStudentId),
          start_date: weekRange.startDate,
          end_date: weekRange.endDate,
        });
        if (isCurrent()) setStudentReport(data);
      } catch (err: any) {
        if (isCurrent()) {
          const msg = err.message || 'Lỗi khi tải báo cáo tuần của học sinh';
          setStudentReport(null);
          setStudentError(msg);
          toast(msg, 'error');
        }
      } finally {
        if (isCurrent()) setLoadingStudentReport(false);
      }
    })();
    return () => {
      studentRequestGeneration.current += 1;
    };
  }, [selectedStudentId, weekRange, studentReloadTick, toast]);

  const visibleStudents = useMemo(() => {
    const normalizedQuery = normalizeVietnameseSearch(studentSearch);
    const filtered = [...students]
      .filter((student) => (
        !normalizedQuery ||
        matchesVietnameseSearch(student.code, normalizedQuery) ||
        matchesVietnameseSearch(student.full_name, normalizedQuery)
      ))
      .sort((a, b) => a.full_name.localeCompare(b.full_name, 'vi') || a.code.localeCompare(b.code, 'vi'));
    const selected = students.find((student) => String(student.id) === selectedStudentId);
    if (selected && !filtered.some((student) => student.id === selected.id)) {
      return [selected, ...filtered];
    }
    return filtered;
  }, [selectedStudentId, studentSearch, students]);

  const openZaloPreview = () => {
    if (!studentReport) return;
    setZaloDraft(buildZaloWeeklyNotice(studentReport));
    setZaloCopied(false);
    setZaloModalOpen(true);
  };

  const copyZaloNotice = async () => {
    if (!studentReport) return;
    const content = zaloModalOpen ? zaloDraft : buildZaloWeeklyNotice(studentReport);
    try {
      await copyTextToClipboard(content);
      setZaloCopied(true);
      toast(`Đã sao chép phiếu báo cáo tuần của em ${studentReport.student_name} vào Clipboard!`);
    } catch {
      toast('Không thể sao chép tự động. Vui lòng sao chép thủ công trong ô nội dung.', 'error');
    }
  };

  const selectedStudentPhone = useMemo(() => {
    if (!studentReport) return null;
    return studentReport.parent_phone || students.find((s) => s.id === studentReport.student_id)?.parent_phone || null;
  }, [studentReport, students]);

  const selectedStudentHasZalo = Boolean(buildZaloChatUrl(selectedStudentPhone));

  const copyAndOpenZaloNotice = async () => {
    if (!studentReport) return;
    const content = zaloModalOpen ? zaloDraft : buildZaloWeeklyNotice(studentReport);
    const result = await copyAndOpenZaloChat(content, selectedStudentPhone);
    if (result.copied) {
      setZaloCopied(true);
    }
    const feedback = formatZaloActionFeedback(
      result,
      `phụ huynh em ${studentReport.student_name}`,
      selectedStudentPhone,
    );
    toast(feedback.message, feedback.type);
  };

  const overview = centerData?.attendance_overview;
  const attendanceRate = overview?.attendance_rate != null ? Number(overview.attendance_rate) : null;
  const centerRateMeta = getAttendanceRateDisplay(attendanceRate, centerData?.completed_lessons ?? 0);

  return (
    <div className="space-y-5">
      {/* Thanh công cụ tuần */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-xs dark:border-[#34415e] dark:bg-[#141a28]">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setWeekRange(getWeekRange(new Date()))}
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 dark:border-[#3b4f72] dark:text-[#c1d0e8] dark:hover:bg-[#26395d] cursor-pointer"
          >
            Tuần này
          </button>
          <button
            type="button"
            onClick={() => setWeekRange(shiftWeek(getWeekRange(new Date()), -1))}
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 dark:border-[#3b4f72] dark:text-[#c1d0e8] dark:hover:bg-[#26395d] cursor-pointer"
          >
            Tuần trước
          </button>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setWeekRange(shiftWeek(weekRange, -1))}
              aria-label="Tuần trước đó"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-50 dark:border-[#3b4f72] dark:text-[#c1d0e8] dark:hover:bg-[#26395d] cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setWeekRange(shiftWeek(weekRange, 1))}
              aria-label="Tuần kế tiếp"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-50 dark:border-[#3b4f72] dark:text-[#c1d0e8] dark:hover:bg-[#26395d] cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <DatePicker
            value={weekRange.startDate}
            onChange={(iso) => {
              const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
              if (match) setWeekRange(getWeekRange(new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))));
            }}
            ariaLabel="Chọn ngày để xem tuần tương ứng"
            inputClassName="text-xs px-2.5 py-1.5"
          />
        </div>
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1.5 rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 dark:bg-[#1d3263]/70 dark:text-[#a9bcff]">
            <CalendarDays className="h-4 w-4" />
            {weekRange.label}
          </span>
          <div className="flex rounded-lg bg-slate-100 p-1 dark:bg-[#1c2944]/75">
            {([
              ['center', 'Toàn trung tâm'],
              ['student', 'Từng học sinh & Phiếu Zalo'],
            ] as Array<[WeeklySubMode, string]>).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setSubMode(mode)}
                className={`rounded-md px-3 py-1 text-[11px] font-bold transition cursor-pointer ${
                  subMode === mode
                    ? 'bg-white text-blue-600 shadow-xs dark:bg-[#2b3b5c] dark:text-[#8fa9ff]'
                    : 'text-slate-600 hover:text-slate-900 dark:text-[#9fb0cc] dark:hover:text-[#f4f7ff]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* PHÂN HỆ 1: TOÀN TRUNG TÂM */}
      {subMode === 'center' && (
        <div className="space-y-4">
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
                onClick={() => setCenterReloadTick((n) => n + 1)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-[#1c2944] px-3 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-200 hover:bg-rose-100 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Thử lại
              </button>
            </div>
          )}
          {loadingCenter && !centerData ? (
            <div className="p-12 text-center text-sm text-slate-500 dark:text-[#8190ad]">Đang tính toán báo cáo tuần...</div>
          ) : !centerData ? (
            <div className="p-12 text-center text-sm text-slate-500 dark:text-[#8190ad]">
              Không có dữ liệu báo cáo cho {weekRange.label}.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-[#34415e] dark:bg-[#141a28]">
                  <span className="text-xs font-semibold text-slate-500 dark:text-[#8190ad]">🔵 Tổng ca học</span>
                  <p className="mt-1 text-2xl font-black text-slate-900 dark:text-indigo-50">{centerData.total_lessons}</p>
                  <p className="mt-1 text-[11px] font-semibold text-slate-500 dark:text-[#8190ad]">
                    <span className="text-emerald-600">{centerData.completed_lessons} đã học</span>
                    {' • '}
                    <span className="text-blue-600">{centerData.scheduled_lessons} dự kiến</span>
                    {' • '}
                    <span className="text-rose-600">{centerData.cancelled_lessons} đã hủy</span>
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-[#34415e] dark:bg-[#141a28]">
                  <span className="text-xs font-semibold text-slate-500 dark:text-[#8190ad]">🟢 Tỷ lệ chuyên cần</span>
                  <p className={`mt-1 text-2xl font-black ${centerRateMeta.colorClass}`}>{centerRateMeta.text}</p>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#202a3d]">
                    <div
                      className={`h-full rounded-full transition-all ${centerRateMeta.bgClass}`}
                      style={{ width: `${centerData.completed_lessons > 0 ? (attendanceRate ?? 0) : 0}%` }}
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-[#8190ad]">
                    Có mặt {overview?.present ?? 0} • Đi trễ {overview?.late ?? 0} • Có phép {overview?.excused ?? 0} • Vắng {overview?.absent ?? 0}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-[#34415e] dark:bg-[#141a28]">
                  <span className="text-xs font-semibold text-slate-500 dark:text-[#8190ad]">🟣 Tổng lượt học</span>
                  <p className="mt-1 text-2xl font-black text-violet-600 dark:text-violet-400">{centerData.total_student_sessions}</p>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-[#8190ad]">Lượt học sinh đến lớp trong tuần</p>
                </div>
              </div>

              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-[#34415e] dark:bg-[#141a28]">
                <div className="border-b border-slate-200 px-5 py-3 text-sm font-bold text-slate-900 dark:border-[#34415e] dark:text-indigo-50">
                  Thống kê tình hình lớp học trong tuần
                </div>
                {centerData.classes_breakdown?.length ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500 dark:bg-[#1c2944] dark:text-[#9fb0cc]">
                        <tr>
                          <th className="px-4 py-2.5 font-semibold">Lớp học</th>
                          <th className="px-4 py-2.5 font-semibold">Môn học</th>
                          <th className="px-4 py-2.5 font-semibold">Giáo viên</th>
                          <th className="px-4 py-2.5 text-center font-semibold">Số ca học</th>
                          <th className="px-4 py-2.5 text-center font-semibold">Sĩ số</th>
                          <th className="px-4 py-2.5 text-center font-semibold">Tỷ lệ chuyên cần</th>
                          <th className="px-4 py-2.5 text-center font-semibold">Trạng thái</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-[#25324c]">
                        {centerData.classes_breakdown.map((item: any) => {
                          const classRateMeta = getAttendanceRateDisplay(item.attendance?.attendance_rate, item.completed_lessons);
                          return (
                          <tr key={item.class_id} className="hover:bg-slate-50 dark:hover:bg-[#1c2944]/60">
                            <td className="px-4 py-2.5 font-bold text-slate-800 dark:text-[#d8e0ef]">
                              {formatClassName(item.class_name)}
                              <span className="ml-1.5 font-mono text-[10px] text-slate-400">{item.class_code}</span>
                            </td>
                            <td className="px-4 py-2.5 text-slate-600 dark:text-[#aab8d0]">{item.subject_name || '—'}</td>
                            <td className="px-4 py-2.5 text-slate-600 dark:text-[#aab8d0]">{item.teacher_name || '—'}</td>
                            <td className="px-4 py-2.5 text-center font-mono text-slate-700 dark:text-[#c1d0e8]">
                              {item.total_lessons}
                              <span className="ml-1 text-[10px] text-slate-400">
                                ({item.completed_lessons} học / {item.scheduled_lessons} dự kiến / {item.cancelled_lessons} hủy)
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-center font-mono text-slate-700 dark:text-[#c1d0e8]">{item.student_count}</td>
                            <td className={`px-4 py-2.5 text-center font-bold ${classRateMeta.colorClass}`} title={classRateMeta.tooltip}>
                              {classRateMeta.text}
                            </td>
                            <td className="px-4 py-2.5 text-center">
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-[#202a3d] dark:text-[#aab8d0]">
                                {item.cancelled_lessons > 0 ? `${item.cancelled_lessons} ca bị hủy` : 'Bình thường'}
                              </span>
                            </td>
                          </tr>
                        );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-[#8190ad]">
                    Tuần này không có ca học nào được ghi nhận.
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* PHÂN HỆ 2: TỪNG HỌC SINH & PHIẾU ZALO */}
      {subMode === 'student' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-xs dark:border-[#34415e] dark:bg-[#141a28]">
            <div className="relative min-w-[220px] flex-1 max-w-sm">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Tìm mã hoặc tên học sinh..."
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2.5 text-xs text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500 dark:border-[#3b4f72] dark:bg-[#1c2944] dark:text-[#dbe5f5]"
              />
            </div>
            <select
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
              className="min-w-[240px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 dark:border-[#3b4f72] dark:bg-[#1c2944] dark:text-[#dbe5f5]"
            >
              <option value="">— Chọn học sinh —</option>
              {visibleStudents.map((student) => (
                <option key={student.id} value={student.id}>
                  {student.full_name} ({student.code})
                </option>
              ))}
            </select>
          </div>

          {studentError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-800 dark:text-rose-200"
            >
              <div className="flex items-center gap-2 font-medium">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-300" />
                <span>{studentError}</span>
              </div>
              <button
                type="button"
                onClick={() => setStudentReloadTick((n) => n + 1)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-[#1c2944] px-3 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-200 hover:bg-rose-100 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Thử lại
              </button>
            </div>
          )}

          {!selectedStudentId ? (
            <div className="p-12 text-center text-sm text-slate-500 dark:text-[#8190ad]">
              Vui lòng chọn học sinh để xem báo cáo tuần và tạo phiếu Zalo.
            </div>
          ) : loadingStudentReport || !studentReport ? (
            <div className="p-12 text-center text-sm text-slate-500 dark:text-[#8190ad]">
              {loadingStudentReport ? 'Đang tải báo cáo tuần của học sinh...' : 'Không có dữ liệu báo cáo cho học sinh này.'}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-[#34415e] dark:bg-[#141a28]">
                <div>
                  <h3 className="flex items-center gap-2 text-base font-black text-slate-900 dark:text-indigo-50">
                    <Users className="h-4 w-4 text-blue-600" />
                    {studentReport.student_name}
                    <span className="font-mono text-xs text-slate-400">{studentReport.student_code}</span>
                  </h3>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8190ad]">{studentReport.week_label}</p>
                </div>
                <button
                  type="button"
                  onClick={openZaloPreview}
                  className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-sky-700"
                  title="Sao chép phiếu báo cáo tuần gửi phụ huynh qua Zalo"
                >
                  <MessageCircle className="h-4 w-4" />
                  Sao chép phiếu gửi Zalo
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-center dark:border-emerald-900/60 dark:bg-emerald-950/30">
                  <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">Có mặt</div>
                  <div className="text-xl font-black text-emerald-700 dark:text-emerald-300">{studentReport.attendance_summary.present}</div>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-center dark:border-amber-900/60 dark:bg-amber-950/30">
                  <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">Đi trễ</div>
                  <div className="text-xl font-black text-amber-700 dark:text-amber-300">{studentReport.attendance_summary.late}</div>
                </div>
                <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-center dark:border-sky-900/60 dark:bg-sky-950/30">
                  <div className="text-[11px] font-semibold text-sky-700 dark:text-sky-300">Nghỉ có phép</div>
                  <div className="text-xl font-black text-sky-700 dark:text-sky-300">{studentReport.attendance_summary.excused}</div>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-center dark:border-rose-900/60 dark:bg-rose-950/30">
                  <div className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">Vắng không phép</div>
                  <div className="text-xl font-black text-rose-700 dark:text-rose-300">{studentReport.attendance_summary.absent}</div>
                </div>
              </div>

              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-[#34415e] dark:bg-[#141a28]">
                <div className="border-b border-slate-200 px-5 py-3 text-sm font-bold text-slate-900 dark:border-[#34415e] dark:text-indigo-50">
                  Diễn biến học tập trong tuần
                </div>
                {studentReport.sessions.length ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500 dark:bg-[#1c2944] dark:text-[#9fb0cc]">
                        <tr>
                          <th className="px-4 py-2.5 font-semibold">Thứ &amp; Ngày</th>
                          <th className="px-4 py-2.5 font-semibold">Giờ học</th>
                          <th className="px-4 py-2.5 font-semibold">Lớp &amp; Môn</th>
                          <th className="px-4 py-2.5 font-semibold">Giáo viên</th>
                          <th className="px-4 py-2.5 font-semibold">Điểm danh</th>
                          <th className="px-4 py-2.5 font-semibold">Nhận xét của thầy cô</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-[#25324c]">
                        {studentReport.sessions.map((session) => (
                          <tr key={session.lesson_id} className="hover:bg-slate-50 dark:hover:bg-[#1c2944]/60">
                            <td className="px-4 py-2.5 font-semibold text-slate-800 dark:text-[#d8e0ef]">
                              {session.day_of_week}
                              <span className="ml-1 font-normal text-slate-500 dark:text-[#8190ad]">({formatDate(session.date)})</span>
                              {session.is_makeup && (
                                <span className="ml-1.5 rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-semibold text-violet-800 dark:bg-violet-950/40 dark:text-violet-200">
                                  Học bù
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-[#aab8d0]">{session.time_str}</td>
                            <td className="px-4 py-2.5 text-slate-700 dark:text-[#c1d0e8]">
                              {formatClassName(session.class_name)}
                              {session.subject_name && <span className="text-slate-500 dark:text-[#8190ad]"> • {session.subject_name}</span>}
                            </td>
                            <td className="px-4 py-2.5 text-slate-600 dark:text-[#aab8d0]">{session.teacher_name || '—'}</td>
                            <td className="px-4 py-2.5">{attendanceBadge(session.attendance_status)}</td>
                            <td className="px-4 py-2.5 text-slate-600 dark:text-[#aab8d0]">{session.lesson_notes || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-[#8190ad]">
                    Học sinh không có ca học nào trong {weekRange.label}.
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Modal xem trước & sao chép phiếu Zalo (WAI-ARIA) */}
      <Modal
        isOpen={Boolean(zaloModalOpen && studentReport)}
        onClose={() => setZaloModalOpen(false)}
        ariaLabelledBy={zaloModalTitleId}
        backdropClassName="fixed inset-0 flex items-center justify-center overflow-y-auto bg-black/50 p-4 dark:bg-black/60"
        panelClassName="my-8 flex max-h-[calc(100vh-4rem)] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white p-6 shadow-2xl dark:bg-[#141a28]"
      >
        {studentReport && (
          <>
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-3 dark:border-[#34415e]">
              <div>
                <h3 id={zaloModalTitleId} className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-indigo-50">
                  <MessageCircle className="h-5 w-5 text-sky-600" />
                  Phiếu báo cáo tuần gửi Zalo: {studentReport.student_name}
                </h3>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-[#8190ad]">
                  Bạn có thể chỉnh sửa nội dung trước khi sao chép để bổ sung lời nhắn riêng.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setZaloModalOpen(false)}
                aria-label="Đóng xem trước phiếu Zalo"
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-[#202a3d] dark:hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
            <textarea
              value={zaloDraft}
              onChange={(e) => {
                setZaloDraft(e.target.value);
                setZaloCopied(false);
              }}
              rows={16}
              className="mt-3 min-h-0 flex-1 resize-y rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm leading-6 text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-[#405070] dark:bg-[#202a3d] dark:text-[#d8e0ef]"
              aria-label="Nội dung phiếu báo cáo tuần"
            />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 dark:border-[#34415e]">
              <span className="text-[11px] text-slate-500 dark:text-[#aab8d0]">
                {selectedStudentHasZalo
                  ? `SĐT phụ huynh: ${normalizePhoneDigits(selectedStudentPhone)}`
                  : 'Chưa có SĐT phụ huynh hợp lệ để mở Zalo trực tiếp'}
              </span>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setZaloDraft(buildZaloWeeklyNotice(studentReport));
                    setZaloCopied(false);
                  }}
                  className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#405070] dark:text-[#c0cbe0] dark:hover:bg-[#202a3d] cursor-pointer"
                >
                  Khôi phục mẫu gốc
                </button>
                <button
                  type="button"
                  onClick={() => void copyZaloNotice()}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-[#405070] dark:bg-[#202a3d] dark:text-[#d8e0ef] dark:hover:bg-[#2a3650] cursor-pointer"
                >
                  {zaloCopied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {zaloCopied ? 'Đã sao chép!' : 'Chỉ sao chép'}
                </button>
                <button
                  type="button"
                  onClick={() => void copyAndOpenZaloNotice()}
                  title={
                    selectedStudentHasZalo
                      ? `Sao chép & mở chat Zalo (${normalizePhoneDigits(selectedStudentPhone)})`
                      : 'Chưa có SĐT phụ huynh — vẫn sao chép nội dung vào Clipboard'
                  }
                  className={`flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold text-white shadow-sm transition cursor-pointer ${
                    zaloCopied ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-sky-600 hover:bg-sky-700'
                  }`}
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  Copy &amp; Mở Zalo
                </button>
              </div>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
};
