import React, { useEffect, useId, useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, Sparkles, Trash2, X } from 'lucide-react';
import { ConfirmModal } from '../../components/ConfirmModal';
import { Modal } from '../../components/Modal';

export interface PermanentDeleteTarget {
  module: string;
  id: number;
  name: string;
}

export interface BulkDeleteTarget {
  module: string;
  ids: number[];
  items: Array<{ id: number; name: string; code?: string }>;
}

export interface DeleteAllTarget {
  module: string;
  title: string;
  count: number;
}

export interface ForceDeleteModalState {
  isOpen: boolean;
  loading: boolean;
  module: string;
  ids: number[];
  preview: any | null;
}

export interface ForceDeleteReportState {
  isOpen: boolean;
  moduleTitle: string;
  result: any;
}

export interface CleanupModalState {
  isOpen: boolean;
  loading: boolean;
  preview: any | null;
}

const RELATED_TABLE_LABELS: Record<string, string> = {
  attendances: 'Điểm danh',
  tuitions: 'Học phí',
  payments: 'Thanh toán',
  payment_items: 'Chi tiết thanh toán',
  lessons: 'Buổi học',
  schedule_patterns: 'Lịch định kỳ',
  student_classes: 'Ghi danh học sinh',
  class_teachers: 'Phân công giáo viên',
  class_subjects: 'Môn học của lớp',
  teacher_payrolls: 'Bảng lương giáo viên',
  users: 'Tài khoản liên kết',
  retained_users: 'Tài khoản đã gỡ liên kết',
  makeup_lessons: 'Buổi học bù đã gỡ liên kết',
};

const formatRelatedKey = (key: string): string => RELATED_TABLE_LABELS[key] || key;

interface PermanentDeleteModalProps {
  canManageTrash: boolean;
  target: PermanentDeleteTarget | null;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}

export const PermanentDeleteModal: React.FC<PermanentDeleteModalProps> = ({
  canManageTrash,
  target,
  onConfirm,
  onClose,
}) => {
  if (!canManageTrash) return null;

  return (
    <ConfirmModal
      isOpen={target !== null}
      title="XÓA VĨNH VIỄN KHÔNG THỂ PHỤC HỒI?"
      message={`Bạn có chắc chắn muốn xóa vĩnh viễn "${target?.name}"? Hành động này sẽ xóa hoàn toàn khỏi cơ sở dữ liệu và không thể khôi phục lại!`}
      confirmText="Xác nhận xóa vĩnh viễn"
      isDestructive={true}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  );
};

interface BulkPermanentDeleteModalProps {
  canManageTrash: boolean;
  target: BulkDeleteTarget | null;
  itemTitle: string;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}

export const BulkPermanentDeleteModal: React.FC<BulkPermanentDeleteModalProps> = ({
  canManageTrash,
  target,
  itemTitle,
  onConfirm,
  onClose,
}) => {
  if (!canManageTrash || !target) return null;

  return (
    <ConfirmModal
      isOpen={target !== null}
      title="XÓA VĨNH VIỄN HÀNG LOẠT KHÔNG THỂ PHỤC HỒI?"
      message={`Bạn có chắc chắn muốn xóa vĩnh viễn ${target.ids.length} ${itemTitle} đã chọn? Hành động này sẽ xóa hoàn toàn khỏi cơ sở dữ liệu và không thể khôi phục lại!`}
      confirmText={`Xác nhận xóa vĩnh viễn (${target.ids.length})`}
      isDestructive={true}
      onConfirm={onConfirm}
      onClose={onClose}
    >
      <div className="mt-3">
        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
          Danh sách bản ghi bị ảnh hưởng ({target.items.length}):
        </p>
        <div className="max-h-36 overflow-y-auto bg-slate-50 dark:bg-slate-800/80 rounded-xl p-2.5 border border-slate-200/80 dark:border-slate-700/80 divide-y divide-slate-100 dark:divide-slate-700 text-xs">
          {target.items.map((item) => (
            <div
              key={item.id}
              className="py-1 flex items-center justify-between text-slate-700 dark:text-slate-300"
            >
              <span className="font-medium truncate max-w-[280px]">{item.name}</span>
              {item.code && <span className="font-mono text-[10px] text-slate-400 ml-2">{item.code}</span>}
            </div>
          ))}
        </div>
      </div>
    </ConfirmModal>
  );
};

