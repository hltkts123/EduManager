import { useCallback, useEffect, useRef, useState } from 'react';
import { getStorageItem, setStorageItem } from '../utils/safeStorage';

type ColumnWidthMap<TKey extends string> = Record<TKey, number>;

function loadColumnWidths<TKey extends string>(
  storageKey: string,
  defaults: ColumnWidthMap<TKey>,
): ColumnWidthMap<TKey> {
  try {
    const stored = JSON.parse(getStorageItem(storageKey) || 'null') as Record<string, unknown> | null;
    if (stored && typeof stored === 'object') {
      return (Object.keys(defaults) as TKey[]).reduce((result, key) => {
        const value = stored[key];
        result[key] = typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : defaults[key];
        return result;
      }, {} as ColumnWidthMap<TKey>);
    }
  } catch {
    // Use defaults when localStorage is unavailable or malformed.
  }

  return defaults;
}

export function useColumnWidths<TKey extends string>(
  storageKey: string,
  defaults: ColumnWidthMap<TKey>,
  minWidth = 56,
) {
  const [widths, setWidths] = useState<ColumnWidthMap<TKey>>(() => loadColumnWidths(storageKey, defaults));

  useEffect(() => {
    setStorageItem(storageKey, JSON.stringify(widths));
  }, [storageKey, widths]);

  const startResize = useCallback((
    key: TKey,
    event: React.PointerEvent<HTMLElement>,
    maxWidth?: number,
    compensationKey?: TKey,
    displayScale = 1,
  ) => {
    event.preventDefault();
    event.stopPropagation();

    const startX = event.clientX;
    const startWidth = widths[key];
    const compensationStartWidth = compensationKey ? widths[compensationKey] : undefined;
    let latestWidth = startWidth;
    let latestCompensationWidth = compensationStartWidth;

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const storedDelta = (moveEvent.clientX - startX) / displayScale;
      const requestedWidth = Math.max(minWidth, Math.round(startWidth + storedDelta));
      const constrainedWidth = maxWidth === undefined ? requestedWidth : Math.min(maxWidth, requestedWidth);
      const requestedDelta = constrainedWidth - startWidth;

      if (compensationKey && compensationStartWidth !== undefined) {
        const availableCompensation = compensationStartWidth - minWidth;
        const appliedDelta = Math.min(requestedDelta, availableCompensation);
        latestWidth = Math.max(minWidth, startWidth + appliedDelta);
        latestCompensationWidth = compensationStartWidth - (latestWidth - startWidth);
        setWidths((current) => ({
          ...current,
          [key]: latestWidth,
          [compensationKey]: latestCompensationWidth,
        }));
        return;
      }

      latestWidth = constrainedWidth;
      setWidths((current) => ({ ...current, [key]: latestWidth }));
    };

    const handlePointerUp = () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      document.body.style.removeProperty('cursor');
      document.body.style.removeProperty('user-select');
    };

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp, { once: true });
  }, [minWidth, widths]);

  const getWidth = useCallback((key: TKey) => widths[key] ?? defaults[key], [defaults, widths]);

  return { widths, getWidth, startResize };
}

export function useTableContainerWidth() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return undefined;

    const updateWidth = () => setContainerWidth(element.clientWidth);
    updateWidth();

    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return { containerRef, containerWidth };
}
