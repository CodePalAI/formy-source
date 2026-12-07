#!/usr/bin/env python3
"""Exercise production MCP Nginx locations with an isolated synthetic PHP-FPM."""

import argparse
from contextlib import contextmanager
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import shutil
import signal
import socket
import stat
import subprocess
import sys
import time
from types import SimpleNamespace
import urllib.error
import urllib.parse
import urllib.request
import uuid


ROOT = Path(__file__).resolve().parent.parent
SENTINEL = "synthetic-mcp-credential-must-not-be-logged"
PUBLIC_FORM_ANSWER = "synthetic-public-form-answer-must-not-be-logged"
PUBLIC_FORM_REFERER = "https://forms.example.test/forms/ingress-referer-probe"
NGINX_SOURCE_SHA256 = "974ed5298a5e398e008704ed5db284e655fc270c596493dbccada452448fc9f1"
FASTCGI_PARAMS_SHA256 = "f37852d0113de30fa6bfc3d9b180ef99383c06739530dd482a8538503afd5a58"


def docker(*arguments, check=True):
    return subprocess.run(
        ["docker", *arguments],
        check=check,
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        timeout=180,
    )


def wait_container(name, process):
    deadline = time.monotonic() + 120
    while time.monotonic() < deadline:
        result = docker("inspect", "--format", "{{.State.Running}}", name, check=False)
        if result.returncode == 0 and result.stdout.strip() == "true":
            return
        if process.poll() is not None:
            raise RuntimeError(f"Test container {name} exited before startup.")
        time.sleep(0.2)
    raise TimeoutError(f"Test container {name} did not start.")


def request(base, path, body=None):
    headers = {
        "Accept": "application/json, text/event-stream",
        "Content-Type": "application/json",
        "Authorization": f"Bearer {SENTINEL}",
        "MCP-Protocol-Version": "2026-07-28",
    }
    message = urllib.request.Request(base + path, data=body, headers=headers)
    try:
        response = urllib.request.urlopen(message, timeout=10)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        return response.status, response.headers, response.read()


def referer_request(base, path, referer):
    message = urllib.request.Request(base + path, headers={"Referer": referer})
    with urllib.request.urlopen(message, timeout=10) as response:
        return response.status, response.read()


def no_store(headers):
    assert "no-store" in headers.get("Cache-Control", ""), dict(headers)
    assert "public" not in headers.get("Cache-Control", ""), dict(headers)
    assert headers.get("Pragma") == "no-cache", dict(headers)
    assert headers.get("Expires") == "0", dict(headers)


def wire_request(base, path, body, *, chunked=False, length=None, method="POST"):
    target = urllib.parse.urlsplit(base)
    connection = http.client.HTTPConnection(target.hostname, target.port, timeout=10)
    headers = {"Content-Type": "application/json"}
    if length is not None:
        headers["Content-Length"] = length
    chunks = (body[index:index + 1024] for index in range(0, len(body), 1024))
    try:
        connection.request(method, path, body=chunks if chunked else body, headers=headers, encode_chunked=chunked)
        response = connection.getresponse()
        return response.status, response.headers, response.read()
    finally:
        connection.close()


def raw_request(base, message):
    target = urllib.parse.urlsplit(base)
    with socket.create_connection((target.hostname, target.port), timeout=5) as connection:
        connection.sendall(message)
        response = bytearray()
        while True:
            chunk = connection.recv(16384)
            if not chunk:
                break
            response.extend(chunk)
            if len(response) > 262144:
                raise RuntimeError("Synthetic ingress response exceeded its bound.")
    line, _, rest = bytes(response).partition(b"\r\n")
    parts = line.split(b" ")
    assert len(parts) >= 2 and parts[0] in (b"HTTP/1.0", b"HTTP/1.1"), line
    head, _, body = rest.partition(b"\r\n\r\n")
    headers = {}
    for field in head.split(b"\r\n"):
        name, separator, value = field.partition(b":")
        assert separator, field
        headers[name.decode("ascii").lower()] = value.strip().decode("latin1")
    return int(parts[1]), headers, body


