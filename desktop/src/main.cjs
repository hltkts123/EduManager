const { app, BrowserWindow, Menu, ipcMain, session, screen, shell, safeStorage } = require('electron');
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');
const {
  isAllowedAppUrl: isAllowedAppUrlPolicy,
  validateUpdateFeedUrl,
  buildRendererCsp,
  isNewerVersion,
} = require('./security.cjs');
const { createRotatingLogStream } = require('./log-rotation.cjs');
const {
  buildEncodedSqliteUrl,
  resolveSafeWindowBounds,
  isAuthorizedMainFrameEvent,
  stopProcessGracefully,
} = require('./lifecycle-helpers.cjs');

// Acquire single-instance lock before mutating userData or spawning backend/windows.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.exit(0);
}

// Isolate local dev runs from an installed production SQLite database.
if (!app.isPackaged) {
  app.setPath('userData', path.join(app.getPath('appData'), 'edumanager-desktop-dev'));
}

let mainLogStream = null;
function writeDesktopLog(level, message, error) {
  try {
    if (!mainLogStream) {
      const desktopLogPath = path.join(app.getPath('userData'), 'edumanager-desktop.log');
      mainLogStream = createRotatingLogStream(desktopLogPath);
    }
    const detail = error ? ` | ${error?.stack || error?.message || String(error)}` : '';
    mainLogStream.write(`[${new Date().toISOString()}] [${level}] ${message}${detail}\n`);
  } catch {
    // Logging failures must never crash the desktop shell
  }
}

let backendProcess = null;
let mainWindow = null;
let splashWindow = null;
let startupErrorWindow = null;
let autoUpdater = null;
let updateDownloaded = false;
let updateDownloadInProgress = false;
let updateProgressPercent = 0;
let lastUpdateError = null;
let availableUpdateVersion = '';

const BACKEND_HOST = '127.0.0.1';
const MAX_RUNTIME_RESTARTS = 2;
let activeBackendPort = Number(process.env.EDUMANAGER_BACKEND_PORT || 0);
let backendInstanceId = '';
let backendExitInfo = null;
let onBackendUnexpectedExit = null;
let stopBackendPromise = null;
let isQuitting = false;
let backendReady = false;
let startupInProgress = false;
let isTransitioningWindow = false;
let runtimeRestartCount = 0;
let lastStartupErrorMessage = '';
const EXPECTED_API_CONTRACT_VERSION = process.env.EDUMANAGER_API_CONTRACT_VERSION || '2026-10-14.1';

try {
  ({ autoUpdater } = require('electron-updater'));
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.on('download-progress', (progress) => {
    updateProgressPercent = Number(progress?.percent || 0);
  });
  autoUpdater.on('update-downloaded', (info) => {
    updateDownloadInProgress = false;
    updateDownloaded = true;
    updateProgressPercent = 100;
    lastUpdateError = null;
    availableUpdateVersion = info?.version || availableUpdateVersion;
  });
  autoUpdater.on('error', (error) => {
    updateDownloadInProgress = false;
    lastUpdateError = String(error?.message || 'Lỗi khi tải hoặc kiểm tra bản cập nhật.');
    writeDesktopLog('ERROR', 'autoUpdater error', error);
  });
} catch (error) {
  console.warn('electron-updater is unavailable:', error.message);
}

function dataDirectory() {
  const directory = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(directory, { recursive: true });
  return directory;
}

function readOrCreateProtectedSecret(filename, byteLength, encoding = 'hex') {
  const directory = dataDirectory();
  const protectedPath = path.join(directory, `${filename}.enc`);
  const legacyPath = path.join(directory, filename);
  const canEncrypt = safeStorage.isEncryptionAvailable();

  if (canEncrypt && fs.existsSync(protectedPath)) {
    return safeStorage.decryptString(fs.readFileSync(protectedPath)).trim();
  }

  if (fs.existsSync(legacyPath)) {
    const legacyValue = fs.readFileSync(legacyPath, 'utf8').trim();
    if (canEncrypt) {
      fs.writeFileSync(protectedPath, safeStorage.encryptString(legacyValue));
      fs.unlinkSync(legacyPath);
    }
    return legacyValue;
  }

  if (fs.existsSync(protectedPath)) {
    throw new Error(
      `Không giải mã được ${filename}.enc vì safeStorage của Windows đang không khả dụng. ` +
        'Khóa chỉ đọc lại được trên đúng tài khoản Windows và máy đã tạo ra chúng.'
    );
  }

  const generatedValue = crypto.randomBytes(byteLength).toString(encoding);
  if (canEncrypt) {
    fs.writeFileSync(protectedPath, safeStorage.encryptString(generatedValue));
  } else {
    fs.writeFileSync(legacyPath, generatedValue, { encoding: 'utf8', mode: 0o600 });
  }
  return generatedValue;
}

