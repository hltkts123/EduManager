import { useState, useCallback } from 'react';

export function useRowSelection<T extends { id: number }>() {
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [lastSelectedId, setLastSelectedId] = useState<number | null>(null);

  const handleRowClick = useCallback(
    (id: number, event: { shiftKey?: boolean }, list: T[]) => {
      const isShift = Boolean(event.shiftKey);
      if (isShift && lastSelectedId !== null) {
        const lastIndex = list.findIndex((item) => item.id === lastSelectedId);
        const currentIndex = list.findIndex((item) => item.id === id);

        if (lastIndex !== -1 && currentIndex !== -1) {
          const start = Math.min(lastIndex, currentIndex);
          const end = Math.max(lastIndex, currentIndex);
          const rangeIds = list.slice(start, end + 1).map((item) => item.id);

          setSelectedIds((prev) => {
            const nextSet = new Set(prev);
            rangeIds.forEach((rangeId) => nextSet.add(rangeId));
            return Array.from(nextSet);
          });
          return;
        }
      }

      setLastSelectedId(id);
      setSelectedIds((prev) =>
        prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
      );
    },
    [lastSelectedId]
  );

  const handleSelectAll = useCallback((checked: boolean, list: T[]) => {
    if (checked) {
      setSelectedIds((prev) => {
        const nextSet = new Set(prev);
        list.forEach((item) => nextSet.add(item.id));
        return Array.from(nextSet);
      });
    } else {
      const visibleIds = new Set(list.map((item) => item.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.has(id)));
    }
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedIds([]);
    setLastSelectedId(null);
  }, []);

  const isAllSelected = useCallback(
    (list: T[]) => {
      if (list.length === 0) return false;
      return list.every((item) => selectedIds.includes(item.id));
    },
    [selectedIds]
  );

  const isSomeSelected = useCallback(
    (list: T[]) => {
      if (list.length === 0) return false;
      const some = list.some((item) => selectedIds.includes(item.id));
      const all = list.every((item) => selectedIds.includes(item.id));
      return some && !all;
    },
    [selectedIds]
  );

  return {
    selectedIds,
    setSelectedIds,
    lastSelectedId,
    setLastSelectedId,
    handleRowClick,
    handleSelectAll,
    clearSelection,
    isAllSelected,
    isSomeSelected,
  };
}
