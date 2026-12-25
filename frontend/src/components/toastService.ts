import type { ToastType } from './ToastContext';

type ToastListener = (message: unknown, type?: ToastType) => void;
let globalToastListener: ToastListener | null = null;

export const setGlobalToastListener = (listener: ToastListener | null) => {
  globalToastListener = listener;
};

export const showToast = (message: unknown, type: ToastType = 'info') => {
  if (globalToastListener) {
    globalToastListener(message, type);
  } else {
    console.warn('[Toast]', type, message);
  }
};
