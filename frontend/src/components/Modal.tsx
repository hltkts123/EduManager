import React, { useEffect, useRef } from 'react';

const modalStack: symbol[] = [];

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
  ariaLabelledBy?: string;
  ariaLabel?: string;
  closeOnBackdrop?: boolean;
  disableClose?: boolean;
  backdropClassName?: string;
  panelClassName?: string;
  zIndexClass?: string;
  'data-testid'?: string;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  children,
  ariaLabelledBy,
  ariaLabel,
  closeOnBackdrop = true,
  disableClose = false,
  backdropClassName = 'fixed inset-0 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-200',
  panelClassName = '',
  zIndexClass = 'z-50',
  'data-testid': dataTestId,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const disableCloseRef = useRef(disableClose);

  onCloseRef.current = onClose;
  disableCloseRef.current = disableClose;

  useEffect(() => {
    if (!isOpen) return;

    const modalToken = Symbol('modal');
    modalStack.push(modalToken);
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusInitialElement = () => {
      const dialogEl = dialogRef.current;
      if (!dialogEl) return;
      if (dialogEl.contains(document.activeElement)) return;

      const autoFocusEl = dialogEl.querySelector<HTMLElement>('[autofocus]');
      if (autoFocusEl && !autoFocusEl.hasAttribute('disabled')) {
        autoFocusEl.focus();
        return;
      }

      const focusables = dialogEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      const firstVisible = Array.from(focusables).find(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (firstVisible) {
        firstVisible.focus();
      } else {
        dialogEl.focus();
      }
    };

    const rafId = window.requestAnimationFrame(focusInitialElement);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== modalToken) return;

      if (event.key === 'Escape') {
        if (!disableCloseRef.current) {
          event.preventDefault();
          event.stopPropagation();
          onCloseRef.current();
        }
        return;
      }

      if (event.key === 'Tab') {
        const dialogEl = dialogRef.current;
        if (!dialogEl) return;
        const focusables = Array.from(dialogEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
          (el) => el.offsetParent !== null || el === document.activeElement,
        );
        if (focusables.length === 0) {
          event.preventDefault();
          dialogEl.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (event.shiftKey) {
          if (!active || active === first || !dialogEl.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !dialogEl.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('keydown', handleKeyDown, true);
      const idx = modalStack.lastIndexOf(modalToken);
      if (idx !== -1) modalStack.splice(idx, 1);
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleBackdropClick = () => {
    if (closeOnBackdrop && !disableClose) {
      onClose();
    }
  };

  return (
    <div
      className={`${backdropClassName} ${zIndexClass} modal-backdrop`}
      onClick={handleBackdropClick}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={ariaLabelledBy}
        aria-label={ariaLabelledBy ? undefined : ariaLabel || 'Hộp thoại'}
        tabIndex={-1}
        data-testid={dataTestId}
        className={`outline-none modal-dialog-panel ${panelClassName}`}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
};
