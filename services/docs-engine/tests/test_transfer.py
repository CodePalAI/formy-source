"""Hardening of the HTTP edge: URL fetches and request bodies."""

import asyncio
import socket

import pytest

from app import transfer
from app.errors import EngineError
from app.main import BodyLimit


class _FakeSock:
    def __init__(self, peer):
        self.peer = peer
        self.closed = False

    def getpeername(self):
        return (self.peer, 80)

    def setsockopt(self, *args):
        pass

    def close(self):
        self.closed = True


@pytest.mark.parametrize("peer", ["169.254.169.254", "169.254.170.2", "fd00:ec2::254", "::ffff:169.254.169.254"])
def test_rebound_dns_is_caught_at_connect(monkeypatch, peer):
    """The name resolves to a public address when checked and to the metadata
    service when connected: the connected peer is checked too."""
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **k: [(socket.AF_INET, socket.SOCK_STREAM, 6, "",
                                                                  ("93.184.216.34", 80))])
    sock = _FakeSock(peer)
    monkeypatch.setattr(socket, "create_connection", lambda *a, **k: sock)
    with pytest.raises(EngineError) as exc:
        transfer.fetch("http://rebind.example/doc.pdf")
    assert exc.value.status == 400 and "blocked" in exc.value.message
    assert sock.closed


def test_ipv6_metadata_address_is_blocked_up_front(monkeypatch):
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **k: [(socket.AF_INET6, socket.SOCK_STREAM, 6, "",
                                                                  ("fd00:ec2::254", 80, 0, 0))])
    with pytest.raises(EngineError) as exc:
        transfer.check_url("http://imds.example/latest/meta-data/")
    assert exc.value.status == 400


def _call(middleware, body_chunks, headers=()):
    sent = []
    inner_called = []

    async def inner(scope, receive, send):
        msg = await receive()
        inner_called.append(msg["body"])
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})

    queue = [{"type": "http.request", "body": c, "more_body": i < len(body_chunks) - 1}
             for i, c in enumerate(body_chunks)]

    async def receive():
        return queue.pop(0) if queue else {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    scope = {"type": "http", "method": "POST", "headers": list(headers)}
    asyncio.run(BodyLimit(inner, middleware)(scope, receive, send))
    return sent, inner_called


def test_chunked_body_over_the_limit_gets_the_413_envelope():
    sent, inner_called = _call(100, [b"x" * 60, b"x" * 60])
    assert sent[0]["status"] == 413 and not inner_called
    assert b'"input_too_large"' in sent[1]["body"]


def test_chunked_body_under_the_limit_reaches_the_app_whole():
    sent, inner_called = _call(100, [b"a" * 30, b"b" * 30])
    assert sent[0]["status"] == 200 and inner_called == [b"a" * 30]  # the app reads on: see below


def test_chunked_body_is_replayed_message_by_message():
    """The app sees the body as it was sent, one message at a time, and the
    middleware keeps no copy of what it delivered."""
    received = []

    async def inner(scope, receive, send):
        while True:
            msg = await receive()
            received.append(msg)
            if not msg.get("more_body"):
                break
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})

    queue = [{"type": "http.request", "body": b"a" * 30, "more_body": True},
             {"type": "http.request", "body": b"b" * 30, "more_body": False}]

    async def receive():
        return queue.pop(0) if queue else {"type": "http.disconnect"}

    async def send(message):
        pass

    asyncio.run(BodyLimit(inner, 100)({"type": "http", "method": "POST", "headers": []}, receive, send))
    assert [m["body"] for m in received] == [b"a" * 30, b"b" * 30]
    assert [m["more_body"] for m in received] == [True, False]


def test_declared_length_over_the_limit_is_refused_before_reading():
    sent, inner_called = _call(100, [b"x"], headers=[(b"content-length", b"5000")])
    assert sent[0]["status"] == 413 and not inner_called
