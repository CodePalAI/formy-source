"""Fixed same-PID Git identity bootstrap; importing this module executes nothing."""

import os
import sys


_GIT = "/usr/bin/git"
_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(__file__)))
_PROFILES = {"darwin": (3, 14), "linux": (3, 12)}
_ENVIRONMENT = ("PATH", "HOME", "TMPDIR", "LANG", "TZ", "CI")
_ARGUMENTS = {
    "wiring-ancestor": ("merge-base", "--is-ancestor", None, "HEAD"),
    "wiring-clean": (
        "diff", "--quiet", None, "--", "api", "docker/nginx.prod.conf", "scripts/mcp-consumer",
    ),
    "client-clean": ("diff", "--quiet", "HEAD", "--", "client", "scripts/mcp-native"),
    "untracked-client": ("ls-files", "--others", "--exclude-standard", "--", "client", "scripts/mcp-native"),
    "head": ("rev-parse", "HEAD"),
    "client-tree": ("rev-parse", "HEAD:client"),
}


def git_arguments(arguments):
    if not isinstance(arguments, (list, tuple)) or not 1 <= len(arguments) <= 2:
        raise ValueError
    if not all(isinstance(value, str) for value in arguments) or arguments[0] not in _ARGUMENTS:
        raise ValueError
    selected = _ARGUMENTS[arguments[0]]
    needs_sha = None in selected
    if len(arguments) != (2 if needs_sha else 1):
        raise ValueError
    sha = arguments[1] if needs_sha else None
    if needs_sha and (len(sha) != 40 or any(value not in "0123456789abcdef" for value in sha)):
        raise ValueError
    return (_GIT,) + tuple(sha if value is None else value for value in selected)


def runtime_supported():
    return (
        sys.implementation.name == "cpython"
        and sys.platform in _PROFILES
        and sys.version_info[:2] == _PROFILES[sys.platform]
        and os.name == "posix"
        and sys.flags.isolated == 1
        and sys.flags.ignore_environment == 1
        and sys.flags.no_user_site == 1
        and sys.flags.no_site == 1
        and sys.flags.dont_write_bytecode == 1
        and sys.flags.safe_path
    )


def main():
    try:
        if not runtime_supported() or os.getcwd() != _ROOT:
            os._exit(1)
        arguments = git_arguments(sys.argv[1:])
        environment = {name: os.environ[name] for name in _ENVIRONMENT}
        if (
            environment["HOME"] != os.path.join(_ROOT, "home")
            or environment["TMPDIR"] != os.path.join(_ROOT, "tmp")
            or environment["LANG"] != "en_US.UTF-8"
            or environment["TZ"] != "UTC"
            or environment["CI"] != "1"
            or not os.get_blocking(0)
            or not all(os.get_inheritable(fd) for fd in (0, 1, 2))
        ):
            os._exit(1)
        if os.read(0, 2) != b"\x01" or os.read(0, 1) != b"":
            os._exit(1)
        os.execve(_GIT, arguments, environment)
    except (OSError, ValueError, KeyError):
        os._exit(1)
    os._exit(1)


if __name__ == "__main__":
    main()
