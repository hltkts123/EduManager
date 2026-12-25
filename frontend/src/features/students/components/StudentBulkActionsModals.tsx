import React, { useEffect, useId, useMemo, useState } from 'react';
import { AlertTriangle, GraduationCap, UserPlus, X } from 'lucide-react';
import { api } from '../../../api/client';
import { Modal } from '../../../components/Modal';
import { useToast } from '../../../components/useToast';
import { ClassItem, Student } from '../../../types';
import { formatClassName } from '../../../utils/formatters';
import { CapacityConflictInfo, extractCapacityConflict } from '../../../utils/parentContact';

interface BulkEnrollModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedStudentIds: number[];
  classes: ClassItem[];
  onSuccess: () => void;
}

export const StudentBulkEnrollModal: React.FC<BulkEnrollModalProps> = ({
  isOpen,
  onClose,
  selectedStudentIds,
  classes,
  onSuccess,
}) => {
  const { toast } = useToast();
  const idPrefix = useId();
  const titleId = `${idPrefix}-title`;
  const classSelectId = `${idPrefix}-class`;

  const [targetClassId, setTargetClassId] = useState<number | ''>('');
  const [submitting, setSubmitting] = useState(false);
  const [capacityConflict, setCapacityConflict] = useState<CapacityConflictInfo | null>(null);

  const openClasses = useMemo(
    () => classes.filter((c) => !c.deleted_at && c.status !== 'archived' && c.status !== 'ended'),
    [classes],
  );

  useEffect(() => {
    if (!isOpen) return;
    setTargetClassId('');
    setCapacityConflict(null);
  }, [isOpen]);

  const executeEnroll = async (forceOverCapacity: boolean) => {
    if (!targetClassId || selectedStudentIds.length === 0 || submitting) return;
    setSubmitting(true);
    try {
      const res = await api.students.bulkEnroll({
        student_ids: selectedStudentIds,
        class_id: Number(targetClassId),
        force_over_capacity: forceOverCapacity,
      });
      const extra =
        res.already_enrolled_count > 0 ? ` (${res.already_enrolled_count} HS đã ở trong lớp)` : '';
      toast(`Đã xếp ${res.enrolled_count} học sinh vào lớp${extra}!`, 'success');
      setCapacityConflict(null);
      onSuccess();
      onClose();
    } catch (err: any) {
      const conflict = extractCapacityConflict(err);
      if (conflict) {
        setCapacityConflict(conflict);
      } else {
        toast(err.message || 'Không thể xếp lớp hàng loạt.', 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      closeOnBackdrop={false}
      ariaLabelledBy={titleId}
      panelClassName="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4"
    >
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#30415f] pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-950 text-blue-600 dark:text-blue-400 flex items-center justify-center">
            <UserPlus className="w-4 h-4" />
          </div>
          <div>
            <h3 id={titleId} className="text-sm font-bold text-slate-900 dark:text-[#f4f7ff]">
              Xếp lớp hàng loạt
            </h3>
            <p className="text-[11px] text-slate-400">
              Đã chọn {selectedStudentIds.length} học sinh
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          aria-label="Đóng"
          className="p-1 text-slate-400 hover:text-slate-600 rounded-lg disabled:opacity-50"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void executeEnroll(false);
        }}
        className="space-y-3.5 text-xs"
      >
        <div className="space-y-1">
          <label htmlFor={classSelectId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
            Chọn lớp đích <span className="text-rose-500">*</span>
          </label>
          <select
            id={classSelectId}
            value={targetClassId}
            onChange={(e) => {
              setTargetClassId(e.target.value ? Number(e.target.value) : '');
              setCapacityConflict(null);
            }}
            className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
            required
          >
            <option value="">-- Chọn lớp học --</option>
            {openClasses.map((c) => {
              const count = c.student_count ?? c.student_ids?.length ?? 0;
              const cap =
                c.max_students != null
                  ? ` (${count}/${c.max_students}${count >= c.max_students ? ' - Đầy' : ''})`
                  : ` (${count} HS)`;
              return (
                <option key={c.id} value={c.id}>
                  {formatClassName(c.name)} — {c.code}
                  {cap}
                </option>
              );
            })}
          </select>
        </div>

        {capacityConflict && (
          <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-700/60 space-y-2.5">
            <div className="flex items-start gap-2 text-amber-800 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <p className="font-semibold">{capacityConflict.message}</p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCapacityConflict(null)}
                className="px-3 py-1.5 rounded-lg text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 font-semibold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void executeEnroll(true)}
                className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Đang xếp lớp...' : 'Xác nhận vượt sĩ số'}
              </button>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-[#30415f]">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 rounded-xl text-slate-600 dark:text-[#9fb0cc] hover:bg-slate-100 dark:hover:bg-[#26395d] font-semibold disabled:opacity-50"
          >
            Hủy
          </button>
          {!capacityConflict && (
            <button
              type="submit"
              disabled={submitting || !targetClassId}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Đang xử lý...' : 'Xếp vào lớp'}
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
};

interface BulkPromoteModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedStudentIds: number[];
  selectedStudents: Student[];
  onSuccess: () => void;
}

export const StudentBulkPromoteModal: React.FC<BulkPromoteModalProps> = ({
  isOpen,
  onClose,
  selectedStudentIds,
  selectedStudents,
  onSuccess,
}) => {
  const { toast } = useToast();
  const idPrefix = useId();
  const titleId = `${idPrefix}-title`;

  const [grade12Action, setGrade12Action] = useState<'keep' | 'graduate_inactive'>('keep');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setGrade12Action('keep');
    }
  }, [isOpen]);

  const counts = useMemo(() => {
    let promotable = 0;
    let grade12 = 0;
    let noGrade = 0;
    for (const s of selectedStudents) {
      if (s.grade == null) noGrade += 1;
      else if (s.grade >= 12) grade12 += 1;
      else promotable += 1;
    }
    return { promotable, grade12, noGrade };
  }, [selectedStudents]);

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedStudentIds.length === 0 || submitting) return;
    setSubmitting(true);
    try {
      const res = await api.students.bulkPromote({
        student_ids: selectedStudentIds,
        grade12_action: grade12Action,
      });
      const parts: string[] = [];
      if (res.promoted_count > 0) parts.push(`${res.promoted_count} HS đã tăng +1 khối`);
      if (res.grade12_graduated_count > 0) parts.push(`${res.grade12_graduated_count} HS Khối 12 chuyển Đã nghỉ`);
      if (res.grade12_kept_count > 0) parts.push(`${res.grade12_kept_count} HS giữ Khối 12`);
      if (res.skipped_no_grade_count > 0) parts.push(`${res.skipped_no_grade_count} HS chưa gán khối bỏ qua`);
      toast(parts.length > 0 ? parts.join(' • ') : 'Hoàn tất lên khối hàng loạt!', 'success');
      onSuccess();
      onClose();
    } catch (err: any) {
      toast(err.message || 'Không thể thực hiện lên khối hàng loạt.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      closeOnBackdrop={false}
      ariaLabelledBy={titleId}
      panelClassName="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4"
    >
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#30415f] pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <GraduationCap className="w-4 h-4" />
          </div>
          <div>
            <h3 id={titleId} className="text-sm font-bold text-slate-900 dark:text-[#f4f7ff]">
              Lên khối đầu năm học (+1)
            </h3>
            <p className="text-[11px] text-slate-400">
              Áp dụng cho {selectedStudentIds.length} học sinh đã chọn
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          aria-label="Đóng"
          className="p-1 text-slate-400 hover:text-slate-600 rounded-lg disabled:opacity-50"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <form onSubmit={handleConfirm} className="space-y-4 text-xs">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50">
            <div className="text-base font-black text-emerald-700 dark:text-emerald-300">{counts.promotable}</div>
            <div className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">Khối 1–11 (+1)</div>
          </div>
          <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50">
            <div className="text-base font-black text-amber-700 dark:text-amber-300">{counts.grade12}</div>
            <div className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">Đang Khối 12</div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#30415f]">
            <div className="text-base font-black text-slate-700 dark:text-[#dbe5f5]">{counts.noGrade}</div>
            <div className="text-[10px] font-semibold text-slate-500 dark:text-[#9fb0cc]">Chưa gán khối</div>
          </div>
        </div>

        <fieldset className="space-y-2">
          <legend className="font-semibold text-slate-700 dark:text-[#c1d0e8] mb-1.5">
            Xử lý học sinh đang ở Khối 12:
          </legend>
          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-[#3b4f72] bg-slate-50/70 dark:bg-[#1c2944]/70 cursor-pointer">
            <input
              type="radio"
              name="grade12_action"
              value="keep"
              checked={grade12Action === 'keep'}
              onChange={() => setGrade12Action('keep')}
              className="mt-0.5 accent-blue-600"
            />
            <div>
              <div className="font-bold text-slate-900 dark:text-[#f4f7ff]">Giữ nguyên Khối 12 (Mặc định)</div>
              <div className="text-[11px] text-slate-500 dark:text-[#9fb0cc]">
                An toàn, không tự đổi trạng thái học sinh Khối 12.
              </div>
            </div>
          </label>
          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-[#3b4f72] bg-slate-50/70 dark:bg-[#1c2944]/70 cursor-pointer">
            <input
              type="radio"
              name="grade12_action"
              value="graduate_inactive"
              checked={grade12Action === 'graduate_inactive'}
              onChange={() => setGrade12Action('graduate_inactive')}
              className="mt-0.5 accent-blue-600"
            />
            <div>
              <div className="font-bold text-slate-900 dark:text-[#f4f7ff]">
                Chuyển trạng thái sang Đã nghỉ (Tốt nghiệp)
              </div>
              <div className="text-[11px] text-slate-500 dark:text-[#9fb0cc]">
                Cập nhật trạng thái thành Đã nghỉ và ghi ngày nghỉ học là hôm nay.
              </div>
            </div>
          </label>
        </fieldset>

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-[#30415f]">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 rounded-xl text-slate-600 dark:text-[#9fb0cc] hover:bg-slate-100 dark:hover:bg-[#26395d] font-semibold disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold disabled:opacity-50 cursor-pointer"
          >
            {submitting ? 'Đang cập nhật...' : 'Xác nhận lên khối'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
