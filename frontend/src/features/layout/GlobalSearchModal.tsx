import React, { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, Search, X } from 'lucide-react';
import { Modal } from '../../components/Modal';
import { api } from '../../api/client';
import { formatClassName } from '../../utils/formatters';
import { hasPermission } from '../../utils/permissions';
import { useAuth } from '../../context/useAuth';

interface SearchStudentItem {
  id: number;
  code: string;
  full_name: string;
  grade?: number | null;
  status: string;
}

interface SearchClassItem {
  id: number;
  code: string;
  name: string;
  mode?: string | null;
  status: string;
  location?: string | null;
}

interface SearchTeacherItem {
  id: number;
  code: string;
  full_name: string;
  teaching_mode?: string | null;
  status: string;
}

interface SearchSubjectItem {
  id: number;
  name: string;
  status: string;
  calendar_color?: string | null;
}

interface SearchResultsData {
  students: SearchStudentItem[];
  classes: SearchClassItem[];
  teachers: SearchTeacherItem[];
  subjects: SearchSubjectItem[];
}

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const STUDENT_STATUS_LABELS: Record<string, string> = {
  active: 'Đang học',
  inactive: 'Tạm nghỉ',
  paused: 'Tạm nghỉ',
  graduated: 'Đã hoàn thành',
};

const CLASS_STATUS_LABELS: Record<string, string> = {
  active: 'Đang hoạt động',
  completed: 'Đã kết thúc',
  paused: 'Tạm dừng',
  inactive: 'Ngừng hoạt động',
};

const TEACHER_STATUS_LABELS: Record<string, string> = {
  active: 'Đang giảng dạy',
  inactive: 'Tạm ngưng',
};

const SUBJECT_STATUS_LABELS: Record<string, string> = {
  active: 'Đang áp dụng',
  inactive: 'Ngừng áp dụng',
};