function readOrCreateSecret() {
  return readOrCreateProtectedSecret('secret.key', 48, 'hex');
}

function readOrCreateEncryptionKey() {
  return readOrCreateProtectedSecret('encryption.key', 32, 'base64');
}

function getOrCreateBootstrapToken() {
  return readOrCreateProtectedSecret('bootstrap.token', 32, 'hex');
}

function backendOrigin() {
  return `http://${BACKEND_HOST}:${activeBackendPort}`;
}

function findAvailablePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen({ host: BACKEND_HOST, port: 0 }, () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close((closeErr) => {
        if (closeErr) return reject(closeErr);
        if (!port) return reject(new Error('Không thể cấp phát cổng loopback cho backend.'));
        return resolve(port);
      });
    });
  });
}

function frontendDistDirectory() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'frontend')
    : path.resolve(__dirname, '..', '..', 'frontend', 'dist');
}

function appIconPath() {
  const candidate = path.join(__dirname, '..', 'assets', 'icon.ico');
  return fs.existsSync(candidate) ? candidate : undefined;
}

function isAllowedAppUrl(rawUrl) {
  return isAllowedAppUrlPolicy(rawUrl, {
    backendOrigin: backendOrigin(),
    devServerUrl: process.env.EDUMANAGER_DEV_SERVER || '',
    isPackaged: app.isPackaged,
  });
}

function assertAuthorizedIpcSender(event) {
  if (!isAuthorizedMainFrameEvent(event, mainWindow, isAllowedAppUrl)) {
    throw new Error('Yêu cầu IPC bị từ chối vì nguồn không hợp lệ.');
  }
}

function assertAuthorizedErrorWindowSender(event) {
  const isErrorFileUrl = (url) => typeof url === 'string' && url.startsWith('file://');
  if (!isAuthorizedMainFrameEvent(event, startupErrorWindow, isErrorFileUrl) || backendReady) {
    throw new Error('Yêu cầu IPC bị từ chối.');
  }
}

function openSafeExternalUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ''));
    if (parsed.protocol === 'https:') {
      void shell.openExternal(parsed.toString());
    }
  } catch {
    // Reject invalid URLs silently
  }
}

function attachWindowNavigationGuards(win, { allowAppUrl = false } = {}) {
  if (!win || win.isDestroyed()) return;
  const { webContents } = win;

  webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });

  webContents.setWindowOpenHandler(({ url }) => {
    openSafeExternalUrl(url);
    return { action: 'deny' };
  });

  webContents.on('will-navigate', (event, url) => {
    const isSelfFile = !allowAppUrl && typeof url === 'string' && url.startsWith('file://');
    if (allowAppUrl ? !isAllowedAppUrl(url) : !isSelfFile) {
      event.preventDefault();
      openSafeExternalUrl(url);
    }
  });

  webContents.on('will-redirect', (event, url) => {
    const isSelfFile = !allowAppUrl && typeof url === 'string' && url.startsWith('file://');
    if (allowAppUrl ? !isAllowedAppUrl(url) : !isSelfFile) {
      event.preventDefault();
      openSafeExternalUrl(url);
    }
  });
}

