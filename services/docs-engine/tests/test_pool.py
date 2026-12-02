import asyncio
import os

import pytest

from app.errors import EngineError
from app.pool import WorkerPool


def test_pool_runs_jobs_and_survives_a_timeout(monkeypatch):
    monkeypatch.setenv("DOCS_ENGINE_TEST_JOBS", "1")

    async def scenario():
        pool = WorkerPool(1, jobs_per_worker=50)
        pool.start()
        try:
            first = await pool.run("ping", {}, timeout=60)
            assert first["pong"] is True and first["pid"] != os.getpid()
            with pytest.raises(EngineError) as exc:
                await pool.run("ping", {"sleep": 30}, timeout=1.5)
            assert exc.value.code == "timeout" and exc.value.status == 504
            again = await pool.run("ping", {}, timeout=60)
            assert again["pong"] is True and again["pid"] != first["pid"]
            with pytest.raises(EngineError) as exc:
                await pool.run("nope", {}, timeout=60)
            assert exc.value.status == 404
        finally:
            pool.close()

    asyncio.run(scenario())


def test_killed_worker_takes_its_libreoffice_and_temp_files_with_it(monkeypatch, tmp_path):
    """A job that overruns while LibreOffice runs: the converter (its own
    session) is killed with the worker, and the worker's temp root removed."""
    import time

    monkeypatch.setenv("DOCS_ENGINE_TEST_JOBS", "1")
    marker = tmp_path / "spawned"

    async def scenario():
        pool = WorkerPool(1, jobs_per_worker=50)
        pool.start()
        try:
            first = await pool.run("ping", {}, timeout=60)
            with pytest.raises(EngineError):
                await pool.run("ping", {"sleep": 30, "spawn": str(marker)}, timeout=3)
            return first
        finally:
            pool.close()

    first = asyncio.run(scenario())
    pid_line, tmp_dir = marker.read_text().split("\n")
    pid = int(pid_line)
    assert tmp_dir.startswith(first["tmp"])  # under the worker's own temp root
    for _ in range(50):
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            break
        time.sleep(0.1)
    else:
        os.kill(pid, 9)
        pytest.fail("the converter outlived its worker")
    assert not os.path.exists(first["tmp"])


def test_the_callers_deadline_stops_a_job_early_and_frees_the_worker(monkeypatch):
    """Laravel stops waiting at its own deadline: the job must not hold a
    worker until the 240 s limit, and a job queued past it never starts."""
    import time

    monkeypatch.setenv("DOCS_ENGINE_TEST_JOBS", "1")

    async def scenario():
        pool = WorkerPool(1, jobs_per_worker=50)
        pool.start()
        try:
            await pool.run("ping", {}, timeout=60)
            t0 = time.time()
            with pytest.raises(EngineError) as exc:
                await pool.run("ping", {"sleep": 30}, timeout=240, deadline=time.time() + 1.5)
            assert exc.value.status == 504 and time.time() - t0 < 10
            # Queued behind a long job, past its deadline: refused without running.
            slow = asyncio.ensure_future(pool.run("ping", {"sleep": 3}, timeout=60))
            await asyncio.sleep(0.5)
            with pytest.raises(EngineError) as exc:
                await pool.run("ping", {}, timeout=60, deadline=time.time() + 1.0)
            assert exc.value.code == "timeout"
            assert (await slow)["pong"] is True
            assert (await pool.run("ping", {}, timeout=60, deadline=time.time() + 30))["pong"] is True
            with pytest.raises(EngineError):
                await pool.run("ping", {}, timeout=60, deadline=time.time() - 1)
        finally:
            pool.close()

    asyncio.run(scenario())
