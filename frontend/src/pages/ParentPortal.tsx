import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, BookOpen, CalendarDays, CheckCircle2, Clock3, CreditCard, RefreshCw, Users } from 'lucide-react';
import { api } from '../api/client';
import { useToast } from '../components/useToast';
import { formatClassName, formatDate } from '../utils/formatters';
import { formatPeriod } from '../features/tuition/tuitionUtils';

type ParentOverview = {
  student: { id: number; code: string; full_name: string; grade?: number | null; status: string };
  summary: { class_count: number; upcoming_lesson_count: number; attendance_record_count: number; tuition_invoice_count: number; tuition_total_due: number; tuition_total_paid: number; tuition_total_remaining: number };
  classes: Array<{ id: number; name: string; code: string }>;
  tuition: Array<{ id: number; period: string; class_name: string; total_due: number; total_paid: number; remaining: number; due_date?: string | null; status: string }>;
  lessons: Array<{
    id: number; date_display: string; weekday: string; start_time: string; end_time: string;
    class_name: string; subject_name: string; location: string; attendance_status?: string | null; is_makeup: boolean;
  }>;
  recent_attendance: Array<{ lesson_id: number; date_display: string; start_time: string; class_name: string; subject_name: string; status: string }>;
};

const statusLabels: Record<string, string> = { present: 'Có mặt', late: 'Đi muộn', absent: 'Vắng', excused: 'Có phép', makeup: 'Học bù' };
const money = (value: number) => `${Number(value || 0).toLocaleString('vi-VN')} đ`;

