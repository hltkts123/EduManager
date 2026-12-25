import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, CircleAlert, RefreshCw, Save } from 'lucide-react';
import { api } from '../../api/client';
import { useToast } from '../../components/useToast';

interface OrganizationSettingsFormProps {
  canEdit: boolean;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[0-9+\s().-]{7,20}$/;
const BANK_ACCOUNT_RE = /^[0-9A-Za-z\s-]{6,34}$/;

export const OrganizationSettingsForm: React.FC<OrganizationSettingsFormProps> = ({ canEdit }) => {
  const { toast } = useToast();
  const mountedRef = useRef(true);

  const [centerName, setCenterName] = useState('Trung tâm EduManager');
  const [hotline, setHotline] = useState('');
  const [address, setAddress] = useState('');
  const [email, setEmail] = useState('');
  const [defaultCurrency, setDefaultCurrency] = useState('VND');
  const [bankName, setBankName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankAccountHolder, setBankAccountHolder] = useState('');
  const [transferSyntax, setTransferSyntax] = useState('[Mã HS] [Họ tên] HP [Kỳ]');

  const [loadingOrg, setLoadingOrg] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingOrg, setSavingOrg] = useState(false);
  const [backupReady, setBackupReady] = useState<boolean | null>(null);

  const loadOrganization = useCallback(async () => {
    try {
      setLoadingOrg(true);
      setLoadError(null);
      const [org, diag] = await Promise.all([
        api.settings.getOrganization(),
        api.system.diagnostics().catch(() => null),
      ]);
      if (!mountedRef.current) return;
      setCenterName(org.center_name || 'Trung tâm EduManager');
      setHotline(org.hotline || '');
      setAddress(org.address || '');
      setEmail(org.email || '');
      setDefaultCurrency(org.default_currency || 'VND');
      setBankName(org.bank_name || '');
      setBankAccountNumber(org.bank_account_number || '');
      setBankAccountHolder(org.bank_account_holder || '');
      setTransferSyntax(org.transfer_syntax || '[Mã HS] [Họ tên] HP [Kỳ]');
      if (diag?.storage) {
        setBackupReady(Boolean((diag.storage.backup_count || 0) > 0 && !diag.storage.backup_stale));
      }
    } catch (error: any) {
      if (mountedRef.current) {
        const msg = error?.message || 'Không thể tải cấu hình trung tâm.';
        setLoadError(msg);
        toast(msg, 'error');
      }
    } finally {
      if (mountedRef.current) setLoadingOrg(false);
    }
  }, [toast]);

  useEffect(() => {
    mountedRef.current = true;
    void loadOrganization();
    return () => {
      mountedRef.current = false;
    };
  }, [loadOrganization]);

