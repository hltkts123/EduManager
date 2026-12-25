import React, { useEffect, useId, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRightLeft, X } from 'lucide-react';
import { api } from '../../../api/client';
import { Modal } from '../../../components/Modal';
import { useToast } from '../../../components/useToast';
import { ClassItem, Student } from '../../../types';
import { formatClassName } from '../../../utils/formatters';
import { CapacityConflictInfo, extractCapacityConflict } from '../../../utils/parentContact';

interface StudentTransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  student: Student | null;
  initialFromClassId?: number | null;
  classes: ClassItem[];
  onTransferred: () => void;
}

export const StudentTransferModal: React.FC<StudentTransferModalProps> = ({
  isOpen,
  onClose,
  student,
  initialFromClassId,
  classes,
  onTransferred,
}) => {
  const { toast } = useToast();
  const idPrefix = useId();
  const titleId = `${idPrefix}-title`;
  const fromId = `${idPrefix}-from`;
  const toId = `${idPrefix}-to`;
  const noteId = `${idPrefix}-note`;

  const activeClasses = useMemo(
    () => classes.filter((c) => !c.deleted_at && c.status !== 'archived' && c.status !== 'ended'),
    [classes],
  );

  const studentCurrentClasses = useMemo(() => {
    if (!student) return [];
    const currentSet = new Set(student.class_ids || []);
    return activeClasses.filter((c) => currentSet.has(c.id));
  }, [activeClasses, student]);

  const [fromClassId, setFromClassId] = useState<number | ''>('');
  const [toClassId, setToClassId] = useState<number | ''>('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [capacityConflict, setCapacityConflict] = useState<CapacityConflictInfo | null>(null);

  useEffect(() => {
    if (!isOpen || !student) return;
    const defaultFrom =
      initialFromClassId && studentCurrentClasses.some((c) => c.id === initialFromClassId)
        ? initialFromClassId
        : studentCurrentClasses[0]?.id ?? '';
    setFromClassId(defaultFrom);
    setToClassId('');
    setNote('');
    setCapacityConflict(null);
  }, [isOpen, student, initialFromClassId, studentCurrentClasses]);

  const destinationOptions = useMemo(() => {
    const currentSet = new Set(student?.class_ids || []);
    return activeClasses.filter((c) => c.id !== fromClassId && !currentSet.has(c.id));
  }, [activeClasses, fromClassId, student]);

  const executeTransfer = async (forceOverCapacity: boolean) => {
    if (!student || !fromClassId || !toClassId || submitting) return;
    setSubmitting(true);
    try {
      const res = await api.students.transfer(student.id, {
        from_class_id: Number(fromClassId),
        to_class_id: Number(toClassId),
        force_over_capacity: forceOverCapacity,
        note: note.trim() || undefined,
      });
      toast('Chuyển lớp thành công! Lịch sử lớp cũ đã được lưu lại.', 'success');
      if (res.billing_warning) {
        toast(res.billing_warning, 'info');
      }
      setCapacityConflict(null);
      onTransferred();
      onClose();
    } catch (err: any) {
      const conflict = extractCapacityConflict(err);
      if (conflict) {
        setCapacityConflict(conflict);
      } else {
        toast(err.message || 'Không thể chuyển lớp cho học sinh.', 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen && student !== null}
      onClose={onClose}
      closeOnBackdrop={false}
      ariaLabelledBy={titleId}
      panelClassName="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-3xl shadow-2xl max-w-lg w-full p-6 space-y-4"
    >
      {student && (
        <>
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#30415f] pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                <ArrowRightLeft className="w-4 h-4" />
              </div>
              <div>
                <h3 id={titleId} className="text-sm font-bold text-slate-900 dark:text-[#f4f7ff]">
                  Chuyển lớp cho học sinh
                </h3>
                <p className="text-[11px] text-slate-400">
                  {student.full_name} ({student.code})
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
              void executeTransfer(false);
            }}
            className="space-y-3.5 text-xs"
          >
            <div className="space-y-1">
              <label htmlFor={fromId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
                Lớp hiện tại <span className="text-rose-500">*</span>
              </label>
              <select
                id={fromId}
                value={fromClassId}
                onChange={(e) => {
                  setFromClassId(e.target.value ? Number(e.target.value) : '');
                  setCapacityConflict(null);
                }}
                className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                required
              >
                <option value="">-- Chọn lớp nguồn --</option>
                {studentCurrentClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {formatClassName(c.name)} ({c.code})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor={toId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
                Lớp chuyển đến <span className="text-rose-500">*</span>
              </label>
              <select
                id={toId}
                value={toClassId}
                onChange={(e) => {
                  setToClassId(e.target.value ? Number(e.target.value) : '');
                  setCapacityConflict(null);
                }}
                className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                required
              >
                <option value="">-- Chọn lớp đích --</option>
                {destinationOptions.map((c) => {
                  const count = c.student_count ?? c.student_ids?.length ?? 0;
                  const capText =
                    c.max_students != null
                      ? ` • ${count}/${c.max_students}${count >= c.max_students ? ' (Đầy lớp)' : ''}`
                      : ` • ${count} HS`;
                  return (
                    <option key={c.id} value={c.id}>
                      {formatClassName(c.name)} ({c.code}){capText}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor={noteId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
                Lý do / Ghi chú chuyển lớp
              </label>
              <input
                id={noteId}
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="VD: Đổi ca học theo lịch của gia đình..."
                className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
              />
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#1c2944]/75 border border-slate-200 dark:border-[#30415f] text-[11px] text-slate-500 dark:text-[#9fb0cc]">
              Hệ thống sẽ lưu lại ngày rời lớp cũ, ghi danh lớp mới và <strong>giữ nguyên</strong> toàn bộ điểm danh & hóa đơn đã phát sinh.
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
                    Chọn lớp khác
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void executeTransfer(true)}
                    className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold disabled:opacity-50 cursor-pointer"
                  >
                    {submitting ? 'Đang xử lý...' : 'Xác nhận vượt sĩ số'}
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
                  disabled={submitting || !fromClassId || !toClassId}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? 'Đang chuyển...' : 'Xác nhận chuyển lớp'}
                </button>
              )}
            </div>
          </form>
        </>
      )}
    </Modal>
  );
};
