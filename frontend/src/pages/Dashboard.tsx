import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Users,
  GraduationCap,
  UserCheck,
  Calendar,
  CreditCard,
  RefreshCw,
  TrendingUp,
  AlertTriangle,
  BellRing,
  Clock,
  CheckCircle2,
  CalendarDays,
  ArrowRight,
  Sparkles,
} from 'lucide-react';
import { api } from '../api/client';
import { useToast } from '../components/useToast';
import { PostClassReminder } from '../components/PostClassReminder';
import { formatClassName, formatDate } from '../utils/formatters';
import { usePermissions } from '../utils/permissions';

export const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { can, canManageTuition } = usePermissions();
  const canViewFinancial = can('VIEW_FINANCIAL');
  const canViewAcademic = can('VIEW_ACADEMIC');
  const [stats, setStats] = useState<any>(null);
  const [todaySessions, setTodaySessions] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [expandedTeachers, setExpandedTeachers] = useState<Set<string>>(() => new Set());
  const mountedRef = useRef(false);
  const requestGeneration = useRef(0);

  const loadDashboardData = useCallback(async () => {
    if (!mountedRef.current) return;

    const requestId = ++requestGeneration.current;
    const isCurrentRequest = () => mountedRef.current && requestGeneration.current === requestId;

    try {
      setLoading(true);
      setLoadError(null);
      const [statsData, todayData, alertsData] = await Promise.all([
        api.dashboard.getStats(),
        api.dashboard.getTodaySessions(),
        api.dashboard.getAlerts(),
      ]);
      if (isCurrentRequest()) {
        setStats(statsData);
        setTodaySessions(todayData);
        setAlerts(alertsData);
      }
    } catch (err: any) {
      if (isCurrentRequest()) {
        const msg = err.message || 'Lỗi khi tải dữ liệu dashboard';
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
    loadDashboardData();
  }, [loadDashboardData]);

  const formatMoney = (val: number) => {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val || 0);
  };

  const groupedTodaySessions = useMemo(() => {
    const groups = new Map<string, any[]>();
    todaySessions.forEach((session) => {
      const teacherName = session.teacher_name || 'Chưa phân công';
      const teacherSessions = groups.get(teacherName) || [];
      teacherSessions.push(session);
      groups.set(teacherName, teacherSessions);
    });

    return Array.from(groups.entries())
      .sort(([teacherA], [teacherB]) => teacherA.localeCompare(teacherB, 'vi'))
      .map(([teacherName, sessions]) => ({
        teacherName,
        sessions: sessions.sort((sessionA, sessionB) => (
          String(sessionA.start_time || '').localeCompare(String(sessionB.start_time || ''))
          || String(sessionA.end_time || '').localeCompare(String(sessionB.end_time || ''))
          || Number(sessionA.id || 0) - Number(sessionB.id || 0)
        )),
      }));
  }, [todaySessions]);

  const teacherGridClass = groupedTodaySessions.length <= 1
    ? 'lg:grid-cols-1'
    : groupedTodaySessions.length === 2
      ? 'lg:grid-cols-2'
      : 'lg:grid-cols-3';

  const toggleTeacherSessions = (teacherName: string) => {
    setExpandedTeachers((current) => {
      const next = new Set(current);
      if (next.has(teacherName)) {
        next.delete(teacherName);
      } else {
        next.add(teacherName);
      }
      return next;
    });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <div className="flex flex-col items-center gap-3 text-slate-400">
          <div className="w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full animate-spin" />
          <p className="text-xs font-semibold">Đang tải số liệu tổng quan...</p>
        </div>
      </div>
    );
  }

  const attendanceRateValue = typeof stats?.attendance_rate === 'number' ? stats.attendance_rate : null;
  const attendanceBarColor = attendanceRateValue == null
    ? 'bg-slate-300 dark:bg-slate-600'
    : attendanceRateValue >= 85
      ? 'bg-emerald-500'
      : attendanceRateValue >= 70
        ? 'bg-amber-500'
        : 'bg-rose-500';
  const attendanceStatusLabel = attendanceRateValue == null
    ? null
    : attendanceRateValue >= 85
      ? { text: 'Tốt', className: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60' }
      : attendanceRateValue >= 70
        ? { text: 'Trung bình', className: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60' }
        : { text: 'Cần lưu ý', className: 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60' };
  const collectionRate = Number(stats?.collection_rate || 0);
  const clampedCollectionRate = Math.min(100, Math.max(0, collectionRate));
  const academicCardInteraction = canViewAcademic
    ? 'hover:border-blue-300 dark:hover:border-blue-500/60 hover:shadow-sm cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-blue-500/40'
    : 'cursor-default';

  const academicTiles = [
    {
      key: 'students',
      label: 'Học sinh đang học',
      value: stats?.total_students || 0,
      sub: 'Hồ sơ hoạt động',
      icon: Users,
      color: 'text-blue-600 bg-blue-50 dark:bg-[#1d3263]/80 dark:text-[#8fa9ff]',
      route: '/students',
      spanClass: '',
    },
    {
      key: 'classes',
      label: 'Lớp đang mở',
      value: stats?.active_classes || 0,
      sub: 'Lớp đang hoạt động',
      icon: GraduationCap,
      color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 dark:text-indigo-400',
      route: '/classes',
      spanClass: '',
    },
    {
      key: 'teachers',
      label: 'Đội ngũ giáo viên',
      value: stats?.total_teachers || 0,
      sub: 'Giáo viên',
      icon: UserCheck,
      color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 dark:text-emerald-400',
      route: '/teachers',
      spanClass: canViewFinancial ? 'col-span-2 sm:col-span-1' : '',
    },
    {
      key: 'lessons',
      label: 'Buổi học tuần này',
      value: stats?.week_lessons || 0,
      sub: 'Lịch giảng dạy',
      icon: Calendar,
      color: 'text-amber-600 bg-amber-50 dark:bg-amber-950/60 dark:text-amber-400',
      route: '/timetable',
      spanClass: '',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Page Title & Refresh */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-[#f4f7ff] flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-blue-600" />
            Tổng quan trung tâm
          </h1>
        </div>
        <button
          onClick={loadDashboardData}
          className="px-3.5 py-1.5 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] hover:bg-slate-50 dark:hover:bg-[#26395d] text-xs font-semibold rounded-xl transition shadow-xs"
        >
          Làm mới
        </button>
      </div>

      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-800 dark:text-rose-200"
        >
          <div className="flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-300" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadDashboardData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-[#1c2944] px-3 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-200 hover:bg-rose-100 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Thử lại
          </button>
        </div>
      )}

      {/* Post-Class Reminder Notification */}
      {canViewAcademic && <PostClassReminder />}

      {/* Bento 50/50 KPI Overview (Academic Operations Left · Unified Finance Right) */}
      <div className={canViewFinancial ? 'grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch' : ''}>
        <div
          className={
            canViewFinancial
              ? 'lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-3.5'
              : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4'
          }
        >
          {academicTiles.map((tile) => {
            const Icon = tile.icon;
            return (
              <button
                key={tile.key}
                type="button"
                disabled={!canViewAcademic}
                onClick={() => canViewAcademic && navigate(tile.route)}
                className={`text-left bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-2xl p-4 shadow-xs transition flex items-start justify-between gap-2.5 ${tile.spanClass} ${academicCardInteraction}`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-500 dark:text-[#9fb0cc] leading-snug">
                    {tile.label}
                  </p>
                  <h3 className="text-2xl font-black tabular-nums text-slate-900 dark:text-[#f4f7ff] mt-1">
                    {tile.value}
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-1">{tile.sub}</p>
                </div>
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${tile.color}`}>
                  <Icon className="w-5 h-5" />
                </div>
              </button>
            );
          })}

          <button
            type="button"
            disabled={!canViewAcademic}
            onClick={() => canViewAcademic && navigate('/attendance')}
            className={`text-left bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-2xl p-4 shadow-xs transition flex flex-col justify-between gap-2.5 ${
              canViewFinancial ? 'col-span-2' : ''
            } ${academicCardInteraction}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-semibold text-slate-500 dark:text-[#9fb0cc]">
                    Chuyên cần tháng này
                  </p>
                  {attendanceStatusLabel && (
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${attendanceStatusLabel.className}`}>
                      {attendanceStatusLabel.text}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 mt-1">
                  <h3 className="text-2xl font-black tabular-nums text-slate-900 dark:text-[#f4f7ff]">
                    {attendanceRateValue == null ? 'N/A' : `${attendanceRateValue}%`}
                  </h3>
                  <span className="text-[11px] text-slate-400">Tỷ lệ có mặt và đi trễ</span>
                </div>
              </div>
              <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-violet-600 bg-violet-50 dark:bg-indigo-950/70 dark:text-violet-400">
                <CheckCircle2 className="w-5 h-5" />
              </div>
            </div>
            {attendanceRateValue != null && (
              <div className="w-full bg-slate-100 dark:bg-[#1c2944] h-1.5 rounded-full overflow-hidden">
                <div
                  className={`${attendanceBarColor} h-full rounded-full transition-all duration-500`}
                  style={{ width: `${Math.min(100, Math.max(0, attendanceRateValue))}%` }}
                />
              </div>
            )}
          </button>
        </div>

        {canViewFinancial && (
          <div className="lg:col-span-5 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-2xl p-5 shadow-xs flex flex-col justify-between gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-[#9fb0cc]">
                  <CreditCard className="w-4 h-4 text-blue-600 dark:text-[#8fa9ff] shrink-0" />
                  <span>Tổng phải thu tháng này</span>
                </div>
                <div className="text-2xl font-black tabular-nums text-slate-900 dark:text-[#f4f7ff] mt-1">
                  {formatMoney(stats?.total_due || 0)}
                </div>
              </div>
              {canManageTuition && (
                <button
                  type="button"
                  onClick={() => navigate('/tuition')}
                  className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-blue-500/50"
                >
                  Thu học phí
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-500 dark:text-[#9fb0cc]">
                  <TrendingUp className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  Tỷ lệ thu học phí
                </span>
                <span className="font-black tabular-nums text-slate-900 dark:text-[#f4f7ff]">
                  {collectionRate}%
                </span>
              </div>
              <div className="w-full bg-slate-100 dark:bg-[#1c2944] h-2.5 rounded-full overflow-hidden">
                <div
                  className="bg-blue-600 h-full rounded-full transition-all duration-500"
                  style={{ width: `${clampedCollectionRate}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100 dark:border-[#24324d]">
              <button
                type="button"
                onClick={() => navigate('/payments')}
                className="text-left rounded-xl border border-slate-200/80 dark:border-[#30415f] bg-slate-50/70 dark:bg-[#1c2944]/65 p-3 hover:border-emerald-400 dark:hover:border-emerald-500/60 transition cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-emerald-500/40"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-[#9fb0cc]">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>Đã thu thực tế</span>
                </div>
                <div className="text-base font-black tabular-nums text-emerald-600 dark:text-emerald-400 mt-1 truncate">
                  {formatMoney(stats?.total_paid || 0)}
                </div>
              </button>

              <button
                type="button"
                onClick={() => navigate('/debts')}
                className="text-left rounded-xl border border-slate-200/80 dark:border-[#30415f] bg-slate-50/70 dark:bg-[#1c2944]/65 p-3 hover:border-rose-400 dark:hover:border-rose-500/60 transition cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-rose-500/40"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-[#9fb0cc]">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                  <span>Còn thiếu (Công nợ)</span>
                </div>
                <div className="text-base font-black tabular-nums text-rose-600 dark:text-rose-400 mt-1 truncate">
                  {formatMoney(stats?.total_unpaid || 0)}
                </div>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* TODAY'S SESSIONS (Lịch học hôm nay) */}
      <div className="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-2xl p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-100 dark:bg-[#1d3263] text-blue-600 dark:text-[#8fa9ff] flex items-center justify-center">
              <CalendarDays className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-[#f4f7ff]">Lịch giảng dạy hôm nay</h2>
              <p className="text-[11px] text-slate-400">Các ca học diễn ra trong ngày hôm nay</p>
            </div>
          </div>
          {canViewAcademic && (
            <button
              type="button"
              onClick={() => navigate('/timetable')}
              className="text-xs font-semibold text-blue-600 dark:text-[#8fa9ff] hover:underline flex items-center gap-1 cursor-pointer"
            >
              Xem toàn bộ lịch <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {todaySessions.length === 0 ? (
          <div className="text-center py-8 text-slate-400 text-xs">
            Hôm nay không có ca dạy nào được lên lịch.
          </div>
        ) : (
          <div className={`grid grid-cols-1 gap-4 ${teacherGridClass}`}>
            {groupedTodaySessions.map((group) => (
              <section key={group.teacherName} className="min-w-0 space-y-2">
                <div className="flex items-center gap-2 border-b border-slate-200 pb-2 dark:border-[#30415f]">
                  <UserCheck className="h-4 w-4" style={{ color: group.sessions[0]?.teacher_color || '#2563EB' }} />
                  <h3 className="min-w-0 truncate text-xs font-black text-slate-800 dark:text-[#e8eef9]" title={group.teacherName}>{group.teacherName}</h3>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500 dark:bg-[#202a3d] dark:text-[#aab8d0]">
                    {group.sessions.length} ca
                  </span>
                </div>
                <div className="space-y-3">
                  {(expandedTeachers.has(group.teacherName) ? group.sessions : group.sessions.slice(0, 3)).map((session: any) => {
              const tchColor = session.teacher_color || '#2563EB';
              const studentNames = Array.isArray(session.student_names) ? session.student_names : [];
              const studentLabel = studentNames.join(', ');
              return (
                <div
                  key={session.id}
                  style={{ borderLeftColor: tchColor, borderLeftWidth: '4px' }}
                  className="p-4 rounded-xl border border-slate-200 dark:border-[#30415f] bg-slate-50/50 dark:bg-[#1c2944]/55 hover:border-blue-300 dark:hover:border-indigo-400 transition space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono font-black text-slate-800 dark:text-[#dbe5f5] flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" style={{ color: tchColor }} />
                      {session.start_time} - {session.end_time}
                    </span>
                  </div>

                  <div className="flex min-w-0 items-center gap-3">
                    <h4 className="shrink-0 text-xs font-bold text-slate-900 dark:text-[#f4f7ff]">{formatClassName(session.class_name)}</h4>
                    <span
                      className={`min-w-0 truncate text-[11px] ${studentLabel ? 'text-slate-500 dark:text-[#9fb0cc]' : 'text-slate-400 dark:text-[#8296b7]'}`}
                      title={studentLabel || 'Chưa có học sinh'}
                    >
                      <Users className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                      {studentLabel || 'Chưa có học sinh'}
                    </span>
                    <span className="ml-auto shrink-0 text-[11px] text-slate-500 dark:text-[#9fb0cc]">{session.subject_name}</span>
                  </div>

              </div>
            );
                  })}
                </div>
                {group.sessions.length > 3 && (
                  <button
                    type="button"
                    onClick={() => toggleTeacherSessions(group.teacherName)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-bold text-blue-600 transition hover:bg-blue-50 dark:border-[#30415f] dark:text-[#8fa9ff] dark:hover:bg-[#1d3263]/40"
                  >
                    {expandedTeachers.has(group.teacherName) ? 'Thu gọn' : `Xem thêm ${group.sessions.length - 3} ca`}
                  </button>
                )}
              </section>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Grid: Alerts & Revenue chart */}
      {canViewAcademic && alerts?.unassigned_lessons?.length > 0 && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-blue-200 bg-blue-50 px-5 py-4 shadow-xs dark:border-blue-900/60 dark:bg-blue-950/20">
          <CalendarDays className="mt-0.5 h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
          <div className="min-w-0 text-sm text-blue-900 dark:text-blue-100">
            <p className="font-bold">Có {alerts.unassigned_lessons.length} ca sắp tới chưa gán giáo viên</p>
            <p className="mt-1 text-blue-800 dark:text-blue-200">Kiểm tra lại lịch trong 30 ngày tới để tránh ca dạy bị bỏ trống.</p>
          </div>
          <button type="button" onClick={() => navigate('/timetable')} className="ml-auto shrink-0 rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer">Mở thời khóa biểu</button>
        </div>
      )}
      {canViewFinancial && (
        <>
          {alerts?.collection_reminder?.active && (
            <div className="mb-6 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 shadow-xs dark:border-amber-900/60 dark:bg-amber-950/20">
              <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="min-w-0 text-sm text-amber-900 dark:text-amber-100">
                <p className="font-bold">Nhắc thu học phí tháng {alerts.collection_reminder.period.slice(5)}/{alerts.collection_reminder.period.slice(0, 4)}</p>
                <p className="mt-1 text-amber-800 dark:text-amber-200">
                  Đã đến thời điểm nhắc thu từ ngày 20. Còn {formatMoney(alerts.collection_reminder.outstanding_amount)} của {alerts.collection_reminder.outstanding_students} học sinh; hạn thu {formatDate(alerts.collection_reminder.due_date)}.
                </p>
              </div>
              <button
                onClick={() => navigate('/tuition')}
                className="ml-auto shrink-0 rounded-lg bg-amber-600 px-3 py-2 text-xs font-bold text-white hover:bg-amber-700"
              >
                Mở học phí
              </button>
            </div>
          )}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* OVERDUE INVOICES ALERT */}
          <div className="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-2xl p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-rose-100 dark:bg-rose-950 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-[#f4f7ff]">Cần chú ý: Học phí quá hạn</h2>
                <p className="text-[11px] text-slate-400">Danh sách học sinh cần đôn đốc đóng học phí</p>
              </div>
            </div>

            {alerts?.overdue_invoices?.length === 0 ? (
              <div className="text-center py-6 text-xs text-slate-400">
                Tuyệt vời! Không có khoản học phí nào bị quá hạn.
              </div>
            ) : (
              <div className="space-y-2">
                {alerts?.overdue_invoices?.map((inv: any) => (
                  <div
                    key={inv.id}
                    className="p-3 rounded-xl bg-rose-50/50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/50 flex items-center justify-between text-xs"
                  >
                    <div>
                      <p className="font-bold text-slate-900 dark:text-[#f4f7ff]">{inv.student_name}</p>
                      <p className="text-[11px] text-slate-500">{formatClassName(inv.class_name)} • Hạn: {formatDate(inv.due_date)}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-black text-rose-600 dark:text-rose-400">
                        {formatMoney(inv.remaining)}
                      </p>
                      <button
                        type="button"
                        onClick={() => navigate(canManageTuition ? '/tuition' : '/debts')}
                        className="text-[10px] text-blue-600 dark:text-[#8fa9ff] hover:underline font-semibold cursor-pointer"
                      >
                        {canManageTuition ? 'Thu phí' : 'Xem công nợ'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* MONTHLY REVENUE PROGRESS */}
          <div className="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-2xl p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <TrendingUp className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-[#f4f7ff]">Theo dõi doanh thu 6 tháng</h2>
                  <p className="text-[11px] text-slate-400">Đối chiếu học phí phát sinh và thực thu</p>
                </div>
              </div>
              <button
                onClick={() => navigate('/reports')}
                className="text-xs font-semibold text-blue-600 dark:text-[#8fa9ff] hover:underline"
              >
                Chi tiết
              </button>
            </div>

            <div className="space-y-3">
              {stats?.revenue_chart?.map((item: any) => {
                const pct = item.due > 0 ? Math.round((item.paid / item.due) * 100) : 0;
                return (
                  <div key={item.period} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-700 dark:text-[#c1d0e8]">{item.period}</span>
                      <span className="font-mono text-slate-500">
                        {formatMoney(item.paid)} / {formatMoney(item.due)} ({pct}%)
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 dark:bg-[#1c2944] h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-emerald-500 h-full rounded-full transition-all duration-300"
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          </div>
        </>
      )}
    </div>
  );
};