function backendEnvironment() {
  const databaseFile = path.join(dataDirectory(), 'edumanager.db');
  const allowedOrigins = [backendOrigin()];
  if (!app.isPackaged) {
    allowedOrigins.push('http://localhost:5173', 'http://127.0.0.1:5173');
  }
  return {
    ...process.env,
    DATABASE_URL: buildEncodedSqliteUrl(databaseFile),
    EDUMANAGER_ALLOW_PROD_DB: '1',
    SECRET_KEY: readOrCreateSecret(),
    ENCRYPTION_KEY: readOrCreateEncryptionKey(),
    BOOTSTRAP_TOKEN: getOrCreateBootstrapToken(),
    LOCAL_BACKUP_ENCRYPTION: 'true',
    ENVIRONMENT: 'production',
    AUTH_COOKIE_SECURE: 'false',
    AUTH_COOKIE_SAMESITE: 'lax',
    DEMO_MODE: 'false',
    EDUMANAGER_DESKTOP_FIRST_RUN: 'true',
    EDUMANAGER_STATIC_DIR: frontendDistDirectory(),
    EDUMANAGER_BACKEND_HOST: BACKEND_HOST,
    EDUMANAGER_BACKEND_PORT: String(activeBackendPort),
    EDUMANAGER_INSTANCE_ID: backendInstanceId,
    EDUMANAGER_PARENT_PID: String(process.pid),
    EDUMANAGER_WATCH_STDIN: '1',
    EDUMANAGER_API_CONTRACT_VERSION: EXPECTED_API_CONTRACT_VERSION,
    EDUMANAGER_AUTO_BACKUP_DIR: path.join(dataDirectory(), 'backups'),
    AUTO_BACKUP_INTERVAL_HOURS: '24',
    AUTO_BACKUP_RETENTION_COUNT: '3',
    FRONTEND_URL: backendOrigin(),
    CORS_ORIGINS: allowedOrigins.join(','),
    LOG_FORMAT: 'text',
  };
}

function backendResource() {
  if (app.isPackaged) {
    return {
      command: path.join(process.resourcesPath, 'backend', 'EduManagerBackend.exe'),
      args: [],
      cwd: path.join(process.resourcesPath, 'backend'),
    };
  }
  const repositoryRoot = path.resolve(__dirname, '..', '..');
  return {
    command: process.env.EDUMANAGER_PYTHON || 'python',
    args: [path.join(repositoryRoot, 'backend', 'desktop_entry.py')],
    cwd: path.join(repositoryRoot, 'backend'),
  };
}

function handleRuntimeBackendExit(info) {
  if (isQuitting || startupInProgress || !backendReady) return;
  writeDesktopLog('WARN', `Backend exited unexpectedly at runtime (code=${info?.code}, signal=${info?.signal})`);
  if (runtimeRestartCount >= MAX_RUNTIME_RESTARTS) {
    showStartupError(
      new Error(`Máy chủ dữ liệu đã dừng đột ngột quá ${MAX_RUNTIME_RESTARTS} lần (code=${info?.code}).`),
    );
    return;
  }
  runtimeRestartCount += 1;
  backendReady = false;
  setTimeout(async () => {
    if (isQuitting) return;
    try {
      backendInstanceId = crypto.randomUUID();
      startBackend();
      await waitForBackend(30000);
      backendReady = true;
      writeDesktopLog('INFO', `Runtime backend watchdog recovered (attempt ${runtimeRestartCount})`);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.reloadIgnoringCache();
      }
    } catch (error) {
      writeDesktopLog('ERROR', 'Runtime backend watchdog failed to restart backend', error);
      showStartupError(error);
    }
  }, 1000);
}