  const formDisabled = loadingOrg || Boolean(loadError) || !canEdit;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formDisabled || savingOrg) return;

    const cleanName = centerName.trim();
    const cleanEmail = email.trim();
    const cleanHotline = hotline.trim();
    const cleanBankAccount = bankAccountNumber.trim();

    if (!cleanName) {
      toast('Tên trung tâm không được để trống.', 'error');
      return;
    }
    if (cleanEmail && !EMAIL_RE.test(cleanEmail)) {
      toast('Địa chỉ email liên hệ không hợp lệ.', 'error');
      return;
    }
    if (cleanHotline && !PHONE_RE.test(cleanHotline)) {
      toast('Số điện thoại Hotline không hợp lệ (7–20 ký tự số).', 'error');
      return;
    }
    if (cleanBankAccount && !BANK_ACCOUNT_RE.test(cleanBankAccount)) {
      toast('Số tài khoản ngân hàng không hợp lệ (6–34 ký tự chữ/số).', 'error');
      return;
    }

    try {
      setSavingOrg(true);
      const saved = await api.settings.updateOrganization({
        center_name: cleanName,
        hotline: cleanHotline || null,
        address: address.trim() || null,
        email: cleanEmail || null,
        default_currency: defaultCurrency,
        bank_name: bankName.trim() || null,
        bank_account_number: cleanBankAccount || null,
        bank_account_holder: bankAccountHolder.trim() || null,
        transfer_syntax: transferSyntax.trim() || '[Mã HS] [Họ tên] HP [Kỳ]',
      });
      if (!mountedRef.current) return;
      setCenterName(saved.center_name);
      setHotline(saved.hotline || '');
      setAddress(saved.address || '');
      setEmail(saved.email || '');
      setDefaultCurrency(saved.default_currency || 'VND');
      setBankName(saved.bank_name || '');
      setBankAccountNumber(saved.bank_account_number || '');
      setBankAccountHolder(saved.bank_account_holder || '');
      setTransferSyntax(saved.transfer_syntax || '[Mã HS] [Họ tên] HP [Kỳ]');
      toast('Đã lưu cấu hình trung tâm thành công!', 'success');
    } catch (error: any) {
      if (mountedRef.current) {
        toast(error.message || 'Không thể lưu cấu hình trung tâm.', 'error');
      }
    } finally {
      if (mountedRef.current) setSavingOrg(false);
    }
  };

  return (
    <form
      id="settings-organization"
      onSubmit={(e) => void handleSave(e)}
      className="bg-white dark:bg-[#141a28] border border-slate-200 dark:border-[#34415e] rounded-3xl p-6 shadow-xs space-y-5"
    >
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#34415e] pb-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-indigo-50">Thông tin đơn vị</h3>
        {loadingOrg && <span className="text-[11px] text-slate-400">Đang tải...</span>}
      </div>

      {/* Onboarding Deployment Readiness Checklist */}
      {!loadingOrg && !loadError && (
        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-[#34415e] dark:bg-[#202a3d]/55">
          <div className="mb-2 font-bold text-slate-800 dark:text-slate-100">
            Tiến độ sẵn sàng triển khai trung tâm
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {[
              {
                label: 'Tên trung tâm & Hotline riêng',
                ok: Boolean(centerName.trim() && centerName.trim() !== 'Trung tâm EduManager' && hotline.trim()),
                hint: 'Hiện trên phiếu thu & phiếu lương',
              },
              {
                label: 'Ngân hàng & STK nhận học phí',
                ok: Boolean(bankName.trim() && bankAccountNumber.trim()),
                hint: 'Dùng tạo mã VietQR học phí',
              },
              {
                label: 'Bản sao lưu dữ liệu gần nhất',
                ok: backupReady === true,
                hint: backupReady === false ? 'Mở mục Chẩn đoán → Sao lưu ngay' : 'Bảo vệ dữ liệu an toàn',
              },
            ].map((item) => (
              <div
                key={item.label}
                className={`flex items-start gap-2 rounded-xl border px-3 py-2 ${
                  item.ok
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-800/50 dark:bg-emerald-950/25 dark:text-emerald-200'
                    : 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-800/50 dark:bg-amber-950/25 dark:text-amber-200'
                }`}
              >
                {item.ok ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                )}
                <div>
                  <div className="font-bold">{item.label}</div>
                  <div className="text-[10px] opacity-80">{item.hint}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300"
        >
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{loadError} Biểu mẫu tạm khóa để tránh ghi đè dữ liệu.</span>
          </div>
          <button
            type="button"
            onClick={() => void loadOrganization()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Thử lại
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
        <div className="space-y-1.5 sm:col-span-2">
          <label htmlFor="org-center-name" className="block font-semibold text-slate-700 dark:text-[#c0cbe0]">
            Tên trung tâm / Cơ sở gia sư <span aria-hidden="true" className="text-rose-500">*</span>
          </label>
          <input
            id="org-center-name"
            name="center_name"
            type="text"
            required
            autoComplete="organization"
            value={centerName}
            onChange={(e) => setCenterName(e.target.value)}
            disabled={formDisabled}
            className="w-full p-2.5 bg-slate-50 dark:bg-[#202a3d] border border-slate-200 dark:border-[#405070] rounded-xl focus:outline-hidden disabled:opacity-60"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="org-hotline" className="block font-semibold text-slate-700 dark:text-[#c0cbe0]">
            Số điện thoại Hotline
          </label>
          <input
            id="org-hotline"
            name="hotline"
            type="tel"
            autoComplete="tel"
            value={hotline}
            onChange={(e) => setHotline(e.target.value)}
            disabled={formDisabled}
            placeholder="Ví dụ: 0912 345 678"
            className="w-full p-2.5 bg-slate-50 dark:bg-[#202a3d] border border-slate-200 dark:border-[#405070] rounded-xl focus:outline-hidden disabled:opacity-60"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="org-email" className="block font-semibold text-slate-700 dark:text-[#c0cbe0]">
            Email liên hệ
          </label>
          <input
            id="org-email"
            name="email"
            type="email"
            autoComplete="email"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={formDisabled}
            placeholder="contact@example.com"
            className="w-full p-2.5 bg-slate-50 dark:bg-[#202a3d] border border-slate-200 dark:border-[#405070] rounded-xl focus:outline-hidden disabled:opacity-60"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="org-currency" className="block font-semibold text-slate-700 dark:text-[#c0cbe0]">
            Đơn vị tiền tệ
          </label>
          <select
            id="org-currency"
            name="default_currency"
            value={defaultCurrency}
            onChange={(e) => setDefaultCurrency(e.target.value)}
            disabled={formDisabled}
            className="w-full p-2.5 bg-slate-50 dark:bg-[#202a3d] border border-slate-200 dark:border-[#405070] rounded-xl focus:outline-hidden disabled:opacity-60"
          >
            <option value="VND">VNĐ (Việt Nam Đồng)</option>
            <option value="USD">USD (Đô la Mỹ)</option>
          </select>
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <label htmlFor="org-address" className="block font-semibold text-slate-700 dark:text-[#c0cbe0]">
            Địa chỉ trung tâm
          </label>
          <input
            id="org-address"
            name="address"
            type="text"
            autoComplete="street-address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            disabled={formDisabled}
            placeholder="Số nhà, đường, quận/huyện, tỉnh/thành"
            className="w-full p-2.5 bg-slate-50 dark:bg-[#202a3d] border border-slate-200 dark:border-[#405070] rounded-xl focus:outline-hidden disabled:opacity-60"
          />
        </div>
      </div>

      <fieldset className="rounded-2xl border border-slate-200 dark:border-[#34415e] p-4 space-y-4">
        <legend className="px-2 text-xs font-bold text-slate-700 dark:text-[#c0cbe0]">
          Thông tin chuyển khoản học phí
        </legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="space-y-1.5">
            <label htmlFor="org-bank-name" className="block font-semibold text-slate-700 dark:text-[#c0cbe0]">
              Tên ngân hàng
            </label>
            <input
              id="org-bank-name"
              name="bank_name"
              type="text"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              disabled={formDisabled}
              placeholder="Ví dụ: Vietcombank, BIDV..."
              className="w-full p-2.5 bg-slate-50 dark:bg-[#202a3d] border border-slate-200 dark:border-[#405070] rounded-xl focus:outline-hidden disabled:opacity-60"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="org-bank-number" className="block font-semibold text-slate-700 dark:text-[#c0cbe0]">
              Số tài khoản
            </label>
            <input
              id="org-bank-number"
              name="bank_account_number"
              type="text"
              inputMode="numeric"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={bankAccountNumber}
              onChange={(e) => setBankAccountNumber(e.target.value)}
              disabled={formDisabled}
              placeholder="Nhập số tài khoản nhận học phí"
              className="w-full p-2.5 bg-slate-50 dark:bg-[#202a3d] border border-slate-200 dark:border-[#405070] rounded-xl focus:outline-hidden disabled:opacity-60"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="org-bank-holder" className="block font-semibold text-slate-700 dark:text-[#c0cbe0]">
              Chủ tài khoản
            </label>
            <input
              id="org-bank-holder"
              name="bank_account_holder"
              type="text"
              value={bankAccountHolder}
              onChange={(e) => setBankAccountHolder(e.target.value)}
              disabled={formDisabled}
              placeholder="Tên chủ tài khoản ngân hàng"
              className="w-full p-2.5 bg-slate-50 dark:bg-[#202a3d] border border-slate-200 dark:border-[#405070] rounded-xl focus:outline-hidden disabled:opacity-60"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="org-transfer-syntax" className="block font-semibold text-slate-700 dark:text-[#c0cbe0]">
              Cú pháp chuyển khoản mặc định
            </label>
            <input
              id="org-transfer-syntax"
              name="transfer_syntax"
              type="text"
              value={transferSyntax}
              onChange={(e) => setTransferSyntax(e.target.value)}
              disabled={formDisabled}
              placeholder="[Mã HS] [Họ tên] HP [Kỳ]"
              className="w-full p-2.5 bg-slate-50 dark:bg-[#202a3d] border border-slate-200 dark:border-[#405070] rounded-xl focus:outline-hidden disabled:opacity-60"
            />
          </div>
        </div>
      </fieldset>

      <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-[#34415e]">
        {!canEdit ? (
          <p className="text-[11px] text-slate-500 dark:text-[#9fb0cc]">
            Cần vai trò Quản trị viên kèm quyền Quản lý dữ liệu hoặc Học phí để chỉnh sửa cấu hình đơn vị.
          </p>
        ) : (
          <span />
        )}
        <button
          type="submit"
          disabled={formDisabled || savingOrg}
          className="flex items-center gap-1.5 px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-xs disabled:opacity-50 cursor-pointer"
        >
          <Save className="w-4 h-4" aria-hidden="true" />
          <span>{savingOrg ? 'Đang lưu...' : 'Lưu thay đổi'}</span>
        </button>
      </div>
    </form>
  );
};
