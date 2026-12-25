import { createContext } from 'react';

export type ToastType = 'success' | 'error' | 'info';

export interface ToastContextType {
  toast: (message: unknown, type?: ToastType) => void;
  clearToasts?: () => void;
}

export const ToastContext = createContext<ToastContextType | undefined>(undefined);
