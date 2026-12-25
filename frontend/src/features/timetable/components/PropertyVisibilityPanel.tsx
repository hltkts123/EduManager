import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, GripVertical, Search, SlidersHorizontal, X } from 'lucide-react';
import {
  getPropertyDefinitionsForView,
  TimetablePropertyKey,
  TimetableViewMode,
} from '../propertyVisibility';

interface PropertyVisibilityPanelProps {
  viewMode: TimetableViewMode;
  visibleProperties: TimetablePropertyKey[];
  onChange: (properties: TimetablePropertyKey[]) => void;
  menuStyle?: boolean;
  inline?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
}

export const PropertyVisibilityPanel: React.FC<PropertyVisibilityPanelProps> = ({
  viewMode,
  visibleProperties,
  onChange,
  menuStyle = false,
  inline = false,
  open,
  onOpenChange,
  hideTrigger = false,
}) => {
  const [internalIsOpen, setInternalIsOpen] = useState(false);
  const isOpen = open ?? internalIsOpen;
  const [searchQuery, setSearchQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  const setOpen = useCallback((nextOpen: boolean) => {
    if (open === undefined) setInternalIsOpen(nextOpen);
    onOpenChange?.(nextOpen);
  }, [onOpenChange, open]);
  const definitions = getPropertyDefinitionsForView(viewMode);
  const visibleSet = new Set(visibleProperties);
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredDefinitions = useMemo(
    () => definitions.filter((property) => property.label.toLowerCase().includes(normalizedQuery)),
    [definitions, normalizedQuery],
  );
  const shownProperties = filteredDefinitions.filter((property) => visibleSet.has(property.key));
  const hiddenProperties = filteredDefinitions.filter((property) => !visibleSet.has(property.key));

  useEffect(() => {
    if (!isOpen) return undefined;
    const handlePointerDown = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [isOpen, setOpen]);

  useEffect(() => {
    setSearchQuery('');
  }, [viewMode]);

  const toggleProperty = (property: TimetablePropertyKey) => {
    const next = visibleSet.has(property)
      ? visibleProperties.filter((key) => key !== property)
      : [...visibleProperties, property];
    onChange(next);
  };

  const showAll = () => onChange(definitions.map((property) => property.key));
  const hideAll = () => onChange([]);

  return (
    <div ref={containerRef} className={menuStyle ? 'relative block w-full' : 'relative'}>
      {!hideTrigger && <button
        type="button"
        onClick={() => setOpen(!isOpen)}
        className={menuStyle
          ? `group flex w-full items-center gap-2 rounded-lg border border-transparent px-2 py-1.5 text-left text-xs font-semibold transition hover:border-slate-300 hover:bg-slate-50 dark:hover:border-slate-600 dark:hover:bg-slate-800 ${
              isOpen || visibleProperties.length !== 0
                ? 'text-blue-700 dark:text-blue-300'
                : 'text-slate-600 dark:text-slate-300'
            }`
          : `flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
              isOpen || visibleProperties.length !== 0
                ? 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300'
                : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
        title="Chọn thuộc tính hiển thị"
      >
        <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
        <span className={menuStyle ? 'flex-1' : undefined}>Thuộc tính</span>
        <span className="rounded-full bg-white/80 px-1.5 text-[10px] dark:bg-slate-900/60">{visibleProperties.length}</span>
      </button>}

      {isOpen && (
        <div className={inline
          ? 'relative mt-1 w-full max-w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900'
          : 'absolute right-0 top-[calc(100%+8px)] z-50 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900'}>
          <div className="flex items-center gap-2 border-b border-slate-100 p-2.5 dark:border-slate-800">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Tìm thuộc tính..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-2 text-xs outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:ring-blue-950"
                autoFocus
              />
            </div>
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Đóng">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center justify-between px-3 py-2 text-[10px]">
            <span className="font-bold uppercase tracking-wide text-slate-400">Thuộc tính trong lịch</span>
            <div className="flex items-center gap-2">
              <button type="button" onClick={showAll} className="font-bold text-blue-600 hover:underline dark:text-blue-400">Hiện tất cả</button>
              <button type="button" onClick={hideAll} className="font-bold text-slate-500 hover:underline dark:text-slate-400">Ẩn tất cả</button>
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto px-2 pb-2">
            {shownProperties.map((property) => (
              <button
                type="button"
                key={property.key}
                onClick={() => toggleProperty(property.key)}
                className="group flex w-full items-center gap-2 rounded-lg px-1 py-1.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-slate-700 dark:text-slate-200">{property.label}</span>
                  <span className="block truncate text-[10px] text-slate-400">{property.description}</span>
                </span>
                <Eye className="h-3.5 w-3.5 shrink-0 text-slate-500 group-hover:text-blue-600" />
              </button>
            ))}

            {hiddenProperties.length > 0 && (
              <>
                <div className="px-1 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wide text-slate-400">Ẩn trong lịch</div>
                {hiddenProperties.map((property) => (
                  <button
                    type="button"
                    key={property.key}
                    onClick={() => toggleProperty(property.key)}
                    className="group flex w-full items-center gap-2 rounded-lg px-1 py-1.5 text-left opacity-75 hover:bg-slate-50 hover:opacity-100 dark:hover:bg-slate-800"
                  >
                    <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold text-slate-600 dark:text-slate-300">{property.label}</span>
                      <span className="block truncate text-[10px] text-slate-400">{property.description}</span>
                    </span>
                    <EyeOff className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-blue-600" />
                  </button>
                ))}
              </>
            )}

            {filteredDefinitions.length === 0 && <p className="px-1 py-6 text-center text-xs text-slate-400">Không tìm thấy thuộc tính</p>}
          </div>
        </div>
      )}
    </div>
  );
};
