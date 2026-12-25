const { spawn } = require('child_process');
const path = require('path');

/**
 * Normalizes Windows/POSIX path separators to forward slashes and percent-encodes
 * SQLite URI reserved characters (#, ?, %) without mangling the drive colon (C:).
 */
function buildEncodedSqliteUrl(filePath) {
  const normalized = path.resolve(String(filePath || '')).replaceAll('\\', '/');
  const encoded = normalized
    .split('/')
    .map((segment, index) => {
      if (index === 0 && /^[a-zA-Z]:$/.test(segment)) {
        return segment;
      }
      return segment
        .replace(/%/g, '%25')
        .replace(/#/g, '%23')
        .replace(/\?/g, '%3F');
    })
    .join('/');
  return `sqlite:///${encoded}`;
}

/**
 * Validates saved window bounds against active displays and recovers
 * off-screen coordinates cleanly back onto the primary display.
 */
function resolveSafeWindowBounds(savedBounds, displays, defaultBounds = { width: 1440, height: 900 }) {
  const fallbackWidth = Math.max(1100, Number(defaultBounds?.width) || 1440);
  const fallbackHeight = Math.max(700, Number(defaultBounds?.height) || 900);
  const baseBounds = { width: fallbackWidth, height: fallbackHeight };

  if (!savedBounds || typeof savedBounds !== 'object') {
    return baseBounds;
  }

  const width = Number.isFinite(Number(savedBounds.width))
    ? Math.max(1100, Math.round(Number(savedBounds.width)))
    : fallbackWidth;
  const height = Number.isFinite(Number(savedBounds.height))
    ? Math.max(700, Math.round(Number(savedBounds.height)))
    : fallbackHeight;

  const hasCoords = Number.isFinite(Number(savedBounds.x)) && Number.isFinite(Number(savedBounds.y));
  if (!hasCoords) {
    return { width, height };
  }

  const x = Math.round(Number(savedBounds.x));
  const y = Math.round(Number(savedBounds.y));
  const displayList = Array.isArray(displays) ? displays : [];

  if (displayList.length === 0) {
    return { x, y, width, height };
  }

  const minVisible = 100;
  const isVisibleOnAnyDisplay = displayList.some((display) => {
    const area = display?.workArea || display?.bounds;
    if (!area) return false;
    const overlapX = Math.min(x + width, area.x + area.width) - Math.max(x, area.x);
    const overlapY = Math.min(y + height, area.y + area.height) - Math.max(y, area.y);
    return overlapX >= minVisible && overlapY >= minVisible;
  });

  if (isVisibleOnAnyDisplay) {
    return { x, y, width, height };
  }

  // Clamp/center onto the primary (first) display if saved monitor is disconnected
  const primaryArea = displayList[0]?.workArea || displayList[0]?.bounds;
  if (!primaryArea) {
    return { width, height };
  }

  const clampedWidth = Math.min(width, primaryArea.width || width);
  const clampedHeight = Math.min(height, primaryArea.height || height);
  const centeredX = Math.round(primaryArea.x + Math.max(0, ((primaryArea.width || clampedWidth) - clampedWidth) / 2));
  const centeredY = Math.round(primaryArea.y + Math.max(0, ((primaryArea.height || clampedHeight) - clampedHeight) / 2));

  return {
    x: centeredX,
    y: centeredY,
    width: clampedWidth,
    height: clampedHeight,
  };
}

/**
 * Enforces that an IPC event originates strictly from the target window's
 * top-level mainFrame and passes the allowed URL check.
 */
function isAuthorizedMainFrameEvent(event, targetWindow, allowedUrlCheck) {
  if (!targetWindow || (typeof targetWindow.isDestroyed === 'function' && targetWindow.isDestroyed())) {
    return false;
  }
  if (!event || event.sender !== targetWindow.webContents) {
    return false;
  }
  const mainFrame = targetWindow.webContents?.mainFrame;
  if (!mainFrame || event.senderFrame !== mainFrame) {
    return false;
  }
  const frameUrl = event.senderFrame?.url || '';
  return typeof allowedUrlCheck === 'function' ? allowedUrlCheck(frameUrl) === true : false;
}

function defaultForceKill(proc) {
  if (!proc) return;
  if (process.platform === 'win32' && proc.pid) {
    try {
      const killer = spawn('taskkill', ['/PID', String(proc.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
      killer.on('error', () => {
        try {
          proc.kill();
        } catch {
          // Ignore already exited process
        }
      });
      return;
    } catch {
      // Fallback below
    }
  }
  try {
    proc.kill('SIGTERM');
  } catch {
    // Ignore already exited process
  }
}

/**
 * Gracefully stops a child process by closing stdin so it flushes DB/WAL writes
 * cleanly within graceMs, falling back to forceKillFn only if it hangs.
 */
function stopProcessGracefully(proc, { graceMs = 3500, forceKillFn = defaultForceKill } = {}) {
  if (!proc || proc.exitCode !== null || proc.killed) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    let settled = false;
    let graceTimer = null;
    let hardTimer = null;

    const finish = () => {
      if (settled) return;
      settled = true;
      if (graceTimer) clearTimeout(graceTimer);
      if (hardTimer) clearTimeout(hardTimer);
      resolve();
    };

    if (typeof proc.once === 'function') {
      proc.once('exit', finish);
      proc.once('close', finish);
    }

    try {
      proc.stdin?.end();
    } catch {
      // Ignore closed stdin pipe
    }

    graceTimer = setTimeout(() => {
      if (settled) return;
      try {
        forceKillFn(proc);
      } catch {
        finish();
      }
    }, Math.max(50, Number(graceMs) || 3500));

    hardTimer = setTimeout(finish, (Math.max(50, Number(graceMs) || 3500)) + 2000);
  });
}

module.exports = {
  buildEncodedSqliteUrl,
  resolveSafeWindowBounds,
  isAuthorizedMainFrameEvent,
  stopProcessGracefully,
};
