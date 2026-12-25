import React, { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Clock, GraduationCap, ShieldCheck, UserPlus } from 'lucide-react';
import { api } from '../../../api/client';
import { Drawer } from '../../../components/Drawer';
import { QuickCreateAccountModal } from '../../../components/QuickCreateAccountModal';
import { useAuth } from '../../../context/useAuth';
import { Teacher, TeacherProfile } from '../../../types';
import { formatClassName, formatCurrency, formatDate } from '../../../utils/formatters';
import { hasPermission } from '../../../utils/permissions';
import { formatVndPreview } from '../../../utils/vietnameseSearch';

interface TeacherDetailModalProps {
  teacher: Teacher | null;
  onClose: () => void;
  onEdit?: (teacher: Teacher) => void;
  statusBadges: Record<string, { label: string; class: string }>;
}

export const TeacherDetailModal: React.FC<TeacherDetailModalProps> = ({
  teacher: viewingTeacher,
  onClose,
  onEdit,
  statusBadges,
}) => {
  const { user } = useAuth();
  const canManageUsers = hasPermission(user, 'MANAGE_USERS');
  const canViewUsers = hasPermission(user, 'VIEW_USERS') || canManageUsers;

  const [activeTab, setActiveTab] = useState<'overview' | 'classes' | 'schedule'>('overview');
  const [profile, setProfile] = useState<TeacherProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [isCreateAccountOpen, setIsCreateAccountOpen] = useState(false);

  const loadProfile = useCallback(async (teacherId: number) => {
    setLoadingProfile(true);
    try {
      const data = await api.teachers.getProfile(teacherId);
      setProfile(data);
    } catch {
      setProfile(null);
    } finally {
      setLoadingProfile(false);
    }
  }, []);

  useEffect(() => {
    if (!viewingTeacher) {
      setProfile(null);
      setActiveTab('overview');
      return;
    }
    setActiveTab('overview');
    void loadProfile(viewingTeacher.id);
  }, [viewingTeacher, loadProfile]);

  const hoursThisMonth = profile
    ? (profile.monthly_teaching_stats.total_minutes / 60).toFixed(1).replace(/\.0$/, '')
    : '0';

  return (
    <>
      <Drawer
        isOpen={viewingTeacher !== null}
        onClose={onClose}
        title={viewingTeacher?.full_name || ''}
        subtitle={
          viewingTeacher && (
            <>
              <span className="font-mono">{viewingTeacher.code}</span>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                  statusBadges[viewingTeacher.status]?.class || 'bg-slate-100 text-slate-800'
                }`}
              >
                {statusBadges[viewingTeacher.status]?.label || viewingTeacher.status}
              </span>
            </>
          )
        }
        headerLeading={
          viewingTeacher && (
            <div
              className="w-11 h-11 rounded-2xl flex items-center justify-center text-white font-black text-base shrink-0 shadow-xs"
              style={{ backgroundColor: viewingTeacher.calendar_color || '#2563EB' }}
            >
              {viewingTeacher.full_name?.charAt(0) || 'G'}
            </div>
          )
        }
        tabs={[
          { id: 'overview', label: 'Tổng quan' },
          { id: 'classes', label: 'Lớp phụ trách', badge: profile?.classes.length },
          { id: 'schedule', label: 'Lịch dạy & Giờ dạy', badge: profile?.upcoming_lessons.length },
        ]}
        activeTab={activeTab}
        onTabChange={(id) => setActiveTab(id as typeof activeTab)}
        footer={
          viewingTeacher && (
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
                    onEdit(viewingTeacher);
                  }}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  Chỉnh sửa giáo viên
                </button>
              )}
            </>
          )
        }
      >
        {viewingTeacher && activeTab === 'overview' && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2.5">
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#1c2944]/75 border border-slate-100 dark:border-[#30415f]">
                <div className="text-[10px] font-bold uppercase text-slate-400">Lớp phụ trách</div>
                <div className="text-lg font-black text-slate-900 dark:text-[#f4f7ff] mt-0.5">
                  {loadingProfile ? '…' : profile?.classes.length ?? 0}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#1c2944]/75 border border-slate-100 dark:border-[#30415f]">
                <div className="text-[10px] font-bold uppercase text-slate-400">Giờ dạy tháng</div>
                <div className="text-lg font-black text-blue-600 dark:text-[#8fa9ff] mt-0.5">
                  {loadingProfile ? '…' : `${hoursThisMonth}h`}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#1c2944]/75 border border-slate-100 dark:border-[#30415f]">
                <div className="text-[10px] font-bold uppercase text-slate-400">
                  {profile?.monthly_teaching_stats.estimated_pay != null ? 'Ước tính tháng' : 'Buổi tháng này'}
                </div>
                <div className="text-sm font-black text-emerald-600 dark:text-emerald-400 mt-1 truncate">
                  {loadingProfile
                    ? '…'
                    : profile?.monthly_teaching_stats.estimated_pay != null
                      ? formatCurrency(profile.monthly_teaching_stats.estimated_pay)
                      : `${profile?.monthly_teaching_stats.lesson_count ?? 0} buổi`}
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-[#30415f] divide-y divide-slate-100 dark:divide-[#30415f] overflow-hidden">
              {[
                ['Số điện thoại', viewingTeacher.phone || 'Chưa có'],
                ['Email', viewingTeacher.email || 'Chưa có'],
                ['Ngày sinh', viewingTeacher.birthday ? formatDate(viewingTeacher.birthday) : 'Chưa cập nhật'],
                [
                  'Hình thức dạy',
                  viewingTeacher.teaching_mode === 'both'
                    ? 'Online & Offline'
                    : viewingTeacher.teaching_mode === 'online'
                      ? 'Chỉ Online'
                      : viewingTeacher.teaching_mode === 'offline'
                        ? 'Chỉ Offline'
                        : 'Chưa cập nhật',
                ],
                ...(viewingTeacher.hourly_rate !== null && viewingTeacher.hourly_rate !== undefined
                  ? [['Mức lương giờ', `${formatVndPreview(viewingTeacher.hourly_rate) || viewingTeacher.hourly_rate} / giờ`]]
                  : []),
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4 px-4 py-2.5 bg-white dark:bg-[#151e34]">
                  <span className="text-slate-400">{label}</span>
                  <span className="font-semibold text-slate-900 dark:text-[#f4f7ff]">{value}</span>
                </div>
              ))}
            </div>

            {canViewUsers && (
              <div className="p-4 rounded-2xl border border-slate-200 dark:border-[#30415f] bg-slate-50/70 dark:bg-[#1c2944]/60 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-slate-900 dark:text-[#f4f7ff] flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    <span>Tài khoản đăng nhập Giáo viên</span>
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
                  <p className="text-slate-400">Đang kiểm tra tài khoản...</p>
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
                    Giáo viên này chưa có tài khoản đăng nhập hệ thống.
                  </p>
                )}
              </div>
            )}

            <div className="space-y-1">
              <span className="text-slate-400 font-semibold">Ghi chú chuyên môn</span>
              <p className="p-3 bg-slate-50 dark:bg-[#1c2944] rounded-2xl text-slate-700 dark:text-[#dbe5f5]">
                {viewingTeacher.notes || 'Không có ghi chú.'}
              </p>
            </div>
          </div>
        )}

        {viewingTeacher && activeTab === 'classes' && (
          <div className="space-y-2.5">
            <h4 className="font-bold text-slate-900 dark:text-[#f4f7ff] flex items-center gap-1.5">
              <GraduationCap className="w-4 h-4 text-blue-600 dark:text-[#8fa9ff]" />
              <span>Các lớp đang phụ trách ({profile?.classes.length ?? 0})</span>
            </h4>
            {loadingProfile ? (
              <div className="p-6 text-center text-slate-400">Đang tải danh sách lớp...</div>
            ) : !profile || profile.classes.length === 0 ? (
              <div className="p-6 text-center rounded-2xl bg-slate-50 dark:bg-[#1c2944]/60 text-slate-400 italic">
                Giáo viên chưa được phân công lớp nào.
              </div>
            ) : (
              <div className="border border-slate-200 dark:border-[#30415f] rounded-2xl overflow-hidden divide-y divide-slate-100 dark:divide-[#30415f]">
                {profile.classes.map((cls) => (
                  <div
                    key={cls.id}
                    className="p-3 bg-white dark:bg-[#151e34] flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-bold text-slate-900 dark:text-[#f4f7ff]">
                        {formatClassName(cls.name)}
                        <span className="ml-2 font-mono text-[10px] text-slate-400">{cls.code}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-[#9fb0cc]">
                        {cls.location || (cls.mode === 'online' ? 'Online' : 'Chưa cập nhật phòng')}
                      </div>
                    </div>
                    <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 dark:bg-[#1c2944] text-blue-700 dark:text-[#b0c1ff] shrink-0">
                      {cls.student_count}
                      {cls.max_students != null ? `/${cls.max_students}` : ''} HS
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {viewingTeacher && activeTab === 'schedule' && (
          <div className="space-y-4">
            {profile && (
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#1c2944]/75 border border-slate-200 dark:border-[#30415f] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Clock className="w-5 h-5 text-blue-600 dark:text-[#8fa9ff]" />
                  <div>
                    <div className="font-bold text-slate-900 dark:text-[#f4f7ff]">
                      Thống kê giảng dạy kỳ {profile.monthly_teaching_stats.month}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-[#9fb0cc]">
                      {profile.monthly_teaching_stats.lesson_count} buổi ({profile.monthly_teaching_stats.completed_count}{' '}
                      đã hoàn thành) • {hoursThisMonth} giờ
                    </div>
                  </div>
                </div>
                {profile.monthly_teaching_stats.estimated_pay != null && (
                  <div className="text-right">
                    <div className="text-[10px] font-bold uppercase text-slate-400">Ước tính thù lao</div>
                    <div className="text-base font-black text-emerald-600 dark:text-emerald-400">
                      {formatCurrency(profile.monthly_teaching_stats.estimated_pay)}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2">
              <h4 className="font-bold text-slate-900 dark:text-[#f4f7ff] flex items-center gap-1.5">
                <CalendarDays className="w-4 h-4 text-blue-600 dark:text-[#8fa9ff]" />
                <span>Lịch dạy sắp tới (14 ngày tới)</span>
              </h4>
              {loadingProfile ? (
                <div className="p-6 text-center text-slate-400">Đang tải lịch dạy...</div>
              ) : !profile || profile.upcoming_lessons.length === 0 ? (
                <div className="p-6 text-center rounded-2xl bg-slate-50 dark:bg-[#1c2944]/60 text-slate-400 italic">
                  Không có buổi dạy nào trong 14 ngày tới.
                </div>
              ) : (
                <div className="border border-slate-200 dark:border-[#30415f] rounded-2xl overflow-hidden divide-y divide-slate-100 dark:divide-[#30415f]">
                  {profile.upcoming_lessons.map((l) => (
                    <div key={l.id} className="p-3 bg-white dark:bg-[#151e34] flex items-center justify-between gap-3">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-[#f4f7ff]">
                          {formatClassName(l.class_name)}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-[#9fb0cc]">
                          {formatDate(l.date)} • {l.start_time || ''}–{l.end_time || ''}
                          {l.location ? ` • ${l.location}` : ''}
                        </div>
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300 shrink-0">
                        {l.status === 'completed' ? 'Đã dạy' : 'Dự kiến'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>

      {viewingTeacher && canManageUsers && (
        <QuickCreateAccountModal
          isOpen={isCreateAccountOpen}
          onClose={() => setIsCreateAccountOpen(false)}
          role="teacher"
          targetId={viewingTeacher.id}
          targetCode={viewingTeacher.code}
          defaultFullName={viewingTeacher.full_name}
          defaultEmail={viewingTeacher.email}
          onCreated={() => void loadProfile(viewingTeacher.id)}
        />
      )}
    </>
  );
};
