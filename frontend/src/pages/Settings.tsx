import React, { useMemo, useState } from 'react';
import {
  Activity,
  Archive,
  Building2,
  ChevronRight,
  Database,
  DatabaseZap,
  Folder,
  LockKeyhole,
  MonitorCog,
  Moon,
  Palette,
  Settings as SettingsIcon,
  Sun,
} from 'lucide-react';
import { useTheme } from '../context/useTheme';
import { usePermissions } from '../utils/permissions';
import { DataManagementModal } from '../components/DataManagementModal';
import { DataTransferPanel } from '../components/DataTransferPanel';
import { OrganizationSettingsForm } from '../features/settings/OrganizationSettingsForm';
import { DiagnosticsSection } from '../features/settings/DiagnosticsSection';
import { AccountSecuritySection } from '../features/settings/AccountSecuritySection';

type SettingsSection =
  | 'organization'
  | 'appearance'
  | 'database'
  | 'diagnostics'
  | 'transfer'
  | 'security'
  | 'period-data';

export const SettingsPage: React.FC = () => {
  const { theme, setTheme } = useTheme();
  const { user, can, canAny, canAll } = usePermissions();
  const [showDataManagement, setShowDataManagement] = useState(false);

  const canViewSystem = can('VIEW_SYSTEM');
  const canEditOrganization =
    user?.role === 'admin' && canViewSystem && canAny(['MANAGE_DATA', 'MANAGE_TUITION']);
  const canManageData = user?.role === 'admin' && can('MANAGE_DATA');
  const canManagePeriodData = user?.role === 'admin' && canAll(['VIEW_FINANCIAL', 'MANAGE_TUITION']);

  const allowedSections = useMemo<SettingsSection[]>(() => {
    const sections: SettingsSection[] = [];
    if (canViewSystem) sections.push('organization');
    sections.push('appearance', 'security');
    if (canViewSystem) sections.push('database', 'diagnostics');
    if (canManageData) sections.push('transfer');
    if (canManagePeriodData) sections.push('period-data');
    return sections;
  }, [canManageData, canManagePeriodData, canViewSystem]);

  const [selectedSection, setSelectedSection] = useState<SettingsSection>(() =>
    canViewSystem ? 'organization' : 'security',
  );

  const activeSettingsSection: SettingsSection = allowedSections.includes(selectedSection)
    ? selectedSection
    : allowedSections[0];

  const selectSettingsSection = (section: SettingsSection) => {
    setSelectedSection(section);
    window.requestAnimationFrame(() => {
      document.getElementById('settings-content')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const navigationItemClass = (section: SettingsSection) =>
    `flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition cursor-pointer ${
      activeSettingsSection === section
        ? 'bg-blue-50 text-blue-700 dark:bg-[#203452] dark:text-blue-300'
        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-[#aab8d0] dark:hover:bg-[#202a3d] dark:hover:text-slate-100'
    }`;

  const showOperationsGroup = canViewSystem || canManageData;

  return (
    <div className="max-w-6xl space-y-6">
      <div>
        <h1 className="text-xl font-black text-slate-900 dark:text-indigo-50 flex items-center gap-2">
          <SettingsIcon className="w-5 h-5 text-blue-600" />
          {canViewSystem ? 'Cài đặt hệ thống' : 'Cài đặt & Bảo mật tài khoản'}
        </h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-[#aab8d0]">
          {canViewSystem
            ? 'Quản lý cấu hình theo từng nhóm để tìm nhanh và thao tác an toàn hơn.'
            : 'Tùy chỉnh giao diện, đổi mật khẩu và thiết lập xác thực 2 bước cho tài khoản của bạn.'}
        </p>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs dark:border-[#34415e] dark:bg-[#141a28] lg:sticky lg:top-4">
          <div className="flex items-center gap-2 border-b border-slate-100 px-2 pb-3 dark:border-[#34415e]">
            <Folder className="h-4 w-4 text-blue-600" />
            <div>
              <p className="text-xs font-bold text-slate-900 dark:text-indigo-50">Danh mục cài đặt</p>
              <p className="text-[10px] text-slate-500 dark:text-[#8fa0bb]">Chọn một mục để đi nhanh</p>
            </div>
          </div>

          <nav aria-label="Danh mục cài đặt" className="mt-3 space-y-3">
            <div>
              <div className="flex items-center gap-2 px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-[#71819d]">
                <Folder className="h-3.5 w-3.5" /> Nền tảng
              </div>
              <div className="mt-1 ml-2 border-l border-slate-200 pl-2 dark:border-[#34415e]">
                {canViewSystem && (
                  <button
                    type="button"
                    onClick={() => selectSettingsSection('organization')}
                    className={navigationItemClass('organization')}
                  >
                    <Building2 className="h-3.5 w-3.5" /> Thông tin đơn vị
                    {activeSettingsSection === 'organization' && <ChevronRight className="ml-auto h-3.5 w-3.5" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => selectSettingsSection('appearance')}
                  className={navigationItemClass('appearance')}
                >
                  <MonitorCog className="h-3.5 w-3.5" /> Giao diện &amp; chủ đề
                  {activeSettingsSection === 'appearance' && <ChevronRight className="ml-auto h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            {showOperationsGroup && (
              <div>
                <div className="flex items-center gap-2 px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-[#71819d]">
                  <Folder className="h-3.5 w-3.5" /> Vận hành
                </div>
                <div className="mt-1 ml-2 border-l border-slate-200 pl-2 dark:border-[#34415e]">
                  {canViewSystem && (
                    <>
                      <button
                        type="button"
                        onClick={() => selectSettingsSection('database')}
                        className={navigationItemClass('database')}
                      >
                        <Database className="h-3.5 w-3.5" /> Cơ sở dữ liệu
                        {activeSettingsSection === 'database' && <ChevronRight className="ml-auto h-3.5 w-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => selectSettingsSection('diagnostics')}
                        className={navigationItemClass('diagnostics')}
                      >
                        <Activity className="h-3.5 w-3.5" /> Chẩn đoán hệ thống
                        {activeSettingsSection === 'diagnostics' && <ChevronRight className="ml-auto h-3.5 w-3.5" />}
                      </button>
                    </>
                  )}
                  {canManageData && (
                    <button
                      type="button"
                      onClick={() => selectSettingsSection('transfer')}
                      className={navigationItemClass('transfer')}
                    >
                      <DatabaseZap className="h-3.5 w-3.5" /> Nhập &amp; xuất dữ liệu
                      {activeSettingsSection === 'transfer' && <ChevronRight className="ml-auto h-3.5 w-3.5" />}
                    </button>
                  )}
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center gap-2 px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-[#71819d]">
                <Folder className="h-3.5 w-3.5" /> Tài khoản &amp; dữ liệu
              </div>
              <div className="mt-1 ml-2 border-l border-slate-200 pl-2 dark:border-[#34415e]">
                <button
                  type="button"
                  onClick={() => selectSettingsSection('security')}
                  className={navigationItemClass('security')}
                >
                  <LockKeyhole className="h-3.5 w-3.5" /> Bảo mật tài khoản
                  {activeSettingsSection === 'security' && <ChevronRight className="ml-auto h-3.5 w-3.5" />}
                </button>
                {canManagePeriodData && (
                  <button
                    type="button"
                    onClick={() => selectSettingsSection('period-data')}
                    className={navigationItemClass('period-data')}
                  >
                    <Archive className="h-3.5 w-3.5" /> Quản lý dữ liệu kỳ học
                    {activeSettingsSection === 'period-data' && <ChevronRight className="ml-auto h-3.5 w-3.5" />}
                  </button>
                )}
              </div>
            </div>
          </nav>
        </aside>

        <div id="settings-content" className="min-w-0">
          {canViewSystem && activeSettingsSection === 'organization' && (
            <OrganizationSettingsForm canEdit={canEditOrganization} />
          )}

          {activeSettingsSection === 'appearance' && (
            <div
              id="settings-appearance"
              className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-3xl p-6 shadow-xs space-y-4"
            >
              <h3 className="text-sm font-bold text-slate-900 dark:text-indigo-50 flex items-center gap-2">
                <Palette className="w-4 h-4 text-blue-600" />
                Giao diện &amp; Chủ đề màu sắc (Light / Dark Mode)
              </h3>
              <p className="text-xs text-slate-500 dark:text-[#aab8d0]">
                Tùy chỉnh chế độ hiển thị phù hợp với môi trường làm việc của bạn.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  aria-pressed={theme === 'light'}
                  className={`w-full text-left p-4 rounded-2xl border-2 cursor-pointer transition flex items-center gap-3.5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#141a28] ${
                    theme === 'light'
                      ? 'border-blue-600 bg-blue-50/50 dark:bg-indigo-950/20 shadow-xs'
                      : 'border-slate-200 dark:border-[#34415e] hover:border-slate-300'
                  }`}
                >
                  <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center font-bold">
                    <Sun className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 dark:text-indigo-50">Giao diện Sáng (Light Mode)</h4>
                    <p className="text-[11px] text-slate-500 dark:text-[#9fb0cc] mt-0.5">
                      Nền trắng tinh gọn, độ tương phản cao ban ngày
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  aria-pressed={theme === 'dark'}
                  className={`w-full text-left p-4 rounded-2xl border-2 cursor-pointer transition flex items-center gap-3.5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#141a28] ${
                    theme === 'dark'
                      ? 'border-blue-600 bg-blue-50/50 dark:bg-indigo-950/20 shadow-xs'
                      : 'border-slate-200 dark:border-[#34415e] hover:border-slate-300'
                  }`}
                >
                  <div className="w-10 h-10 rounded-xl bg-slate-800 text-indigo-400 flex items-center justify-center font-bold">
                    <Moon className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 dark:text-indigo-50">Giao diện Tối (Dark Mode)</h4>
                    <p className="text-[11px] text-slate-500 dark:text-[#9fb0cc] mt-0.5">
                      Tông màu Graphite cân bằng, dịu mắt ban đêm
                    </p>
                  </div>
                </button>
              </div>
            </div>
          )}

          {canViewSystem && activeSettingsSection === 'database' && (
            <div
              id="settings-database"
              className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-3xl p-6 shadow-xs space-y-3"
            >
              <h3 className="text-sm font-bold text-slate-900 dark:text-indigo-50 flex items-center gap-2">
                <Database className="w-4 h-4 text-emerald-600" />
                Cơ sở dữ liệu &amp; Triển khai
              </h3>
              <p className="text-xs text-slate-600 dark:text-[#c0cbe0] leading-relaxed">
                Hiện tại đang lưu trữ trên <strong>SQLite 3</strong> (tại <code>edumanager.db</code>). Thiết kế chuẩn
                SQLAlchemy 2.0 cho phép nâng cấp lên <strong>PostgreSQL</strong> khi triển khai lên máy chủ cloud chỉ
                bằng cách thay đổi chuỗi kết nối <code>DATABASE_URL</code> trong file <code>.env</code>.
              </p>
            </div>
          )}

          {canViewSystem && activeSettingsSection === 'diagnostics' && (
            <DiagnosticsSection canManageData={canManageData} />
          )}

          {canManageData && activeSettingsSection === 'transfer' && (
            <section id="settings-transfer">
              <DataTransferPanel />
            </section>
          )}

          {activeSettingsSection === 'security' && <AccountSecuritySection />}

          {canManagePeriodData && activeSettingsSection === 'period-data' && (
            <div
              id="settings-period-data"
              className="scroll-mt-6 bg-white dark:bg-[#141a28] border border-blue-200 dark:border-indigo-900/60 rounded-3xl p-6 shadow-xs space-y-4"
            >
              <div className="flex items-start justify-between">
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-blue-700 dark:text-indigo-300 flex items-center gap-2">
                    <Archive className="w-4 h-4 text-blue-600" />
                    Quản lý dữ liệu kỳ học (Chỉ Quản trị viên)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-[#aab8d0] leading-relaxed max-w-2xl">
                    Lưu trữ dữ liệu theo từng kỳ học để chuẩn bị cho chu kỳ hoạt động mới. Dữ liệu được ẩn khỏi màn hình
                    đang hoạt động và vẫn có thể khôi phục khi cần.
                  </p>
                </div>
              </div>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setShowDataManagement(true)}
                  className="flex items-center gap-2 px-4 py-2.5 bg-blue-50 hover:bg-blue-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/50 text-blue-700 dark:text-indigo-300 border border-blue-200 dark:border-indigo-800 rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
                >
                  <Archive className="w-4 h-4 text-blue-600 dark:text-indigo-300" />
                  <span>Quản lý dữ liệu kỳ học</span>
                </button>
              </div>
            </div>
          )}

          {canManagePeriodData && (
            <DataManagementModal isOpen={showDataManagement} onClose={() => setShowDataManagement(false)} />
          )}
        </div>
      </div>
    </div>
  );
};
