import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CalendarDays,
  CalendarCheck,
  CheckCircle2,
  Clock3,
  GraduationCap,
  RefreshCw,
  Users,
} from 'lucide-react';
import { api } from '../api/client';
import { useToast } from '../components/useToast';
import { formatClassName, formatDate } from '../utils/formatters';

type TeacherOverview = {
  teacher: { id: number; code: string; full_name: string };
  period: { from: string; to: string };
  summary: {
    class_count: number;
    student_count: number;
    upcoming_lesson_count: number;
    pending_attendance_count: number;
  };
  lessons: Array<{
    id: number;
    date: string;
    date_display: string;
    weekday: string;
    start_time: string;
    end_time: string;
    class_id: number;
    class_name: string;
    subject_name: string;
    location: string;
    student_count: number;
    attendance_recorded: boolean;
    is_makeup: boolean;
    is_past: boolean;
  }>;
};

const cardClass = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-700 dark:bg-slate-900';

export const TeacherPortal: React.FC = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [overview, setOverview] = useState<TeacherOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const mountedRef = useRef(false);
  const requestGeneration = useRef(0);

  const loadOverview = useCallback(async () => {
    if (!mountedRef.current) return;

    const requestId = ++requestGeneration.current;
    const isCurrentRequest = () => mountedRef.current && requestGeneration.current === requestId;

    try {
      setLoading(true);
      setLoadError(null);
      const nextOverview = await api.dashboard.getTeacherOverview();
      if (isCurrentRequest()) {
        setOverview(nextOverview);
      }
    } catch (error: any) {
      if (isCurrentRequest()) {
        const msg = error.message || 'Không tải được cổng giáo viên.';
        setLoadError(msg);
        toast(msg, 'error');
      }
    } finally {
      if (isCurrentRequest()) {
        setLoading(false);
      }
    }
  }, [toast]);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
      requestGeneration.current += 1;
    };
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-400">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-3 border-blue-600 border-t-transparent" />
          <p className="text-xs font-semibold">Đang tải không gian giáo viên...</p>
        </div>
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="rounded-2xl border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/40 p-8 text-center space-y-3" role="alert">
        <AlertCircle className="h-8 w-8 text-rose-600 dark:text-rose-300 mx-auto" />
        <p className="text-sm font-bold text-rose-900 dark:text-rose-100">
          {loadError || 'Không tải được không gian giáo viên.'}
        </p>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-bold text-white cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Thử lại
        </button>
      </div>
    );
  }

  const pendingLessons = overview.lessons.filter((lesson) => lesson.is_past && !lesson.attendance_recorded);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <GraduationCap className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            <h1 className="text-xl font-black text-slate-900 dark:text-slate-50">Cổng giáo viên</h1>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Xin chào {overview.teacher.full_name} · {overview.teacher.code}. Đây là lịch và học sinh thuộc phạm vi của bạn.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Làm mới
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Lớp phụ trách', value: overview.summary.class_count, icon: GraduationCap, tone: 'text-indigo-500 bg-indigo-50 dark:bg-indigo-950/40' },
          { label: 'Học sinh liên quan', value: overview.summary.student_count, icon: Users, tone: 'text-blue-500 bg-blue-50 dark:bg-blue-950/40' },
          { label: 'Ca trong 14 ngày', value: overview.summary.upcoming_lesson_count, icon: CalendarDays, tone: 'text-violet-500 bg-violet-50 dark:bg-violet-950/40' },
          { label: 'Chưa điểm danh', value: overview.summary.pending_attendance_count, icon: Clock3, tone: 'text-amber-600 bg-amber-50 dark:bg-amber-950/40' },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.label} className={cardClass}>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{item.label}</p>
                  <p className="mt-1 text-2xl font-black text-slate-900 dark:text-slate-50">{item.value}</p>
                </div>
                <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${item.tone}`}><Icon className="h-5 w-5" /></div>
              </div>
            </div>
          );
        })}
      </div>

      {pendingLessons.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 dark:border-amber-900/70 dark:bg-amber-950/20">
          <Clock3 className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-amber-900 dark:text-amber-100">Có {pendingLessons.length} ca đã kết thúc chưa điểm danh</p>
            <p className="mt-1 text-xs text-amber-800 dark:text-amber-200">Mở từng ca bên dưới để hoàn tất dữ liệu điểm danh.</p>
          </div>
          <button type="button" onClick={() => navigate('/attendance')} className="inline-flex items-center gap-1 text-xs font-bold text-amber-800 hover:underline dark:text-amber-200">
            Mở điểm danh <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <section className={`${cardClass} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-slate-50"><CalendarCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" /> Lịch dạy sắp tới</h2>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Từ {formatDate(overview.period.from)} đến {formatDate(overview.period.to)}</p>
          </div>
          <button type="button" onClick={() => navigate('/timetable')} className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400">
            Xem thời khóa biểu <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {overview.lessons.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">Chưa có ca dạy trong 14 ngày tới.</div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {overview.lessons.map((lesson) => (
              <div key={lesson.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/70">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-xs font-black text-slate-700 dark:text-slate-200">{lesson.start_time} – {lesson.end_time}</p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{lesson.weekday}, {lesson.date_display}</p>
                  </div>
                  <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${lesson.attendance_recorded ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' : lesson.is_past ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' : 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'}`}>
                    {lesson.attendance_recorded ? 'Đã điểm danh' : lesson.is_past ? 'Chưa điểm danh' : 'Sắp tới'}
                  </span>
                </div>
                <div className="mt-3 flex min-w-0 items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-black text-slate-900 dark:text-slate-50">{formatClassName(lesson.class_name)} {lesson.is_makeup && <span className="ml-1 text-[10px] font-bold text-violet-600 dark:text-violet-300">· Học bù</span>}</p>
                    <p className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">{lesson.subject_name} · {lesson.student_count} học sinh{lesson.location ? ` · ${lesson.location}` : ''}</p>
                  </div>
                  {lesson.is_past && !lesson.attendance_recorded && (
                    <button type="button" onClick={() => navigate(`/attendance?lesson_id=${lesson.id}`)} className="shrink-0 rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-blue-700">Điểm danh</button>
                  )}
                  {lesson.attendance_recorded && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

