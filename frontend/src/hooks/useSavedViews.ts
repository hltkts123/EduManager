import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import type { ToastType } from '../components/ToastContext';

export interface SavedViewRecord<TConfig = Record<string, unknown>> {
  id: number;
  module: string;
  name: string;
  config: TConfig;
  is_default: boolean;
}

interface UseSavedViewsOptions<TConfig extends Record<string, unknown>> {
  module: string;
  config: TConfig;
  applyConfig: (config: Partial<TConfig>) => void;
  toast: (message: unknown, type?: ToastType) => void;
}

const sortViews = <TConfig,>(views: SavedViewRecord<TConfig>[]) => (
  [...views].sort((left, right) => (
    Number(right.is_default) - Number(left.is_default) ||
    left.name.localeCompare(right.name, 'vi', { sensitivity: 'base' }) ||
    left.id - right.id
  ))
);

export function useSavedViews<TConfig extends Record<string, unknown>>({
  module,
  config,
  applyConfig,
  toast,
}: UseSavedViewsOptions<TConfig>) {
  const [views, setViews] = useState<SavedViewRecord<TConfig>[]>([]);
  const [selectedViewId, setSelectedViewId] = useState<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    void api.views.list(module)
      .then((items) => {
        if (cancelled || !mountedRef.current) return;
        const nextViews = sortViews((items || []) as SavedViewRecord<TConfig>[]);
        setViews(nextViews);
        const defaultView = nextViews.find((view) => view.is_default);
        setSelectedViewId(defaultView?.id ?? null);
        if (defaultView) applyConfig(defaultView.config);
      })
      .catch((error: any) => {
        if (!cancelled && mountedRef.current) {
          toast(error?.message || 'Không thể tải các chế độ xem đã lưu.', 'error');
        }
      });

    return () => {
      cancelled = true;
      mountedRef.current = false;
    };
  }, [applyConfig, module, toast]);

  const saveView = useCallback(async (name: string) => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast('Vui lòng nhập tên chế độ xem.', 'error');
      return;
    }
    try {
      const saved = await api.views.save({ module, name: trimmedName, config, is_default: false });
      if (!mountedRef.current) return;
      const nextView = saved as SavedViewRecord<TConfig>;
      setViews((current) => sortViews([...current.filter((view) => view.id !== nextView.id), nextView]));
      setSelectedViewId(nextView.id);
      toast(`Đã lưu chế độ xem “${trimmedName}”.`, 'success');
    } catch (error: any) {
      toast(error?.message || 'Không thể lưu chế độ xem.', 'error');
      throw error;
    }
  }, [config, module, toast]);

  const selectView = useCallback((id: number | null) => {
    setSelectedViewId(id);
    if (id === null) return;
    const view = views.find((candidate) => candidate.id === id);
    if (view) applyConfig(view.config);
  }, [applyConfig, views]);

  const deleteView = useCallback(async (id: number) => {
    const view = views.find((candidate) => candidate.id === id);
    if (!view) return;
    try {
      await api.views.delete(id);
      if (!mountedRef.current) return;
      setViews((current) => current.filter((candidate) => candidate.id !== id));
      setSelectedViewId((current) => (current === id ? null : current));
      toast(`Đã xoá chế độ xem “${view.name}”.`, 'success');
    } catch (error: any) {
      toast(error?.message || 'Không thể xoá chế độ xem.', 'error');
      throw error;
    }
  }, [toast, views]);

  const setDefaultView = useCallback(async (id: number) => {
    const view = views.find((candidate) => candidate.id === id);
    if (!view || view.is_default) return;
    try {
      const saved = await api.views.update(id, {
        module: view.module,
        name: view.name,
        config: view.config,
        is_default: true,
      });
      if (!mountedRef.current) return;
      const updatedView = saved as SavedViewRecord<TConfig>;
      setViews((current) => sortViews(current.map((candidate) => (
        candidate.module === updatedView.module
          ? { ...candidate, is_default: candidate.id === updatedView.id }
          : candidate
      ))));
      setSelectedViewId(updatedView.id);
      toast(`Đã đặt “${updatedView.name}” làm mặc định.`, 'success');
    } catch (error: any) {
      toast(error?.message || 'Không thể đặt chế độ xem mặc định.', 'error');
      throw error;
    }
  }, [toast, views]);

  const renameView = useCallback(async (id: number, name: string) => {
    const trimmedName = name.trim();
    const view = views.find((candidate) => candidate.id === id);
    if (!trimmedName) {
      toast('Vui lòng nhập tên chế độ xem.', 'error');
      return;
    }
    if (!view) return;
    try {
      const saved = await api.views.update(id, {
        module: view.module,
        name: trimmedName,
        config: view.config,
        is_default: view.is_default,
      });
      if (!mountedRef.current) return;
      const updatedView = saved as SavedViewRecord<TConfig>;
      setViews((current) => sortViews(current.map((candidate) => (
        candidate.id === updatedView.id ? updatedView : candidate
      ))));
      setSelectedViewId(updatedView.id);
      toast(`Đã đổi tên chế độ xem thành “${updatedView.name}”.`, 'success');
    } catch (error: any) {
      toast(error?.message || 'Không thể đổi tên chế độ xem.', 'error');
      throw error;
    }
  }, [toast, views]);

  return {
    savedViews: views,
    selectedViewId,
    saveView,
    selectView,
    deleteView,
    setDefaultView,
    renameView,
  };
}
