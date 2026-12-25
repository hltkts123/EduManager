import React from 'react';
import { loadEntityProperties } from '../utils/entityPropertyVisibility';
import { setStorageItem } from '../utils/safeStorage';

export function useColumnOrder<TKey extends string>(
  storageKey: string,
  defaults: TKey[],
  visibleProperties: TKey[],
) {
  const [columnOrder, setColumnOrder] = React.useState<TKey[]>(() => loadEntityProperties(
    storageKey,
    defaults,
    defaults,
  ));
  const [draggedColumn, setDraggedColumn] = React.useState<TKey | null>(null);
  const [dragOverColumn, setDragOverColumn] = React.useState<TKey | null>(null);

  React.useEffect(() => {
    setStorageItem(storageKey, JSON.stringify(columnOrder));
  }, [columnOrder, storageKey]);

  const orderedVisibleProperties = React.useMemo(() => {
    const completeOrder = Array.from(new Set([...columnOrder, ...visibleProperties]));
    return completeOrder.filter((property) => visibleProperties.includes(property));
  }, [columnOrder, visibleProperties]);

  const clearDragState = () => {
    setDraggedColumn(null);
    setDragOverColumn(null);
  };

  const reorderColumn = (targetColumn: TKey) => {
    if (!draggedColumn || draggedColumn === targetColumn) {
      clearDragState();
      return;
    }

    const nextVisibleOrder = orderedVisibleProperties.filter((column) => column !== draggedColumn);
    const targetIndex = nextVisibleOrder.indexOf(targetColumn);
    if (targetIndex === -1) {
      clearDragState();
      return;
    }
    nextVisibleOrder.splice(targetIndex, 0, draggedColumn);

    const completeOrder = Array.from(new Set([...columnOrder, ...visibleProperties]));
    setColumnOrder([
      ...nextVisibleOrder,
      ...completeOrder.filter((column) => !nextVisibleOrder.includes(column)),
    ]);
    clearDragState();
  };

  const getDragProps = (column: TKey) => ({
    draggable: true,
    title: 'Kéo để di chuyển cột',
    onDragStart: (event: React.DragEvent<HTMLTableCellElement>) => {
      setDraggedColumn(column);
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', column);
    },
    onDragOver: (event: React.DragEvent<HTMLTableCellElement>) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      setDragOverColumn(column);
    },
    onDrop: (event: React.DragEvent<HTMLTableCellElement>) => {
      event.preventDefault();
      reorderColumn(column);
    },
    onDragEnd: clearDragState,
  });

  const dragClassName = (column: TKey, className: string) => [
    className,
    'cursor-grab active:cursor-grabbing',
    draggedColumn === column ? 'opacity-60' : '',
    dragOverColumn === column ? 'bg-blue-100 dark:bg-blue-900/40' : '',
  ].filter(Boolean).join(' ');

  return { orderedVisibleProperties, getDragProps, dragClassName };
}
