"""In-memory contract checks only; never execute a real Git or exec syscall."""

import os
import sys


def deny_process_effect(event, _arguments):
    if event in ("os.exec", "os.fork", "os.forkpty", "os.posix_spawn", "os.system", "subprocess.Popen"):
        raise AssertionError("Real process effects are forbidden in this fixture")


sys.addaudithook(deny_process_effect)


def unexpected_effect(*_arguments):
    raise AssertionError("Unmocked process or descriptor effect")


os.execve = unexpected_effect
os._exit = unexpected_effect
os.read = unexpected_effect
os.close = unexpected_effect
os.set_inheritable = unexpected_effect
os.write = unexpected_effect

assert sys.implementation.name == "cpython"
assert (sys.platform, sys.version_info[:2]) in (("darwin", (3, 14)), ("linux", (3, 12)))
assert all((
    sys.flags.isolated, sys.flags.ignore_environment, sys.flags.no_user_site,
    sys.flags.no_site, sys.flags.dont_write_bytecode, sys.flags.safe_path,
))

source_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "git-identity-bootstrap.py")
with open(source_path, "rb") as source_file:
    source = source_file.read()
bootstrap = {"__name__": "mocked_git_identity_bootstrap", "__file__": source_path}
exec(compile(source, source_path, "exec"), bootstrap)

assert set(name for name in bootstrap if name in ("os", "sys")) == {"os", "sys"}
assert bootstrap["runtime_supported"]()
assert tuple(bootstrap["_ARGUMENTS"]) == (
    "wiring-ancestor", "wiring-clean", "client-clean", "untracked-client", "head", "client-tree",
)
assert bootstrap["git_arguments"](["head"]) == ("/usr/bin/git", "rev-parse", "HEAD")
assert bootstrap["git_arguments"](["client-tree"]) == ("/usr/bin/git", "rev-parse", "HEAD:client")
assert bootstrap["git_arguments"](["wiring-ancestor", "a" * 40]) == (
    "/usr/bin/git", "merge-base", "--is-ancestor", "a" * 40, "HEAD",
)
assert bootstrap["git_arguments"](["wiring-clean", "a" * 40])[1:] == (
    "diff", "--quiet", "a" * 40, "--", "api", "docker/nginx.prod.conf", "scripts/mcp-consumer",
)
assert bootstrap["git_arguments"](["client-clean"])[1:] == (
    "diff", "--quiet", "HEAD", "--", "client", "scripts/mcp-native",
)
assert bootstrap["git_arguments"](["untracked-client"])[1:] == (
    "ls-files", "--others", "--exclude-standard", "--", "client", "scripts/mcp-native",
)


class Refused(BaseException):
    pass


class Replaced(BaseException):
    pass


class Waiting(BaseException):
    pass


class Values:
    def __init__(self, **values):
        self.__dict__.update(values)


class Output:
    def __init__(self):
        self.writes = []

    def write(self, value):
        self.writes.append(value)
        return len(value)

    def flush(self):
        pass


cases = 0


def run_case(
    arguments=("head",), *, expected="replaced", reads=(b"\x01", b""), platform="darwin",
    version=(3, 14), implementation="cpython", system="posix", flags=None,
    cwd=None, blocking=True, inheritable=None, environment=None, exec_error=None, exec_returns=False,
):
    global cases
    root = bootstrap["_ROOT"]
    selected_environment = {
        "PATH": "/public/fixed-node/bin:/usr/bin:/bin:/usr/sbin:/sbin",
        "HOME": os.path.join(root, "home"), "TMPDIR": os.path.join(root, "tmp"),
        "LANG": "en_US.UTF-8", "TZ": "UTC", "CI": "1",
        "PYTHONPATH": "public-ignored-value", "SENTRY_AUTH_TOKEN": "public-ignored-value",
    } if environment is None else environment
    selected_flags = dict(
        isolated=1, ignore_environment=1, no_user_site=1, no_site=1, dont_write_bytecode=1, safe_path=True,
    )
    selected_flags.update(flags or {})
    selected_inheritable = {0: True, 1: True, 2: True} if inheritable is None else inheritable
    saved_os = {name: getattr(os, name) for name in (
        "name", "environ", "getcwd", "get_blocking", "get_inheritable", "read", "execve", "_exit",
    )}
    saved_sys = {name: getattr(sys, name) for name in (
        "argv", "platform", "version_info", "implementation", "flags", "stdout", "stderr",
    )}
    incoming = list(reads)
    read_calls, descriptor_calls, exec_calls, exits = [], [], [], []
    output = Output()

    def value_or_error(value):
        if isinstance(value, BaseException):
            raise value
        return value

    def read(fd, count):
        read_calls.append((fd, count))
        assert fd == 0 and count in (1, 2)
        if not incoming:
            raise Waiting
        value = value_or_error(incoming.pop(0))
        assert len(value) <= count
        return value

    def get_blocking(fd):
        descriptor_calls.append(("blocking", fd))
        assert fd == 0
        return value_or_error(blocking)

    def get_inheritable(fd):
        descriptor_calls.append(("inheritable", fd))
        return value_or_error(selected_inheritable[fd])

    def execute(path, argv, env):
        exec_calls.append((path, argv, env))
        assert len(exec_calls) == 1
        assert path == "/usr/bin/git"
        assert argv == bootstrap["git_arguments"](list(arguments))
        assert env == {name: selected_environment[name] for name in bootstrap["_ENVIRONMENT"]}
        assert read_calls == [(0, 2), (0, 1)]
        assert all(("inheritable", fd) in descriptor_calls for fd in (0, 1, 2))
        if exec_error is not None:
            raise exec_error
        if not exec_returns:
            raise Replaced

    def refuse(code):
        exits.append(code)
        assert code == 1 and exits == [1]
        raise Refused

    try:
        os.name = system
        os.environ = selected_environment
        os.getcwd = lambda: value_or_error(root if cwd is None else cwd)
        os.get_blocking = get_blocking
        os.get_inheritable = get_inheritable
        os.read = read
        os.execve = execute
        os._exit = refuse
        sys.argv = [source_path] + list(arguments)
        sys.platform = platform
        sys.version_info = version
        sys.implementation = Values(name=implementation)
        sys.flags = Values(**selected_flags)
        sys.stdout = output
        sys.stderr = output
        outcome = "returned"
        try:
            bootstrap["main"]()
        except Refused:
            outcome = "refused"
        except Replaced:
            outcome = "replaced"
        except Waiting:
            outcome = "waiting"
        assert outcome == expected
        assert output.writes == []
        assert len(read_calls) <= 2
        assert len(exec_calls) == (1 if expected == "replaced" or exec_error is not None or exec_returns else 0)
        assert exits == ([1] if expected == "refused" else [])
        cases += 1
        return read_calls, exec_calls
    finally:
        for name, value in saved_os.items():
            setattr(os, name, value)
        for name, value in saved_sys.items():
            setattr(sys, name, value)


