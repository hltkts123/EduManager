"""PyInstaller entry point for the EduManager Windows backend."""

import ctypes
import logging
import os
import sys
import threading
import time

import uvicorn

from app.main import app

logger = logging.getLogger("desktop_entry")

_SYNCHRONIZE = 0x00100000
_WAIT_TIMEOUT = 0x00000102


def _is_parent_alive(parent_pid: int) -> bool:
    if parent_pid <= 0:
        return False
    if os.name == "nt":
        kernel32 = ctypes.windll.kernel32
        handle = kernel32.OpenProcess(_SYNCHRONIZE, False, int(parent_pid))
        if not handle:
            return False
        try:
            return kernel32.WaitForSingleObject(handle, 0) == _WAIT_TIMEOUT
        finally:
            kernel32.CloseHandle(handle)
    try:
        os.kill(parent_pid, 0)
        return True
    except OSError:
        return False


def _start_parent_watchdog(server: uvicorn.Server) -> None:
    shutdown_started = threading.Event()

    def _trigger_shutdown(reason: str) -> None:
        if shutdown_started.is_set():
            return
        shutdown_started.set()
        logger.warning("Shutting down desktop backend (%s).", reason)
        server.should_exit = True
        force_timer = threading.Timer(3.0, os._exit, args=(0,))
        force_timer.daemon = True
        force_timer.start()

    raw_parent_pid = os.getenv("EDUMANAGER_PARENT_PID", "").strip()
    try:
        parent_pid = int(raw_parent_pid) if raw_parent_pid else 0
    except ValueError:
        parent_pid = 0

    if parent_pid > 0:
        def _watch_parent_pid() -> None:
            while not shutdown_started.is_set() and not server.should_exit:
                if not _is_parent_alive(parent_pid):
                    _trigger_shutdown(f"parent PID {parent_pid} exited")
                    return
                time.sleep(2.0)

        pid_thread = threading.Thread(target=_watch_parent_pid, name="parent-pid-watchdog", daemon=True)
        pid_thread.start()

    if os.getenv("EDUMANAGER_WATCH_STDIN", "").strip() == "1" and sys.stdin is not None:
        stream = getattr(sys.stdin, "buffer", None) or sys.stdin

        def _watch_stdin_eof() -> None:
            try:
                while not shutdown_started.is_set() and not server.should_exit:
                    chunk = stream.read(1)
                    if not chunk:
                        _trigger_shutdown("stdin closed / EOF")
                        return
            except (OSError, ValueError):
                _trigger_shutdown("stdin pipe closed")

        stdin_thread = threading.Thread(target=_watch_stdin_eof, name="stdin-eof-watchdog", daemon=True)
        stdin_thread.start()


if __name__ == "__main__":
    config = uvicorn.Config(
        app,
        host=os.getenv("EDUMANAGER_BACKEND_HOST", "127.0.0.1"),
        port=int(os.getenv("EDUMANAGER_BACKEND_PORT", "17800")),
        log_level=os.getenv("LOG_LEVEL", "info").lower(),
    )
    server = uvicorn.Server(config)
    _start_parent_watchdog(server)
    server.run()

