import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CalendarDays,
  Copy,
  GraduationCap,
  Printer,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { api } from '../../../api/client';
import { Drawer } from '../../../components/Drawer';
import { useToast } from '../../../components/useToast';
import { AttendanceStatsSummary, ClassItem, Lesson, Student, Subject, Teacher } from '../../../types';
import { formatClassName, formatDate } from '../../../utils/formatters';
import { CapacityConflictInfo, extractCapacityConflict } from '../../../utils/parentContact';
import { matchesVietnameseSearch, normalizeVietnameseSearch } from '../../../utils/vietnameseSearch';

interface ClassDetailModalProps {
  viewingClass: ClassItem | null;
  onClose: () => void;
  onEdit?: (c: ClassItem) => void;
  onClone?: (c: ClassItem) => void;
  onPrint?: (c: ClassItem, students: Student[]) => void;
  onTransferStudent?: (student: Student, fromClassId: number) => void;
  onRefresh?: () => void;
  classStudents: Student[];
  loadingStudents: boolean;
  allStudents?: Student[];
  teachers?: Teacher[];
  subjects?: Subject[];
  canManageClasses?: boolean;
  formatMoney: (amount: number) => string;
}

const formatClassMode = (mode?: string | null) => {
  if (mode === 'hybrid') return 'Online + Offline';
  if (mode === 'online') return 'Online';
  if (mode === 'offline') return 'Offline';
  return 'Chưa cập nhật';
};

