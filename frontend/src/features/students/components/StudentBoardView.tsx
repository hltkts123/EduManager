import React from 'react';
import { Student, ClassItem } from '../../../types';
import { formatClassName } from '../../../utils/formatters';
import { STUDENT_STATUS_BADGES } from './constants';

interface StudentBoardViewProps {
  students: Student[];
  classMap: Map<number, ClassItem>;
  onView: (st: Student) => void;
}

export const StudentBoardView: React.FC<StudentBoardViewProps> = ({
  students,
  classMap,
  onView,
}) => {
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      {['active', 'suspended', 'inactive'].map((statusKey) => {
        const columnStudents = students.filter((s) => s.status === statusKey);
        return (
          <div
            key={statusKey}
            className="bg-slate-100/70 dark:bg-[#151e34]/85 border border-slate-200 dark:border-[#30415f] rounded-2xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${STUDENT_STATUS_BADGES[statusKey]?.class}`}>
                {STUDENT_STATUS_BADGES[statusKey]?.label}
              </span>
              <span className="text-xs font-semibold text-slate-400">({columnStudents.length})</span>
            </div>

            <div className="space-y-2.5">
              {columnStudents.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  className="w-full text-left bg-white dark:bg-[#1c2944] border border-slate-200 dark:border-[#3b4f72] rounded-xl p-3.5 shadow-xs space-y-2 cursor-pointer hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 transition"
                  onClick={() => onView(st)}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono font-bold text-slate-400">{st.code}</span>
                    {st.grade != null && (
                      <span className="text-[10px] font-bold text-slate-500">Khối {st.grade}</span>
                    )}
                  </div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white">{st.full_name}</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    📞 PH: {st.parent_phone || 'Chưa có'}
                  </p>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {(() => {
                      const stClasses = (st.class_ids || [])
                        .map((cid) => classMap.get(cid))
                        .filter((c): c is ClassItem => !!c && !c.deleted_at);
                      if (stClasses.length === 0) return <span className="italic text-[10px] text-slate-400">Chưa tham gia lớp</span>;
                      return (
                        <div className="space-y-0.5 mt-1">
                          {stClasses.slice(0, 2).map((c) => (
                            <div key={c.id} className="text-blue-600 dark:text-blue-400 font-semibold truncate text-[11px]">
                              - {formatClassName(c.name)}
                            </div>
                          ))}
                          {stClasses.length > 2 && (
                            <span className="text-[10px] text-slate-400 font-medium">+ {stClasses.length - 2} lớp...</span>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
};
