import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Trash2,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Folder,
  FolderOpen,
  ChevronDown,
  GraduationCap,
  Users,
  UserCheck,
  BookOpen,
  Calendar,
  ShieldAlert,
  Sparkles,
  Search,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react';
import { api } from '../api/client';
import {
  BulkPermanentDeleteModal,
  CleanupModal,
  DeleteAllModal,
  ForceDeleteModal,
  ForceDeleteReportModal,
  PermanentDeleteModal,
} from '../features/trash/TrashModals';
import { useToast } from '../components/useToast';
import { formatClassName, formatDate, formatDateTime } from '../utils/formatters';
import { requireSuccessfulMutation } from '../utils/mutationResult';
import { usePermissions } from '../utils/permissions';
import { matchesVietnameseSearch, normalizeVietnameseSearch } from '../utils/vietnameseSearch';

interface TrashModuleConfig {
  key: string;
  title: string;
  itemTitle: string;
  icon: React.ComponentType<{ className?: string }>;
  folderColor: string;
  getDisplayName: (item: any) => string;
  getSubInfo?: (item: any) => string | undefined;
}

// Strictly ordered: 1. Lớp học, 2. Học sinh, 3. Giáo viên, 4. Môn học, 5. Buổi học
const MODULE_CONFIGS: TrashModuleConfig[] = [
  {
    key: 'classes',
    title: 'Lớp học',
    itemTitle: 'lớp học',
    icon: GraduationCap,
    folderColor: 'text-indigo-500',
    getDisplayName: (item: any) => formatClassName(item.name || `Lớp #${item.id}`),
    getSubInfo: (item: any) => item.code,
  },
  {
    key: 'students',
    title: 'Học sinh',
    itemTitle: 'học sinh',
    icon: Users,
    folderColor: 'text-blue-500',
    getDisplayName: (item: any) => item.full_name || `Học sinh #${item.id}`,
    getSubInfo: (item: any) => item.code,
  },
  {
    key: 'teachers',
    title: 'Giáo viên',
    itemTitle: 'giáo viên',
    icon: UserCheck,
    folderColor: 'text-emerald-500',
    getDisplayName: (item: any) => item.full_name || `Giáo viên #${item.id}`,
    getSubInfo: (item: any) => item.code,
  },
  {
    key: 'subjects',
    title: 'Môn học',
    itemTitle: 'môn học',
    icon: BookOpen,
    folderColor: 'text-amber-500',
    getDisplayName: (item: any) => item.name || `Môn học #${item.id}`,
    getSubInfo: (item: any) => item.notes,
  },
  {
    key: 'lessons',
    title: 'Buổi học',
    itemTitle: 'buổi học',
    icon: Calendar,
    folderColor: 'text-purple-500',
    getDisplayName: (item: any) => `Buổi học #${item.id} (${item.date ? formatDate(item.date) : 'Chưa rõ ngày'})`,
    getSubInfo: (item: any) =>
      item.start_time && item.end_time
        ? `${String(item.start_time).slice(0, 5)} - ${String(item.end_time).slice(0, 5)}`
        : undefined,
  },
];

const PAGE_SIZE = 25;

