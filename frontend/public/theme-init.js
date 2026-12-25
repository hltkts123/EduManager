(function () {
  try {
    var saved = localStorage.getItem('edu_theme');
    var oldDark = localStorage.getItem('edu_dark');
    var isDark =
      saved === 'dark' ||
      oldDark === 'true' ||
      (!saved && !oldDark && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.themePalette = 'graphite';
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
    var themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.setAttribute('content', isDark ? '#14181d' : '#f8fafc');
    if (isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  } catch {
    // Ignore storage access errors in restricted contexts.
  }

  var isLocalHost = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (isLocalHost) {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then(function (registrations) {
          for (var i = 0; i < registrations.length; i++) {
            registrations[i].unregister();
          }
        })
        .catch(function () {});
    }
    if ('caches' in window) {
      caches
        .keys()
        .then(function (keys) {
          for (var i = 0; i < keys.length; i++) {
            caches.delete(keys[i]);
          }
        })
        .catch(function () {});
    }
  }
})();
