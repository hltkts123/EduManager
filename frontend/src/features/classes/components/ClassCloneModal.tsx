import React, { useEffect, useId, useState } from 'react';
import { Copy, X } from 'lucide-react';
import { api } from '../../../api/client';
import { Modal } from '../../../components/Modal';
import { useToast } from '../../../components/useToast';
import { ClassItem } from '../../../types';
import { formatClassName } from '../../../utils/formatters';

interface ClassCloneModalProps {
  sourceClass: ClassItem | null;
  onClose: () => void;
  onCloned: (created: ClassItem) => void;
}

export const ClassCloneModal: React.FC<ClassCloneModalProps> = ({
  sourceClass,
  onClose,
  onCloned,
}) => {
  const { toast } = useToast();
  const idPrefix = useId();
  const titleId = `${idPrefix}-title`;
  const nameId = `${idPrefix}-name`;
  const copyStudentsId = `${idPrefix}-copy-students`;

  const [name, setName] = useState('');
  const [copyStudents, setCopyStudents] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!sourceClass) return;
    setName(`${sourceClass.name.trim()} (Bản sao)`);
    setCopyStudents(false);
  }, [sourceClass]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceClass || submitting) return;
    const trimmed = name.trim();
    if (!trimmed) {
      toast('Vui lòng nhập tên cho lớp học mới.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const cloned = await api.classes.clone(sourceClass.id, {
        name: trimmed,
        copy_students: copyStudents,
      });
      toast(`Đã nhân bản thành lớp "${formatClassName(cloned.name)}" (${cloned.code})!`, 'success');
      onCloned(cloned);
      onClose();
    } catch (err: any) {
      toast(err.message || 'Không thể nhân bản lớp học.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={sourceClass !== null}
      onClose={onClose}
      closeOnBackdrop={false}
      ariaLabelledBy={titleId}
      panelClassName="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4"
    >
      {sourceClass && (
        <>
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#30415f] pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                <Copy className="w-4 h-4" />
              </div>
              <div>
                <h3 id={titleId} className="text-sm font-bold text-slate-900 dark:text-[#f4f7ff]">
                  Nhân bản lớp học
                </h3>
                <p className="text-[11px] text-slate-400">
                  Từ lớp: {formatClassName(sourceClass.name)} ({sourceClass.code})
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

          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            <div className="space-y-1">
              <label htmlFor={nameId} className="font-semibold text-slate-700 dark:text-[#c1d0e8]">
                Tên lớp mới <span className="text-rose-500">*</span>
              </label>
              <input
                id={nameId}
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full p-2.5 bg-slate-50 dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                required
              />
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#1c2944]/70 border border-slate-200 dark:border-[#30415f] text-[11px] text-slate-500 dark:text-[#9fb0cc]">
              Sẽ tự động sao chép: Môn học, Giáo viên phụ trách, Hình thức học, Học phí mặc định, Số buổi/tháng, Phòng học và Sĩ số tối đa.
            </div>

            <label
              htmlFor={copyStudentsId}
              className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-[#3b4f72] cursor-pointer hover:bg-slate-50 dark:hover:bg-[#1c2944]/50 transition"
            >
              <input
                id={copyStudentsId}
                type="checkbox"
                checked={copyStudents}
                onChange={(e) => setCopyStudents(e.target.checked)}
                className="w-4 h-4 mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 accent-blue-600"
              />
              <div>
                <div className="font-bold text-slate-900 dark:text-[#f4f7ff]">
                  Sao chép cả danh sách học sinh ({sourceClass.student_count ?? sourceClass.student_ids?.length ?? 0} HS)
                </div>
                <div className="text-[11px] text-slate-500 dark:text-[#9fb0cc]">
                  Mặc định tắt để tránh ghi danh nhầm vào lớp mới.
                </div>
              </div>
            </label>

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
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Đang nhân bản...' : 'Nhân bản lớp'}
              </button>
            </div>
          </form>
        </>
      )}
    </Modal>
  );
};
