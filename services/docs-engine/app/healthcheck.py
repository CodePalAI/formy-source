"""Docker/ECS container health check: exit 0 when /healthz answers ok."""

import json
import os
import sys
import urllib.request


def main() -> int:
    port = os.environ.get("PORT", "8080")
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/healthz", timeout=4) as resp:
            body = json.loads(resp.read().decode("utf-8"))
            return 0 if resp.status == 200 and body.get("status") == "ok" else 1
    except Exception:  # noqa: BLE001
        return 1


if __name__ == "__main__":
    sys.exit(main())
