import React, { useState, useEffect } from 'react';
import { ThemeContext } from './ThemeContextState';
import type { Theme } from './ThemeContextState';
import { getStorageItem, setStorageItem } from '../utils/safeStorage';

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<Theme>(() => {
    // 1. Check saved localStorage
    const saved = getStorageItem('edu_theme');
    if (saved === 'dark' || saved === 'light') return saved;
    const oldDark = getStorageItem('edu_dark');
    if (oldDark === 'true') return 'dark';
    if (oldDark === 'false') return 'light';
    // 2. System preference fallback
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    return 'light';
  });

  const applyTheme = (newTheme: Theme) => {
    const root = document.documentElement;
    root.dataset.themePalette = 'graphite';
    root.style.colorScheme = newTheme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute(
      'content',
      newTheme === 'dark' ? '#14181d' : '#f8fafc',
    );
    if (newTheme === 'dark') {
      root.classList.add('dark');
      setStorageItem('edu_theme', 'dark');
      setStorageItem('edu_dark', 'true');
    } else {
      root.classList.remove('dark');
      setStorageItem('edu_theme', 'light');
      setStorageItem('edu_dark', 'false');
    }
  };

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const toggleTheme = () => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const setTheme = (newTheme: Theme) => {
    setThemeState(newTheme);
  };

  return (
    <ThemeContext.Provider value={{ theme, isDark: theme === 'dark', toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};
