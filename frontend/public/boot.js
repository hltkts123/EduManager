(function () {
  function purgeAndReload() {
    var p1 = 'serviceWorker' in navigator
      ? navigator.serviceWorker
          .getRegistrations()
          .then(function (regs) {
            return Promise.all(regs.map(function (r) { return r.unregister(); }));
          })
          .catch(function () {})
      : Promise.resolve();
    var p2 = 'caches' in window
      ? caches
          .keys()
          .then(function (keys) {
            return Promise.all(keys.map(function (k) { return caches.delete(k); }));
          })
          .catch(function () {})
      : Promise.resolve();
    Promise.all([p1, p2]).finally(function () {
      window.location.reload();
    });
  }

  function showBootFailure(attrName, fallbackText) {
    var message = document.getElementById('boot-message');
    var reload = document.getElementById('boot-reload');
    if (message && document.getElementById('boot-status')) {
      message.textContent = message.getAttribute(attrName) || fallbackText;
      if (reload) {
        reload.style.display = 'inline-flex';
        reload.onclick = purgeAndReload;
      }
    }
  }

  window.addEventListener('error', function () {
    showBootFailure(
      'data-error-message',
      'Gặp sự cố khi khởi chạy. Hãy bấm nút dưới đây để làm mới.',
    );
  });

  window.setTimeout(function () {
    showBootFailure(
      'data-timeout-message',
      'Giao diện chưa tải xong. Hãy tải lại trang hoặc kiểm tra máy chủ.',
    );
  }, 5000);
})();