@contextmanager
def docker_backend():
    docker("version", "--format", "{{.Server.Version}}")
    prefix = "formy-mcp-ingress-" + uuid.uuid4().hex[:12]
    nginx, fpm = prefix + "-nginx", prefix + "-fpm"
    processes = []
    try:
        processes.append((nginx, subprocess.Popen([
            "docker", "run", "--rm", "--name", nginx,
            "--publish", "127.0.0.1::80",
            "--mount", f"type=bind,source={ROOT / 'docker/nginx.prod.conf'},target=/etc/nginx/conf.d/default.conf,readonly",
            "nginx:1.28-alpine",
        ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)))
        wait_container(nginx, processes[-1][1])
        processes.append((fpm, subprocess.Popen([
            "docker", "run", "--rm", "--name", fpm,
            "--network", "container:" + nginx,
            "--mount", f"type=bind,source={ROOT / 'api/tests/Mcp/Fixtures/ingress-index.php'},target=/usr/share/nginx/html/public/index.php,readonly",
            "php:8.3-fpm-alpine",
            # nginx.prod.conf passes the MCP locations to the [mcp] pool on
            # 9002 (docker/php-fpm-entrypoint); the stock image only has 9000.
            "sh", "-c",
            "printf '[mcp]\\nuser = www-data\\ngroup = www-data\\nlisten = 127.0.0.1:9002\\n"
            "pm = static\\npm.max_children = 2\\n' > /usr/local/etc/php-fpm.d/zzz-mcp.conf"
            " && exec php-fpm",
        ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)))
        wait_container(fpm, processes[-1][1])

        ports = json.loads(docker("inspect", "--format", "{{json .NetworkSettings.Ports}}", nginx).stdout)
        base = "http://127.0.0.1:" + ports["80/tcp"][0]["HostPort"]

        def logs():
            captured = docker("logs", nginx)
            return {"access": captured.stdout, "error": captured.stderr}

        def healthy():
            if any(process.poll() is not None for _, process in processes):
                raise RuntimeError("A test-owned Docker process exited.")

        yield SimpleNamespace(base=base, logs=logs, healthy=healthy, body_temp=None, metadata={
            "backend": "docker", "nginx_image": "nginx:1.28-alpine", "fpm_image": "php:8.3-fpm-alpine",
        })
    finally:
        cleanup_errors = []
        for name, process in reversed(processes):
            result = docker("stop", "--time", "2", name, check=False)
            if result.returncode != 0 and "No such container" not in result.stderr:
                cleanup_errors.append(f"Could not stop test-owned container {name}.")
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.terminate()
                try:
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    cleanup_errors.append(f"Could not stop owned Docker process {process.pid}.")
        if cleanup_errors:
            raise RuntimeError(" ".join(cleanup_errors))


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def private_directory(path):
    path.mkdir(mode=0o700, exist_ok=True)
    details = path.lstat()
    if not stat.S_ISDIR(details.st_mode) or details.st_uid != os.getuid():
        raise RuntimeError("Native ingress parent must be a current-user non-symlink directory.")


@contextmanager
def native_backend(options):
    if os.getuid() == 0 or not (ROOT / ".git").is_file():
        raise RuntimeError("Native source qualification requires an unprivileged isolated worktree.")
    prefix = Path(options.nginx_prefix).absolute()
    if prefix.resolve() != prefix or prefix.parent != ROOT / ".e2e/mcp-native-tools":
        raise RuntimeError("Use only a verified Nginx cache in this worktree.")
    provenance_path = prefix / "provenance.json"
    if provenance_path.is_symlink() or sha256(provenance_path) != options.nginx_provenance_sha256:
        raise RuntimeError("Native tool provenance does not match the explicitly approved build receipt.")
    provenance = json.loads(provenance_path.read_text())
    if provenance["source_sha256"] != NGINX_SOURCE_SHA256 or provenance["tool"]["nginx"] != "1.31.6":
        raise RuntimeError("The native source runner requires the reviewed Nginx 1.31.6 source profile.")
    artifacts = {
        "sbin/nginx": provenance["tool"]["binary_sha256"],
        "provenance.json": options.nginx_provenance_sha256,
        "conf/fastcgi_params": FASTCGI_PARAMS_SHA256,
    }
    for relative, expected in artifacts.items():
        path = prefix / relative
        if path.is_symlink() or not path.is_file() or sha256(path) != expected:
            raise RuntimeError("Native Nginx tool artifact does not match the approved copied build.")
    for dependency in provenance["tool"]["dependency_hashes"]:
        if sha256(Path(dependency["name"])) != dependency["sha256"]:
            raise RuntimeError("An existing native Nginx shared library has changed.")
    fpm = Path(options.php_fpm)
    if sha256(fpm) != options.php_fpm_sha256:
        raise RuntimeError("The installed PHP-FPM binary does not match its explicit approved hash.")
    version = subprocess.run(
        [str(fpm), "-n", "-v"], check=True, capture_output=True, text=True,
        env={"PATH": "/usr/bin:/bin", "TZ": "UTC"}, timeout=5,
    ).stdout.splitlines()[0]
    if not re.match(r"^PHP 8\.3\.\d+ \(fpm-fcgi\)", version):
        raise RuntimeError("Native source qualification requires PHP 8.3 FPM without global ini files.")
    lsof = shutil.which("lsof")
    if lsof is None:
        raise RuntimeError("Native source qualification requires the installed read-only lsof tool.")

    private_directory(ROOT / ".e2e")
    private_directory(ROOT / ".e2e/mcp-ingress-source")
    run = uuid.uuid4().hex[:20]
    runtime = ROOT / ".e2e/mcp-ingress-source" / run
    short = ROOT / ".e2e" / ("ns" + run[:12])
    unix = short / "f"
    if len(os.fsencode(unix)) > 100:
        raise RuntimeError("The private native FPM socket path is too long.")
    runtime.mkdir(mode=0o700)
    identity = {"root": str(ROOT), "run": run, "purpose": "synthetic-ingress-source"}
    (runtime / "owner.json").write_text(json.dumps(identity))
    processes = []
    short_created = False
    try:
        short.mkdir(mode=0o700)
        short_created = True
        (short / "owner.json").write_text(json.dumps(identity))
        for name in ["body", "fastcgi", "proxy", "uwsgi", "scgi", "php"]:
            (runtime / name).mkdir(mode=0o700)
        with socket.socket() as reservation:
            reservation.bind(("127.0.0.1", 0))
            port = reservation.getsockname()[1]
        source = (ROOT / "docker" / options.configuration).read_text()
        production = options.configuration == "nginx.prod.conf"
        substitutions = [
            ("listen 80 default_server;" if production else "listen 80;",
             f"listen 127.0.0.1:{port} default_server;", 1),
            ("root /usr/share/nginx/html/public;", f'root "{ROOT}/api/public";', 1),
            ("include fastcgi_params;", f'include "{prefix}/conf/fastcgi_params";', 4 if production else 2),
        ]
        fixture_parameter = f'fastcgi_param SCRIPT_FILENAME "{ROOT}/api/tests/Mcp/Fixtures/ingress-index.php";'
        if production:
            substitutions.extend([
                ("fastcgi_pass 127.0.0.1:9000;", f'fastcgi_pass "unix:{unix}";', 2),
                ("fastcgi_pass 127.0.0.1:9002;", f'fastcgi_pass "unix:{unix}";', 2),
                ("fastcgi_param SCRIPT_FILENAME $document_root/index.php;", fixture_parameter, 4),
            ])
        elif options.configuration == "nginx.conf":
            substitutions.extend([
                ("${NGINX_MAX_BODY_SIZE}", "512k", 1),
                ("fastcgi_pass opnform-api:9000;", f'fastcgi_pass "unix:{unix}";', 2),
                ("fastcgi_param SCRIPT_FILENAME $document_root/index.php;", fixture_parameter, 2),
                ("proxy_pass http://opnform-client:3000;", "proxy_pass http://127.0.0.1:9;", 1),
            ])
        elif options.configuration == "nginx.dev.conf":
            substitutions.extend([
                ("${NGINX_MAX_BODY_SIZE}", "512k", 1),
                ("set $php_upstream api:9000;", f'set $php_upstream "unix:{unix}";', 1),
                ("fastcgi_param SCRIPT_FILENAME $document_root/index.php;", fixture_parameter, 1),
                ("fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;", fixture_parameter, 1),
            ])
        else:
            raise RuntimeError("Unreviewed ingress source configuration.")
        for old, new, count in substitutions:
            if source.count(old) != count:
                raise RuntimeError("Ingress topology changed; review its explicit native substitution.")
            source = source.replace(old, new)
        source = source.replace("/dev/stdout", str(runtime / "access.log"))
        source = source.replace("/dev/stderr", str(runtime / "server-error.log"))
        configuration = (
            f'worker_processes 1;\npid "{runtime}/nginx.pid";\n'
            f'error_log "{runtime}/startup-error.log" warn;\n'
            "events { worker_connections 64; }\nhttp {\n"
            + "".join(f'{name}_temp_path "{runtime}/{directory}";\n' for name, directory in [
                ("client_body", "body"), ("fastcgi", "fastcgi"), ("proxy", "proxy"),
                ("uwsgi", "uwsgi"), ("scgi", "scgi"),
            ])
            + source + "\n}\n"
        )
        (runtime / "nginx.conf").write_text(configuration)
        (runtime / "php-fpm.conf").write_text(
            f"[global]\npid = {runtime}/php-fpm.pid\nerror_log = {runtime}/fpm-error.log\n"
            f"daemonize = no\n[source]\nlisten = {unix}\nlisten.mode = 0600\n"
            "pm = static\npm.max_children = 2\nclear_env = yes\n"
            "catch_workers_output = yes\ndecorate_workers_output = no\n"
            "request_terminate_timeout = 15s\nsecurity.limit_extensions = .php\n"
            f"php_admin_value[sys_temp_dir] = {runtime}/php\n"
        )
        environment = {"PATH": "/usr/bin:/bin", "HOME": str(runtime), "TMPDIR": str(runtime / "php"), "TZ": "UTC"}
        nginx_args = [str(prefix / "sbin/nginx"), "-p", str(runtime) + "/", "-c", str(runtime / "nginx.conf"),
                      "-e", str(runtime / "startup-error.log")]
        for command in [
            [str(fpm), "-n", "-t", "-y", str(runtime / "php-fpm.conf"), "-p", str(runtime) + "/"],
            [*nginx_args, "-t"],
        ]:
            subprocess.run(command, check=True, env=environment, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=10)
        processes.append(subprocess.Popen([
            str(fpm), "-n", "-F", "-O", "-y", str(runtime / "php-fpm.conf"), "-p", str(runtime) + "/",
        ], env=environment, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
        processes.append(subprocess.Popen([
            *nginx_args, "-g", "daemon off; master_process off;",
        ], env=environment, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))

        def logs():
            result = {}
            for name, filename in [("access", "access.log"), ("error", "server-error.log"), ("startup", "startup-error.log")]:
                path = runtime / filename
                result[name] = path.read_text() if path.exists() else ""
            return result

        def healthy():
            if any(process.poll() is not None for process in processes):
                raise RuntimeError("A test-owned native process exited.")
            for process, filename in zip(processes, ["php-fpm.pid", "nginx.pid"]):
                pid_file = runtime / filename
                if pid_file.exists() and int(pid_file.read_text().strip()) != process.pid:
                    raise RuntimeError("Native process identity does not match the owned PID file.")
            if unix.exists() and (not stat.S_ISSOCK(unix.lstat().st_mode) or stat.S_IMODE(unix.stat().st_mode) != 0o600):
                raise RuntimeError("The native FPM socket is not private.")

        def stop_fpm():
            processes[0].terminate()
            processes[0].wait(timeout=5)

        yield SimpleNamespace(
            base=f"http://127.0.0.1:{port}", logs=logs, healthy=healthy, body_temp=runtime / "body",
            nginx_pid=processes[1].pid, lsof=lsof, stop_fpm=stop_fpm,
            metadata={"backend": "native", "nginx_build_sha256": artifacts["sbin/nginx"],
                      "build_provenance_sha256": artifacts["provenance.json"],
                      "fpm_sha256": sha256(fpm), "fpm_version": version,
                      "generated_configuration_sha256": sha256(runtime / "nginx.conf")},
        )
    finally:
        failed_stops = []
        for process in reversed(processes):
            if process.poll() is not None:
                continue
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                failed_stops.append(process.pid)
        if failed_stops:
            raise RuntimeError(f"Owned native processes {failed_stops} did not stop; their runtime was retained.")
        if short_created:
            assert not short.is_symlink() and json.loads((short / "owner.json").read_text()) == identity
            shutil.rmtree(short)
        assert runtime.resolve() == runtime and json.loads((runtime / "owner.json").read_text()) == identity
        if (runtime / "body").exists():
            (runtime / "body").chmod(0o700)
        shutil.rmtree(runtime)


def observe_active_body(backend, path, ceiling):
    target = urllib.parse.urlsplit(backend.base)
    directory = backend.body_temp
    payload = SENTINEL.encode() + b"x" * (ceiling * 3 // 4 - len(SENTINEL))
    with socket.create_connection((target.hostname, target.port), timeout=5) as connection:
        connection.sendall(
            f"POST {path} HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\n"
            f"Content-Length: {ceiling}\r\nConnection: close\r\n\r\n".encode() + payload
        )
        deadline = time.monotonic() + 0.5
        while time.monotonic() < deadline:
            for entry in directory.iterdir():
                if entry.is_file() and not entry.is_symlink():
                    content = entry.read_bytes()
                    if SENTINEL.encode() in content:
                        return {"path": path, "active_plaintext_file": True, "bytes": len(content)}
            descriptors = subprocess.run([
                backend.lsof, "-nP", "-a", "-p", str(backend.nginx_pid), "+L1", "-Ffntsk",
            ], check=False, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=5)
            if descriptors.returncode not in (0, 1) or descriptors.stderr:
                raise RuntimeError("Cannot inspect the test-owned Nginx unlinked descriptors.")
            current = {}
            for line in descriptors.stdout.splitlines():
                if line.startswith("f"):
                    current = {}
                if line:
                    current[line[0]] = line[1:]
                if line.startswith("n") and line[1:].startswith(str(directory) + "/"):
                    if current.get("t") == "REG" and current.get("k") == "0" and int(current.get("s", "0")) > 0:
                        return {"path": path, "active_unlinked_body_file": True, "bytes": int(current["s"]),
                                "plaintext_content_read": False}
            time.sleep(0.01)
    return {"path": path, "active_plaintext_file": False, "active_unlinked_body_file": False}


def wait_backend(backend):
    base = backend.base
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        backend.healthy()
        try:
            status, _, content = request(base, "/api/mcp", b"{}")
            if status == 200 and json.loads(content)["body_hash"] == hashlib.sha256(b"{}").hexdigest():
                break
        except (urllib.error.URLError, OSError):
            pass
        time.sleep(0.05)
    else:
        raise TimeoutError("The isolated Nginx/PHP-FPM pair did not become responsive.")


def qualify_framing(backend, report, *, production):
    failures = []
    report["fastcgi_request_framing"] = []
    payload = '{"text":"\u05e9\u05dc\u05d5\u05dd"}'.encode("utf-8")
    paths = [
        ("POST", "/mcp"), ("POST", "/api/mcp"),
        ("POST", "/mcp/oauth/token"), ("POST", "/api/%6dcp/oauth/token"),
        ("POST", "/ignored/../mcp/oauth/token"), ("POST", "/mcp/OAUTH/token"),
        ("POST", "/.well-known/oauth-protected-resource"),
        ("PUT", "/mcp/connections/id"), ("PATCH", "/mcp/connections/id"),
        ("DELETE", "/mcp/connections/id"),
    ] if production else [
        ("POST", "/api/mcp"), ("POST", "/api/mcp/oauth/token"),
        ("POST", "/api/%6dcp/oauth/token"), ("POST", "/api/ignored/../mcp/oauth/token"),
        ("POST", "/api/mcp/OAUTH/token"), ("PUT", "/api/mcp/connections/id"),
        ("PATCH", "/api/mcp/connections/id"), ("DELETE", "/api/mcp/connections/id"),
    ]
    cases = [(method, path, payload, False, production) for method, path in paths]
    artifact = "/mcp/artifacts/00000000-0000-4000-8000-000000000000/content"
    cases.extend([
        ("GET", artifact if production else "/api" + artifact, b"", True, production),
        ("POST", "/api/ordinary-ingress-probe", payload, True, False),
        ("POST", "/index.php", payload, True, False),
    ])
    for method, path, body, preserve_transfer, private in cases:
        for chunked in [False, True]:
            status, headers, content = wire_request(backend.base, path, body, method=method, chunked=chunked)
            data = json.loads(content) if status == 200 else {}
            expected_transfer = chunked and preserve_transfer
            valid = (
                status == 200
                and data.get("body_bytes") == len(body)
                and data.get("body_hash") == hashlib.sha256(body).hexdigest()
                and data.get("cgi_content_length") == str(len(body))
                and data.get("transfer_encoding_present") is expected_transfer
            )
            report["fastcgi_request_framing"].append({
                "method": method, "path": path, "chunked": chunked, "status": status,
                "decoded_body_bytes": data.get("body_bytes"),
                "cgi_content_length": data.get("cgi_content_length"),
                "transfer_encoding_present": data.get("transfer_encoding_present"),
                "expected_transfer_encoding_present": expected_transfer, "valid": valid,
            })
            if not valid:
                failures.append(f"fastcgi-request-framing:{method}:{path}:{chunked}")
            if private:
                no_store(headers)
    report["raw_framing_rejections"] = []
    paths = ["/mcp", "/mcp/oauth/token"] if production else ["/api/mcp", "/api/mcp/oauth/token"]
    malformed = [
        ("length-and-transfer", b"Content-Length: 5\r\nTransfer-Encoding: chunked\r\n", b"0\r\n\r\n"),
        ("conflicting-lengths", b"Content-Length: 2\r\nContent-Length: 3\r\n", b"{}"),
        ("repeated-length", b"Content-Length: 2\r\nContent-Length: 2\r\n", b"{}"),
        ("empty-length", b"Content-Length:\r\n", b""),
        ("negative-length", b"Content-Length: -1\r\n", b""),
        ("invalid-chunk", b"Transfer-Encoding: chunked\r\n", b"z\r\nx\r\n0\r\n\r\n"),
    ]
    for path in paths:
        for name, headers, body in malformed:
            message = (
                f"POST {path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n".encode()
                + headers + b"\r\n" + body
            )
            status, received, _ = raw_request(backend.base, message)
            no_cache = "no-store" in received.get("cache-control", "")
            valid = status == 400 and (not production or no_cache)
            report["raw_framing_rejections"].append({
                "path": path, "case": name, "status": status, "no_store": no_cache, "valid": valid,
            })
            if not valid:
                failures.append(f"raw-framing:{path}:{name}")
    return failures


def qualify(backend, report):
    wait_backend(backend)
    base = backend.base
    for path, expected in [
        ("/api/mcp", "/mcp"), ("/mcp", "/mcp"),
        ("/api/mcp/oauth/token", "/mcp/oauth/token"),
        ("/mcp/consent-requests/id/decision", "/mcp/consent-requests/id/decision"),
        ("/.well-known/oauth-authorization-server", "/.well-known/oauth-authorization-server"),
        ("/.well-known/oauth-protected-resource/api/mcp", "/.well-known/oauth-protected-resource/api/mcp"),
    ]:
        payload = b'{"text":"  exact  ","empty":"","object":{},"list":[]}'
        status, headers, content = request(base, path + "?code=" + SENTINEL, payload)
        assert status == 200, (path, status, content)
        data = json.loads(content)
        assert data["uri"] == expected + "?code=" + SENTINEL, data
        assert data["authorization"] == "Bearer " + SENTINEL, data
        assert data["protocol"] == "2026-07-28", data
        assert data["body_hash"] == hashlib.sha256(payload).hexdigest(), data
        no_store(headers)

    for path, ceiling, rpc in [
        ("/api/mcp", 262144, True), ("/mcp", 262144, True),
        ("/api/mcp/oauth/register", 65536, False), ("/mcp/connections/id", 65536, False),
        ("/mcp/OAUTH/token", 65536, False), ("/.well-known/oauth-protected-resource", 65536, False),
    ]:
        status, headers, content = request(base, path, b"x" * ceiling)
        assert status == 200 and json.loads(content)["body_bytes"] == ceiling, (path, status, content)
        no_store(headers)
        status, headers, content = request(base, path + "?code=" + SENTINEL, b"x" * (ceiling + 1))
        assert status == 413, (path, status, content)
        data = json.loads(content)
        assert ("jsonrpc" in data) == rpc, data
        assert SENTINEL.encode() not in content, content
        no_store(headers)

    for path, ceiling in [("/mcp", 262144), ("/mcp/oauth/register", 65536)]:
        for size in [ceiling, ceiling + 1]:
            status, headers, content = wire_request(base, path, b"x" * size, chunked=True)
            assert status == (200 if size == ceiling else 413), (path, size, status, content)
            if size == ceiling:
                assert json.loads(content)["body_bytes"] == size, content
            no_store(headers)

    for path in ["/mcp/oauth/token", "/api/%6dcp/oauth/token", "/ignored/../mcp/oauth/token", "/.well-known/oauth-protected-resource"]:
        status, headers, _ = wire_request(base, path + "?code=" + SENTINEL, b"{}", length="invalid")
        assert status == 400, status
        no_store(headers)
    report["existing_source_checks"] = "passed"

    failures = qualify_framing(backend, report, production=True)
    raw_cases = [
        ("literal-nul", f"GET /mcp?code={SENTINEL}\0 HTTP/1.1", 400),
        ("encoded-nul", f"GET /mcp%00?code={SENTINEL} HTTP/1.1", 400),
        ("invalid-percent", f"GET /mcp/%ZZ?code={SENTINEL} HTTP/1.1", 400),
        ("encoded-prefix-invalid-percent", f"GET /api/%6dcp/%ZZ?code={SENTINEL} HTTP/1.1", 400),
        ("invalid-version", f"GET /mcp?code={SENTINEL} HTTP/1.X", 400),
        ("invalid-method", f"G\0ET /mcp?code={SENTINEL} HTTP/1.1", 400),
        ("long-request-line", f"GET /mcp?code={SENTINEL}&padding={'x' * 16384} HTTP/1.1", 414),
    ]
    report["raw_request_lines"] = []
    for name, line, expected in raw_cases:
        status, headers, _ = raw_request(base, (line + "\r\nHost: localhost\r\nConnection: close\r\n\r\n").encode())
        no_cache = "no-store" in headers.get("cache-control", "")
        report["raw_request_lines"].append({"case": name, "status": status, "no_store": no_cache})
        if status != expected or not no_cache:
            failures.append("raw-request-line:" + name)

    if backend.body_temp is not None:
        backend.healthy()
        observations = [observe_active_body(backend, path, ceiling)
                        for path, ceiling in [("/mcp", 262144), ("/mcp/oauth/token", 65536)]]
        report["active_request_body_files"] = observations
        if any(row.get("active_plaintext_file") or row.get("active_unlinked_body_file") for row in observations):
            failures.append("active-request-body-temp-file")
        backend.body_temp.chmod(0o500)
        try:
            with (backend.body_temp / "write-tripwire").open("xb"):
                pass
        except PermissionError:
            report["body_temp_write_denied"] = True
        else:
            raise RuntimeError("The native request-body temp tripwire is not write-denied.")
        report["denied_temp_body_cases"] = []
        for path, ceiling in [
            ("/mcp", 262144), ("/api/mcp", 262144), ("/mcp/oauth/token", 65536),
            ("/api/mcp/oauth/token", 65536), ("/.well-known/oauth-protected-resource", 65536),
        ]:
            for chunked in [False, True]:
                for size in [ceiling, ceiling + 1]:
                    status, headers, content = wire_request(base, path, b"x" * size, chunked=chunked)
                    valid = status == (200 if size == ceiling else 413)
                    if valid and size == ceiling:
                        data = json.loads(content)
                        valid = data["body_bytes"] == size and data["body_hash"] == hashlib.sha256(b"x" * size).hexdigest()
                    report["denied_temp_body_cases"].append({
                        "path": path, "chunked": chunked, "bytes": size, "status": status, "valid": valid,
                    })
                    if not valid:
                        failures.append(f"denied-temp-body:{path}:{chunked}:{size}")
                    no_store(headers)
        backend.body_temp.chmod(0o700)
    else:
        report["request_body_no_spill"] = "not-qualified-on-this-backend"

    # The front controller's own URL must not reach PHP (FORMY-MCP-POOL-INDEXPHP-BYPASS).
    for path in ["/api/index.php/mcp", "/api/index.php/mcp/oauth/token", "/index.php/mcp/connections",
                 "/api/INDEX.PHP/mcp", "/api/index%2Ephp/mcp/oauth/token", "/api//index.php/mcp",
                 "/api/index.phpmcp", "/api/index%2ephpmcp/oauth/token"]:
        status, _, content = request(base, path + "?code=" + SENTINEL, b"{}")
        assert status == 404, (path, status, content)
        assert b"body_hash" not in content, (path, content)
    status, headers, content = request(base, "/healthz")
    assert status == 200 and content == b"ok", (status, content)
    assert headers.get("Cache-Control") is None, dict(headers)
    status, headers, content = request(base, "/api/ordinary-ingress-probe")
    assert status == 200 and json.loads(content)["uri"] == "/ordinary-ingress-probe"
    assert headers.get("Cache-Control") == "public, max-age=86400", dict(headers)
    # A public form page's query can hold answers; the API sees it as the Referer.
    answer_field = "6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f"
    status, _ = referer_request(
        base, "/api/ordinary-ingress-probe", f"{PUBLIC_FORM_REFERER}?{answer_field}={PUBLIC_FORM_ANSWER}#answers",
    )
    assert status == 200, status
    if backend.body_temp is not None:
        backend.stop_fpm()
        for path in ["/mcp", "/mcp/oauth/token"]:
            status, headers, _ = request(base, path + "?code=" + SENTINEL)
            assert status == 502, status
            no_store(headers)
        status, _, _ = request(base, "/api/ordinary-ingress-probe?item=ordinary-upstream-diagnostic")
        assert status == 502, status
    captured = backend.logs()
    if backend.body_temp is not None:
        assert "ordinary-upstream-diagnostic" in captured["error"], "Ordinary upstream diagnostics were not restored."
        report["ordinary_upstream_diagnostics_preserved"] = True
    report["raw_synthetic_nginx_logs"] = captured
    report["nginx_log_channels"] = {
        channel: {"bytes": len(text.encode()), "contains_marker": SENTINEL in text}
        for channel, text in captured.items()
    }
    if any(SENTINEL in text for text in captured.values()):
        failures.append("plaintext-credential-in-nginx-log")
    report["public_form_referer_logged_without_query"] = (
        f'"{PUBLIC_FORM_REFERER}"' in captured["access"]
        and not any(PUBLIC_FORM_ANSWER in text or answer_field in text for text in captured.values())
    )
    if not report["public_form_referer_logged_without_query"]:
        failures.append("public-form-answer-in-nginx-referer-log")
    assert "mcp request_id=" in captured["access"] and "status=413" in captured["access"], "Safe status logs are missing."
    report["failures"] = failures
    report["checks_passed"] = not failures


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backend", choices=["docker", "native"], default="docker")
    parser.add_argument("--configuration", choices=["nginx.prod.conf", "nginx.conf", "nginx.dev.conf"],
                        default="nginx.prod.conf")
    parser.add_argument("--nginx-prefix")
    parser.add_argument("--nginx-provenance-sha256")
    parser.add_argument("--php-fpm")
    parser.add_argument("--php-fpm-sha256")
    parser.add_argument("--report", type=Path)
    options = parser.parse_args()
    if options.configuration != "nginx.prod.conf" and options.backend != "native":
        parser.error("Compose-path representation checks require the explicitly approved native backend.")
    if options.backend == "native":
        if not options.nginx_prefix or not options.php_fpm:
            parser.error("The native backend requires explicit --nginx-prefix and --php-fpm.")
        if any(not isinstance(value, str) or not re.fullmatch(r"[a-f0-9]{64}", value)
               for value in [options.nginx_provenance_sha256, options.php_fpm_sha256]):
            parser.error("The native backend requires explicit approved provenance and PHP-FPM SHA256 hashes.")
    os.umask(0o077)
    def interrupted(signum, _frame):
        raise SystemExit(128 + signum)
    signal.signal(signal.SIGTERM, interrupted)
    report = {
        "scope": "Synthetic PHP echo fixture; not Laravel, OAuth, exports, TLS, ALB, deployed-image or tool-cancellation qualification.",
        "response_spill_and_tool_abort": "not-tested",
        "configuration": options.configuration,
        "source_sha256": sha256(ROOT / "docker" / options.configuration),
        "fixture_sha256": sha256(ROOT / "api/tests/Mcp/Fixtures/ingress-index.php"),
        "runner_sha256": sha256(Path(__file__)),
        "passed": False,
    }
    try:
        context = native_backend(options) if options.backend == "native" else docker_backend()
        with context as backend:
            report.update(backend.metadata)
            if options.configuration == "nginx.prod.conf":
                qualify(backend, report)
            else:
                report["scope"] = (
                    "Synthetic compose PHP-FPM path/framing representation only; not Laravel, OAuth, exports, TLS, "
                    "client routing, production body/log/temp-file limits, or deployed-container qualification."
                )
                wait_backend(backend)
                report["failures"] = qualify_framing(backend, report, production=False)
                report["checks_passed"] = not report["failures"]
        report["owned_cleanup"] = "passed"
        report["passed"] = report["checks_passed"]
    finally:
        if options.report:
            with options.report.open("x", encoding="utf8") as output:
                json.dump(report, output, indent=2)
                output.write("\n")
    print(json.dumps(report, indent=2))
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
