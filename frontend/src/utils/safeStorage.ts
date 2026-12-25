/**
 * Browser storage is an optional convenience, not a prerequisite for using
 * the application. Private browsing, embedded webviews, or restrictive
 * policies can make localStorage throw on both reads and writes.
 */
export const getStorageItem = (key: string): string | null => {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

export const setStorageItem = (key: string, value: string): boolean => {
  try {
    if (typeof window === 'undefined') return false;
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
};

export const removeStorageItem = (key: string): boolean => {
  try {
    if (typeof window === 'undefined') return false;
    window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
};

export const getSessionStorageItem = (key: string): string | null => {
  try {
    if (typeof window === 'undefined') return null;
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
};

export const setSessionStorageItem = (key: string, value: string): boolean => {
  try {
    if (typeof window === 'undefined') return false;
    window.sessionStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
};

export const removeSessionStorageItem = (key: string): boolean => {
  try {
    if (typeof window === 'undefined') return false;
    window.sessionStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
};
