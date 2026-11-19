import os

# Bump on any change that can alter an output byte or a QA verdict. Laravel
# stores it with every version, so a run is reproducible against the engine
# that produced it.
VERSION = "0.5.3.17"

_build = os.environ.get("DOCS_ENGINE_BUILD_SHA", "").strip()[:12]
ENGINE_VERSION = f"{VERSION}+{_build}" if _build else VERSION
