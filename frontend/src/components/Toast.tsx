import React, { useState, useCallback, useRef } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { ToastContext } from './ToastContext';
import type { ToastType } from './ToastContext';
import { setGlobalToastListener } from './toastService';

interface ToastItem {
  id: string;
  type: ToastType;
  message: string;
}


export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastTimersRef = useRef<Set<number>>(new Set());

  const toast = useCallback((rawMessage: any, type: ToastType = 'info') => {
    let message = 'Thông báo';
    if (typeof rawMessage === 'string') {
      message = rawMessage;
    } else if (rawMessage instanceof Error) {
      message = rawMessage.message;
    } else if (rawMessage && typeof rawMessage === 'object') {
      if (typeof rawMessage.message === 'string') {
        message = rawMessage.message;
      } else if (typeof rawMessage.detail === 'string') {
        message = rawMessage.detail;
      } else if (Array.isArray(rawMessage.detail)) {
        message = rawMessage.detail.map((d: any) => d.msg || JSON.stringify(d)).join('; ');
      } else {
        message = 'Đã xảy ra lỗi khi thực hiện thao tác.';
      }
    }

    // Explicit protection against [object Object]
    if (!message || message === '[object Object]' || message.includes('[object Object]')) {
      message = 'Đã xảy ra lỗi. Vui lòng kiểm tra lại thông tin.';
    }

    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => {
      // Refresh duplicate toast with same message and type
      const filtered = prev.filter((t) => !(t.message === message && t.type === type));
      return [...filtered, { id, type, message }];
    });

    const timeoutId = window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
      toastTimersRef.current.delete(timeoutId);
    }, 4000);
    toastTimersRef.current.add(timeoutId);
  }, []);

  const clearToasts = useCallback(() => {
    setToasts([]);
  }, []);

  React.useEffect(() => {
    const timers = toastTimersRef.current;
    setGlobalToastListener(toast);
    return () => {
      setGlobalToastListener(null);
      timers.forEach((timeoutId) => window.clearTimeout(timeoutId));
      timers.clear();
    };
  }, [toast]);

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  return (
    <ToastContext.Provider value={{ toast, clearToasts }}>
      {children}
      <div aria-live="polite" aria-atomic="false" className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 pointer-events-none max-w-sm w-full print:hidden">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-3 p-4 rounded-xl shadow-lg border text-sm transition-all duration-300 transform translate-y-0 ${
              t.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-emerald-950/80 dark:border-emerald-800 dark:text-emerald-200'
                : t.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-900 dark:bg-rose-950/80 dark:border-rose-800 dark:text-rose-200'
                : 'bg-blue-50 border-blue-200 text-blue-900 dark:bg-indigo-950/80 dark:border-indigo-800 dark:text-indigo-200'
            }`}
          >
            {t.type === 'success' && <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />}
            {t.type === 'error' && <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />}
            {t.type === 'info' && <Info className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />}
            <span className="flex-1 font-medium leading-relaxed">{t.message}</span>
            <button
              type="button"
              aria-label="Đóng thông báo"
              onClick={() => removeToast(t.id)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-[#d8e0ef] p-0.5"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};
