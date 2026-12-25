import React from 'react';

interface AppErrorBoundaryProps {
  children: React.ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorId: string | null;
}

const createErrorId = () => `UI-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
const CHUNK_RECOVERY_KEY = 'edu_ui_chunk_recovery';

const isChunkLoadError = (error: Error) => (
  /chunkloaderror|failed to fetch dynamically imported module|importing a module script failed/i.test(error.message || '')
);

const tryRecoverFromStaleChunk = () => {
  try {
    const now = Date.now();
    const lastRecovery = Number(sessionStorage.getItem(CHUNK_RECOVERY_KEY) || 0);
    // Avoid an infinite reload loop when the deployment is genuinely broken.
    if (lastRecovery > 0 && now - lastRecovery < 60_000) return false;
    sessionStorage.setItem(CHUNK_RECOVERY_KEY, String(now));
    const clearCaches = 'caches' in window
      ? caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith('edumanager-')).map((key) => caches.delete(key))))
      : Promise.resolve();
    const unregisterWorkers = 'serviceWorker' in navigator
      ? navigator.serviceWorker.getRegistrations().then((registrations) => Promise.all(registrations.map((registration) => registration.unregister())))
      : Promise.resolve();

    void Promise.all([clearCaches, unregisterWorkers]).finally(() => {
      const url = new URL(window.location.href);
      url.searchParams.set('__ui_recovery', now.toString(36));
      window.location.replace(url.toString());
    });
    return true;
  } catch {
    return false;
  }
};

/** Keeps a render or lazy-chunk failure from leaving the whole app blank. */
export class AppErrorBoundary extends React.Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { hasError: false, errorId: null };

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true, errorId: createErrorId() };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // Keep diagnostics in the browser console without persisting user data.
    console.error('EduManager UI error', { error, componentStack: info.componentStack });
    if (import.meta.env.PROD && isChunkLoadError(error)) {
      tryRecoverFromStaleChunk();
    }
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4 text-slate-900 dark:bg-[#17191d] dark:text-slate-100">
        <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xl dark:border-slate-700 dark:bg-[#22262b]">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-rose-100 text-2xl text-rose-600 dark:bg-rose-950/50 dark:text-rose-300" aria-hidden="true">
            !
          </div>
          <h1 className="text-xl font-bold">Giao diện gặp sự cố</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            Dữ liệu của bạn vẫn được giữ nguyên. Hãy tải lại trang để khởi động lại phần giao diện.
          </p>
          {this.state.errorId && (
            <p className="mt-3 rounded-lg bg-slate-100 px-3 py-2 font-mono text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">
              Mã lỗi: {this.state.errorId}
            </p>
          )}
          <button
            type="button"
            onClick={this.handleReload}
            className="mt-5 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 dark:focus:ring-offset-[#22262b]"
          >
            Tải lại giao diện
          </button>
        </section>
      </main>
    );
  }
}

