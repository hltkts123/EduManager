import { useState, useEffect, useCallback } from 'react';
import type { PopoverCoords } from './PortalPopover';

export function usePopoverPosition(
  triggerRef: React.RefObject<HTMLElement | null>,
  isOpen: boolean,
  options?: { offset?: number; preferredWidth?: number }
) {
  const [coords, setCoords] = useState<PopoverCoords | null>(null);
  const offset = options?.offset ?? 6;
  const preferredWidth = options?.preferredWidth ?? 320;

  const updatePosition = useCallback(() => {
    if (!triggerRef.current || !isOpen || typeof window === 'undefined') return;
    const rect = triggerRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const isDesktop = vw >= 1024;
    const minLeft = isDesktop ? 264 : 12;
    const spaceBelow = vh - rect.bottom;
    const spaceAbove = rect.top;
    const placement: 'top' | 'bottom' = spaceBelow < 280 && spaceAbove > spaceBelow ? 'top' : 'bottom';
    let top: number | undefined;
    let bottom: number | undefined;
    let maxHeight: number;
    if (placement === 'top') {
      bottom = vh - rect.top + offset;
      maxHeight = Math.max(160, Math.min(spaceAbove - offset - 16, 520));
    } else {
      top = rect.bottom + offset;
      maxHeight = Math.max(160, Math.min(spaceBelow - offset - 16, 520));
    }
    const maxAvailableWidth = Math.max(260, vw - minLeft - 16);
    const popoverWidth = Math.min(preferredWidth, maxAvailableWidth);
    let left = rect.left;
    if (left + popoverWidth > vw - 16) left = vw - 16 - popoverWidth;
    if (left < minLeft) left = minLeft;
    setCoords({ top, bottom, left, maxHeight, maxWidth: maxAvailableWidth, placement });
  }, [triggerRef, isOpen, offset, preferredWidth]);

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();
    const handleResizeOrScroll = () => updatePosition();
    window.addEventListener('resize', handleResizeOrScroll, { passive: true });
    window.addEventListener('scroll', handleResizeOrScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener('resize', handleResizeOrScroll);
      window.removeEventListener('scroll', handleResizeOrScroll, { capture: true });
    };
  }, [isOpen, updatePosition]);

  return { coords, updatePosition };
}
