"""A small pool of worker processes, one document at a time per process.

MuPDF must not be driven from several threads of one process, and a hostile
file can hang a parser. So every job runs in a spawned worker process; the
HTTP process only dispatches. A job that overruns its timeout gets its worker
killed and replaced, and /healthz stays responsive throughout.
"""

from __future__ import annotations

import asyncio
import logging
import multiprocessing as mp
import os
import shutil
import signal
import tempfile
import threading
import time
import traceback

from .errors import EngineError

log = logging.getLogger("docs_engine.pool")


def past_deadline(name: str) -> EngineError:
    return EngineError("timeout", f"{name} passed the caller's deadline", 504, "עיבוד המסמך ארך זמן רב מדי")


def _worker_main(conn, tmp_root: str, soffice_group) -> None:  # runs in the child process
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    # Every temporary file of this worker lives under its own root, which the
    # pool removes if it ever has to kill the worker mid-job.
    os.makedirs(tmp_root, exist_ok=True)
    os.environ["TMPDIR"] = tmp_root
    tempfile.tempdir = tmp_root
    from . import jobs, office

    office.CHILD_GROUP = soffice_group

    while True:
        try:
            msg = conn.recv()
        except (EOFError, OSError):
            return
        if msg is None:
            return
        name, payload = msg
        office.DEADLINE = payload.pop("_deadline", None) if isinstance(payload, dict) else None
        try:
            conn.send(("ok", jobs.run(name, payload)))
        except EngineError as exc:
            conn.send(("error", exc.to_dict()))
        except MemoryError:
            conn.send(("error", EngineError("out_of_memory", "the document needs more memory than allowed", 422,
                                            "המסמך גדול מדי לעיבוד").to_dict()))
            return
        except Exception as exc:  # noqa: BLE001 - report and keep serving
            conn.send(("crash", {"type": type(exc).__name__, "message": str(exc)[:500],
                                 "trace": traceback.format_exc()[-6000:]}))


class _Worker:
    def __init__(self, ctx) -> None:
        parent, child = ctx.Pipe(duplex=True)
        self.conn = parent
        self.tmp_root = tempfile.mkdtemp(prefix="docs-engine-w")
        # The process group of the LibreOffice the worker is running, if any:
        # it runs in its own session, so killing the worker would orphan it.
        self.soffice_group = ctx.Value("i", 0, lock=False)
        self.proc = ctx.Process(target=_worker_main, args=(child, self.tmp_root, self.soffice_group), daemon=True,
                                name="docs-engine-worker")
        self.proc.start()
        child.close()
        self.jobs = 0

    def call(self, name: str, payload: dict):
        self.conn.send((name, payload))
        return self.conn.recv()

    def alive(self) -> bool:
        return self.proc.is_alive()

    def stop(self) -> None:
        try:
            self.conn.send(None)
        except (OSError, ValueError):
            pass
        self.proc.join(timeout=5)
        self.kill()

    def kill(self) -> None:
        self._kill_soffice()
        if self.proc.is_alive():
            self.proc.kill()
        self.proc.join(timeout=5)
        self._kill_soffice()  # one started while the worker was being killed
        shutil.rmtree(self.tmp_root, ignore_errors=True)
        try:
            self.conn.close()
        except OSError:
            pass

    def _kill_soffice(self) -> None:
        group = self.soffice_group.value
        if group > 0:
            try:
                os.killpg(group, signal.SIGKILL)
            except (ProcessLookupError, PermissionError, OSError):
                pass


class WorkerPool:
    def __init__(self, size: int, jobs_per_worker: int = 200) -> None:
        self.size = max(1, size)
        self.jobs_per_worker = jobs_per_worker
        self.ctx = mp.get_context("spawn")
        self._idle: list[_Worker] = []
        self._lock = threading.Lock()
        self._sem: asyncio.Semaphore | None = None
        self.busy = 0
        self.completed = 0
        self.failed = 0

    def start(self) -> None:
        self._sem = asyncio.Semaphore(self.size)
        for _ in range(self.size):
            self._idle.append(_Worker(self.ctx))

    def close(self) -> None:
        with self._lock:
            idle, self._idle = self._idle, []
        for worker in idle:
            worker.stop()

    def _take(self) -> _Worker:
        with self._lock:
            while self._idle:
                worker = self._idle.pop()
                if worker.alive():
                    return worker
                worker.kill()
        return _Worker(self.ctx)

    def _give(self, worker: _Worker) -> None:
        worker.jobs += 1
        if worker.jobs >= self.jobs_per_worker or not worker.alive():
            # Recycle: MuPDF's store and LibreOffice leave memory behind.
            threading.Thread(target=worker.stop, daemon=True).start()
            return
        with self._lock:
            self._idle.append(worker)

    async def run(self, name: str, payload: dict, timeout: float, deadline: float | None = None):
        """`deadline` (epoch seconds) is the caller's own: a job still queued
        then is not started, and a running one is stopped by it."""
        if self._sem is None:
            raise RuntimeError("pool not started")
        if deadline is not None:
            try:
                await asyncio.wait_for(self._sem.acquire(), max(deadline - time.time(), 0.0))
            except asyncio.TimeoutError:
                raise past_deadline(name) from None
        else:
            await self._sem.acquire()
        try:
            if deadline is not None:
                timeout = min(timeout, deadline - time.time())
                if timeout <= 0:
                    raise past_deadline(name)
            worker = await asyncio.to_thread(self._take)
            self.busy += 1
            loop = asyncio.get_running_loop()
            # The worker caps LibreOffice at what is left of this deadline.
            payload = {**payload, "_deadline": time.time() + timeout}
            fut = loop.run_in_executor(None, worker.call, name, payload)
            fut.add_done_callback(lambda f: f.cancelled() or f.exception())
            try:
                status, data = await asyncio.wait_for(asyncio.shield(fut), timeout)
            except asyncio.TimeoutError:
                self.failed += 1
                await asyncio.to_thread(worker.kill)
                raise EngineError("timeout", f"{name} did not finish within {timeout:.0f}s", 504,
                                  "עיבוד המסמך ארך זמן רב מדי") from None
            except (EOFError, OSError):
                self.failed += 1
                await asyncio.to_thread(worker.kill)
                raise EngineError("worker_crashed", f"the worker processing {name} exited", 500,
                                  "עיבוד המסמך נכשל") from None
            finally:
                self.busy -= 1
            self._give(worker)
        finally:
            self._sem.release()
        if status == "ok":
            self.completed += 1
            return data
        self.failed += 1
        if status == "error":
            raise EngineError.from_dict(data)
        log.error("job %s crashed: %s\n%s", name, data.get("message"), data.get("trace"))
        raise EngineError("internal_error", f"{data.get('type')}: {data.get('message')}", 500, "שגיאה פנימית בעיבוד המסמך")
