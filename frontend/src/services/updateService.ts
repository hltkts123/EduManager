import { APP_VERSION, UPDATE_MANIFEST_URL } from '../config/app';
import { DesktopUpdateInfo } from '../types/desktop';

const UPDATE_REQUEST_TIMEOUT_MS = 10_000;

async function fetchUpdateManifest(url: string): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), UPDATE_REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { cache: 'no-store', signal: controller.signal });
  } catch (error) {
    // Browsers do not all use the same error class for an aborted fetch.
    // The controller state is the reliable source of truth for a timeout.
    if (controller.signal.aborted) {
      throw new Error('Máy chủ cập nhật phản hồi quá lâu. Vui lòng thử lại.');
    }
    throw error;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export interface UpdateManifest {
  version: string;
  releaseDate?: string;
  notes?: string[];
  downloadUrl?: string;
  sha512?: string;
}

export interface UpdateCheckResult extends DesktopUpdateInfo {
  source: 'desktop' | 'manifest' | 'unconfigured';
}

interface ParsedVersion {
  core: number[];
  prerelease: string[];
}

function parseVersion(version: string): ParsedVersion {
  const normalized = version.replace(/^v/i, '').split('+', 1)[0];
  const [coreValue, prereleaseValue] = normalized.split('-', 2);
  return {
    core: coreValue.split('.').map((part) => Number.parseInt(part, 10)).map((part) => (Number.isFinite(part) ? part : 0)),
    prerelease: prereleaseValue ? prereleaseValue.split('.') : [],
  };
}

function comparePrerelease(candidate: string[], current: string[]): number {
  if (candidate.length === 0 && current.length === 0) return 0;
  if (candidate.length === 0) return 1;
  if (current.length === 0) return -1;

  const length = Math.max(candidate.length, current.length);
  for (let index = 0; index < length; index += 1) {
    const candidatePart = candidate[index];
    const currentPart = current[index];
    if (candidatePart === undefined) return -1;
    if (currentPart === undefined) return 1;
    const candidateNumeric = /^\d+$/.test(candidatePart);
    const currentNumeric = /^\d+$/.test(currentPart);
    if (candidateNumeric && currentNumeric) {
      const difference = Number(candidatePart) - Number(currentPart);
      if (difference !== 0) return difference > 0 ? 1 : -1;
    } else if (candidateNumeric !== currentNumeric) {
      return candidateNumeric ? -1 : 1;
    } else if (candidatePart !== currentPart) {
      return candidatePart > currentPart ? 1 : -1;
    }
  }
  return 0;
}

export function isNewerVersion(candidate: string, current = APP_VERSION): boolean {
  const candidateVersion = parseVersion(candidate);
  const currentVersion = parseVersion(current);
  const length = Math.max(candidateVersion.core.length, currentVersion.core.length);

  for (let index = 0; index < length; index += 1) {
    const candidatePart = candidateVersion.core[index] || 0;
    const currentPart = currentVersion.core[index] || 0;
    if (candidatePart !== currentPart) return candidatePart > currentPart;
  }
  return comparePrerelease(candidateVersion.prerelease, currentVersion.prerelease) > 0;
}

function getSafeManifestUrl(value: string): string {
  const parsed = new URL(value, window.location.origin);
  const localDevelopment = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(localDevelopment && parsed.protocol === 'http:')) {
    throw new Error('Máy chủ cập nhật phải sử dụng HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Địa chỉ máy chủ cập nhật không được chứa thông tin đăng nhập.');
  }
  return parsed.toString();
}

function getSafeDownloadUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const parsed = new URL(value, window.location.origin);
  const localDevelopment = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(localDevelopment && parsed.protocol === 'http:')) {
    throw new Error('Đường dẫn tải cập nhật phải sử dụng HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Đường dẫn tải cập nhật không được chứa thông tin đăng nhập.');
  }
  return parsed.toString();
}

function normalizeManifest(payload: UpdateManifest): UpdateCheckResult {
  if (!payload?.version || !/^v?\d+(?:\.\d+){1,3}(?:[-+][0-9A-Za-z.-]+)?$/.test(String(payload.version))) {
    throw new Error('Máy chủ cập nhật trả về phiên bản không hợp lệ.');
  }
  const notes = Array.isArray(payload.notes)
    ? payload.notes.filter((note): note is string => typeof note === 'string').slice(0, 30)
    : [];
  return {
    source: 'manifest',
    supported: true,
    configured: true,
    updateAvailable: isNewerVersion(payload.version),
    version: payload.version,
    releaseDate: payload.releaseDate,
    notes,
    downloadUrl: getSafeDownloadUrl(payload.downloadUrl),
  };
}

export async function getRuntimeInfo() {
  if (window.eduManagerDesktop) return window.eduManagerDesktop.getAppInfo();
  return {
    name: 'EduManager',
    version: APP_VERSION,
    platform: 'web',
    isPackaged: false,
    updateConfigured: Boolean(UPDATE_MANIFEST_URL),
  };
}

export async function checkForUpdates(): Promise<UpdateCheckResult> {
  if (window.eduManagerDesktop) {
    return { source: 'desktop', ...(await window.eduManagerDesktop.checkForUpdates()) };
  }
  if (!UPDATE_MANIFEST_URL) {
    return {
      source: 'unconfigured',
      supported: false,
      configured: false,
      updateAvailable: false,
      version: APP_VERSION,
      message: 'Chưa cấu hình máy chủ cập nhật cho bản chạy trên trình duyệt.',
    };
  }
  const response = await fetchUpdateManifest(getSafeManifestUrl(UPDATE_MANIFEST_URL));
  if (!response.ok) throw new Error(`Không thể kiểm tra cập nhật (HTTP ${response.status}).`);
  return normalizeManifest(await response.json() as UpdateManifest);
}

export async function downloadUpdate(update: UpdateCheckResult) {
  if (window.eduManagerDesktop) return window.eduManagerDesktop.downloadUpdate();
  if (update.downloadUrl) {
    window.open(update.downloadUrl, '_blank', 'noopener,noreferrer');
    return { started: true, message: 'Đã mở trang tải bản cập nhật.' };
  }
  return { started: false, message: 'Bản cập nhật chưa có đường dẫn tải.' };
}

export async function getUpdateStatus() {
  if (!window.eduManagerDesktop) return { downloaded: false };
  return window.eduManagerDesktop.getUpdateStatus();
}

export async function installUpdate() {
  if (!window.eduManagerDesktop) {
    return { accepted: false, message: 'Tính năng cài đặt tự động chỉ có trên bản Windows.' };
  }
  return window.eduManagerDesktop.installUpdate();
}

