document.addEventListener('DOMContentLoaded', async () => {
  const detailsEl = document.getElementById('error-details');
  const retryBtn = document.getElementById('retry-btn');
  const logsBtn = document.getElementById('logs-btn');
  const copyBtn = document.getElementById('copy-btn');
  const bridge = window.eduManagerStartupError;

  let errorMessage = 'Không xác định được nguyên nhân.';
  if (detailsEl && bridge?.getErrorMessage) {
    try {
      const payload = await bridge.getErrorMessage();
      errorMessage = payload?.message || errorMessage;
      detailsEl.textContent = errorMessage;
    } catch {
      detailsEl.textContent = errorMessage;
    }
  } else if (detailsEl) {
    detailsEl.textContent = 'Không kết nối được với tiến trình chính của EduManager.';
  }

  if (retryBtn) {
    retryBtn.addEventListener('click', async () => {
      if (!bridge?.retryStartup) return;
      retryBtn.disabled = true;
      retryBtn.textContent = 'Đang khởi động lại...';
      try {
        await bridge.retryStartup();
      } catch (error) {
        if (detailsEl) {
          detailsEl.textContent = error?.message || 'Không thể thử khởi động lại.';
        }
        retryBtn.disabled = false;
        retryBtn.textContent = 'Thử khởi động lại';
      }
    });
  }

  if (logsBtn) {
    logsBtn.addEventListener('click', async () => {
      if (!bridge?.openLogsFolder) return;
      try {
        await bridge.openLogsFolder();
      } catch {
        // Ignore path open errors
      }
    });
  }

  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      let fullText = errorMessage;
      try {
        const tail = bridge?.getRecentBackendLogs ? await bridge.getRecentBackendLogs() : '';
        if (tail) {
          fullText = `${errorMessage}\n\n--- Backend Logs (30 dòng gần nhất) ---\n${tail}`;
        }
      } catch {
        // Use primary errorMessage if logs unavailable
      }
      try {
        await navigator.clipboard.writeText(fullText);
        copyBtn.textContent = 'Đã sao chép!';
        window.setTimeout(() => {
          copyBtn.textContent = 'Sao chép chi tiết lỗi';
        }, 2000);
      } catch {
        copyBtn.textContent = 'Không thể sao chép';
      }
    });
  }
});
