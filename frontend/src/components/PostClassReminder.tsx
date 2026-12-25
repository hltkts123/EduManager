import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, AlertCircle, ChevronDown, ChevronUp } from 'lucide-react';
import { api } from '../api/client';
import { formatClassName } from '../utils/formatters';
import { getSessionStorageItem, setSessionStorageItem } from '../utils/safeStorage';
import { usePermissions } from '../utils/permissions';

interface PostClassReminderProps {
  onViewAction?: () => void;
}

export const PostClassReminder: React.FC<PostClassReminderProps> = ({ onViewAction: _onViewAction }) => {
  const navigate = useNavigate();
  const { can } = usePermissions();
  const canManageAttendance = can('MANAGE_ATTENDANCE');

  const [pendingAttendanceCount, setPendingAttendanceCount] = useState<number>(0);
  const [reminders, setReminders] = useState<any[]>([]);
  const [showDetails, setShowDetails] = useState<boolean>(false);
  const [isHovered, setIsHovered] = useState<boolean>(false);
  const [isDismissed, setIsDismissed] = useState<boolean>(false);
  const [_loading, setLoading] = useState<boolean>(true);
  const mountedRef = useRef(false);
  const requestGeneration = useRef(0);

  const checkLessons = useCallback(async () => {
    if (!mountedRef.current || !canManageAttendance) return;

    const requestId = ++requestGeneration.current;
    const isCurrentRequest = () => mountedRef.current && requestGeneration.current === requestId;

    try {
      setLoading(true);
      const res = await api.dashboard.getReminders();
      if (!isCurrentRequest()) return;

      if (res && typeof res.total_needing_attention === 'number') {
        const pendingAttLessons = (res.lessons || []).filter(
          (l: any) => l.reminder_status === 'pending_attendance' || !l.attendance_recorded,
        );
        setPendingAttendanceCount(res.pending_attendance_count ?? pendingAttLessons.length);
        setReminders(pendingAttLessons);
      } else {
        const lessons = await api.lessons.list({});
        if (!isCurrentRequest()) return;

        const now = new Date();
        const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const hasEnded = (lesson: any) => {
          if (lesson.date < todayStr) return true;
          if (lesson.date > todayStr || !lesson.end_time) return false;
          const [hours, minutes] = String(lesson.end_time).split(':').map(Number);
          return hours * 60 + minutes <= now.getHours() * 60 + now.getMinutes();
        };
        const completedLessons = (lessons || []).filter(
          (l: any) => l.status !== 'cancelled' && l.status !== 'rescheduled' && hasEnded(l),
        );
        const pendingAtt = completedLessons.filter((l: any) => !l.attendance_recorded);
        setPendingAttendanceCount(pendingAtt.length);
        setReminders(pendingAtt);
      }
    } catch (err) {
      if (isCurrentRequest()) {
        console.error('Error fetching reminder lessons:', err);
      }
    } finally {
      if (isCurrentRequest()) {
        setLoading(false);
      }
    }
  }, [canManageAttendance]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestGeneration.current += 1;
    };
  }, []);

  useEffect(() => {
    if (!canManageAttendance) {
      setPendingAttendanceCount(0);
      setReminders([]);
      return;
    }

    const dismissed = getSessionStorageItem('dismissed_post_class_reminder');
    if (dismissed === 'true') {
      setIsDismissed(true);
    }

    void checkLessons();

    const handleAttendanceUpdate = () => {
      void checkLessons();
    };
    window.addEventListener('attendance-updated', handleAttendanceUpdate);

    return () => {
      window.removeEventListener('attendance-updated', handleAttendanceUpdate);
      requestGeneration.current += 1;
    };
  }, [canManageAttendance, checkLessons]);

  const handleDismiss = () => {
    setIsDismissed(true);
    setSessionStorageItem('dismissed_post_class_reminder', 'true');
  };

  const handleGoToLesson = (lessonId: number) => {
    navigate(`/attendance?lesson_id=${lessonId}`);
  };

  if (!canManageAttendance || isDismissed || pendingAttendanceCount === 0) {
    return null;
  }

  const messageText = `Có ${pendingAttendanceCount} buổi cần điểm danh.`;

  const isExpanded = isHovered || showDetails;

  return (
    <div
      className="fixed right-4 bottom-4 z-40 overflow-hidden bg-[#FEF9EE] dark:bg-[#1c2438] border border-[#F3E4BC] dark:border-amber-700/60 shadow-2xl animate-in slide-in-from-bottom-2"
      style={{
        width: isExpanded ? 'min(28rem, calc(100vw - 2rem))' : '3rem',
        minHeight: '3rem',
        maxHeight: isExpanded
          ? showDetails
            ? 'min(26rem, calc(100vh - 2rem))'
            : '14rem'
          : '3rem',
        padding: isExpanded ? '1rem' : 0,
        borderRadius: isExpanded ? 16 : 24,
        transitionProperty: 'width, max-height, border-radius, padding, box-shadow',
        transitionDuration: '320ms',
        transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
      }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocus={() => setIsHovered(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsHovered(false);
        }
      }}
      tabIndex={0}
      title={isExpanded ? undefined : messageText}
      aria-label={isExpanded ? undefined : `Nhắc sau giờ dạy: ${messageText}`}
    >
      <div
        className={`absolute inset-0 flex items-center justify-center transition-opacity duration-200 ${
          isExpanded ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        <AlertCircle className="w-6 h-6 text-amber-600 dark:text-amber-400" />
      </div>

      <div
        className={`relative space-y-1.5 pr-6 transition-all duration-200 ease-out ${
          isExpanded ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0 pointer-events-none'
        }`}
      >
        <button
          type="button"
          onClick={handleDismiss}
          className="absolute -top-1 -right-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 text-xs p-1 rounded-md transition cursor-pointer"
          title="Đóng thông báo"
          aria-label="Đóng nhắc nhở sau giờ dạy"
        >
          <X className="w-3.5 h-3.5" />
        </button>

        <div className="flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <h3 className="text-sm font-black text-[#1E4034] dark:text-amber-200 leading-snug">
            Nhắc sau giờ dạy
          </h3>
        </div>

        <p className="text-xs text-slate-700 dark:text-slate-200 font-normal leading-relaxed">
          {messageText}
        </p>

        <div className="pt-1.5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            aria-expanded={showDetails}
            onClick={() => setShowDetails(!showDetails)}
            className="text-xs font-bold text-[#0D6346] dark:text-emerald-400 hover:text-[#0a4d36] dark:hover:text-emerald-300 flex items-center gap-1 transition cursor-pointer"
          >
            <span>{showDetails ? 'Thu gọn' : 'Xem việc cần làm'}</span>
            {showDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => navigate('/attendance')}
            className="min-w-0 text-left text-[11px] font-semibold text-slate-500 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white underline cursor-pointer"
          >
            Mở trang Điểm danh
          </button>
        </div>

        {showDetails && reminders.length > 0 && (
          <div className="mt-3 pt-3 border-t border-amber-200/70 dark:border-amber-800/50 space-y-2 max-h-56 overflow-y-auto pr-1">
            {reminders.map((r: any) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between p-2 bg-white/90 dark:bg-[#151e34] rounded-xl border border-amber-100 dark:border-[#30415f] text-xs"
                >
                  <div className="min-w-0 pr-2">
                    <div className="font-bold text-slate-800 dark:text-slate-100 truncate">
                      {formatClassName(r.class_name)}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-2">
                      <span>{r.date_display || r.date}</span>
                      <span>•</span>
                      <span>{r.start_time} - {r.end_time}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                      Chưa điểm danh
                    </span>

                    <button
                      type="button"
                      onClick={() => handleGoToLesson(r.id)}
                      className="px-2 py-1 bg-[#0D6346] hover:bg-[#0a4d36] text-white rounded-lg text-[10px] font-bold cursor-pointer transition"
                    >
                      Xử lý →
                    </button>
                  </div>
                </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
