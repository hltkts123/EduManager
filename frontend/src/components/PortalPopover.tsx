import React from 'react';
import { createPortal } from 'react-dom';

export interface PopoverCoords {
  top?: number;
  bottom?: number;
  left: number;
  maxHeight: number;
  maxWidth: number;
  placement: 'top' | 'bottom';
}

export const PortalPopover: React.FC<{
  isOpen: boolean;
  coords: PopoverCoords | null;
  popoverRef: React.RefObject<HTMLDivElement | null>;
  children: React.ReactNode;
  className?: string;
  inline?: boolean;
}> = ({ isOpen, coords, popoverRef, children, className = '', inline = false }) => {
  if (!isOpen || typeof document === 'undefined') return null;

  if (inline) {
    return (
      <div ref={popoverRef} className={`flex flex-col ${className}`}>
        {children}
      </div>
    );
  }

  return createPortal(
    <div
      ref={popoverRef}
      style={{
        position: 'fixed',
        top: coords?.top !== undefined ? `${coords.top}px` : undefined,
        bottom: coords?.bottom !== undefined ? `${coords.bottom}px` : undefined,
        left: coords?.left !== undefined ? `${coords.left}px` : '-9999px',
        maxHeight: coords?.maxHeight !== undefined ? `${coords.maxHeight}px` : '80vh',
        maxWidth: coords?.maxWidth !== undefined ? `${coords.maxWidth}px` : 'calc(100vw - 32px)',
        zIndex: 9999,
      }}
      className={`shadow-2xl outline-hidden animate-in fade-in zoom-in-95 duration-100 flex flex-col ${className}`}
    >
      {children}
    </div>,
    document.body
  );
};
