"""Container entry point: one HTTP process; documents run in the worker pool."""

import logging

import uvicorn

from . import config


def main() -> None:
    logging.basicConfig(level=config.LOG_LEVEL.upper(), format="%(asctime)s %(levelname)s %(name)s %(message)s")
    uvicorn.run(
        "app.main:app",
        host=config.HOST,
        port=config.PORT,
        workers=1,
        log_level=config.LOG_LEVEL,
        access_log=True,
        timeout_keep_alive=75,
        proxy_headers=False,
    )


if __name__ == "__main__":
    main()