const INVOICE_STATUS_META: Record<string, { label: string; className: string }> = {
  paid: { label: 'Đã thanh toán', className: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' },
  partial: { label: 'Đóng 1 phần', className: 'bg-blue-100 text-blue-800 dark:bg-indigo-950/60 dark:text-indigo-300' },
  unpaid: { label: 'Chưa thanh toán', className: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300' },
  overdue: { label: 'Quá hạn', className: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' },
  exempt: { label: 'Miễn giảm', className: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
};

export const ParentPortal: React.FC = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [overview, setOverview] = useState<ParentOverview | null>(null);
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
      const nextOverview = await api.dashboard.getParentOverview();
      if (isCurrentRequest()) {
        setOverview(nextOverview);
      }
    } catch (error: any) {
      if (isCurrentRequest()) {
        const msg = error.message || 'Không tải được cổng phụ huynh.';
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

  useEffect(() => { void loadOverview(); }, [loadOverview]);

  if (loading) {
    return <div className="flex items-center justify-center py-24 text-slate-400"><div className="flex flex-col items-center gap-3"><div className="h-8 w-8 animate-spin rounded-full border-3 border-blue-600 border-t-transparent" /><p className="text-xs font-semibold">Đang tải thông tin học sinh...</p></div></div>;
  }
  if (!overview) {
    return (
      <div className="rounded-2xl border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/40 p-8 text-center space-y-3" role="alert">
        <AlertCircle className="h-8 w-8 text-rose-600 dark:text-rose-300 mx-auto" />
        <p className="text-sm font-bold text-rose-900 dark:text-rose-100">
          {loadError || 'Không tải được thông tin cổng phụ huynh.'}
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2"><Users className="h-5 w-5 text-blue-600 dark:text-blue-400" /><h1 className="text-xl font-black text-slate-900 dark:text-slate-50">Cổng phụ huynh</h1></div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Thông tin học tập của {overview.student.full_name} ({overview.student.code})</p>
        </div>
        <button type="button" onClick={() => void loadOverview()} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"><RefreshCw className="h-3.5 w-3.5" /> Làm mới</button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-blue-200 bg-blue-50 p-5 dark:border-blue-900/60 dark:bg-blue-950/20"><p className="text-xs font-semibold text-blue-700 dark:text-blue-300">Học sinh</p><p className="mt-1 text-lg font-black text-slate-900 dark:text-slate-50">{overview.student.full_name}</p><p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{overview.student.grade ? `Khối ${overview.student.grade}` : 'Chưa cập nhật khối'}</p></div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-700 dark:bg-slate-900"><p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Lớp đang học</p><p className="mt-1 text-2xl font-black text-slate-900 dark:text-slate-50">{overview.summary.class_count}</p></div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-700 dark:bg-slate-900"><p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Ca học sắp tới</p><p className="mt-1 text-2xl font-black text-slate-900 dark:text-slate-50">{overview.summary.upcoming_lesson_count}</p></div>
      </div>

      <section className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-xs dark:border-emerald-900/60 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-slate-50"><CreditCard className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> Học phí của học sinh</h2><p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Chỉ hiển thị hóa đơn của hồ sơ học sinh đang liên kết.</p></div><div className="text-right text-xs"><div className="font-bold text-rose-600 dark:text-rose-300">Còn nợ {money(overview.summary.tuition_total_remaining)}</div><div className="mt-1 text-slate-500 dark:text-slate-400">Đã thanh toán {money(overview.summary.tuition_total_paid)}</div></div></div>
        {overview.tuition.length === 0 ? <div className="mt-4 rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">Chưa có hóa đơn học phí.</div> : <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[680px] text-left text-xs"><thead className="border-b border-slate-200 text-[10px] uppercase tracking-wide text-slate-500 dark:border-slate-700 dark:text-slate-400"><tr><th className="px-3 py-2">Kỳ</th><th className="px-3 py-2">Lớp</th><th className="px-3 py-2 text-right">Phải thu</th><th className="px-3 py-2 text-right">Đã trả</th><th className="px-3 py-2 text-right">Còn nợ</th><th className="px-3 py-2 text-center">Trạng thái</th><th className="px-3 py-2">Hạn</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{overview.tuition.map((invoice) => {
          const badge = INVOICE_STATUS_META[invoice.status] || { label: invoice.status, className: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' };
          return <tr key={invoice.id}><td className="px-3 py-2.5 font-bold text-slate-800 dark:text-slate-100">{formatPeriod(invoice.period)}</td><td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">{formatClassName(invoice.class_name)}</td><td className="px-3 py-2.5 text-right font-semibold">{money(invoice.total_due)}</td><td className="px-3 py-2.5 text-right text-emerald-700 dark:text-emerald-300">{money(invoice.total_paid)}</td><td className="px-3 py-2.5 text-right font-bold text-rose-600 dark:text-rose-300">{money(invoice.remaining)}</td><td className="px-3 py-2.5 text-center"><span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${badge.className}`}>{badge.label}</span></td><td className="px-3 py-2.5 text-slate-500 dark:text-slate-400">{invoice.due_date ? formatDate(invoice.due_date) : 'Chưa có dữ liệu'}</td></tr>;
        })}</tbody></table></div>}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-slate-50"><CalendarDays className="h-4 w-4 text-blue-600 dark:text-blue-400" /> Lịch học sắp tới</h2><p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Lịch được giới hạn theo hồ sơ học sinh liên kết.</p></div><button type="button" onClick={() => navigate('/')} className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400">Tổng quan <ArrowRight className="h-3.5 w-3.5" /></button></div>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {overview.lessons.length === 0 ? <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">Chưa có ca học sắp tới.</div> : overview.lessons.map((lesson) => <div key={lesson.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/70"><div className="flex items-start justify-between gap-3"><div><p className="font-mono text-xs font-black text-slate-700 dark:text-slate-200">{lesson.start_time} – {lesson.end_time}</p><p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{lesson.weekday}, {lesson.date_display}</p></div>{lesson.attendance_status ? <span className="rounded-full bg-emerald-100 px-2 py-1 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">{statusLabels[lesson.attendance_status] || lesson.attendance_status}</span> : <span className="rounded-full bg-blue-100 px-2 py-1 text-[10px] font-bold text-blue-800 dark:bg-blue-950/60 dark:text-blue-300">Sắp tới</span>}</div><p className="mt-3 truncate text-sm font-black text-slate-900 dark:text-slate-50">{formatClassName(lesson.class_name)} {lesson.is_makeup && <span className="text-[10px] font-bold text-violet-600 dark:text-violet-300">· Học bù</span>}</p><p className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400"><BookOpen className="mr-1 inline h-3.5 w-3.5" />{lesson.subject_name}{lesson.location ? ` · ${lesson.location}` : ''}</p></div>)}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-700 dark:bg-slate-900">
        <h2 className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-slate-50"><Clock3 className="h-4 w-4 text-violet-600 dark:text-violet-400" /> Lịch sử điểm danh gần đây</h2>
        {overview.recent_attendance.length === 0 ? <p className="mt-5 text-center text-xs text-slate-500 dark:text-slate-400">Chưa có dữ liệu điểm danh.</p> : <div className="mt-4 space-y-2">{overview.recent_attendance.map((item) => <div key={`${item.lesson_id}-${item.date_display}`} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2.5 text-xs dark:bg-slate-800"><div><p className="font-bold text-slate-800 dark:text-slate-100">{item.date_display} · {item.start_time} · {formatClassName(item.class_name)}</p><p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{item.subject_name}</p></div><span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-bold ${item.status === 'present' || item.status === 'late' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'}`}><CheckCircle2 className="h-3.5 w-3.5" />{statusLabels[item.status] || item.status}</span></div>)}</div>}
      </section>
    </div>
  );
};

