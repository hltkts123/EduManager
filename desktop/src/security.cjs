const { URL } = require('url');

const PLACEHOLDER_OR_LOCAL_UPDATE_HOSTS = new Set([
  'example.com',
  'example.org',
  'example.net',
  'localhost',
  '127.0.0.1',
  '::1',
]);

function isAllowedAppUrl(rawUrl, { backendOrigin, devServerUrl = '', isPackaged = true } = {}) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    if (backendOrigin && parsed.origin === backendOrigin) return true;
    if (!isPackaged && devServerUrl) {
      return parsed.origin === new URL(devServerUrl).origin;
    }
    return false;
  } catch {
    return false;
  }
}

function isPlaceholderOrLocalHost(hostname) {
  const lower = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (PLACEHOLDER_OR_LOCAL_UPDATE_HOSTS.has(lower)) return true;
  if (
    lower.endsWith('.example.com') ||
    lower.endsWith('.example.org') ||
    lower.endsWith('.example.net') ||
    lower.endsWith('.local')
  ) {
    return true;
  }
  return false;
}

function validateUpdateFeedUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '';
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return '';
    }
    if (isPlaceholderOrLocalHost(parsed.hostname)) {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

function buildRendererCsp({ isDevServer = false, devOrigin = '', backendOrigin = '' } = {}) {
  const scriptSrc = isDevServer ? "script-src 'self' 'unsafe-inline'" : "script-src 'self'";
  const connectSources = ["'self'"];
  if (isDevServer) {
    if (backendOrigin) {
      connectSources.push(backendOrigin);
    }
    if (devOrigin) {
      try {
        const parsed = new URL(devOrigin);
        const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
        connectSources.push(parsed.origin, `${wsProtocol}//${parsed.host}`);
      } catch {
        // Ignore invalid devOrigin
      }
    }
  }
  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src ${connectSources.join(' ')}`,
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
  ].join('; ');
}

function parseVersion(version) {
  const normalized = String(version || '').replace(/^v/i, '').split('+', 1)[0];
  const [coreValue, prereleaseValue] = normalized.split('-', 2);
  return {
    core: coreValue
      .split('.')
      .map((part) => Number.parseInt(part, 10))
      .map((part) => (Number.isFinite(part) ? part : 0)),
    prerelease: prereleaseValue ? prereleaseValue.split('.') : [],
  };
}

function comparePrerelease(candidate, current) {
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

function isNewerVersion(candidate, current) {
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

module.exports = {
  isAllowedAppUrl,
  validateUpdateFeedUrl,
  buildRendererCsp,
  parseVersion,
  comparePrerelease,
  isNewerVersion,
};