const MODE_LABELS: Record<string, string> = {
  online: 'Trực tuyến',
  offline: 'Trực tiếp',
  hybrid: 'Kết hợp',
  both: 'Trực tiếp & Trực tuyến',
};

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({ isOpen, onClose }) => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const requestGenRef = useRef(0);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResultsData | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const canViewAcademic = hasPermission(user, 'VIEW_ACADEMIC');
  const canViewFinancial = hasPermission(user, 'VIEW_FINANCIAL');

  useEffect(() => {
    if (!isOpen) {
      requestGenRef.current += 1;
      setIsSearching(false);
      return;
    }
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    if (!query.trim()) {
      requestGenRef.current += 1;
      setResults(null);
      setSearchError(null);
      setIsSearching(false);
      return;
    }
    const generation = ++requestGenRef.current;
    const timer = window.setTimeout(async () => {
      setIsSearching(true);
      setSearchError(null);
      try {
        const res = await api.search.query(query.trim());
        if (generation === requestGenRef.current) {
          setResults(res as SearchResultsData);
        }
      } catch (err) {
        if (generation === requestGenRef.current) {
          setResults(null);
          setSearchError(err instanceof Error ? err.message : 'Không thể tìm kiếm lúc này.');
        }
      } finally {
        if (generation === requestGenRef.current) {
          setIsSearching(false);
        }
      }
    }, 280);
    return () => window.clearTimeout(timer);
  }, [isOpen, query]);

  const navigateForEntity = (entity: 'student' | 'class' | 'teacher' | 'subject', id: number) => {
    onClose();
    if (canViewAcademic) {
      const pathMap = {
        student: `/students?id=${id}`,
        class: `/classes?id=${id}`,
        teacher: `/teachers?id=${id}`,
        subject: `/subjects?id=${id}`,
      };
      navigate(pathMap[entity]);
      return;
    }
    if (user?.role === 'accountant' && canViewFinancial) {
      navigate('/tuition');
      return;
    }
    if (user?.role === 'parent') {
      navigate('/parent-portal');
    }
  };

  const hasAnyResults = Boolean(
    results &&
      (results.students.length > 0 ||
        results.classes.length > 0 ||
        results.teachers.length > 0 ||
        results.subjects.length > 0),
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      ariaLabelledBy={titleId}
      backdropClassName="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-start justify-center p-4 pt-16 sm:pt-20 animate-in fade-in duration-150"
      panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-2xl w-full overflow-hidden"
    >
      <h2 id={titleId} className="sr-only">
        Tìm kiếm nhanh toàn hệ thống
      </h2>
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
        <Search className="w-5 h-5 text-slate-400 shrink-0" aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Từ khóa tìm kiếm"
          placeholder="Nhập tên học sinh, giáo viên, mã lớp hoặc môn học..."
          className="flex-1 text-sm bg-transparent focus:outline-hidden text-slate-900 dark:text-slate-50 placeholder:text-slate-400"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            aria-label="Xóa từ khóa tìm kiếm"
            className="text-xs font-semibold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 px-1.5 py-0.5 rounded"
          >
            Xóa
          </button>
        )}
        <button
          type="button"
          aria-label="Đóng tìm kiếm"
          onClick={onClose}
          className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      <div className="max-h-96 overflow-y-auto p-4 space-y-4">
        {isSearching && (
          <div className="text-center py-6 text-xs text-slate-400">Đang tìm kiếm...</div>
        )}

        {!isSearching && searchError && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
            {searchError}
          </div>
        )}

        {!isSearching && !searchError && results && (
          <>
            {results.students.length > 0 && (
              <div>
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                  Học sinh ({results.students.length})
                </h3>
                <div className="space-y-1">
                  {results.students.map((st) => (
                    <button
                      type="button"
                      key={st.id}
                      onClick={() => navigateForEntity('student', st.id)}
                      className="w-full text-left p-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/80 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer flex items-center justify-between transition"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-7 h-7 rounded-lg bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 flex items-center justify-center text-xs font-bold shrink-0">
                          HS
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-50 truncate">
                            {st.full_name} ({st.code})
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {st.grade ? `Khối ${st.grade}` : 'Chưa xếp khối'} • {STUDENT_STATUS_LABELS[st.status] || st.status}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {results.classes.length > 0 && (
              <div>
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                  Lớp học ({results.classes.length})
                </h3>
                <div className="space-y-1">
                  {results.classes.map((cls) => (
                    <button
                      type="button"
                      key={cls.id}
                      onClick={() => navigateForEntity('class', cls.id)}
                      className="w-full text-left p-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/80 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer flex items-center justify-between transition"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-7 h-7 rounded-lg bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 flex items-center justify-center text-xs font-bold shrink-0">
                          Lớp
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-50 truncate">
                            {formatClassName(cls.name)} ({cls.code})
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {MODE_LABELS[cls.mode || ''] || cls.mode || 'Chưa rõ hình thức'}
                            {cls.location ? ` • Phòng ${cls.location}` : ''} • {CLASS_STATUS_LABELS[cls.status] || cls.status}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {results.teachers.length > 0 && (
              <div>
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                  Giáo viên ({results.teachers.length})
                </h3>
                <div className="space-y-1">
                  {results.teachers.map((tch) => (
                    <button
                      type="button"
                      key={tch.id}
                      onClick={() => navigateForEntity('teacher', tch.id)}
                      className="w-full text-left p-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/80 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer flex items-center justify-between transition"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-7 h-7 rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 flex items-center justify-center text-xs font-bold shrink-0">
                          GV
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-50 truncate">
                            {tch.full_name} ({tch.code})
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {MODE_LABELS[tch.teaching_mode || ''] || 'Chưa rõ hình thức'} • {TEACHER_STATUS_LABELS[tch.status] || tch.status}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {results.subjects.length > 0 && (
              <div>
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                  Môn học ({results.subjects.length})
                </h3>
                <div className="space-y-1">
                  {results.subjects.map((subj) => (
                    <button
                      type="button"
                      key={subj.id}
                      onClick={() => navigateForEntity('subject', subj.id)}
                      className="w-full text-left p-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/80 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer flex items-center justify-between transition"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="w-7 h-7 rounded-lg bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 flex items-center justify-center text-xs font-bold shrink-0"
                          style={subj.calendar_color ? { backgroundColor: `${subj.calendar_color}22`, color: subj.calendar_color } : undefined}
                        >
                          MH
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-50 truncate">
                            {subj.name}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {SUBJECT_STATUS_LABELS[subj.status] || subj.status}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {!hasAnyResults && (
              <div className="text-center py-6 text-xs text-slate-400">
                Không tìm thấy kết quả phù hợp cho &ldquo;{query.trim()}&rdquo;
              </div>
            )}
          </>
        )}

        {!query.trim() && !isSearching && !searchError && (
          <div className="text-center py-6 text-xs text-slate-400">
            Gợi ý: Nhập tên học sinh, giáo viên, mã lớp học hoặc tên môn học.
          </div>
        )}
      </div>
    </Modal>
  );
};
