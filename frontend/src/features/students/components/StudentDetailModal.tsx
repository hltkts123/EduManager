import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  CalendarCheck,
  Copy,
  CreditCard,
  ExternalLink,
  MessageCircle,
  Phone,
  Printer,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { api } from '../../../api/client';
import { Drawer } from '../../../components/Drawer';
import { QuickCreateAccountModal } from '../../../components/QuickCreateAccountModal';
import { useToast } from '../../../components/useToast';
import { ClassItem, Student, StudentProfile, Teacher, TuitionInvoice } from '../../../types';
import { formatClassName, formatCurrency, formatDate } from '../../../utils/formatters';
import { hasPermission } from '../../../utils/permissions';
import { useAuth } from '../../../context/useAuth';
import { copyTextToClipboard } from '../../../utils/clipboard';
import {
  buildAttendanceUpdateText,
  buildTelHref,
  buildTuitionReminderText,
  buildZaloChatUrl,
} from '../../../utils/parentContact';

interface StudentDetailModalProps {
  student: Student | null;
  onClose: () => void;
  onEdit?: (st: Student) => void;
  onTransferClass?: (st: Student, fromClassId?: number) => void;
  onPrint?: (st: Student, profile: StudentProfile | null) => void;
  classMap: Map<number, ClassItem>;
  getTeachersForClass: (cls?: ClassItem | null) => Teacher[];
  statusBadges: Record<string, { label: string; class: string }>;
}