function startBackend() {
  const resource = backendResource();
  if (app.isPackaged && !fs.existsSync(resource.command)) {
    throw new Error(`Không tìm thấy backend Windows: ${resource.command}`);
  }
  backendExitInfo = null;
  stopBackendPromise = null;
  const logPath = path.join(app.getPath('userData'), 'edumanager-backend.log');
  const logStream = createRotatingLogStream(logPath);
  const proc = spawn(resource.command, resource.args, {
    cwd: resource.cwd,
    env: backendEnvironment(),
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  backendProcess = proc;
  proc.stdin?.on('error', () => {});
  proc.stdout?.on('data', (chunk) => {
    logStream.write(chunk);
  });
  proc.stderr?.on('data', (chunk) => {
    logStream.write(chunk);
  });
  const recordExit = (code, signal) => {
    logStream.end();
    if (backendExitInfo) return;
    backendExitInfo = { code, signal };
    if (backendProcess === proc) backendProcess = null;
    if (typeof onBackendUnexpectedExit === 'function') {
      const handler = onBackendUnexpectedExit;
      onBackendUnexpectedExit = null;
      handler(backendExitInfo);
      return;
    }
    handleRuntimeBackendExit(backendExitInfo);
  };
  proc.on('error', (error) => {
    console.error('Backend failed to start:', error);
    writeDesktopLog('ERROR', 'Backend spawn error', error);
    recordExit(-1, String(error?.message || 'spawn_error'));
  });
  proc.on('exit', recordExit);
  proc.on('close', recordExit);
}

function stopBackend(graceMs = 3500) {
  if (stopBackendPromise) return stopBackendPromise;
  const proc = backendProcess;
  if (!proc || proc.exitCode !== null || proc.killed) {
    backendProcess = null;
    return Promise.resolve();
  }

  stopBackendPromise = stopProcessGracefully(proc, { graceMs }).finally(() => {
    if (backendProcess === proc) {
      backendProcess = null;
    }
  });
  return stopBackendPromise;
}

function waitForBackend(timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    let settled = false;
    let retryTimer = null;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      if (retryTimer) clearTimeout(retryTimer);
      onBackendUnexpectedExit = null;
      reject(err);
    };

    const succeed = () => {
      if (settled) return;
      settled = true;
      if (retryTimer) clearTimeout(retryTimer);
      onBackendUnexpectedExit = null;
      resolve();
    };

    if (backendExitInfo) {
      fail(new Error(`Backend đã thoát sớm (code=${backendExitInfo.code}, signal=${backendExitInfo.signal}).`));
      return;
    }

    onBackendUnexpectedExit = (info) => {
      fail(new Error(`Backend đã thoát sớm (code=${info?.code}, signal=${info?.signal}).`));
    };

    const probe = () => {
      if (settled) return;
      const request = http.get(`${backendOrigin()}/health/ready`, (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => { body += chunk; });
        response.on('end', () => {
          if (settled) return;
          if (response.statusCode !== 200) return retry();
          let health;
          try {
            health = JSON.parse(body);
          } catch {
            return fail(new Error('Backend trả về phản hồi health không hợp lệ.'));
          }
          if (health.instance_id !== backendInstanceId) {
            return fail(new Error('Cổng nội bộ đã bị tiến trình khác chiếm dụng hoặc không khớp phiên backend.'));
          }
          const capabilities = Array.isArray(health.capabilities) ? health.capabilities : [];
          if (health.api_contract_version !== EXPECTED_API_CONTRACT_VERSION || !capabilities.includes('versioned-health')) {
            return fail(new Error('Backend không tương thích với giao diện hiện tại. Vui lòng cập nhật đồng bộ EduManager.'));
          }
          return succeed();
        });
      });
      request.on('error', retry);
      request.setTimeout(1500, () => request.destroy());
    };
    const retry = () => {
      if (settled) return;
      if (backendExitInfo) {
        return fail(new Error(`Backend đã thoát sớm (code=${backendExitInfo.code}, signal=${backendExitInfo.signal}).`));
      }
      if (Date.now() - startedAt > timeoutMs) {
        return fail(new Error('Backend không khởi động trong thời gian cho phép.'));
      }
      retryTimer = setTimeout(probe, 500);
    };
    probe();
  });
}

function httpGetJson(url, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
          try {
            resolve(JSON.parse(body));
          } catch {
            reject(new Error('Invalid JSON response'));
          }
        } else {
          reject(new Error(`HTTP ${res.statusCode || 500}`));
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error('Timeout'));
    });
  });
}

function triggerPreUpdateBackup(timeoutMs = 5000) {
  return new Promise((resolve) => {
    try {
      const req = http.request(
        `${backendOrigin()}/api/system/backup`,
        { method: 'POST', timeout: timeoutMs },
        (res) => {
          res.resume();
          resolve(true);
        },
      );
      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
      req.end();
    } catch {
      resolve(false);
    }
  });
}

function updateConfig() {
  // Never trust writable userData for update endpoints; packaged builds must
  // only read the bundled application resource alongside the executable.
  const candidates = [
    !app.isPackaged ? process.env.EDUMANAGER_UPDATE_CONFIG : '',
    path.join(process.resourcesPath, 'update-config.json'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) return JSON.parse(fs.readFileSync(candidate, 'utf8'));
    } catch (error) {
      console.warn(`Không đọc được cấu hình cập nhật ${candidate}:`, error.message);
    }
  }
  return {};
}