for platform, version in (("darwin", (3, 14)), ("linux", (3, 12))):
    for verb, vector in bootstrap["_ARGUMENTS"].items():
        run_case([verb] + (["a" * 40] if None in vector else []), platform=platform, version=version)

for arguments in (
    (), ("HEAD",), ("",), ("unknown",), ("/usr/bin/git",), ("head\x00",),
    ("head", "extra"), ("head", "extra", "extra"), ("client-tree", "a" * 40),
    ("wiring-ancestor",), ("wiring-clean",), ("-c", "public code"), ("--exec", "/bin/sh"),
    ("head", "--"), (None,), (1,),
):
    assert run_case(arguments, expected="refused")[0] == []

for verb in ("wiring-ancestor", "wiring-clean"):
    for sha in ("", "a" * 39, "a" * 41, "A" * 40, "g" * 40, "a" * 40 + "\n",
                "a" * 39 + "\n", "\x00" + "a" * 39, " " + "a" * 39, "-" + "a" * 39):
        assert run_case((verb, sha), expected="refused")[0] == []

for reads in (
    (b"",), (b"\x00",), (b"\x01\x01",), (b"\x01\n",), (b"\x01", b"\x01"),
    (b"\x01", b"\n"), (OSError("public read failure"),), (b"\x01", OSError("public EOF failure")),
):
    run_case(reads=reads, expected="refused")
run_case(reads=(), expected="waiting")
run_case(reads=(b"\x01",), expected="waiting")
run_case(exec_error=OSError("public exec failure body must not be printed"), expected="refused")
run_case(exec_returns=True, expected="refused")

for changed in (
    {"platform": "win32"}, {"platform": "freebsd"}, {"platform": "linux", "version": (3, 14)},
    {"version": (3, 13)}, {"version": (3, 15)}, {"implementation": "pypy"}, {"system": "nt"},
    {"cwd": "/public/unrelated-root"}, {"cwd": OSError("public cwd failure")},
):
    assert run_case(expected="refused", **changed)[0] == []
for flag in ("isolated", "ignore_environment", "no_user_site", "no_site", "dont_write_bytecode", "safe_path"):
    assert run_case(flags={flag: 0}, expected="refused")[0] == []
for blocking in (False, OSError("public descriptor failure")):
    assert run_case(blocking=blocking, expected="refused")[0] == []
for fd in (0, 1, 2):
    for value in (False, OSError("public closed descriptor")):
        descriptors = {0: True, 1: True, 2: True}
        descriptors[fd] = value
        assert run_case(inheritable=descriptors, expected="refused")[0] == []

environment = {
    "PATH": "/public/fixed-node/bin:/usr/bin:/bin:/usr/sbin:/sbin",
    "HOME": os.path.join(bootstrap["_ROOT"], "home"), "TMPDIR": os.path.join(bootstrap["_ROOT"], "tmp"),
    "LANG": "en_US.UTF-8", "TZ": "UTC", "CI": "1",
}
for missing in environment:
    assert run_case(environment={key: value for key, value in environment.items() if key != missing},
                    expected="refused")[0] == []
for changed in ("HOME", "TMPDIR", "LANG", "TZ", "CI"):
    assert run_case(environment={**environment, changed: "public-invalid-setting"}, expected="refused")[0] == []

print(f"mocked-python-bootstrap: {cases} cases; real_exec=0; bytecode=0")
