import { useContext } from 'react';
import { AuthContext } from './AuthContextState';
import type { AuthContextType } from './AuthContextState';

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
