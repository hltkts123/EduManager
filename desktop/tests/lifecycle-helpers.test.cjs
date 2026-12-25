const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  buildEncodedSqliteUrl,
  resolveSafeWindowBounds,
  isAuthorizedMainFrameEvent,
  stopProcessGracefully,
} = require('../src/lifecycle-helpers.cjs');
const { rotateLogFile, createRotatingLogStream } = require('../src/log-rotation.cjs');

test('buildEncodedSqliteUrl percent-encodes #, ?, % while preserving Windows drive colon', () => {
  const url = buildEncodedSqliteUrl('C:\\Users\\Test #1\\data 50%?ok\\edumanager.db');
  assert.match(url, /^sqlite:\/\/\/[A-Za-z]:\//);
  assert.ok(!url.includes('\\'));
  assert.ok(url.includes('%231'));
  assert.ok(url.includes('50%25%3Fok'));
});

test('resolveSafeWindowBounds preserves visible bounds and recovers off-screen windows onto primary display', () => {
  const displays = [
    { workArea: { x: 0, y: 0, width: 1920, height: 1040 } },
  ];

  const onScreen = resolveSafeWindowBounds({ x: 100, y: 80, width: 1280, height: 800 }, displays);
  assert.deepEqual(onScreen, { x: 100, y: 80, width: 1280, height: 800 });

  // Disconnected secondary monitor at x=3000
  const offScreen = resolveSafeWindowBounds({ x: 3000, y: 200, width: 1280, height: 800 }, displays);
  assert.ok(offScreen.x >= 0 && offScreen.x + offScreen.width <= 1920);
  assert.ok(offScreen.y >= 0 && offScreen.y + offScreen.height <= 1040);

  // Invalid bounds fall back cleanly
  const invalid = resolveSafeWindowBounds(null, displays, { width: 1440, height: 900 });
  assert.deepEqual(invalid, { width: 1440, height: 900 });
});

test('isAuthorizedMainFrameEvent enforces senderFrame === mainFrame and allowed URL', () => {
  const mainFrame = { url: 'http://127.0.0.1:41234/#/settings' };
  const subFrame = { url: 'http://127.0.0.1:41234/evil-iframe.html' };
  const webContents = { mainFrame };
  const targetWindow = {
    isDestroyed: () => false,
    webContents,
  };
  const allow = (u) => u.startsWith('http://127.0.0.1:41234/');

  assert.equal(isAuthorizedMainFrameEvent({ sender: webContents, senderFrame: mainFrame }, targetWindow, allow), true);
  assert.equal(isAuthorizedMainFrameEvent({ sender: webContents, senderFrame: subFrame }, targetWindow, allow), false);
  assert.equal(isAuthorizedMainFrameEvent({ sender: {}, senderFrame: mainFrame }, targetWindow, allow), false);
  assert.equal(
    isAuthorizedMainFrameEvent(
      { sender: webContents, senderFrame: { url: 'https://attacker.tld' } },
      { isDestroyed: () => false, webContents: { mainFrame: { url: 'https://attacker.tld' } } },
      allow,
    ),
    false,
  );
});

test('stopProcessGracefully exits cleanly without force kill when process stops before graceMs', async () => {
  const proc = new EventEmitter();
  proc.exitCode = null;
  proc.killed = false;
  let stdinEnded = false;
  let forceKilled = false;
  proc.stdin = {
    end: () => {
      stdinEnded = true;
      setImmediate(() => {
        proc.exitCode = 0;
        proc.emit('exit', 0, null);
      });
    },
  };

  await stopProcessGracefully(proc, {
    graceMs: 300,
    forceKillFn: () => { forceKilled = true; },
  });

  assert.equal(stdinEnded, true);
  assert.equal(forceKilled, false);
});

test('stopProcessGracefully calls forceKillFn only after graceMs expires', async () => {
  const proc = new EventEmitter();
  proc.exitCode = null;
  proc.killed = false;
  let forceKilled = false;
  proc.stdin = { end: () => {} };

  await stopProcessGracefully(proc, {
    graceMs: 60,
    forceKillFn: () => {
      forceKilled = true;
      proc.exitCode = 1;
      proc.emit('exit', 1, 'SIGKILL');
    },
  });

  assert.equal(forceKilled, true);
});

test('log-rotation tolerates EBUSY/EPERM errors without throwing', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edumanager-log-ebusy-'));
  const origRename = fs.renameSync;
  try {
    const logPath = path.join(tempDir, 'desktop.log');
    fs.writeFileSync(logPath, 'x'.repeat(100));
    fs.renameSync = () => {
      const err = new Error('EBUSY');
      err.code = 'EBUSY';
      throw err;
    };
    assert.equal(rotateLogFile(logPath, { maxBytes: 10, maxFiles: 2 }), false);

    const stream = createRotatingLogStream(logPath, { maxBytes: 10, maxFiles: 2 });
    assert.equal(stream.write('hello'), true);
    stream.end();
  } finally {
    fs.renameSync = origRename;
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