interface DeleteAllModalProps {
  canManageTrash: boolean;
  target: DeleteAllTarget | null;
  isDeleting: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

const CONFIRM_DELETE_ALL_PHRASE = 'XÓA TẤT CẢ';

export const DeleteAllModal: React.FC<DeleteAllModalProps> = ({
  canManageTrash,
  target,
  isDeleting,
  onConfirm,
  onClose,
}) => {
  const idPrefix = useId();
  const titleId = `${idPrefix}-title`;
  const confirmInputId = `${idPrefix}-confirm-phrase`;
  const [confirmPhrase, setConfirmPhrase] = useState('');

  useEffect(() => {
    setConfirmPhrase('');
  }, [target]);

  if (!canManageTrash || !target) return null;

  const isConfirmed = confirmPhrase.trim().toUpperCase() === CONFIRM_DELETE_ALL_PHRASE;

  return (
    <Modal
      isOpen={Boolean(target)}
      onClose={onClose}
      disableClose={isDeleting}
      closeOnBackdrop={false}
      ariaLabelledBy={titleId}
      backdropClassName="fixed inset-0 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
      panelClassName="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-rose-200 dark:border-rose-900/50 space-y-4"
    >
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
          <AlertTriangle className="w-5 h-5" aria-hidden="true" />
        </div>
        <div>
          <h3 id={titleId} className="font-bold text-base text-slate-900 dark:text-white">
            XÁC NHẬN NGUY HIỂM — XÓA TẤT CẢ {target.title.toUpperCase()}?
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Hành động này sẽ xóa vĩnh viễn toàn bộ{' '}
            <strong className="text-rose-600 font-bold">
              {target.count.toLocaleString('vi-VN')} {target.title.toLowerCase()}
            </strong>{' '}
            đã xóa mềm trong thùng rác. Dữ liệu sẽ bị xóa hoàn toàn khỏi cơ sở dữ liệu và{' '}
            <strong className="text-slate-800 dark:text-slate-200">KHÔNG THỂ KHÔI PHỤC!</strong>
          </p>
        </div>
      </div>

      <div className="bg-amber-50 dark:bg-amber-950/40 p-3 rounded-xl border border-amber-200 dark:border-amber-800/50 text-[11px] text-amber-800 dark:text-amber-300">
        <strong>Lưu ý bảo vệ dữ liệu:</strong> Hệ thống sẽ tự động giữ lại những bản ghi có ràng buộc dữ liệu lịch sử
        (điểm danh, học phí, phân công đang hoạt động) để bảo vệ toàn vẹn hệ thống.
      </div>

      <div className="space-y-1.5 text-xs">
        <label htmlFor={confirmInputId} className="block font-semibold text-slate-700 dark:text-slate-200">
          Nhập chính xác cụm từ <span className="font-mono font-black text-rose-600 dark:text-rose-400">{CONFIRM_DELETE_ALL_PHRASE}</span> để xác nhận:
        </label>
        <input
          id={confirmInputId}
          type="text"
          value={confirmPhrase}
          onChange={(e) => setConfirmPhrase(e.target.value)}
          disabled={isDeleting}
          placeholder={CONFIRM_DELETE_ALL_PHRASE}
          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-mono font-bold text-slate-900 dark:text-white focus:border-rose-500 focus:outline-hidden"
        />
      </div>

      <div className="flex items-center justify-end gap-2.5 pt-2">
        <button
          type="button"
          data-testid="delete-all-no-btn"
          onClick={onClose}
          disabled={isDeleting}
          className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
        >
          Hủy
        </button>
        <button
          type="button"
          data-testid="delete-all-yes-btn"
          disabled={isDeleting || !isConfirmed}
          onClick={onConfirm}
          className="flex items-center gap-1.5 px-4 py-2 bg-rose-600 text-white hover:bg-rose-700 rounded-xl text-xs font-bold transition shadow-xs disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{isDeleting ? 'Đang xóa...' : `Xác nhận xóa tất cả (${target.count})`}</span>
        </button>
      </div>
    </Modal>
  );
};

interface ForceDeleteModalProps {
  canManageTrash: boolean;
  modal: ForceDeleteModalState | null;
  isExecuting: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ForceDeleteModal: React.FC<ForceDeleteModalProps> = ({
  canManageTrash,
  modal,
  isExecuting,
  onConfirm,
  onCancel,
}) => {
  const titleId = useId();
  if (!canManageTrash || !modal?.isOpen) return null;

  return (
    <Modal
      isOpen={Boolean(modal?.isOpen)}
      onClose={onCancel}
      disableClose={isExecuting}
      closeOnBackdrop={false}
      ariaLabelledBy={titleId}
      data-testid="force-delete-modal"
      backdropClassName="fixed inset-0 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
      panelClassName="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-amber-200 dark:border-amber-900/50 space-y-4"
    >
      {/* Header */}
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
          <ShieldAlert className="w-5 h-5" aria-hidden="true" />
        </div>
        <div>
          <h3 id={titleId} className="font-bold text-base text-slate-900 dark:text-white">
            XÁC NHẬN XÓA CƯỠNG BỨC AN TOÀN
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Chỉ xóa bản ghi đã xóa mềm và giải phóng ràng buộc. Khóa ngoại và toàn vẹn cơ sở dữ liệu được bảo vệ 100%.
          </p>
        </div>
      </div>

      {modal.loading ? (
        <div className="py-10 text-center text-xs text-slate-400 flex flex-col items-center justify-center gap-2">
          <div className="w-6 h-6 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
          <span>Đang phân tích các ràng buộc và dữ liệu liên quan...</span>
        </div>
      ) : modal.preview ? (
        <div className="space-y-3.5 text-xs">
          {/* Selected count */}
          <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
            <span className="font-semibold text-slate-700 dark:text-slate-300">Số bản ghi được chọn:</span>
            <span className="font-bold font-mono text-sm text-slate-900 dark:text-white">
              {modal.preview.total_selected} bản ghi
            </span>
          </div>

          {/* Records to delete */}
          <div className="p-3 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-900/50 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-rose-800 dark:text-rose-300 flex items-center gap-1.5">
                <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                Số bản ghi liên quan bị xóa:
              </span>
              <span className="font-bold text-rose-700 dark:text-rose-400 font-mono">
                {modal.preview.records_to_delete.total} bản ghi
              </span>
            </div>
            {modal.preview.records_to_delete.details?.length > 0 ? (
              <ul className="space-y-1 pl-4 list-disc text-[11px] text-rose-700 dark:text-rose-400">
                {modal.preview.records_to_delete.details.map((d: any) => (
                  <li key={d.type}>
                    {d.label}: <strong>{d.count}</strong> bản ghi
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">
                Không có bản ghi liên quan nào bị xóa kèm.
              </p>
            )}
          </div>

          {/* Records to retain / unlinked */}
          <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/50 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-blue-800 dark:text-blue-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />
                Số bản ghi liên quan được giữ lại / gỡ liên kết:
              </span>
              <span className="font-bold text-blue-700 dark:text-blue-400 font-mono">
                {modal.preview.records_to_retain.total} bản ghi
              </span>
            </div>
            {modal.preview.records_to_retain.details?.length > 0 ? (
              <ul className="space-y-1 pl-4 list-disc text-[11px] text-blue-700 dark:text-blue-400">
                {modal.preview.records_to_retain.details.map((d: any) => (
                  <li key={d.type}>
                    {d.label}: <strong>{d.count}</strong> bản ghi
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">
                Không có bản ghi nào cần giữ lại hoặc gỡ liên kết.
              </p>
            )}
          </div>

          {/* Rejected items and reasons */}
          {modal.preview.rejected_count > 0 && (
            <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/50 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                  Các bản ghi bị từ chối và lý do ({modal.preview.rejected_count}):
                </span>
              </div>
              <div className="max-h-28 overflow-y-auto space-y-1 divide-y divide-amber-200/60 dark:divide-amber-800/40 text-[11px] text-amber-900 dark:text-amber-300">
                {modal.preview.rejected_items.map((r: any) => (
                  <div key={r.id} className="pt-1 first:pt-0">
                    <span className="font-semibold">{r.name}</span>
                    {r.code && (
                      <span className="font-mono ml-1 text-slate-500 dark:text-slate-400">({r.code})</span>
                    )}
                    <span className="text-rose-600 dark:text-rose-400 ml-1.5">: {r.reason}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="text-slate-600 dark:text-slate-300 text-[11px] pt-1">
            {modal.preview.eligible_count > 0
              ? `Bạn có chắc chắn muốn xóa cưỡng bức ${modal.preview.eligible_count} bản ghi đủ điều kiện không?`
              : 'Tất cả các bản ghi đã chọn đều bị từ chối do ràng buộc dữ liệu hoạt động.'}
          </p>
        </div>
      ) : null}

      {/* Footer */}
      <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200/60 dark:border-slate-800">
        <button
          type="button"
          data-testid="force-delete-no-btn"
          onClick={onCancel}
          disabled={isExecuting}
          className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
        >
          Hủy
        </button>
        <button
          type="button"
          data-testid="force-delete-yes-btn"
          disabled={
            modal.loading ||
            !modal.preview ||
            modal.preview.eligible_count === 0 ||
            isExecuting
          }
          onClick={onConfirm}
          className="flex items-center gap-1.5 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition shadow-xs disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
        >
          <ShieldAlert className="w-3.5 h-3.5" />
          <span>
            {isExecuting
              ? 'Đang xóa...'
              : `Xác nhận xóa (${modal.preview?.eligible_count || 0})`}
          </span>
        </button>
      </div>
    </Modal>
  );
};

interface ForceDeleteReportModalProps {
  canManageTrash: boolean;
  report: ForceDeleteReportState | null;
  onClose: () => void;
}

export const ForceDeleteReportModal: React.FC<ForceDeleteReportModalProps> = ({
  canManageTrash,
  report,
  onClose,
}) => {
  const titleId = useId();
  if (!canManageTrash || !report?.isOpen) return null;

  return (
    <Modal
      isOpen={Boolean(report?.isOpen)}
      onClose={onClose}
      ariaLabelledBy={titleId}
      data-testid="force-delete-report-modal"
      backdropClassName="fixed inset-0 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
      panelClassName="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h3 id={titleId} className="font-bold text-base text-slate-900 dark:text-white">
              BÁO CÁO KẾT QUẢ XÓA CƯỠNG BỨC
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Nhóm: {report.moduleTitle}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng"
          className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-3 text-xs">
        <div className="grid grid-cols-2 gap-2 text-center">
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/50">
            <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
              Đã xóa thành công
            </div>
            <div className="text-xl font-bold font-mono text-emerald-800 dark:text-emerald-300 mt-0.5">
              {report.result.deleted_count || 0}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">Bị từ chối / Giữ lại</div>
            <div className="text-xl font-bold font-mono text-slate-800 dark:text-slate-300 mt-0.5">
              {report.result.rejected_count || 0}
            </div>
          </div>
        </div>

        {/* Detailed Deleted Items */}
        {report.result.deleted_details?.length > 0 && (
          <div className="space-y-1.5">
            <p className="font-bold text-slate-700 dark:text-slate-300 text-[11px]">
              Chi tiết bản ghi đã xóa ({report.result.deleted_details.length}):
            </p>
            <div className="max-h-36 overflow-y-auto bg-slate-50 dark:bg-slate-800/60 rounded-xl p-2.5 border border-slate-200/80 dark:border-slate-700/80 divide-y divide-slate-100 dark:divide-slate-700 space-y-1">
              {report.result.deleted_details.map((item: any) => (
                <div key={item.id} className="pt-1.5 first:pt-0">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{item.name}</span>
                    {item.code && <span className="font-mono text-[10px] text-slate-400">{item.code}</span>}
                  </div>
                  {item.deleted_related && Object.keys(item.deleted_related).length > 0 && (
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Dọn dẹp liên kết:{' '}
                      {Object.entries(item.deleted_related)
                        .map(([k, v]) => `${formatRelatedKey(k)}: ${v}`)
                        .join(', ')}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Detailed Rejected Items */}
        {report.result.rejected_items?.length > 0 && (
          <div className="space-y-1.5">
            <p className="font-bold text-rose-700 dark:text-rose-400 text-[11px]">
              Bản ghi bị từ chối ({report.result.rejected_items.length}):
            </p>
            <div className="max-h-36 overflow-y-auto bg-rose-50/50 dark:bg-rose-950/20 rounded-xl p-2.5 border border-rose-200/80 dark:border-rose-900/50 divide-y divide-rose-100 dark:divide-rose-900/40 space-y-1">
              {report.result.rejected_items.map((item: any) => (
                <div key={item.id} className="pt-1.5 first:pt-0 text-[11px]">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{item.name}</span>
                  {item.code && <span className="font-mono text-[10px] text-slate-400 ml-1">({item.code})</span>}
                  <div className="text-rose-600 dark:text-rose-400 text-[10px] mt-0.5">Lý do: {item.reason}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="flex justify-end pt-2 border-t border-slate-200/60 dark:border-slate-800">
        <button
          type="button"
          data-testid="force-delete-report-close-btn"
          onClick={onClose}
          className="px-4 py-2 bg-slate-900 text-white dark:bg-white dark:text-slate-900 hover:bg-slate-800 rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
        >
          Đóng
        </button>
      </div>
    </Modal>
  );
};

interface CleanupModalProps {
  modal: CleanupModalState | null;
  isExecuting: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export const CleanupModal: React.FC<CleanupModalProps> = ({
  modal,
  isExecuting,
  onConfirm,
  onClose,
}) => {
  const titleId = useId();
  if (!modal?.isOpen) return null;

  return (
    <Modal
      isOpen={Boolean(modal?.isOpen)}
      onClose={onClose}
      disableClose={isExecuting}
      closeOnBackdrop={false}
      ariaLabelledBy={titleId}
      backdropClassName="fixed inset-0 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
      panelClassName="bg-white dark:bg-slate-900 rounded-2xl max-w-xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-5 animate-in zoom-in-95 duration-150"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2.5 bg-amber-50 dark:bg-amber-950/50 rounded-xl text-amber-600 dark:text-amber-400">
            <Sparkles className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h3 id={titleId} className="text-base font-bold text-slate-900 dark:text-white">
              Dọn dẹp Thùng rác an toàn (&gt;30 ngày)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Chính sách: Chỉ dọn dẹp bản ghi đã xóa mềm quá 30 ngày.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={isExecuting}
          aria-label="Đóng"
          className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {modal.loading ? (
        <div className="py-12 text-center text-xs text-slate-500 space-y-2">
          <div className="inline-block animate-spin rounded-full h-6 w-6 border-2 border-amber-600 border-t-transparent" />
          <div>Đang phân tích các bản ghi trong Thùng rác (&gt;30 ngày)...</div>
        </div>
      ) : modal.preview ? (
        <div className="space-y-4">
          {/* Stats Grid */}
          <div className="grid grid-cols-3 gap-3">
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 text-center">
              <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Bản ghi &gt;30 ngày
              </span>
              <span className="text-lg font-black text-slate-900 dark:text-white font-mono">
                {modal.preview.total_scanned}
              </span>
            </div>

            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 rounded-xl border border-emerald-200 dark:border-emerald-800 text-center">
              <span className="block text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                Đủ điều kiện xóa
              </span>
              <span className="text-lg font-black text-emerald-600 dark:text-emerald-400 font-mono">
                {modal.preview.eligible_count}
              </span>
            </div>

            <div className="p-3 bg-amber-50 dark:bg-amber-950/40 rounded-xl border border-amber-200 dark:border-amber-800 text-center">
              <span className="block text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                Giữ lại an toàn
              </span>
              <span className="text-lg font-black text-amber-600 dark:text-amber-400 font-mono">
                {modal.preview.rejected_count}
              </span>
            </div>
          </div>

          <div className="text-xs bg-slate-50 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 leading-relaxed">
            <p>
              <span className="font-semibold text-slate-800 dark:text-slate-100">Chính sách:</span> Chỉ dọn dẹp bản ghi
              đã xóa mềm quá 30 ngày và không có điểm danh, hóa đơn, thanh toán, lịch sử ghi danh, buổi học hay chuỗi
              lịch lặp liên quan.
            </p>
          </div>

          {/* List of Rejected Items */}
          {modal.preview.rejected_items?.length > 0 && (
            <div className="space-y-1.5">
              <p className="font-bold text-amber-800 dark:text-amber-400 text-xs">
                Bản ghi có ràng buộc bảo vệ ({modal.preview.rejected_items.length}):
              </p>
              <div className="max-h-36 overflow-y-auto bg-amber-50/50 dark:bg-amber-950/20 rounded-xl p-2.5 border border-amber-200/80 dark:border-amber-900/50 divide-y divide-amber-100 dark:divide-amber-900/40 space-y-1">
                {modal.preview.rejected_items.map((item: any) => (
                  <div key={`${item.module}-${item.id}`} className="pt-1.5 first:pt-0 text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        [{item.module_label || item.module}] {item.name}
                      </span>
                      {item.code && <span className="font-mono text-[10px] text-slate-400">{item.code}</span>}
                    </div>
                    <div className="text-amber-700 dark:text-amber-400 text-[10px] mt-0.5">Lý do: {item.reason}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* List of Eligible Items */}
          {modal.preview.eligible_items?.length > 0 && (
            <div className="space-y-1.5">
              <p className="font-bold text-emerald-800 dark:text-emerald-400 text-xs">
                Bản ghi sẽ được dọn dẹp vĩnh viễn ({modal.preview.eligible_items.length}):
              </p>
              <div className="max-h-32 overflow-y-auto bg-emerald-50/40 dark:bg-emerald-950/20 rounded-xl p-2.5 border border-emerald-200/80 dark:border-emerald-900/50 divide-y divide-emerald-100 dark:divide-emerald-900/40 space-y-1">
                {modal.preview.eligible_items.map((item: any) => (
                  <div
                    key={`${item.module}-${item.id}`}
                    className="pt-1 first:pt-0 text-[11px] flex items-center justify-between"
                  >
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      [{item.module_label || item.module}] {item.name}
                    </span>
                    {item.code && <span className="font-mono text-[10px] text-slate-400">{item.code}</span>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {modal.preview.eligible_count === 0 && (
            <p className="text-xs text-center text-slate-500 dark:text-slate-400 italic py-2">
              Hiện không có bản ghi nào quá 30 ngày đủ điều kiện để dọn dẹp.
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200/60 dark:border-slate-800">
            <button
              type="button"
              data-testid="cleanup-no-btn"
              onClick={onClose}
              disabled={isExecuting}
              className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              data-testid="cleanup-yes-btn"
              onClick={onConfirm}
              disabled={isExecuting || modal.preview.eligible_count === 0}
              className="flex items-center gap-1.5 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition shadow-xs disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {isExecuting
                  ? 'Đang dọn dẹp...'
                  : `Xác nhận dọn dẹp (${modal.preview.eligible_count} bản ghi)`}
              </span>
            </button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
};
