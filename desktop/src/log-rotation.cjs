const fs = require('fs');
const path = require('path');

const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;
const DEFAULT_MAX_FILES = 5;

function rotateLogFile(logPath, { maxBytes = DEFAULT_MAX_BYTES, maxFiles = DEFAULT_MAX_FILES } = {}) {
  const limitBytes = Math.max(1, Number(maxBytes) || DEFAULT_MAX_BYTES);
  const keepFiles = Math.max(1, Number(maxFiles) || DEFAULT_MAX_FILES);

  try {
    if (!fs.existsSync(logPath)) return false;
    const stats = fs.statSync(logPath);
    if (stats.size < limitBytes) return false;

    const oldest = `${logPath}.${keepFiles}`;
    if (fs.existsSync(oldest)) {
      fs.unlinkSync(oldest);
    }
    for (let index = keepFiles - 1; index >= 1; index -= 1) {
      const source = `${logPath}.${index}`;
      const target = `${logPath}.${index + 1}`;
      if (fs.existsSync(source)) {
        fs.renameSync(source, target);
      }
    }
    fs.renameSync(logPath, `${logPath}.1`);
    return true;
  } catch {
    // Tolerate Windows EBUSY / EPERM file-lock errors without crashing the main process
    return false;
  }
}

function createRotatingLogStream(logPath, { maxBytes = DEFAULT_MAX_BYTES, maxFiles = DEFAULT_MAX_FILES } = {}) {
  const limitBytes = Math.max(1, Number(maxBytes) || DEFAULT_MAX_BYTES);
  const keepFiles = Math.max(1, Number(maxFiles) || DEFAULT_MAX_FILES);
  try {
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
  } catch {
    // Ignore directory creation errors
  }
  rotateLogFile(logPath, { maxBytes: limitBytes, maxFiles: keepFiles });

  let currentBytes = 0;
  let fd = null;
  try {
    currentBytes = fs.existsSync(logPath) ? fs.statSync(logPath).size : 0;
    fd = fs.openSync(logPath, 'a');
  } catch {
    fd = null;
  }
  let closed = false;

  const reopenAfterRotation = () => {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close failures
      }
      fd = null;
    }
    rotateLogFile(logPath, { maxBytes: limitBytes, maxFiles: keepFiles });
    try {
      currentBytes = fs.existsSync(logPath) ? fs.statSync(logPath).size : 0;
      fd = fs.openSync(logPath, 'a');
    } catch {
      fd = null;
    }
  };

  return {
    write(chunk) {
      if (closed || fd === null) return false;
      try {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
        if (currentBytes > 0 && currentBytes + buffer.length > limitBytes) {
          reopenAfterRotation();
          if (fd === null) return false;
        }
        fs.writeSync(fd, buffer);
        currentBytes += buffer.length;
        if (currentBytes >= limitBytes) {
          reopenAfterRotation();
        }
        return true;
      } catch {
        return false;
      }
    },
    end() {
      if (closed) return;
      closed = true;
      if (fd !== null) {
        try {
          fs.closeSync(fd);
        } catch {
          // Ignore close errors
        } finally {
          fd = null;
        }
      }
    },
  };
}

module.exports = {
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_FILES,
  rotateLogFile,
  createRotatingLogStream,
};
