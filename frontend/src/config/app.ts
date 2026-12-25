/** Runtime application metadata shared by the web and Windows builds. */
const env = (import.meta as any).env || {};

export const APP_NAME = 'EduManager';
export const APP_VERSION = env.VITE_APP_VERSION || '2.0.0';
export const EXPECTED_API_CONTRACT_VERSION = env.VITE_API_CONTRACT_VERSION || '2026-10-14.1';
export const UPDATE_MANIFEST_URL = env.VITE_UPDATE_MANIFEST_URL || '';