export const Trash: React.FC = () => {
  const { toast } = useToast();
  const { user, can } = usePermissions();
  const canManageTrash = user?.role === 'admin' && can('MANAGE_TRASH');

  const [trashData, setTrashData] = useState<Record<string, any[]>>({
    classes: [],
    students: [],
    teachers: [],
    subjects: [],
    lessons: [],
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Folder open/closed state (collapsed by default)
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  // Selection state per module
  const [selectedIds, setSelectedIds] = useState<Record<string, number[]>>({});
  // Pagination state per module
  const [pages, setPages] = useState<Record<string, number>>({});

  // Single delete modal target
  const [permanentDeleteTarget, setPermanentDeleteTarget] = useState<{
    module: string;
    id: number;
    name: string;
  } | null>(null);

  // Bulk delete modal target
  const [bulkDeleteTarget, setBulkDeleteTarget] = useState<{
    module: string;
    ids: number[];
    items: Array<{ id: number; name: string; code?: string }>;
  } | null>(null);

  // "Xóa tất cả" dangerous modal target
  const [deleteAllTarget, setDeleteAllTarget] = useState<{
    module: string;
    title: string;
    count: number;
  } | null>(null);
  const [isDeletingAll, setIsDeletingAll] = useState(false);

  // Safe Force Delete states
  const [forceDeleteModal, setForceDeleteModal] = useState<{
    isOpen: boolean;
    loading: boolean;
    module: string;
    ids: number[];
    preview: any | null;
  } | null>(null);
  const [isExecutingForceDelete, setIsExecutingForceDelete] = useState(false);
  const [forceDeleteReport, setForceDeleteReport] = useState<{
    isOpen: boolean;
    moduleTitle: string;
    result: any;
  } | null>(null);

  // Safe Retention Cleanup states
  const [cleanupModal, setCleanupModal] = useState<{
    isOpen: boolean;
    loading: boolean;
    preview: any | null;
  } | null>(null);
  const [isExecutingCleanup, setIsExecutingCleanup] = useState(false);

  const mountedRef = useRef(true);
  const listGenRef = useRef(0);
  const forcePreviewGenRef = useRef(0);
  const cleanupPreviewGenRef = useRef(0);
  const actionLockRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      listGenRef.current += 1;
      forcePreviewGenRef.current += 1;
      cleanupPreviewGenRef.current += 1;
    };
  }, []);

  const loadTrash = useCallback(async () => {
    const generation = ++listGenRef.current;
    try {
      setLoading(true);
      setLoadError(null);
      const res = await api.trash.list();
      if (!mountedRef.current || generation !== listGenRef.current) return;
      setTrashData(res || { classes: [], students: [], teachers: [], subjects: [], lessons: [] });
    } catch (err: any) {
      if (!mountedRef.current || generation !== listGenRef.current) return;
      const msg = err.message || 'Lỗi khi tải thùng rác.';
      setLoadError(msg);
      toast(msg, 'error');
    } finally {
      if (mountedRef.current && generation === listGenRef.current) {
        setLoading(false);
      }
    }
  }, [toast]);

  useEffect(() => {
    void loadTrash();
  }, [loadTrash]);

  const toggleFolder = (moduleKey: string) => {
    setExpandedFolders((prev) => ({
      ...prev,
      [moduleKey]: !prev[moduleKey],
    }));
  };

  const handleRestore = async (module: string, id: number) => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    try {
      requireSuccessfulMutation(
        await api.trash.restore(module, id),
        'Không thể khôi phục mục đã chọn.',
      );
      if (!mountedRef.current) return;
      toast('Khôi phục mục đã chọn thành công!', 'success');
      setSelectedIds((prev) => ({
        ...prev,
        [module]: (prev[module] || []).filter((item) => item !== id),
      }));
      await loadTrash();
    } catch (err: any) {
      if (mountedRef.current) toast(err.message || 'Lỗi khi khôi phục', 'error');
    } finally {
      actionLockRef.current = false;
    }
  };

  const handlePermanentDelete = async () => {
    if (!permanentDeleteTarget || actionLockRef.current) return;
    actionLockRef.current = true;
    try {
      requireSuccessfulMutation(
        await api.trash.permanentDelete(permanentDeleteTarget.module, permanentDeleteTarget.id),
        'Không thể xóa vĩnh viễn mục đã chọn.',
      );
      if (!mountedRef.current) return;
      toast('Đã xóa vĩnh viễn dữ liệu khỏi hệ thống!', 'success');
      setSelectedIds((prev) => ({
        ...prev,
        [permanentDeleteTarget.module]: (prev[permanentDeleteTarget.module] || []).filter(
          (id) => id !== permanentDeleteTarget.id,
        ),
      }));
      setPermanentDeleteTarget(null);
      await loadTrash();
    } catch (err: any) {
      if (mountedRef.current) toast(err.message || 'Lỗi khi xóa vĩnh viễn', 'error');
      throw err;
    } finally {
      actionLockRef.current = false;
    }
  };

  const handleBulkPermanentDelete = async () => {
    if (!bulkDeleteTarget || bulkDeleteTarget.ids.length === 0 || actionLockRef.current) return;
    actionLockRef.current = true;
    try {
      const res = await api.trash.bulkPermanentDelete(bulkDeleteTarget.module, bulkDeleteTarget.ids);
      if (!mountedRef.current) return;
      const modConfig = MODULE_CONFIGS.find((m) => m.key === bulkDeleteTarget.module);
      const label = modConfig ? modConfig.itemTitle : bulkDeleteTarget.module;

      if (res.ok === false) {
        const firstReason = res.rejected_items?.[0]?.reason || res.message || 'Không thể xóa các bản ghi đã chọn.';
        toast(firstReason, 'error');
        return;
      }

      if (res.rejected_count && res.rejected_count > 0) {
        if (res.deleted_count > 0) {
          toast(
            `Đã xóa vĩnh viễn ${res.deleted_count} ${label}. ${res.rejected_count} mục bị từ chối do có ràng buộc.`,
            'info',
          );
        } else {
          const firstReason = res.rejected_items?.[0]?.reason || 'Có dữ liệu liên quan không thể xóa.';
          toast(`Không thể xóa: ${firstReason}`, 'error');
        }
      } else {
        toast(`Đã xóa vĩnh viễn ${res.deleted_count || bulkDeleteTarget.ids.length} ${label} thành công!`, 'success');
      }

      setSelectedIds((prev) => ({
        ...prev,
        [bulkDeleteTarget.module]: [],
      }));
      setBulkDeleteTarget(null);
      await loadTrash();
    } catch (err: any) {
      if (mountedRef.current) toast(err.message || 'Lỗi khi xóa vĩnh viễn hàng loạt', 'error');
      throw err;
    } finally {
      actionLockRef.current = false;
    }
  };

  const handleOpenDeleteAllModal = (moduleKey: string, count: number) => {
    if (count === 0) return;
    const modConfig = MODULE_CONFIGS.find((m) => m.key === moduleKey);
    setDeleteAllTarget({
      module: moduleKey,
      title: modConfig ? modConfig.title : moduleKey,
      count,
    });
  };

  const handleConfirmDeleteAll = async () => {
    if (!deleteAllTarget || actionLockRef.current) return;
    actionLockRef.current = true;
    try {
      setIsDeletingAll(true);
      const res = await api.trash.permanentAll(deleteAllTarget.module);
      if (!mountedRef.current) return;
      const label = deleteAllTarget.title;

      if (res.ok === false) {
        const firstReason = res.rejected_items?.[0]?.reason || res.message || 'Không thể xóa dữ liệu trong Thùng rác.';
        toast(firstReason, 'error');
        return;
      }

      if (res.rejected_count && res.rejected_count > 0) {
        if (res.deleted_count > 0) {
          toast(
            `Đã xóa vĩnh viễn ${res.deleted_count} ${label}. ${res.rejected_count} mục bị từ chối do có ràng buộc.`,
            'info',
          );
        } else {
          const firstReason = res.rejected_items?.[0]?.reason || 'Có dữ liệu liên quan không thể xóa.';
          toast(`Không thể xóa: ${firstReason} (${res.rejected_count} mục bị từ chối)`, 'error');
        }
      } else {
        toast(`Đã xóa vĩnh viễn tất cả ${res.deleted_count} ${label} trong thùng rác thành công!`, 'success');
      }

      setSelectedIds((prev) => ({
        ...prev,
        [deleteAllTarget.module]: [],
      }));
      setDeleteAllTarget(null);
      await loadTrash();
    } catch (err: any) {
      if (mountedRef.current) toast(err.message || 'Lỗi khi xóa tất cả', 'error');
    } finally {
      actionLockRef.current = false;
      if (mountedRef.current) setIsDeletingAll(false);
    }
  };

  const handleOpenForceDeleteModal = async (moduleKey: string, ids: number[]) => {
    if (!ids || ids.length === 0) return;
    const generation = ++forcePreviewGenRef.current;
    setForceDeleteModal({
      isOpen: true,
      loading: true,
      module: moduleKey,
      ids,
      preview: null,
    });
    try {
      const preview = await api.trash.forceDeletePreview(moduleKey, ids);
      if (!mountedRef.current || generation !== forcePreviewGenRef.current) return;
      setForceDeleteModal({
        isOpen: true,
        loading: false,
        module: moduleKey,
        ids,
        preview,
      });
    } catch (err: any) {
      if (!mountedRef.current || generation !== forcePreviewGenRef.current) return;
      toast(err.message || 'Lỗi khi kiểm tra dữ liệu xóa cưỡng bức', 'error');
      setForceDeleteModal(null);
    }
  };

  const handleConfirmForceDelete = async () => {
    if (!forceDeleteModal || !forceDeleteModal.preview || actionLockRef.current) return;
    const { module, preview } = forceDeleteModal;
    const eligibleIds = (preview.eligible_items || []).map((i: any) => i.id);
    if (eligibleIds.length === 0) {
      toast('Không có bản ghi nào đủ điều kiện để xóa cưỡng bức', 'error');
      return;
    }

    actionLockRef.current = true;
    try {
      setIsExecutingForceDelete(true);
      const res = await api.trash.forceDeleteExecute(module, eligibleIds);
      if (!mountedRef.current) return;
      const modConfig = MODULE_CONFIGS.find((m) => m.key === module);
      const label = modConfig ? modConfig.title : module;

      setForceDeleteModal(null);
      setSelectedIds((prev) => ({
        ...prev,
        [module]: (prev[module] || []).filter((id) => !res.deleted_ids?.includes(id)),
      }));

      await loadTrash();

      setForceDeleteReport({
        isOpen: true,
        moduleTitle: label,
        result: res,
      });

      if (res.ok !== false && res.deleted_count > 0) {
        toast(`Đã xóa cưỡng bức an toàn ${res.deleted_count} bản ghi!`, 'success');
      } else {
        toast(res.message || 'Không thể xóa cưỡng bức các bản ghi đã chọn.', 'error');
      }
    } catch (err: any) {
      if (mountedRef.current) toast(err.message || 'Lỗi khi thực hiện xóa cưỡng bức', 'error');
    } finally {
      actionLockRef.current = false;
      if (mountedRef.current) setIsExecutingForceDelete(false);
    }
  };

  const handleCancelForceDelete = () => {
    forcePreviewGenRef.current += 1;
    setForceDeleteModal(null);
  };

  const handleOpenCleanupModal = async () => {
    const generation = ++cleanupPreviewGenRef.current;
    try {
      setCleanupModal({
        isOpen: true,
        loading: true,
        preview: null,
      });
      const res = await api.trash.cleanupPreview();
      if (!mountedRef.current || generation !== cleanupPreviewGenRef.current) return;
      setCleanupModal({
        isOpen: true,
        loading: false,
        preview: res,
      });
    } catch (err: any) {
      if (!mountedRef.current || generation !== cleanupPreviewGenRef.current) return;
      toast(err.message || 'Lỗi khi kiểm tra dữ liệu dọn dẹp', 'error');
      setCleanupModal(null);
    }
  };

  const handleCloseCleanupModal = () => {
    cleanupPreviewGenRef.current += 1;
    setCleanupModal(null);
  };

  const handleExecuteCleanup = async () => {
    if (!cleanupModal?.preview || actionLockRef.current) return;
    actionLockRef.current = true;
    try {
      setIsExecutingCleanup(true);
      const res = await api.trash.cleanupExecute();
      if (!mountedRef.current) return;
      if (res.deleted_count > 0) {
        if (res.rejected_count > 0) {
          toast(
            `Đã dọn dẹp ${res.deleted_count} bản ghi quá 30 ngày. Giữ lại ${res.rejected_count} bản ghi do có ràng buộc bảo vệ.`,
            'info',
          );
        } else {
          toast(`Đã dọn dẹp thành công ${res.deleted_count} bản ghi quá 30 ngày!`, 'success');
        }
      } else if (res.rejected_count > 0) {
        toast(`Không thể dọn dẹp: ${res.rejected_count} bản ghi đều có dữ liệu ràng buộc cần bảo vệ.`, 'error');
      } else {
        toast('Không có bản ghi nào trong thùng rác quá 30 ngày cần dọn dẹp.', 'info');
      }
      setCleanupModal(null);
      await loadTrash();
    } catch (err: any) {
      if (mountedRef.current) toast(err.message || 'Lỗi khi thực hiện dọn dẹp Thùng rác', 'error');
    } finally {
      actionLockRef.current = false;
      if (mountedRef.current) setIsExecutingCleanup(false);
    }
  };

  const handleToggleSelectItem = (moduleKey: string, itemId: number, checked: boolean) => {
    setSelectedIds((prev) => {
      const current = prev[moduleKey] || [];
      const updated = checked ? Array.from(new Set([...current, itemId])) : current.filter((id) => id !== itemId);
      return { ...prev, [moduleKey]: updated };
    });
  };

  const handleToggleSelectAll = (moduleKey: string, visibleItems: any[], checked: boolean) => {
    const visibleIds = visibleItems.map((item) => item.id);
    setSelectedIds((prev) => {
      const current = prev[moduleKey] || [];
      if (checked) {
        return { ...prev, [moduleKey]: Array.from(new Set([...current, ...visibleIds])) };
      }
      return { ...prev, [moduleKey]: current.filter((id) => !visibleIds.includes(id)) };
    });
  };

  const handleClearSelection = (moduleKey: string) => {
    setSelectedIds((prev) => ({ ...prev, [moduleKey]: [] }));
  };

  const handleOpenBulkDeleteModal = (moduleKey: string, allItems: any[]) => {
    const modSelected = selectedIds[moduleKey] || [];
    if (modSelected.length === 0) return;

    const modConfig = MODULE_CONFIGS.find((m) => m.key === moduleKey);
    const affectedItems = allItems
      .filter((i) => modSelected.includes(i.id))
      .map((i) => ({
        id: i.id,
        name: modConfig ? modConfig.getDisplayName(i) : `Mục #${i.id}`,
        code: modConfig?.getSubInfo?.(i),
      }));

    setBulkDeleteTarget({
      module: moduleKey,
      ids: modSelected,
      items: affectedItems,
    });
  };

  const normalizedSearch = normalizeVietnameseSearch(searchQuery);
  const totalItems = Object.values(trashData).reduce((sum, list) => sum + (list?.length || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Trash2 className="w-5 h-5 text-rose-600" />
            Thùng rác &amp; Khôi phục dữ liệu
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Xem lại, khôi phục hoặc dọn dẹp an toàn các bản ghi đã xóa mềm.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void loadTrash()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold shadow-xs transition disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>

          {canManageTrash && (
            <button
              type="button"
              data-testid="cleanup-trash-btn"
              onClick={() => void handleOpenCleanupModal()}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 text-white rounded-xl text-xs font-semibold shadow-xs transition cursor-pointer"
              title="Dọn dẹp an toàn các bản ghi đã xóa mềm quá 30 ngày và không có ràng buộc liên quan"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>Dọn dẹp Thùng rác (&gt;30 ngày)</span>
            </button>
          )}

          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700">
            <span>Tổng số đã xóa mềm:</span>
            <span className="font-bold text-rose-600 dark:text-rose-400 font-mono">
              {totalItems.toLocaleString('vi-VN')} bản ghi
            </span>
          </div>
        </div>
      </div>

      {/* Vietnamese diacritic-insensitive search bar */}
      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
        <input
          type="text"
          aria-label="Tìm kiếm trong thùng rác"
          value={searchQuery}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setPages({});
          }}
          placeholder="Tìm theo tên, mã hoặc ngày buổi học trong thùng rác..."
          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-2.5 pl-9 pr-3 text-xs text-slate-900 dark:text-white focus:border-blue-500 focus:outline-hidden"
        />
      </div>

      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300"
        >
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadTrash()}
            className="rounded-lg bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      )}

      {loading ? (
        <div className="text-center py-20 text-xs text-slate-400">Đang tải dữ liệu thùng rác...</div>
      ) : (
        <div className="space-y-4">
          {MODULE_CONFIGS.map((config) => {
            const allItems = trashData[config.key] || [];
            const items = normalizedSearch
              ? allItems.filter((item) => {
                  const displayName = config.getDisplayName(item);
                  const subInfo = config.getSubInfo?.(item) || '';
                  return (
                    matchesVietnameseSearch(displayName, normalizedSearch) ||
                    matchesVietnameseSearch(subInfo, normalizedSearch) ||
                    matchesVietnameseSearch(String(item.id), normalizedSearch)
                  );
                })
              : allItems;

            const isExpanded = Boolean(expandedFolders[config.key] || (normalizedSearch && items.length > 0));
            const selected = selectedIds[config.key] || [];
            const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
            const currentPage = Math.min(pages[config.key] || 1, totalPages);
            const isPaginated = items.length > PAGE_SIZE;

            const startIndex = (currentPage - 1) * PAGE_SIZE;
            const visibleItems = items.slice(startIndex, startIndex + PAGE_SIZE);

            const isAllVisibleSelected =
              visibleItems.length > 0 && visibleItems.every((item) => selected.includes(item.id));

            const ModuleIcon = config.icon;

            return (
              <div
                key={config.key}
                data-testid={`trash-folder-${config.key}`}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs transition"
              >
                {/* Folder Accordion Header */}
                <div
                  onClick={() => toggleFolder(config.key)}
                  className="p-3.5 bg-slate-50/80 dark:bg-slate-800/80 hover:bg-slate-100/80 dark:hover:bg-slate-800 cursor-pointer select-none border-b border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between gap-3 flex-wrap transition"
                >
                  {/* Left: Folder Icon + Title + Count */}
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-slate-700/60 shadow-2xs ${config.folderColor}`}
                    >
                      {isExpanded ? <FolderOpen className="w-4 h-4" /> : <Folder className="w-4 h-4" />}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <ModuleIcon className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      <span className="font-bold text-sm text-slate-900 dark:text-white">{config.title}</span>
                    </div>
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-medium ml-1">
                      {normalizedSearch
                        ? `${items.length.toLocaleString('vi-VN')} / ${allItems.length.toLocaleString('vi-VN')} bản ghi`
                        : `${allItems.length.toLocaleString('vi-VN')} bản ghi`}
                    </span>
                  </div>

                  {/* Right: "Xóa tất cả" button + [Mở] / [Thu gọn] toggle */}
                  <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    {canManageTrash && (
                      <button
                        type="button"
                        disabled={allItems.length === 0}
                        onClick={() => handleOpenDeleteAllModal(config.key, allItems.length)}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-900/50 rounded-xl font-bold text-xs border border-rose-200/60 dark:border-rose-800/60 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                        title={
                          allItems.length === 0
                            ? 'Không có bản ghi nào để xóa'
                            : `Xóa tất cả ${allItems.length} ${config.itemTitle} trong thùng rác`
                        }
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Xóa tất cả</span>
                      </button>
                    )}

                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => toggleFolder(config.key)}
                      className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-200/60 hover:bg-slate-200 text-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 dark:text-slate-200 rounded-xl text-xs font-semibold transition cursor-pointer"
                      aria-label={isExpanded ? `Thu gọn ${config.title}` : `Mở ${config.title}`}
                    >
                      <span>{isExpanded ? 'Thu gọn' : 'Mở'}</span>
                      {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {/* Folder Body */}
                {isExpanded && (
                  <div>
                    {items.length === 0 ? (
                      <div className="p-8 text-center text-xs text-slate-400">
                        {normalizedSearch
                          ? `Không tìm thấy ${config.itemTitle} khớp với "${searchQuery.trim()}".`
                          : `Không có ${config.itemTitle} nào đang nằm trong thùng rác.`}
                      </div>
                    ) : (
                      <div>
                        {/* Inner Selection Toolbar */}
                        <div className="p-3 bg-slate-100/50 dark:bg-slate-800/40 border-b border-slate-200/60 dark:border-slate-800 text-xs flex items-center justify-between flex-wrap gap-2">
                          <div className="flex items-center gap-2.5">
                            {canManageTrash && (
                              <label
                                className="inline-flex items-center gap-1.5 cursor-pointer select-none"
                                title={
                                  isPaginated
                                    ? 'Chọn tất cả bản ghi đang hiển thị'
                                    : 'Chọn tất cả bản ghi trong nhóm'
                                }
                              >
                                <input
                                  type="checkbox"
                                  checked={isAllVisibleSelected}
                                  onChange={(e) => handleToggleSelectAll(config.key, visibleItems, e.target.checked)}
                                  className="w-4 h-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500 cursor-pointer accent-rose-600"
                                  aria-label={`Chọn tất cả ${config.title}`}
                                />
                                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                                  {isPaginated ? 'Chọn tất cả đang hiển thị' : 'Chọn tất cả'}
                                </span>
                              </label>
                            )}
                            {selected.length > 0 && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200/60 dark:border-rose-800/60">
                                Đã chọn {selected.length}
                              </span>
                            )}
                          </div>

                          {canManageTrash && selected.length > 0 && (
                            <div className="flex items-center gap-2 flex-wrap">
                              <button
                                type="button"
                                onClick={() => handleClearSelection(config.key)}
                                className="px-2.5 py-1 text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700 rounded-lg text-xs font-semibold transition cursor-pointer"
                              >
                                Bỏ chọn
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenBulkDeleteModal(config.key, allItems)}
                                className="flex items-center gap-1.5 px-3 py-1 bg-rose-600 text-white hover:bg-rose-700 rounded-lg text-xs font-bold shadow-xs transition cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Xóa vĩnh viễn ({selected.length})</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleOpenForceDeleteModal(config.key, selected)}
                                className="flex items-center gap-1.5 px-3 py-1 bg-amber-600 text-white hover:bg-amber-700 rounded-lg text-xs font-bold shadow-xs transition cursor-pointer"
                                title="Xóa cưỡng bức an toàn dữ liệu đã chọn"
                              >
                                <ShieldAlert className="w-3.5 h-3.5" />
                                <span>Xóa cưỡng bức ({selected.length})</span>
                              </button>
                            </div>
                          )}
                        </div>

                        {/* List Rows */}
                        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                          {visibleItems.map((item: any) => {
                            const isSelected = selected.includes(item.id);
                            const displayName = config.getDisplayName(item);
                            const subInfo = config.getSubInfo?.(item);

                            return (
                              <div
                                key={item.id}
                                className={`p-3 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition ${
                                  isSelected ? 'bg-rose-50/40 dark:bg-rose-950/20' : ''
                                }`}
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  {canManageTrash && (
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      onChange={(e) => handleToggleSelectItem(config.key, item.id, e.target.checked)}
                                      className="w-4 h-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500 cursor-pointer accent-rose-600 shrink-0"
                                      aria-label={`Chọn ${displayName}`}
                                    />
                                  )}
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-bold text-slate-900 dark:text-white">{displayName}</span>
                                      {subInfo && (
                                        <span className="text-slate-500 dark:text-slate-400 text-[11px] font-mono">
                                          {subInfo}
                                        </span>
                                      )}
                                    </div>
                                    {item.deleted_at && (
                                      <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                                        Đã xóa lúc: {formatDateTime(item.deleted_at)}
                                      </p>
                                    )}
                                  </div>
                                </div>

                                {canManageTrash && (
                                  <div className="flex items-center gap-2 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => void handleRestore(config.key, item.id)}
                                      aria-label={`Khôi phục ${displayName}`}
                                      className="flex items-center gap-1 px-3 py-1 bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-900/50 rounded-lg font-semibold transition cursor-pointer"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5" />
                                      <span>Khôi phục</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPermanentDeleteTarget({
                                          module: config.key,
                                          id: item.id,
                                          name: displayName,
                                        })
                                      }
                                      aria-label={`Xóa vĩnh viễn ${displayName}`}
                                      className="px-2.5 py-1 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg font-semibold transition cursor-pointer"
                                    >
                                      Xóa vĩnh viễn
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleOpenForceDeleteModal(config.key, [item.id])}
                                      aria-label={`Xóa cưỡng bức ${displayName}`}
                                      className="flex items-center gap-1 px-2.5 py-1 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-lg font-semibold transition cursor-pointer"
                                      title="Xóa cưỡng bức an toàn bản ghi này"
                                    >
                                      <ShieldAlert className="w-3 h-3" />
                                      <span>Xóa cưỡng bức</span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        {/* Pagination footer */}
                        {isPaginated && (
                          <div className="p-2.5 bg-slate-50/50 dark:bg-slate-800/40 border-t border-slate-200 dark:border-slate-800 text-[11px] flex items-center justify-between text-slate-500 dark:text-slate-400">
                            <span>
                              Hiển thị {startIndex + 1}-{Math.min(startIndex + PAGE_SIZE, items.length)} /{' '}
                              {items.length} bản ghi
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={currentPage <= 1}
                                onClick={() => setPages((prev) => ({ ...prev, [config.key]: currentPage - 1 }))}
                                className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed"
                                aria-label={`Trang trước nhóm ${config.title}`}
                                title="Trang trước"
                              >
                                <ChevronLeft className="w-4 h-4" />
                              </button>
                              <span className="font-semibold px-2">
                                {currentPage} / {totalPages}
                              </span>
                              <button
                                type="button"
                                disabled={currentPage >= totalPages}
                                onClick={() => setPages((prev) => ({ ...prev, [config.key]: currentPage + 1 }))}
                                className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed"
                                aria-label={`Trang sau nhóm ${config.title}`}
                                title="Trang sau"
                              >
                                <ChevronRight className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <PermanentDeleteModal
        canManageTrash={canManageTrash}
        target={permanentDeleteTarget}
        onConfirm={handlePermanentDelete}
        onClose={() => setPermanentDeleteTarget(null)}
      />

      <BulkPermanentDeleteModal
        canManageTrash={canManageTrash}
        target={bulkDeleteTarget}
        itemTitle={MODULE_CONFIGS.find((m) => m.key === bulkDeleteTarget?.module)?.itemTitle || 'bản ghi'}
        onConfirm={handleBulkPermanentDelete}
        onClose={() => setBulkDeleteTarget(null)}
      />

      <DeleteAllModal
        canManageTrash={canManageTrash}
        target={deleteAllTarget}
        isDeleting={isDeletingAll}
        onConfirm={() => void handleConfirmDeleteAll()}
        onClose={() => setDeleteAllTarget(null)}
      />

      <ForceDeleteModal
        canManageTrash={canManageTrash}
        modal={forceDeleteModal}
        isExecuting={isExecutingForceDelete}
        onConfirm={() => void handleConfirmForceDelete()}
        onCancel={handleCancelForceDelete}
      />

      <ForceDeleteReportModal
        canManageTrash={canManageTrash}
        report={forceDeleteReport}
        onClose={() => setForceDeleteReport(null)}
      />

      <CleanupModal
        modal={cleanupModal}
        isExecuting={isExecutingCleanup}
        onConfirm={() => void handleExecuteCleanup()}
        onClose={handleCloseCleanupModal}
      />
    </div>
  );
};