const ATTENDANCE_LABELS: Record<string, { label: string; cls: string }> = {
  present: { label: 'Có mặt', cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' },
  late: { label: 'Đi muộn', cls: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300' },
  excused: { label: 'Có phép', cls: 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300' },
  absent: { label: 'Vắng', cls: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300' },
};

const INVOICE_STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  paid: { label: 'Đã đóng', cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' },
  partial: { label: 'Đóng một phần', cls: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300' },
  unpaid: { label: 'Chưa đóng', cls: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300' },
  overdue: { label: 'Quá hạn', cls: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300' },
};

export const StudentDetailModal: React.FC<StudentDetailModalProps> = ({
  student: viewingStudent,
  onClose,
  onEdit,
  onTransferClass,
  onPrint,
  classMap,
  getTeachersForClass,
  statusBadges,
}) => {
  const { user } = useAuth();
  const { toast } = useToast();

  const canManageUsers = hasPermission(user, 'MANAGE_USERS');
  const canViewUsers = hasPermission(user, 'VIEW_USERS') || canManageUsers;
  const canViewFinancial =
    user?.role === 'admin' ||
    (hasPermission(user, 'VIEW_FINANCIAL') && user?.role !== 'teacher') ||
    (user?.role === 'parent' && viewingStudent?.id === user.student_id);

  const [activeTab, setActiveTab] = useState<'overview' | 'classes' | 'attendance' | 'tuition'>('overview');
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [invoices, setInvoices] = useState<TuitionInvoice[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [invoicesLoaded, setInvoicesLoaded] = useState(false);
  const [isCreateAccountOpen, setIsCreateAccountOpen] = useState(false);

  const loadProfile = useCallback(async (studentId: number) => {
    setLoadingProfile(true);
    try {
      const data = await api.students.getProfile(studentId);
      setProfile(data);
    } catch {
      setProfile(null);
    } finally {
      setLoadingProfile(false);
    }
  }, []);

  useEffect(() => {
    if (!viewingStudent) {
      setProfile(null);
      setInvoices([]);
      setInvoicesLoaded(false);
      setActiveTab('overview');
      return;
    }
    setActiveTab('overview');
    setInvoices([]);
    setInvoicesLoaded(false);
    void loadProfile(viewingStudent.id);
  }, [viewingStudent, loadProfile]);

  useEffect(() => {
    if (!viewingStudent || activeTab !== 'tuition' || !canViewFinancial || invoicesLoaded) return;
    let cancelled = false;
    setLoadingInvoices(true);
    api.students
      .getInvoices(viewingStudent.id)
      .then((rows) => {
        if (!cancelled) {
          setInvoices(Array.isArray(rows) ? rows : []);
          setInvoicesLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setInvoices([]);
          setInvoicesLoaded(true);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingInvoices(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, canViewFinancial, invoicesLoaded, viewingStudent]);

  const handleCopyText = async (text: string, label: string) => {
    try {
      await copyTextToClipboard(text);
      toast(`Đã sao chép mẫu "${label}"!`, 'success');
    } catch {
      toast('Không thể sao chép vào khay nhớ tạm.', 'error');
    }
  };

  const tabs = [
    { id: 'overview', label: 'Tổng quan' },
    {
      id: 'classes',
      label: 'Lớp & Lịch sử',
      badge: profile?.class_history?.length ?? viewingStudent?.class_ids?.length ?? 0,
    },
    {
      id: 'attendance',
      label: 'Chuyên cần',
      badge: profile ? `${profile.attendance_stats?.attendance_rate ?? 0}%` : undefined,
    },
    ...(canViewFinancial
      ? [
          {
            id: 'tuition',
            label: 'Học phí & Công nợ',
            badge:
              profile?.financial_summary && profile.financial_summary.unpaid_count > 0
                ? `${profile.financial_summary.unpaid_count} chưa đóng`
                : undefined,
          },
        ]
      : []),
  ];

  const parentPhone = viewingStudent?.parent_phone || viewingStudent?.student_phone;
  const telHref = buildTelHref(parentPhone);
  const zaloUrl = buildZaloChatUrl(parentPhone);

  return (
    <>
      <Drawer
        isOpen={viewingStudent !== null}
        onClose={onClose}
        title={viewingStudent?.full_name || ''}
        subtitle={
          viewingStudent && (
            <>
              <span className="font-mono">{viewingStudent.code}</span>
              {viewingStudent.grade != null && <span>• Khối {viewingStudent.grade}</span>}
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                  statusBadges[viewingStudent.status]?.class || 'bg-slate-100 text-slate-800'
                }`}
              >
                {statusBadges[viewingStudent.status]?.label || viewingStudent.status}
              </span>
            </>
          )
        }
        headerLeading={
          viewingStudent && (
            <div className="w-11 h-11 rounded-2xl bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 flex items-center justify-center font-black text-base shrink-0">
              {viewingStudent.full_name.charAt(0)}
            </div>
          )
        }
        headerActions={
          viewingStudent && onPrint ? (
            <button
              type="button"
              onClick={() => onPrint(viewingStudent, profile)}
              className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#1c2944] dark:hover:bg-[#26395d] text-slate-700 dark:text-[#dbe5f5] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              title="In phiếu thông tin học sinh"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">In phiếu</span>
            </button>
          ) : undefined
        }
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={(id) => setActiveTab(id as typeof activeTab)}
        footer={
          viewingStudent && (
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
                    onEdit(viewingStudent);
                  }}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  Chỉnh sửa hồ sơ
                </button>
              )}
            </>
          )
        }
      >
        {viewingStudent && activeTab === 'overview' && (
          <div className="space-y-4">
            {/* Quick Summary KPIs */}
            <div className="grid grid-cols-3 gap-2.5">
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#1c2944]/75 border border-slate-100 dark:border-[#30415f]">
                <div className="text-[10px] font-bold uppercase text-slate-400">Lớp đang học</div>
                <div className="text-lg font-black text-slate-900 dark:text-[#f4f7ff] mt-0.5">
                  {viewingStudent.class_ids?.length ?? 0}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#1c2944]/75 border border-slate-100 dark:border-[#30415f]">
                <div className="text-[10px] font-bold uppercase text-slate-400">Chuyên cần</div>
                <div className="text-lg font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
                  {loadingProfile ? '…' : `${profile?.attendance_stats?.attendance_rate ?? 0}%`}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#1c2944]/75 border border-slate-100 dark:border-[#30415f]">
                <div className="text-[10px] font-bold uppercase text-slate-400">
                  {canViewFinancial ? 'Công nợ' : 'Ngày nhập học'}
                </div>
                <div className="text-sm font-black text-slate-900 dark:text-[#f4f7ff] mt-1 truncate">
                  {canViewFinancial
                    ? loadingProfile
                      ? '…'
                      : formatCurrency(profile?.financial_summary?.total_debt ?? 0)
                    : viewingStudent.enrollment_date
                      ? formatDate(viewingStudent.enrollment_date)
                      : 'Chưa có'}
                </div>
              </div>
            </div>

            {/* Quick Parent Contact */}
            <div className="p-4 rounded-2xl bg-blue-50/70 dark:bg-[#1c2944] border border-blue-100 dark:border-[#3b4f72] space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-slate-900 dark:text-[#f4f7ff] flex items-center gap-1.5">
                  <MessageCircle className="w-4 h-4 text-blue-600 dark:text-[#8fa9ff]" />
                  <span>Liên hệ nhanh phụ huynh</span>
                </h4>
                {parentPhone && <span className="font-mono text-[11px] font-bold text-blue-700 dark:text-[#b0c1ff]">{parentPhone}</span>}
              </div>

              <div className="flex flex-wrap gap-2">
                {telHref ? (
                  <a
                    href={telHref}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>Gọi điện</span>
                  </a>
                ) : (
                  <span className="text-[11px] italic text-slate-400">Chưa cập nhật SĐT liên hệ.</span>
                )}

                {zaloUrl && (
                  <a
                    href={zaloUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Mở Zalo</span>
                  </a>
                )}

                <button
                  type="button"
                  onClick={() =>
                    void handleCopyText(
                      buildAttendanceUpdateText({
                        studentName: viewingStudent.full_name,
                        studentCode: viewingStudent.code,
                        parentName: viewingStudent.parent_name || viewingStudent.mother_name || viewingStudent.father_name,
                        attendanceRate: profile?.attendance_stats.attendance_rate,
                        presentCount: profile?.attendance_stats.present,
                        absentCount: profile?.attendance_stats.absent,
                        lateCount: profile?.attendance_stats.late,
                      }),
                      'Cập nhật chuyên cần',
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] hover:bg-slate-50 dark:hover:bg-[#26395d] text-slate-700 dark:text-[#dbe5f5] font-semibold text-xs cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy tin chuyên cần</span>
                </button>

                {canViewFinancial && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText(
                        buildTuitionReminderText({
                          studentName: viewingStudent.full_name,
                          studentCode: viewingStudent.code,
                          parentName: viewingStudent.parent_name || viewingStudent.mother_name || viewingStudent.father_name,
                          totalDebt: profile?.financial_summary?.total_debt,
                          unpaidCount: profile?.financial_summary?.unpaid_count,
                        }),
                        'Nhắc học phí',
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#3b4f72] hover:bg-slate-50 dark:hover:bg-[#26395d] text-slate-700 dark:text-[#dbe5f5] font-semibold text-xs cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy tin nhắc học phí</span>
                  </button>
                )}
              </div>
            </div>

            {/* Personal Details */}
            <div className="rounded-2xl border border-slate-200 dark:border-[#30415f] divide-y divide-slate-100 dark:divide-[#30415f] overflow-hidden">
              {[
                ['SĐT Phụ huynh', viewingStudent.parent_phone || 'Chưa có'],
                ['SĐT Học sinh', viewingStudent.student_phone || 'Chưa có'],
                ['Email', viewingStudent.email || 'Chưa có'],
                ['Ngày sinh', viewingStudent.birthday ? formatDate(viewingStudent.birthday) : 'Chưa có'],
                [
                  'Bố / Mẹ',
                  [viewingStudent.father_name, viewingStudent.mother_name].filter(Boolean).join(' • ') || 'Chưa cập nhật',
                ],
                ['Địa chỉ', viewingStudent.address || 'Chưa có'],
                [
                  'Ngày nhập học',
                  viewingStudent.enrollment_date ? formatDate(viewingStudent.enrollment_date) : 'Chưa cập nhật',
                ],
                ...(viewingStudent.withdrawal_date
                  ? [['Ngày nghỉ học', formatDate(viewingStudent.withdrawal_date)]]
                  : []),
              ].map(([label, val]) => (
                <div key={label} className="flex justify-between gap-4 px-4 py-2.5 bg-white dark:bg-[#151e34]">
                  <span className="text-slate-400 shrink-0">{label}</span>
                  <span className="font-semibold text-slate-800 dark:text-[#f4f7ff] text-right">{val}</span>
                </div>
              ))}
            </div>

            {/* Linked Parent Account (RBAC: VIEW_USERS / MANAGE_USERS) */}
            {canViewUsers && (
              <div className="p-4 rounded-2xl border border-slate-200 dark:border-[#30415f] bg-slate-50/70 dark:bg-[#1c2944]/60 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-slate-900 dark:text-[#f4f7ff] flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    <span>Tài khoản Phụ huynh liên kết</span>
                  </h4>
                  {!profile?.linked_account && canManageUsers && (
                    <button
                      type="button"
                      onClick={() => setIsCreateAccountOpen(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Tạo tài khoản nhanh</span>
                    </button>
                  )}
                </div>

                {loadingProfile ? (
                  <p className="text-slate-400">Đang kiểm tra tài khoản liên kết...</p>
                ) : profile?.linked_account ? (
                  <div className="flex items-center justify-between bg-white dark:bg-[#151e34] p-3 rounded-xl border border-slate-200 dark:border-[#30415f]">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-[#f4f7ff]">
                        {profile.linked_account.full_name}{' '}
                        <span className="font-mono text-blue-600 dark:text-[#8fa9ff]">
                          (@{profile.linked_account.username})
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {profile.linked_account.email || 'Không có email'}
                        {profile.linked_account.last_login
                          ? ` • Đăng nhập gần nhất: ${formatDate(profile.linked_account.last_login)}`
                          : ' • Chưa đăng nhập'}
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        profile.linked_account.is_active
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                      }`}
                    >
                      {profile.linked_account.is_active ? 'Đang hoạt động' : 'Đã khóa'}
                    </span>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500 dark:text-[#9fb0cc] italic">
                    Chưa có tài khoản Phụ huynh nào liên kết với học sinh này.
                  </p>
                )}
              </div>
            )}

            {/* Notes */}
            <div className="space-y-1">
              <span className="text-slate-400 font-semibold">Ghi chú hồ sơ</span>
              <p className="p-3 rounded-2xl bg-slate-50 dark:bg-[#1c2944] text-slate-700 dark:text-[#dbe5f5]">
                {viewingStudent.notes || 'Không có ghi chú.'}
              </p>
            </div>
          </div>
        )}

        {viewingStudent && activeTab === 'classes' && (
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-slate-900 dark:text-[#f4f7ff]">Lớp đang theo học</h4>
              </div>
              {(() => {
                const activeClasses = (viewingStudent.class_ids || [])
                  .map((cid) => classMap.get(cid))
                  .filter((c): c is ClassItem => !!c && !c.deleted_at);
                if (activeClasses.length === 0) {
                  return (
                    <div className="p-4 text-center rounded-2xl bg-slate-50 dark:bg-[#1c2944]/60 text-slate-400 italic">
                      Học sinh hiện chưa tham gia lớp học nào.
                    </div>
                  );
                }
                return (
                  <div className="space-y-2">
                    {activeClasses.map((cls) => {
                      const clsTeachers = getTeachersForClass(cls);
                      return (
                        <div
                          key={cls.id}
                          className="p-3 rounded-2xl border border-slate-200 dark:border-[#30415f] bg-white dark:bg-[#1c2944]/70 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-blue-600 dark:text-[#8fa9ff] truncate">
                              {formatClassName(cls.name)}
                              <span className="ml-2 font-mono text-[10px] text-slate-400">{cls.code}</span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-[#9fb0cc] mt-0.5">
                              GV: {clsTeachers.length > 0 ? clsTeachers.map((t) => t.full_name).join(', ') : 'Chưa phân công'}
                            </div>
                          </div>
                          {onTransferClass && (
                            <button
                              type="button"
                              onClick={() => onTransferClass(viewingStudent, cls.id)}
                              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-bold text-[11px] cursor-pointer"
                            >
                              <ArrowRightLeft className="w-3 h-3" />
                              <span>Chuyển lớp</span>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            {/* Enrollment & Transfer History */}
            <div className="space-y-2">
              <h4 className="font-bold text-slate-900 dark:text-[#f4f7ff]">Lịch sử ghi danh & chuyển lớp</h4>
              {loadingProfile ? (
                <div className="p-6 text-center text-slate-400">Đang tải lịch sử lớp học...</div>
              ) : !profile || profile.class_history.length === 0 ? (
                <div className="p-4 text-center rounded-2xl bg-slate-50 dark:bg-[#1c2944]/60 text-slate-400 italic">
                  Chưa có dữ liệu lịch sử lớp học.
                </div>
              ) : (
                <div className="border border-slate-200 dark:border-[#30415f] rounded-2xl overflow-hidden divide-y divide-slate-100 dark:divide-[#30415f]">
                  {profile.class_history.map((item, index) => (
                    <div
                      key={`${item.class_id}-${index}`}
                      className="p-3 bg-white dark:bg-[#151e34] flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-[#f4f7ff] truncate">
                          {formatClassName(item.class_name)}
                          <span className="ml-1.5 font-mono text-[10px] text-slate-400">{item.class_code}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-[#9fb0cc] mt-0.5">
                          Vào lớp: {item.joined_at ? formatDate(item.joined_at) : '—'}
                          {item.left_at ? ` • Rời lớp: ${formatDate(item.left_at)}` : ''}
                        </div>
                      </div>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                          item.membership_status === 'active'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-[#1c2944] dark:text-[#9fb0cc]'
                        }`}
                      >
                        {item.membership_status === 'active' ? 'Đang học' : 'Đã rời lớp'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {viewingStudent && activeTab === 'attendance' && (
          <div className="space-y-4">
            {loadingProfile ? (
              <div className="p-8 text-center text-slate-400">Đang tải thống kê chuyên cần...</div>
            ) : profile ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50">
                    <div className="text-[10px] font-bold uppercase text-emerald-600">Có mặt</div>
                    <div className="text-lg font-black text-emerald-700 dark:text-emerald-300">
                      {profile.attendance_stats.present}
                    </div>
                  </div>
                  <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50">
                    <div className="text-[10px] font-bold uppercase text-amber-600">Đi muộn</div>
                    <div className="text-lg font-black text-amber-700 dark:text-amber-300">
                      {profile.attendance_stats.late}
                    </div>
                  </div>
                  <div className="p-3 rounded-2xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900/50">
                    <div className="text-[10px] font-bold uppercase text-sky-600">Có phép</div>
                    <div className="text-lg font-black text-sky-700 dark:text-sky-300">
                      {profile.attendance_stats.excused}
                    </div>
                  </div>
                  <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50">
                    <div className="text-[10px] font-bold uppercase text-rose-600">Vắng</div>
                    <div className="text-lg font-black text-rose-700 dark:text-rose-300">
                      {profile.attendance_stats.absent}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="font-bold text-slate-900 dark:text-[#f4f7ff] flex items-center gap-1.5">
                    <CalendarCheck className="w-4 h-4 text-blue-600 dark:text-[#8fa9ff]" />
                    <span>30 buổi điểm danh gần nhất</span>
                  </h4>
                  {profile.recent_attendance.length === 0 ? (
                    <div className="p-6 text-center rounded-2xl bg-slate-50 dark:bg-[#1c2944]/60 text-slate-400 italic">
                      Chưa có bản ghi điểm danh nào.
                    </div>
                  ) : (
                    <div className="border border-slate-200 dark:border-[#30415f] rounded-2xl overflow-hidden divide-y divide-slate-100 dark:divide-[#30415f]">
                      {profile.recent_attendance.map((rec) => {
                        const badge = ATTENDANCE_LABELS[rec.status] || {
                          label: rec.status,
                          cls: 'bg-slate-100 text-slate-700',
                        };
                        return (
                          <div
                            key={`${rec.lesson_id}-${rec.date}`}
                            className="p-3 bg-white dark:bg-[#151e34] flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 dark:text-[#f4f7ff] truncate">
                                {formatClassName(rec.class_name)}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-[#9fb0cc]">
                                {formatDate(rec.date)}
                                {rec.start_time ? ` • ${rec.start_time}–${rec.end_time || ''}` : ''}
                                {rec.notes ? ` • ${rec.notes}` : ''}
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
              </>
            ) : (
              <div className="p-6 text-center text-slate-400">Không tải được dữ liệu chuyên cần.</div>
            )}
          </div>
        )}

        {viewingStudent && activeTab === 'tuition' && canViewFinancial && (
          <div className="space-y-4">
            {profile?.financial_summary && (
              <div className="grid grid-cols-3 gap-2.5">
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#30415f]">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Tổng phải thu</div>
                  <div className="text-sm font-black text-slate-900 dark:text-[#f4f7ff] mt-0.5">
                    {formatCurrency(profile.financial_summary.total_due)}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50">
                  <div className="text-[10px] font-bold uppercase text-emerald-600">Đã thu</div>
                  <div className="text-sm font-black text-emerald-700 dark:text-emerald-300 mt-0.5">
                    {formatCurrency(profile.financial_summary.total_paid)}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50">
                  <div className="text-[10px] font-bold uppercase text-rose-600">Còn nợ</div>
                  <div className="text-sm font-black text-rose-700 dark:text-rose-300 mt-0.5">
                    {formatCurrency(profile.financial_summary.total_debt)}
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <h4 className="font-bold text-slate-900 dark:text-[#f4f7ff] flex items-center gap-1.5">
                <CreditCard className="w-4 h-4 text-blue-600 dark:text-[#8fa9ff]" />
                <span>Lịch sử hóa đơn học phí ({invoices.length})</span>
              </h4>

              {loadingInvoices ? (
                <div className="p-6 text-center text-slate-400">Đang tải hóa đơn học phí...</div>
              ) : invoices.length === 0 ? (
                <div className="p-6 text-center rounded-2xl bg-slate-50 dark:bg-[#1c2944]/60 text-slate-400 italic">
                  Học sinh chưa có hóa đơn học phí nào.
                </div>
              ) : (
                <div className="border border-slate-200 dark:border-[#30415f] rounded-2xl overflow-hidden divide-y divide-slate-100 dark:divide-[#30415f]">
                  {invoices.map((inv) => {
                    const cls = classMap.get(inv.class_id);
                    const badge = INVOICE_STATUS_LABELS[inv.status] || {
                      label: inv.status,
                      cls: 'bg-slate-100 text-slate-700',
                    };
                    return (
                      <div
                        key={inv.id}
                        className="p-3 bg-white dark:bg-[#151e34] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 dark:text-[#f4f7ff] truncate">
                            Kỳ {inv.period} {cls ? `• ${formatClassName(cls.name)}` : ''}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-[#9fb0cc] mt-0.5">
                            Phải thu: <strong>{formatCurrency(inv.total_due)}</strong> • Đã đóng:{' '}
                            <strong>{formatCurrency(inv.total_paid)}</strong>
                            {inv.remaining > 0 && (
                              <span className="text-rose-600 dark:text-rose-400">
                                {' '}
                                • Còn nợ: {formatCurrency(inv.remaining)}
                              </span>
                            )}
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

      {viewingStudent && canManageUsers && (
        <QuickCreateAccountModal
          isOpen={isCreateAccountOpen}
          onClose={() => setIsCreateAccountOpen(false)}
          role="parent"
          targetId={viewingStudent.id}
          targetCode={viewingStudent.code}
          defaultFullName={viewingStudent.full_name}
          defaultEmail={viewingStudent.email}
          onCreated={() => void loadProfile(viewingStudent.id)}
        />
      )}
    </>
  );
};
