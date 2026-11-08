"""Moving bytes in and out: inline base64 or presigned URLs.

Only the HTTP process touches the network, and only for the URLs a caller
passes in. The worker processes that parse documents never do.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import http.client
import ipaddress
import socket
import urllib.error
import urllib.parse
import urllib.request

from . import config
from .errors import EngineError, bad_request, too_large


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):  # noqa: D401
        raise EngineError("fetch_failed", f"redirects are not followed ({code})", 502, "הורדת הקובץ נכשלה")


# AWS's IPv6 instance services (metadata at fd00:ec2::254, DNS, time sync).
_BLOCKED_NETS = [ipaddress.ip_network("fd00:ec2::/32")]


def _blocked(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    # Link-local covers the EC2/ECS metadata endpoints (169.254.169.254,
    # 169.254.170.2); nothing legitimate lives there.
    return (ip.is_link_local or ip.is_multicast or ip.is_unspecified or ip.is_reserved
            or any(ip in net for net in _BLOCKED_NETS))


def check_peer(sock, host: str) -> None:
    """The address actually connected to, checked again: a name that
    resolved to a public address for check_url may resolve to the metadata
    service a moment later (DNS rebinding)."""
    try:
        peer = ipaddress.ip_address(sock.getpeername()[0].split("%", 1)[0])
    except (OSError, ValueError, IndexError) as exc:
        raise EngineError("fetch_failed", f"cannot verify the address of {host}", 502, "הורדת הקובץ נכשלה") from exc
    if _blocked(peer):
        sock.close()
        raise bad_request(f"host {host} connected to a blocked address")


class _GuardedHTTPConnection(http.client.HTTPConnection):
    def connect(self):
        super().connect()
        check_peer(self.sock, self.host)


class _GuardedHTTPSConnection(http.client.HTTPSConnection):
    def connect(self):
        super().connect()
        check_peer(self.sock, self.host)


class _GuardedHTTPHandler(urllib.request.HTTPHandler):
    def http_open(self, req):
        return self.do_open(_GuardedHTTPConnection, req)


class _GuardedHTTPSHandler(urllib.request.HTTPSHandler):
    def https_open(self, req):
        return self.do_open(_GuardedHTTPSConnection, req, context=self._context)


# No proxies from the environment: the peer check must see the real server.
_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect(), _GuardedHTTPHandler(),
                                      _GuardedHTTPSHandler())


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def decode_b64(value: str, field: str = "input_b64", limit: int | None = None) -> bytes:
    limit = config.MAX_INPUT_BYTES if limit is None else limit
    if value.startswith("data:") and "," in value:
        value = value.split(",", 1)[1]
    if len(value) > limit * 4 // 3 + 64:
        raise too_large(f"{field} exceeds {limit} bytes")
    try:
        data = base64.b64decode(value, validate=False)
    except (binascii.Error, ValueError) as exc:
        raise bad_request(f"{field} is not valid base64: {exc}") from exc
    if len(data) > limit:
        raise too_large(f"{field} exceeds {limit} bytes")
    return data


def encode_b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def check_url(url: str) -> None:
    parts = urllib.parse.urlsplit(url)
    if parts.scheme not in ("http", "https"):
        raise bad_request("only http(s) URLs are accepted")
    host = (parts.hostname or "").lower()
    if not host:
        raise bad_request("URL has no host")
    if config.ALLOWED_URL_HOSTS:
        ok = False
        for allowed in config.ALLOWED_URL_HOSTS:
            bare = allowed.lstrip(".")
            if host == bare or host.endswith("." + bare):
                ok = True
                break
        if not ok:
            raise bad_request(f"host {host} is not in DOCS_ENGINE_ALLOWED_URL_HOSTS")
    port = parts.port or (443 if parts.scheme == "https" else 80)
    try:
        infos = socket.getaddrinfo(host, port, proto=socket.IPPROTO_TCP)
    except socket.gaierror as exc:
        raise EngineError("fetch_failed", f"cannot resolve {host}: {exc}", 502, "הורדת הקובץ נכשלה") from exc
    for info in infos:
        ip = ipaddress.ip_address(info[4][0].split("%", 1)[0])
        if _blocked(ip):
            raise bad_request(f"host {host} resolves to a blocked address")


def fetch(url: str, limit: int | None = None) -> bytes:
    limit = config.MAX_INPUT_BYTES if limit is None else limit
    check_url(url)
    req = urllib.request.Request(url, method="GET", headers={"User-Agent": "formy-docs-engine"})
    try:
        with _OPENER.open(req, timeout=config.FETCH_TIMEOUT_S) as resp:
            declared = resp.headers.get("Content-Length")
            if declared and declared.isdigit() and int(declared) > limit:
                raise too_large(f"input is {declared} bytes; the limit is {limit}")
            buf = bytearray()
            while True:
                chunk = resp.read(1 << 16)
                if not chunk:
                    break
                buf += chunk
                if len(buf) > limit:
                    raise too_large(f"input exceeds {limit} bytes")
            return bytes(buf)
    except urllib.error.HTTPError as exc:
        raise EngineError("fetch_failed", f"GET returned HTTP {exc.code}", 502, "הורדת הקובץ נכשלה") from exc
    except urllib.error.URLError as exc:
        if isinstance(exc.reason, EngineError):
            raise exc.reason from None
        raise EngineError("fetch_failed", f"GET failed: {exc}", 502, "הורדת הקובץ נכשלה") from exc
    except (TimeoutError, OSError) as exc:
        raise EngineError("fetch_failed", f"GET failed: {exc}", 502, "הורדת הקובץ נכשלה") from exc


def put(url: str, data: bytes, content_type: str) -> int:
    check_url(url)
    req = urllib.request.Request(
        url,
        data=data,
        method="PUT",
        headers={"Content-Type": content_type, "Content-Length": str(len(data)), "User-Agent": "formy-docs-engine"},
    )
    try:
        with _OPENER.open(req, timeout=config.FETCH_TIMEOUT_S) as resp:
            return resp.status
    except urllib.error.HTTPError as exc:
        raise EngineError("upload_failed", f"PUT returned HTTP {exc.code}", 502, "שמירת הקובץ נכשלה") from exc
    except urllib.error.URLError as exc:
        if isinstance(exc.reason, EngineError):
            raise exc.reason from None
        raise EngineError("upload_failed", f"PUT failed: {exc}", 502, "שמירת הקובץ נכשלה") from exc
    except (TimeoutError, OSError) as exc:
        raise EngineError("upload_failed", f"PUT failed: {exc}", 502, "שמירת הקובץ נכשלה") from exc


MIME = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "doc": "application/msword",
    "png": "image/png",
}
