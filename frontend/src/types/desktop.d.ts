export interface DesktopUpdateInfo {
  supported: boolean;
  configured?: boolean;
  updateAvailable?: boolean;
  version?: string;
  releaseDate?: string;
  notes?: string[];
  downloadUrl?: string;
  message?: string;
}

export interface DesktopBridge {
  getAppInfo: () => Promise<{
    name: string;
    version: string;
    platform: string;
    isPackaged: boolean;
    updateConfigured: boolean;
    apiBaseUrl?: string;
  }>;
  checkForUpdates: () => Promise<DesktopUpdateInfo>;
  getBootstrapToken?: () => Promise<string>;
  openExternalUrl?: (url: string) => Promise<{ opened: boolean }>;
  openDataFolder?: () => Promise<{ opened: boolean; path?: string }>;
  downloadUpdate: () => Promise<{ started: boolean; message?: string }>;
  getUpdateStatus: () => Promise<{ downloaded: boolean; version?: string }>;
  installUpdate: () => Promise<{ accepted: boolean; message?: string }>;
}

declare global {
  interface Window {
    eduManagerDesktop?: DesktopBridge;
  }
}