const LESSON_STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  scheduled: { label: 'Dự kiến', cls: 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300' },
  completed: { label: 'Đã học', cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' },
  cancelled: { label: 'Đã hủy', cls: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300' },
  rescheduled: { label: 'Đổi lịch', cls: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300' },
};

export const ClassDetailModal: React.FC<ClassDetailModalProps> = ({
  viewingClass,
  onClose,
  onEdit,
  onClone,
  onPrint,
  onTransferStudent,
  onRefresh,
  classStudents,
  loadingStudents,
  allStudents = [],
  teachers = [],
  subjects = [],
  canManageClasses = false,
  formatMoney,
}) => {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<'overview' | 'students' | 'schedule'>('overview');
  const [localStudents, setLocalStudents] = useState<Student[]>(classStudents);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [loadingLessons, setLoadingLessons] = useState(false);
  const [lessonsLoaded, setLessonsLoaded] = useState(false);
  const [attendanceStats, setAttendanceStats] = useState<AttendanceStatsSummary | null>(null);

  // Quick enroll state
  const [addSearch, setAddSearch] = useState('');
  const [selectedAddStudentId, setSelectedAddStudentId] = useState<number | ''>('');
  const [mutatingStudent, setMutatingStudent] = useState(false);
  const [capacityConflict, setCapacityConflict] = useState<CapacityConflictInfo | null>(null);
  const [pendingForceStudentId, setPendingForceStudentId] = useState<number | null>(null);

  useEffect(() => {
    setLocalStudents(classStudents);
  }, [classStudents]);

  useEffect(() => {
    if (!viewingClass) {
      setActiveTab('overview');
      setLessons([]);
      setLessonsLoaded(false);
      setAttendanceStats(null);
      setAddSearch('');
      setSelectedAddStudentId('');
      setCapacityConflict(null);
      setPendingForceStudentId(null);
      return;
    }
    setActiveTab('overview');
    setLessons([]);
    setLessonsLoaded(false);
    setAttendanceStats(null);
    setCapacityConflict(null);
    setPendingForceStudentId(null);
  }, [viewingClass]);

  useEffect(() => {
    if (!viewingClass || activeTab !== 'schedule' || lessonsLoaded) return;
    let cancelled = false;
    setLoadingLessons(true);
    Promise.all([
      api.classes.getLessons(viewingClass.id).catch(() => [] as Lesson[]),
      api.classes.getAttendanceStats(viewingClass.id).catch(() => null),
    ])
      .then(([lessonRows, stats]) => {
        if (!cancelled) {
          const sorted = [...(Array.isArray(lessonRows) ? lessonRows : [])].sort((a, b) =>
            `${b.date} ${b.start_time || ''}`.localeCompare(`${a.date} ${a.start_time || ''}`),
          );
          setLessons(sorted);
          setAttendanceStats(stats);
          setLessonsLoaded(true);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingLessons(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, lessonsLoaded, viewingClass]);

  const classTeachers = useMemo(() => {
    if (!viewingClass?.teacher_ids) return [];
    return teachers.filter((t) => viewingClass.teacher_ids?.includes(t.id));
  }, [teachers, viewingClass]);

  const classSubjects = useMemo(() => {
    if (!viewingClass?.subject_ids) return [];
    return subjects.filter((s) => viewingClass.subject_ids?.includes(s.id));
  }, [subjects, viewingClass]);

  const availableStudentsToAdd = useMemo(() => {
    const enrolledIds = new Set(localStudents.map((s) => s.id));
    const q = normalizeVietnameseSearch(addSearch);
    return allStudents.filter((s) => {
      if (s.deleted_at || enrolledIds.has(s.id)) return false;
      if (!q) return true;
      return matchesVietnameseSearch(s.full_name, q) || matchesVietnameseSearch(s.code, q);
    });
  }, [addSearch, allStudents, localStudents]);

  const handleAddStudent = async (studentId: number, forceOverCapacity = false) => {
    if (!viewingClass || mutatingStudent) return;
    setMutatingStudent(true);
    try {
      await api.classes.addStudent(viewingClass.id, studentId, forceOverCapacity);
      const added = allStudents.find((s) => s.id === studentId);
      if (added) {
        setLocalStudents((prev) => [...prev, added]);
      }
      setSelectedAddStudentId('');
      setAddSearch('');
      setCapacityConflict(null);
      setPendingForceStudentId(null);
      toast('Đã thêm học sinh vào lớp!', 'success');
      onRefresh?.();
    } catch (err: any) {
      const conflict = extractCapacityConflict(err);
      if (conflict) {
        setCapacityConflict(conflict);
        setPendingForceStudentId(studentId);
      } else {
        toast(err.message || 'Không thể thêm học sinh vào lớp.', 'error');
      }
    } finally {
      setMutatingStudent(false);
    }
  };

  const handleRemoveStudent = async (student: Student) => {
    if (!viewingClass || mutatingStudent) return;
    setMutatingStudent(true);
    try {
      await api.classes.removeStudent(viewingClass.id, student.id);
      setLocalStudents((prev) => prev.filter((s) => s.id !== student.id));
      toast(`Đã rút ${student.full_name} khỏi lớp (giữ nguyên lịch sử điểm danh/học phí).`, 'success');
      onRefresh?.();
    } catch (err: any) {
      toast(err.message || 'Không thể rút học sinh khỏi lớp.', 'error');
    } finally {
      setMutatingStudent(false);
    }
  };

  const maxStudents = viewingClass?.max_students ?? null;
  const currentCount = localStudents.length;
  const isFull = maxStudents !== null && currentCount >= maxStudents;
  const capacityPct = maxStudents ? Math.min(100, Math.round((currentCount / maxStudents) * 100)) : 0;

  return (
    <Drawer
      isOpen={viewingClass !== null}
      onClose={onClose}
      title={viewingClass ? formatClassName(viewingClass.name) : ''}
      subtitle={
        viewingClass && (
          <>
            <span className="font-mono">{viewingClass.code}</span>
            <span>• {formatClassMode(viewingClass.mode)}</span>
            {maxStudents !== null && (
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                  isFull
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                    : 'bg-blue-100 text-blue-700 dark:bg-[#1d3263] dark:text-[#b0c1ff]'
                }`}
              >
                {currentCount}/{maxStudents} HS{isFull ? ' • Đầy lớp' : ''}
              </span>
            )}
          </>
        )
      }
      headerLeading={
        <div className="w-11 h-11 rounded-2xl bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
          <GraduationCap className="w-5 h-5" />
        </div>
      }
      headerActions={
        viewingClass && (
          <div className="flex items-center gap-1">
            {onPrint && (
              <button
                type="button"
                onClick={() => onPrint(viewingClass, localStudents)}
                className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#1c2944] dark:hover:bg-[#26395d] text-slate-700 dark:text-[#dbe5f5] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                title="In danh sách lớp học"
              >
                <Printer className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">In danh sách</span>
              </button>
            )}
            {canManageClasses && onClone && (
              <button
                type="button"
                onClick={() => onClone(viewingClass)}
                className="px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                title="Nhân bản lớp học"
              >
                <Copy className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Nhân bản</span>
              </button>
            )}
          </div>
        )
      }
      tabs={[
        { id: 'overview', label: 'Tổng quan' },
        { id: 'students', label: 'Học sinh', badge: maxStudents ? `${currentCount}/${maxStudents}` : currentCount },
        { id: 'schedule', label: 'Lịch học', badge: lessonsLoaded ? lessons.length : undefined },
      ]}
      activeTab={activeTab}
      onTabChange={(id) => setActiveTab(id as typeof activeTab)}
      footer={
        viewingClass && (
          <>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-[#9fb0cc] hover:bg-slate-100 dark:hover:bg-[#1c2944] cursor-pointer"
            >
              Đóng
            </button>
            {onEdit && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEdit(viewingClass);
                }}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Chỉnh sửa lớp
              </button>
            )}
          </>
        )
      }
    >
      {viewingClass && activeTab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 bg-slate-50 dark:bg-[#1c2944]/75 rounded-2xl border border-slate-100 dark:border-[#30415f]">
              <span className="text-[10px] text-slate-400 font-bold uppercase">Sĩ số</span>
              <p className="text-lg font-black text-slate-900 dark:text-[#f4f7ff] mt-0.5">
                {currentCount}
                {maxStudents !== null && <span className="text-xs font-semibold text-slate-400">/{maxStudents}</span>}
              </p>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-[#1c2944]/75 rounded-2xl border border-slate-100 dark:border-[#30415f]">
              <span className="text-[10px] text-slate-400 font-bold uppercase">Học phí</span>
              <p className="text-sm font-black text-blue-600 dark:text-[#8fa9ff] mt-1">
                {formatMoney(viewingClass.default_fee || 0)}
                <span className="text-[10px] font-normal text-slate-400">
                  /{viewingClass.fee_type === 'per_session' ? 'buổi' : viewingClass.fee_type === 'per_period' ? 'tiết' : 'tháng'}
                </span>
              </p>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-[#1c2944]/75 rounded-2xl border border-slate-100 dark:border-[#30415f]">
              <span className="text-[10px] text-slate-400 font-bold uppercase">Hình thức</span>
              <p className="text-xs font-bold text-slate-800 dark:text-[#dbe5f5] mt-1">
                {formatClassMode(viewingClass.mode)}
              </p>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-[#1c2944]/75 rounded-2xl border border-slate-100 dark:border-[#30415f]">
              <span className="text-[10px] text-slate-400 font-bold uppercase">Phòng học</span>
              <p className="text-xs font-bold text-slate-800 dark:text-[#dbe5f5] mt-1 truncate">
                {viewingClass.location || 'Chưa cập nhật'}
              </p>
            </div>
          </div>

          {maxStudents !== null && (
            <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-[#30415f] bg-white dark:bg-[#1c2944]/50 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-600 dark:text-[#c1d0e8]">Tỷ lệ lấp đầy sĩ số</span>
                <span className={`font-bold ${isFull ? 'text-rose-600 dark:text-rose-400' : 'text-blue-600 dark:text-[#8fa9ff]'}`}>
                  {currentCount}/{maxStudents} ({capacityPct}%)
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-[#151e34] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${isFull ? 'bg-rose-500' : 'bg-blue-600'}`}
                  style={{ width: `${capacityPct}%` }}
                />
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 dark:border-[#30415f] divide-y divide-slate-100 dark:divide-[#30415f] overflow-hidden">
            <div className="flex justify-between gap-4 px-4 py-2.5 bg-white dark:bg-[#151e34]">
              <span className="text-slate-400">Môn học</span>
              <span className="font-semibold text-right">
                {classSubjects.length > 0 ? classSubjects.map((s) => s.name).join(', ') : 'Chưa gắn môn'}
              </span>
            </div>
            <div className="flex justify-between gap-4 px-4 py-2.5 bg-white dark:bg-[#151e34]">
              <span className="text-slate-400">Giáo viên phụ trách</span>
              <span className="font-semibold text-right">
                {classTeachers.length > 0 ? classTeachers.map((t) => t.full_name).join(', ') : 'Chưa phân công'}
              </span>
            </div>
            <div className="flex justify-between gap-4 px-4 py-2.5 bg-white dark:bg-[#151e34]">
              <span className="text-slate-400">Số buổi dự kiến / tháng</span>
              <span className="font-semibold">{viewingClass.expected_sessions_month ?? '—'}</span>
            </div>
            {viewingClass.online_link && (
              <div className="flex justify-between gap-4 px-4 py-2.5 bg-white dark:bg-[#151e34]">
                <span className="text-slate-400 shrink-0">Link học online</span>
                <a
                  href={viewingClass.online_link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-blue-600 dark:text-[#8fa9ff] hover:underline truncate"
                >
                  {viewingClass.online_link}
                </a>
              </div>
            )}
          </div>

          <div className="space-y-1">
            <span className="text-slate-400 font-semibold">Ghi chú lớp học</span>
            <p className="p-3 rounded-2xl bg-slate-50 dark:bg-[#1c2944] text-slate-700 dark:text-[#dbe5f5]">
              {viewingClass.notes || 'Không có ghi chú.'}
            </p>
          </div>
        </div>
      )}

      {viewingClass && activeTab === 'students' && (
        <div className="space-y-4">
          {canManageClasses && allStudents.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#1c2944]/75 border border-slate-200 dark:border-[#30415f] space-y-2.5">
              <div className="font-bold text-slate-800 dark:text-[#f4f7ff] flex items-center gap-1.5">
                <UserPlus className="w-4 h-4 text-blue-600 dark:text-[#8fa9ff]" />
                <span>Ghi danh nhanh học sinh vào lớp</span>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={addSearch}
                  onChange={(e) => setAddSearch(e.target.value)}
                  placeholder="Lọc tên / mã HS..."
                  className="sm:w-44 px-3 py-2 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-xl text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                />
                <select
                  aria-label="Chọn học sinh để thêm vào lớp"
                  value={selectedAddStudentId}
                  onChange={(e) => {
                    setSelectedAddStudentId(e.target.value ? Number(e.target.value) : '');
                    setCapacityConflict(null);
                  }}
                  className="flex-1 px-3 py-2 bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] rounded-xl text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                >
                  <option value="">-- Chọn học sinh ({availableStudentsToAdd.length}) --</option>
                  {availableStudentsToAdd.slice(0, 100).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name} ({s.code}){s.grade ? ` - Khối ${s.grade}` : ''}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!selectedAddStudentId || mutatingStudent}
                  onClick={() => selectedAddStudentId && void handleAddStudent(Number(selectedAddStudentId), false)}
                  className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs disabled:opacity-50 cursor-pointer shrink-0"
                >
                  Thêm
                </button>
              </div>

              {capacityConflict && pendingForceStudentId !== null && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-700/60 space-y-2">
                  <div className="flex items-start gap-2 text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <p className="font-semibold">{capacityConflict.message}</p>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCapacityConflict(null);
                        setPendingForceStudentId(null);
                      }}
                      className="px-2.5 py-1 rounded-lg text-amber-800 dark:text-amber-200 font-semibold cursor-pointer"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      disabled={mutatingStudent}
                      onClick={() => void handleAddStudent(pendingForceStudentId, true)}
                      className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer"
                    >
                      Xác nhận vượt sĩ số
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {loadingStudents ? (
            <div className="text-center py-8 text-slate-400">Đang tải danh sách học sinh...</div>
          ) : localStudents.length === 0 ? (
            <div className="text-center py-8 text-slate-400 bg-slate-50 dark:bg-[#1c2944]/40 rounded-2xl italic">
              Chưa có học sinh nào đăng ký lớp này.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#30415f] border border-slate-200 dark:border-[#30415f] rounded-2xl overflow-hidden">
              {localStudents.map((st) => (
                <div
                  key={st.id}
                  className="p-3 bg-white dark:bg-[#151e34] flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-[#1c2944]/60"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-slate-400 text-[10px]">{st.code}</span>
                      <span className="font-bold text-slate-900 dark:text-[#f4f7ff] truncate">{st.full_name}</span>
                      {st.grade != null && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#1c2944] text-slate-500">
                          K{st.grade}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-[#9fb0cc]">
                      {st.parent_phone || st.student_phone || 'Chưa có SĐT'}
                    </div>
                  </div>

                  {canManageClasses && (
                    <div className="flex items-center gap-1 shrink-0">
                      {onTransferStudent && (
                        <button
                          type="button"
                          onClick={() => onTransferStudent(st, viewingClass.id)}
                          title="Chuyển lớp cho học sinh này"
                          aria-label={`Chuyển lớp cho ${st.full_name}`}
                          className="p-1.5 text-slate-400 hover:text-indigo-600 rounded-lg hover:bg-slate-100 dark:hover:bg-[#26395d] cursor-pointer"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={mutatingStudent}
                        onClick={() => void handleRemoveStudent(st)}
                        title="Rút học sinh khỏi lớp"
                        aria-label={`Rút ${st.full_name} khỏi lớp`}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-slate-100 dark:hover:bg-[#26395d] cursor-pointer disabled:opacity-50"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {viewingClass && activeTab === 'schedule' && (
        <div className="space-y-4">
          {attendanceStats && (
            <div className="grid grid-cols-3 gap-2.5">
              <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50">
                <div className="text-[10px] font-bold uppercase text-emerald-600">Chuyên cần lớp</div>
                <div className="text-lg font-black text-emerald-700 dark:text-emerald-300">
                  {attendanceStats.attendance_rate ?? 0}%
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#30415f]">
                <div className="text-[10px] font-bold uppercase text-slate-400">Lượt điểm danh</div>
                <div className="text-lg font-black text-slate-900 dark:text-[#f4f7ff]">
                  {attendanceStats.total_sessions ?? 0}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50">
                <div className="text-[10px] font-bold uppercase text-rose-600">Lượt vắng</div>
                <div className="text-lg font-black text-rose-700 dark:text-rose-300">
                  {attendanceStats.absent ?? 0}
                </div>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <h4 className="font-bold text-slate-900 dark:text-[#f4f7ff] flex items-center gap-1.5">
              <CalendarDays className="w-4 h-4 text-blue-600 dark:text-[#8fa9ff]" />
              <span>Danh sách buổi học ({lessons.length})</span>
            </h4>
            {loadingLessons ? (
              <div className="p-6 text-center text-slate-400">Đang tải lịch học...</div>
            ) : lessons.length === 0 ? (
              <div className="p-6 text-center rounded-2xl bg-slate-50 dark:bg-[#1c2944]/60 text-slate-400 italic">
                Chưa có buổi học nào được tạo cho lớp này.
              </div>
            ) : (
              <div className="border border-slate-200 dark:border-[#30415f] rounded-2xl overflow-hidden divide-y divide-slate-100 dark:divide-[#30415f]">
                {lessons.slice(0, 30).map((lesson) => {
                  const badge = LESSON_STATUS_LABELS[lesson.status] || {
                    label: lesson.status,
                    cls: 'bg-slate-100 text-slate-700',
                  };
                  return (
                    <div
                      key={lesson.id}
                      className="p-3 bg-white dark:bg-[#151e34] flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="font-bold text-slate-900 dark:text-[#f4f7ff]">
                          {formatDate(lesson.date)} • {lesson.start_time?.slice(0, 5)}–{lesson.end_time?.slice(0, 5)}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-[#9fb0cc]">
                          {lesson.location || viewingClass.location || formatClassMode(lesson.mode || viewingClass.mode)}
                          {lesson.notes ? ` • ${lesson.notes}` : ''}
                        </div>
                      </div>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
};
