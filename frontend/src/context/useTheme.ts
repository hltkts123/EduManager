import { useContext } from 'react';
import { ThemeContext } from './ThemeContextState';
import type { ThemeContextType } from './ThemeContextState';

export const useTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};
