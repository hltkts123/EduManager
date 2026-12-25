import React from 'react';
import { BookOpen, GraduationCap, Users } from 'lucide-react';
import { Drawer } from '../../../components/Drawer';
import { ClassItem, Subject, Teacher } from '../../../types';
import { formatClassName } from '../../../utils/formatters';
import { getDefaultSubjectColor } from '../../../utils/subjectColors';

interface SubjectDetailModalProps {
  subject: Subject | null;
  onClose: () => void;
  onEdit?: (subject: Subject) => void;
  assignedTeachers: Teacher[];
  assignedClasses: ClassItem[];
  statusBadges: Record<string, { label: string; class: string }>;
  formatSubjectCode: (id: number) => string;
}

export const SubjectDetailModal: React.FC<SubjectDetailModalProps> = ({
  subject: viewingSubject,
  onClose,
  onEdit,
  assignedTeachers,
  assignedClasses,
  statusBadges,
  formatSubjectCode,
}) => {
  return (
    <Drawer
      isOpen={viewingSubject !== null}
      onClose={onClose}
      widthClass="max-w-lg"
      title={viewingSubject?.name || ''}
      subtitle={
        viewingSubject && (
          <>
            <span className="font-mono">{formatSubjectCode(viewingSubject.id)}</span>
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                statusBadges[viewingSubject.status]?.class || 'bg-slate-100 text-slate-800'
              }`}
            >
              {statusBadges[viewingSubject.status]?.label || viewingSubject.status}
            </span>
          </>
        )
      }
      headerLeading={
        viewingSubject && (
          <div
            className="w-11 h-11 rounded-2xl flex items-center justify-center text-white font-bold shadow-xs shrink-0"
            style={{ backgroundColor: viewingSubject.calendar_color || getDefaultSubjectColor(viewingSubject.id) }}
          >
            <BookOpen className="w-5 h-5" />
          </div>
        )
      }
      footer={
        viewingSubject && (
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
                  onEdit(viewingSubject);
                }}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Chỉnh sửa môn học
              </button>
            )}
          </>
        )
      }
    >
      {viewingSubject && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 bg-slate-50 dark:bg-[#1c2944]/75 rounded-2xl border border-slate-100 dark:border-[#30415f]">
              <span className="text-[10px] font-bold uppercase text-slate-400">Giáo viên phụ trách</span>
              <p className="text-lg font-black text-slate-900 dark:text-[#f4f7ff] mt-0.5">
                {assignedTeachers.length}
              </p>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-[#1c2944]/75 rounded-2xl border border-slate-100 dark:border-[#30415f]">
              <span className="text-[10px] font-bold uppercase text-slate-400">Lớp đang giảng dạy</span>
              <p className="text-lg font-black text-blue-600 dark:text-[#8fa9ff] mt-0.5">
                {assignedClasses.length}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-1.5 font-bold text-slate-700 dark:text-[#c1d0e8]">
              <Users className="w-3.5 h-3.5 text-blue-500" />
              <span>Giáo viên phụ trách ({assignedTeachers.length})</span>
            </div>
            {assignedTeachers.length === 0 ? (
              <p className="text-slate-400 italic p-3 bg-slate-50 dark:bg-[#1c2944]/60 rounded-2xl">
                Chưa có giáo viên nào phụ trách môn học này.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {assignedTeachers.map((t) => (
                  <span
                    key={t.id}
                    className="px-2.5 py-1 rounded-xl font-semibold text-xs border border-slate-200 dark:border-[#3b4f72] bg-slate-50 dark:bg-[#1c2944] text-slate-800 dark:text-[#eef4ff]"
                  >
                    {t.full_name} <span className="font-mono text-[10px] text-slate-400">({t.code})</span>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-1.5 font-bold text-slate-700 dark:text-[#c1d0e8]">
              <GraduationCap className="w-3.5 h-3.5 text-indigo-500" />
              <span>Các lớp đang học môn này ({assignedClasses.length})</span>
            </div>
            {assignedClasses.length === 0 ? (
              <p className="text-slate-400 italic p-3 bg-slate-50 dark:bg-[#1c2944]/60 rounded-2xl">
                Chưa có lớp học nào gắn với môn này.
              </p>
            ) : (
              <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-[#30415f] border border-slate-200 dark:border-[#30415f] rounded-2xl">
                {assignedClasses.map((cls) => (
                  <div
                    key={cls.id}
                    className="px-3.5 py-2.5 bg-white dark:bg-[#151e34] flex items-center justify-between gap-2"
                  >
                    <span className="font-bold text-slate-900 dark:text-[#f4f7ff] truncate">
                      {formatClassName(cls.name)}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 shrink-0">
                      {cls.code} • {cls.student_count ?? cls.student_ids?.length ?? 0}
                      {cls.max_students != null ? `/${cls.max_students}` : ''} HS
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1">
            <span className="text-slate-400 font-semibold">Ghi chú môn học</span>
            <p className="p-3 bg-slate-50 dark:bg-[#1c2944] rounded-2xl text-slate-700 dark:text-[#dbe5f5]">
              {viewingSubject.notes || 'Không có ghi chú.'}
            </p>
          </div>
        </div>
      )}
    </Drawer>
  );
};