function updateFeedUrl() {
  const envUrl = !app.isPackaged ? process.env.EDUMANAGER_UPDATE_URL : '';
  const rawUrl = envUrl || updateConfig().url || '';
  const validated = validateUpdateFeedUrl(rawUrl);
  if (rawUrl && String(rawUrl).trim() && !validated) {
    console.warn('Nguồn cập nhật không an toàn hoặc chưa cấu hình hợp lệ; chỉ chấp nhận URL HTTPS chính thức.');
  }
  return validated;
}

function configureUpdater() {
  const url = updateFeedUrl();
  if (!autoUpdater || !url || !app.isPackaged) return false;
  autoUpdater.setFeedURL({ provider: 'generic', url: url.endsWith('/') ? url : `${url}/` });
  return true;
}

function releaseNotes(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.map((item) => (typeof item === 'string' ? item : item.note)).filter(Boolean);
  return String(value).split(/\r?\n/).map((line) => line.replace(/^[-*]\s*/, '').trim()).filter(Boolean);
}

let cspInstalled = false;
const cspAllowedOrigins = new Set();
let cspDevOrigin = '';
function installRendererCsp() {
  const devUrl = !app.isPackaged ? process.env.EDUMANAGER_DEV_SERVER : '';
  cspDevOrigin = devUrl ? new URL(devUrl).origin : '';
  cspAllowedOrigins.clear();
  cspAllowedOrigins.add(backendOrigin());
  if (cspDevOrigin) cspAllowedOrigins.add(cspDevOrigin);

  if (cspInstalled) return;
  cspInstalled = true;

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    let requestOrigin = '';
    try {
      requestOrigin = new URL(details.url).origin;
    } catch {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }
    if (!cspAllowedOrigins.has(requestOrigin)) {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }

    const responseHeaders = { ...(details.responseHeaders || {}) };
    for (const key of Object.keys(responseHeaders)) {
      if (key.toLowerCase() === 'content-security-policy') {
        delete responseHeaders[key];
      }
    }
    const isDevServer = Boolean(cspDevOrigin && requestOrigin === cspDevOrigin);
    responseHeaders['Content-Security-Policy'] = [
      buildRendererCsp({
        isDevServer,
        devOrigin: cspDevOrigin,
        backendOrigin: backendOrigin(),
      }),
    ];
    callback({ responseHeaders });
  });
}

function closeSplashWindow() {
  if (splashWindow && !splashWindow.isDestroyed()) {
    splashWindow.close();
  }
  splashWindow = null;
}

function closeStartupErrorWindow() {
  if (startupErrorWindow && !startupErrorWindow.isDestroyed()) {
    startupErrorWindow.close();
  }
  startupErrorWindow = null;
}

function windowStatePath() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function loadSavedWindowState() {
  try {
    const file = windowStatePath();
    if (!fs.existsSync(file)) return null;
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return raw && typeof raw === 'object' ? raw : null;
  } catch {
    return null;
  }
}

function saveWindowState(win) {
  if (!win || win.isDestroyed()) return;
  try {
    const isMaximized = win.isMaximized();
    const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();
    fs.writeFileSync(
      windowStatePath(),
      JSON.stringify({ ...bounds, isMaximized }, null, 2),
      'utf8',
    );
  } catch {
    // Non-critical window bounds persistence
  }
}

