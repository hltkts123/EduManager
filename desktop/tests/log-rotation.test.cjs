const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { rotateLogFile, createRotatingLogStream } = require('../src/log-rotation.cjs');

test('rotateLogFile shifts existing logs up to maxFiles when threshold exceeded', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edumanager-log-rot-'));
  try {
    const logPath = path.join(tempDir, 'backend.log');
    fs.writeFileSync(logPath, 'x'.repeat(64));
    assert.equal(rotateLogFile(logPath, { maxBytes: 128, maxFiles: 3 }), false);
    assert.equal(rotateLogFile(logPath, { maxBytes: 32, maxFiles: 3 }), true);
    assert.equal(fs.existsSync(logPath), false);
    assert.equal(fs.existsSync(`${logPath}.1`), true);

    fs.writeFileSync(logPath, 'y'.repeat(40));
    rotateLogFile(logPath, { maxBytes: 32, maxFiles: 3 });
    fs.writeFileSync(logPath, 'z'.repeat(40));
    rotateLogFile(logPath, { maxBytes: 32, maxFiles: 3 });
    fs.writeFileSync(logPath, 'w'.repeat(40));
    rotateLogFile(logPath, { maxBytes: 32, maxFiles: 3 });

    assert.equal(fs.existsSync(`${logPath}.1`), true);
    assert.equal(fs.existsSync(`${logPath}.2`), true);
    assert.equal(fs.existsSync(`${logPath}.3`), true);
    assert.equal(fs.existsSync(`${logPath}.4`), false);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('createRotatingLogStream rotates mid-session once maxBytes is reached', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edumanager-log-stream-'));
  try {
    const logPath = path.join(tempDir, 'backend.log');
    const stream = createRotatingLogStream(logPath, { maxBytes: 20, maxFiles: 2 });
    stream.write('0123456789');
    stream.write('abcdefghij');
    stream.write('tail');
    stream.end();

    assert.equal(fs.existsSync(`${logPath}.1`), true);
    assert.equal(fs.readFileSync(`${logPath}.1`, 'utf8'), '0123456789abcdefghij');
    assert.equal(fs.readFileSync(logPath, 'utf8'), 'tail');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