function installApplicationMenu() {
  const viewSubmenu = [
    { label: 'Tải lại trang', role: 'reload' },
    { label: 'Tải lại bỏ qua cache', role: 'forceReload' },
    ...(!app.isPackaged ? [{ type: 'separator' }, { label: 'Công cụ nhà phát triển', role: 'toggleDevTools' }] : []),
    { type: 'separator' },
    { label: 'Phóng to', role: 'zoomIn' },
    { label: 'Thu nhỏ', role: 'zoomOut' },
    { label: 'Kích thước mặc định', role: 'resetZoom' },
    { type: 'separator' },
    { label: 'Toàn màn hình', role: 'togglefullscreen' },
  ];

  const template = [
    {
      label: 'Tệp',
      submenu: [{ label: 'Thoát EduManager', role: 'quit' }],
    },
    {
      label: 'Chỉnh sửa',
      submenu: [
        { label: 'Hoàn tác', role: 'undo' },
        { label: 'Làm lại', role: 'redo' },
        { type: 'separator' },
        { label: 'Cắt', role: 'cut' },
        { label: 'Sao chép', role: 'copy' },
        { label: 'Dán', role: 'paste' },
        { label: 'Chọn tất cả', role: 'selectAll' },
      ],
    },
    {
      label: 'Hiển thị',
      submenu: viewSubmenu,
    },
    {
      label: 'Trợ giúp',
      submenu: [
        {
          label: 'Mở thư mục nhật ký',
          click: () => {
            void shell.openPath(app.getPath('userData'));
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createSplashWindow() {
  if (splashWindow && !splashWindow.isDestroyed()) {
    splashWindow.focus();
    return;
  }
  splashWindow = new BrowserWindow({
    width: 460,
    height: 310,
    frame: false,
    resizable: false,
    center: true,
    show: true,
    backgroundColor: '#101419',
    icon: appIconPath(),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  attachWindowNavigationGuards(splashWindow, { allowAppUrl: false });
  splashWindow.loadFile(path.join(__dirname, 'splash.html'));
  splashWindow.on('closed', () => { splashWindow = null; });
}

function createWindow() {
  const savedState = loadSavedWindowState();
  const safeBounds = resolveSafeWindowBounds(savedState, screen.getAllDisplays(), { width: 1440, height: 900 });

  mainWindow = new BrowserWindow({
    ...safeBounds,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: '#101419',
    autoHideMenuBar: true,
    icon: appIconPath(),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  if (savedState?.isMaximized) {
    mainWindow.maximize();
  }

  const revealMainWindow = () => {
    closeSplashWindow();
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      mainWindow.show();
      mainWindow.focus();
    }
  };
  mainWindow.once('ready-to-show', revealMainWindow);
  mainWindow.webContents.once('did-finish-load', revealMainWindow);

  attachWindowNavigationGuards(mainWindow, { allowAppUrl: true });

  const devUrl = process.env.EDUMANAGER_DEV_SERVER;
  if (!app.isPackaged && devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadURL(backendOrigin());
  }
  mainWindow.on('close', () => saveWindowState(mainWindow));
  mainWindow.on('closed', () => { mainWindow = null; });
}

function showStartupError(error) {
  if (isQuitting) return;
  backendReady = false;
  void stopBackend();
  lastStartupErrorMessage = String(error?.message || 'Không xác định được nguyên nhân.');
  writeDesktopLog('ERROR', `Startup failed: ${lastStartupErrorMessage}`, error);

  isTransitioningWindow = true;
  try {
    const previousErrorWindow = startupErrorWindow;
    const nextErrorWindow = new BrowserWindow({
      width: 720,
      height: 560,
      minWidth: 560,
      minHeight: 440,
      backgroundColor: '#101419',
      autoHideMenuBar: true,
      icon: appIconPath(),
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        preload: path.join(__dirname, 'error-preload.cjs'),
      },
    });
    startupErrorWindow = nextErrorWindow;
    attachWindowNavigationGuards(nextErrorWindow, { allowAppUrl: false });
    nextErrorWindow.loadFile(path.join(__dirname, 'startup-error.html'));
    nextErrorWindow.on('closed', () => {
      if (startupErrorWindow === nextErrorWindow) {
        startupErrorWindow = null;
      }
    });
    closeSplashWindow();
    if (previousErrorWindow && !previousErrorWindow.isDestroyed()) {
      previousErrorWindow.close();
    }
  } finally {
    isTransitioningWindow = false;
  }
}

ipcMain.handle('app:get-info', (event) => {
  assertAuthorizedIpcSender(event);
  return {
    name: app.getName(),
    version: app.getVersion(),
    platform: process.platform,
    isPackaged: app.isPackaged,
    updateConfigured: Boolean(updateFeedUrl()),
    apiBaseUrl: backendOrigin(),
  };
});

ipcMain.handle('app:get-bootstrap-token', async (event) => {
  assertAuthorizedIpcSender(event);
  try {
    const status = await httpGetJson(`${backendOrigin()}/api/auth/setup-status`, 1500);
    if (status && (status.requires_setup === false || status.setup_required === false)) {
      return '';
    }
  } catch {
    // If setup status check fails unexpectedly, still verify carefully; do not leak if unreachable after boot
    if (backendReady) return '';
  }
  return getOrCreateBootstrapToken();
});

ipcMain.handle('app:open-external', async (event, rawUrl) => {
  assertAuthorizedIpcSender(event);
  let parsed;
  try {
    parsed = new URL(String(rawUrl || ''));
  } catch {
    throw new Error('URL không hợp lệ.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Chỉ cho phép mở liên kết HTTPS bên ngoài.');
  }
  await shell.openExternal(parsed.toString());
  return { opened: true };
});

ipcMain.handle('app:open-data-folder', async (event) => {
  assertAuthorizedIpcSender(event);
  const folder = dataDirectory();
  await shell.openPath(folder);
  return { opened: true, path: folder };
});

ipcMain.handle('updates:check', async (event) => {
  assertAuthorizedIpcSender(event);
  const configured = configureUpdater();
  if (!app.isPackaged) {
    return { supported: false, configured, updateAvailable: false, version: app.getVersion(), message: 'Bản chạy phát triển không sử dụng cập nhật tự động.' };
  }
  if (!configured) {
    return { supported: false, configured: false, updateAvailable: false, version: app.getVersion(), message: 'Chưa cấu hình máy chủ cập nhật. Hãy cấu hình update-config.json trước khi phát hành.' };
  }
  try {
    const result = await autoUpdater.checkForUpdates();
    const info = result?.updateInfo;
    return {
      supported: true,
      configured: true,
      updateAvailable: Boolean(info?.version && isNewerVersion(info.version, app.getVersion())),
      version: info?.version || app.getVersion(),
      releaseDate: info?.releaseDate,
      notes: releaseNotes(info?.releaseNotes),
    };
  } catch (error) {
    console.error('Không thể kiểm tra máy chủ cập nhật:', error);
    writeDesktopLog('ERROR', 'updates:check failed', error);
    return {
      supported: true,
      configured: true,
      updateAvailable: false,
      version: app.getVersion(),
      message: 'Không thể kết nối máy chủ cập nhật. Kiểm tra mạng hoặc cấu hình rồi thử lại.',
    };
  }
});

ipcMain.handle('updates:download', async (event) => {
  assertAuthorizedIpcSender(event);
  if (updateDownloadInProgress) {
    return { started: false, message: 'Đang tải bản cập nhật. Vui lòng chờ hoàn tất.' };
  }
  if (!configureUpdater()) return { started: false, message: 'Máy chủ cập nhật chưa được cấu hình.' };
  if (availableUpdateVersion && !isNewerVersion(availableUpdateVersion, app.getVersion())) {
    return { started: false, message: 'Bản cập nhật không mới hơn phiên bản hiện tại.' };
  }
  updateDownloadInProgress = true;
  updateDownloaded = false;
  updateProgressPercent = 0;
  lastUpdateError = null;
  try {
    const result = await autoUpdater.checkForUpdates();
    const info = result?.updateInfo;
    if (!info?.version || !isNewerVersion(info.version, app.getVersion())) {
      updateDownloadInProgress = false;
      return { started: false, message: 'Không có bản cập nhật mới.' };
    }
    availableUpdateVersion = info.version;
    void autoUpdater.downloadUpdate().catch((error) => {
      updateDownloadInProgress = false;
      lastUpdateError = String(error?.message || 'Không thể tải bản cập nhật.');
      writeDesktopLog('ERROR', 'downloadUpdate rejected', error);
    });
    return { started: true, message: 'Đã bắt đầu tải bản cập nhật. Ứng dụng sẽ báo khi tải xong.' };
  } catch (error) {
    updateDownloadInProgress = false;
    lastUpdateError = String(error?.message || 'Không thể tải bản cập nhật.');
    console.error('Không thể tải bản cập nhật:', error);
    writeDesktopLog('ERROR', 'updates:download failed', error);
    return { started: false, message: 'Không thể tải bản cập nhật. Kiểm tra mạng hoặc máy chủ phát hành rồi thử lại.' };
  }
});

ipcMain.handle('updates:status', (event) => {
  assertAuthorizedIpcSender(event);
  return {
    downloaded: updateDownloaded,
    version: availableUpdateVersion || undefined,
    progressPercent: updateProgressPercent,
    error: lastUpdateError,
  };
});

ipcMain.handle('updates:install', async (event) => {
  assertAuthorizedIpcSender(event);
  if (!autoUpdater) return { accepted: false, message: 'Bộ cập nhật không khả dụng.' };
  if (!updateDownloaded) return { accepted: false, message: 'Hãy tải bản cập nhật trước khi cài đặt.' };
  isQuitting = true;
  await triggerPreUpdateBackup(5000);
  await stopBackend();
  autoUpdater.quitAndInstall();
  return { accepted: true, message: 'Ứng dụng sẽ đóng và cài đặt bản cập nhật.' };
});

ipcMain.handle('app:get-startup-error', (event) => {
  assertAuthorizedErrorWindowSender(event);
  return { message: lastStartupErrorMessage || 'Không xác định được nguyên nhân.' };
});

ipcMain.handle('app:open-logs-folder', async (event) => {
  assertAuthorizedErrorWindowSender(event);
  await shell.openPath(app.getPath('userData'));
  return { opened: true };
});

ipcMain.handle('app:get-recent-backend-logs', (event) => {
  assertAuthorizedErrorWindowSender(event);
  try {
    const logPath = path.join(app.getPath('userData'), 'edumanager-backend.log');
    if (!fs.existsSync(logPath)) return '';
    const content = fs.readFileSync(logPath, 'utf8');
    const lines = content.split(/\r?\n/).filter(Boolean);
    return lines.slice(-30).join('\n');
  } catch {
    return '';
  }
});

ipcMain.handle('app:retry-startup', async (event) => {
  assertAuthorizedErrorWindowSender(event);
  await bootApplication();
  return { started: true };
});

async function startBackendAttempt(allowPortOverride) {
  if (!process.env.EDUMANAGER_BACKEND_PORT && (allowPortOverride || !activeBackendPort)) {
    activeBackendPort = await findAvailablePort();
  } else if (!activeBackendPort) {
    activeBackendPort = await findAvailablePort();
  }
  backendInstanceId = crypto.randomUUID();
  startBackend();
  await waitForBackend();
}

async function bootApplication() {
  if (startupInProgress || isQuitting) return;
  startupInProgress = true;
  backendReady = false;
  isTransitioningWindow = true;
  try {
    createSplashWindow();
    closeStartupErrorWindow();
  } finally {
    isTransitioningWindow = false;
  }
  try {
    await stopBackend();
    stopBackendPromise = null;
    try {
      await startBackendAttempt(true);
    } catch (firstErr) {
      if (process.env.EDUMANAGER_BACKEND_PORT || isQuitting) {
        throw firstErr;
      }
      writeDesktopLog('WARN', 'First backend start attempt failed; retrying with fresh port', firstErr);
      await stopBackend();
      stopBackendPromise = null;
      await startBackendAttempt(true);
    }
    runtimeRestartCount = 0;
    backendReady = true;
    installRendererCsp();
    createWindow();
  } catch (error) {
    console.error(error);
    showStartupError(error);
  } finally {
    startupInProgress = false;
  }
}

if (gotLock) {
  app.on('second-instance', () => {
    const targetWindow = mainWindow || startupErrorWindow || splashWindow;
    if (!targetWindow || targetWindow.isDestroyed()) return;
    if (targetWindow.isMinimized()) targetWindow.restore();
    targetWindow.show();
    targetWindow.focus();
  });

  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
      callback(false);
    });
    session.defaultSession.setPermissionCheckHandler(() => false);
    installApplicationMenu();
    void bootApplication();
  });

  app.on('activate', () => {
    if (!mainWindow && backendReady && !isQuitting) {
      createWindow();
    }
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !isTransitioningWindow) app.quit();
});

app.on('before-quit', (event) => {
  isQuitting = true;
  if (mainWindow && !mainWindow.isDestroyed()) {
    saveWindowState(mainWindow);
  }
  if (backendProcess && backendProcess.exitCode === null) {
    event.preventDefault();
    stopBackend().finally(() => {
      if (mainLogStream) mainLogStream.end();
      app.quit();
    });
  } else if (mainLogStream) {
    mainLogStream.end();
  }
});
