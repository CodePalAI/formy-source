#!/usr/bin/env python3
"""Manage formy/prod/app, the one JSON secret Formy's ECS tasks read.

Secrets Manager bills per secret, so the per-value secrets under formy/prod/*
are consolidated into a single JSON object of KEY => value. ECS reads one key
per environment variable with valueFrom "<bundle-arn>:<KEY>::".

Nothing here prints, logs or puts a secret value on a command line. Values go
from aws CLI stdout into this process, and back out through a 0600 file in a
0700 temporary directory passed as file://, deleted before the write is
promoted. Output is key names, statuses and version ids only.

Every write is a compare-and-swap: the new version is staged under a private
label, the inputs are re-checked, and AWSCURRENT is moved only off the version
that was read. A concurrent writer makes this fail rather than lose an update.

    app_secret.py keys                 list the keys the bundle holds
    app_secret.py migrate [--apply]    copy the per-value secrets in (dry run by default)
    app_secret.py verify               compare the bundle with the per-value secrets
                                       (both only while the per-value secrets exist)
    app_secret.py set KEY [--force]    write one key (value from a TTY prompt or stdin)
    app_secret.py unset KEY --yes      remove one key
    app_secret.py rollback [--yes]     move AWSCURRENT back to AWSPREVIOUS
    app_secret.py check-keys KEY...    CI guard: every KEY present and non-empty
    app_secret.py present KEY...       print which of KEY... are present and non-empty

infra/README.md "### Secrets" is the runbook.
"""

from __future__ import annotations

import argparse
import getpass
import hmac
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import uuid
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_KEY_MAP = REPO_ROOT / "infra" / "terraform" / "app-secret-keys.json"
DEFAULT_BUNDLE = "formy/prod/app"
PENDING_STAGE = "FORMY_PENDING"
KEY_PATTERN = re.compile(r"^[A-Z][A-Z0-9_]*$")
MAX_SECRET_BYTES = 65536


class Fail(Exception):
    """A user-facing failure. The message never contains a secret value."""


class AwsError(Fail):
    def __init__(self, operation: str, code: str, message: str):
        self.operation = operation
        self.code = code
        super().__init__(f"aws secretsmanager {operation} failed: {code}: {message}")


class Context:
    def __init__(self, region: str, bundle: str, key_map_path: Path):
        self.region = region
        self.bundle = bundle
        self.key_map_path = key_map_path
        self._key_map: dict[str, str] | None = None

    @property
    def key_map(self) -> dict[str, str]:
        if self._key_map is None:
            self._key_map = load_key_map(self.key_map_path)
        return self._key_map

    def aws(self, operation: str, *args: str) -> dict:
        cmd = ["aws", "secretsmanager", operation, *args, "--region", self.region, "--output", "json"]
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            stdin=subprocess.DEVNULL,
            env={**os.environ, "AWS_PAGER": ""},
        )
        if proc.returncode != 0:
            match = re.search(r"An error occurred \((\w+)\)[^:]*:\s*(.*)", proc.stderr)
            if match:
                raise AwsError(operation, match.group(1), match.group(2).strip()[:300])
            raise AwsError(operation, f"exit {proc.returncode}", "the aws CLI reported an error (is it installed and authenticated?)")
        return json.loads(proc.stdout) if proc.stdout.strip() else {}

    def read_current(self, secret_id: str) -> tuple[str, str] | None:
        """(VersionId, SecretString) at AWSCURRENT, or None when there is none."""
        try:
            response = self.aws("get-secret-value", "--secret-id", secret_id, "--version-stage", "AWSCURRENT")
        except AwsError as error:
            if error.code == "ResourceNotFoundException":
                return None
            raise
        if "SecretString" not in response:
            raise Fail(f"{secret_id} holds binary data; only string secrets are supported")
        return response["VersionId"], response["SecretString"]

    def stages(self, secret_id: str) -> dict[str, list[str]] | None:
        """VersionIdsToStages, or None when the secret does not exist or is scheduled for deletion."""
        try:
            response = self.aws("describe-secret", "--secret-id", secret_id)
        except AwsError as error:
            if error.code == "ResourceNotFoundException":
                return None
            raise
        if response.get("DeletedDate"):
            return None
        return response.get("VersionIdsToStages") or {}

    def current_version(self, secret_id: str) -> str | None:
        stages = self.stages(secret_id)
        if stages is None:
            return None
        return next((vid for vid, labels in stages.items() if "AWSCURRENT" in labels), None)

    def read_bundle(self) -> tuple[str | None, dict[str, str]]:
        if self.stages(self.bundle) is None:
            raise Fail(f"{self.bundle} does not exist yet. Terraform creates it (infra/terraform/app_secret.tf); deploy once first.")
        current = self.read_current(self.bundle)
        if current is None:
            return None, {}
        version_id, raw = current
        try:
            data = json.loads(raw)
        except ValueError:
            raise Fail(f"{self.bundle} AWSCURRENT is not valid JSON") from None
        if not isinstance(data, dict) or not all(isinstance(v, str) for v in data.values()):
            raise Fail(f"{self.bundle} AWSCURRENT must be a JSON object of string values")
        return version_id, data

    def write_bundle(self, data: dict[str, str], expected_version: str | None, unchanged_inputs: dict[str, str] | None = None) -> str:
        """Stage `data`, re-check the inputs, then move AWSCURRENT onto it. Returns the new VersionId."""
        payload = json.dumps(data, ensure_ascii=True, sort_keys=True, separators=(",", ":"))
        if len(payload.encode("utf-8")) > MAX_SECRET_BYTES:
            raise Fail(f"{self.bundle} would exceed the {MAX_SECRET_BYTES}-byte Secrets Manager limit")

        workdir = tempfile.mkdtemp(prefix="formy-app-secret-")
        try:
            path = os.path.join(workdir, "value.json")
            fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                handle.write(payload)
            response = self.aws(
                "put-secret-value",
                "--secret-id", self.bundle,
                "--secret-string", "file://" + path,
                "--client-request-token", str(uuid.uuid4()),
                "--version-stages", PENDING_STAGE,
            )
        finally:
            shutil.rmtree(workdir, ignore_errors=True)
        new_version = response["VersionId"]

        # Secrets Manager labels the very first version of a secret AWSCURRENT
        # whatever stages the call asked for.
        current = self.current_version(self.bundle)
        first_version = expected_version is None and current == new_version
        if current != expected_version and not first_version:
            raise Fail(f"{self.bundle} changed while this ran. Nothing was promoted; run the command again.")
        for secret_id, version_id in (unchanged_inputs or {}).items():
            if self.current_version(secret_id) != version_id:
                raise Fail(f"{secret_id} changed while this ran; run the command again.")

        if not first_version:
            move = ["--secret-id", self.bundle, "--version-stage", "AWSCURRENT", "--move-to-version-id", new_version]
            if expected_version:
                # Rejected unless AWSCURRENT is still on expected_version, which
                # makes the promotion itself the compare-and-swap.
                move += ["--remove-from-version-id", expected_version]
            self.aws("update-secret-version-stage", *move)
        self.aws(
            "update-secret-version-stage",
            "--secret-id", self.bundle,
            "--version-stage", PENDING_STAGE,
            "--remove-from-version-id", new_version,
        )
        return new_version


def load_key_map(path: Path) -> dict[str, str]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise Fail(f"cannot read {path}: {type(error).__name__}") from None
    if not isinstance(data, dict) or not data:
        raise Fail(f"{path} must be a non-empty JSON object of KEY => secret name")
    for key, name in data.items():
        if not KEY_PATTERN.match(key) or not isinstance(name, str) or not name.startswith("formy/prod/"):
            raise Fail(f"{path}: bad entry for {key!r}")
    if len(set(data.values())) != len(data):
        raise Fail(f"{path}: two keys map to the same secret")
    return data


def short(version_id: str | None) -> str:
    return version_id[:8] if version_id else "none"


def same(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))


def annotate(message: str) -> None:
    prefix = "::error::" if os.environ.get("GITHUB_ACTIONS") == "true" else "error: "
    print(prefix + message, file=sys.stderr)


def read_legacy(ctx: Context, name: str) -> tuple[str, tuple[str, str] | None]:
    """(status, (VersionId, value) or None) for one per-value secret."""
    try:
        current = ctx.read_current(name)
    except AwsError as error:
        if error.code == "InvalidRequestException":
            return "unavailable (scheduled for deletion)", None
        raise
    if current is None:
        return "no value", None
    return "", current


def cmd_keys(ctx: Context, _args: argparse.Namespace) -> int:
    version, data = ctx.read_bundle()
    print(f"{ctx.bundle} AWSCURRENT {short(version)}: {len(data)} keys")
    for key in sorted(data):
        print(f"  {key}{'' if data[key] else '  (empty)'}")
    return 0


def cmd_migrate(ctx: Context, args: argparse.Namespace) -> int:
    bundle_version, bundle = ctx.read_bundle()
    merged = dict(bundle)
    inputs: dict[str, str] = {}
    counts = {"copy": 0, "update": 0}

    print(f"{ctx.bundle} AWSCURRENT {short(bundle_version)}: {len(bundle)} keys")
    for key, name in ctx.key_map.items():
        status, current = read_legacy(ctx, name)
        if current is not None:
            version_id, value = current
            if key not in bundle:
                status = "copy"
            elif same(bundle[key], value):
                status = "same"
            else:
                # Until the per-value secrets are retired they are the source
                # of truth, so a difference is a rotation not yet copied.
                status = "update"
            if status in counts:
                counts[status] += 1
                merged[key] = value
                inputs[name] = version_id
            if not value:
                status += " (empty)"
        print(f"  {key:<36} {name:<52} {status}")

    print(f"{counts['copy']} to copy, {counts['update']} to update.")
    if not counts["copy"] and not counts["update"]:
        print("Nothing to write.")
        return 0
    if not args.apply:
        print("Dry run. Re-run with --apply to write.")
        return 0
    new_version = ctx.write_bundle(merged, bundle_version, inputs)
    print(f"Wrote {ctx.bundle} version {short(new_version)} (previous {short(bundle_version)}). Run verify next.")
    return 0


def cmd_verify(ctx: Context, _args: argparse.Namespace) -> int:
    version, bundle = ctx.read_bundle()
    print(f"{ctx.bundle} AWSCURRENT {short(version)}: {len(bundle)} keys")
    bad = 0
    for key, name in ctx.key_map.items():
        status, current = read_legacy(ctx, name)
        if current is None:
            status = f"bundle only ({status})" if key in bundle else f"absent ({status})"
        elif key not in bundle:
            status, bad = "MISSING from bundle", bad + 1
        elif same(bundle[key], current[1]):
            status = "match"
        else:
            status, bad = "DIFFERS", bad + 1
        print(f"  {key:<36} {status}")
    extra = sorted(set(bundle) - set(ctx.key_map))
    if extra:
        print(f"  bundle keys with no per-value secret: {', '.join(extra)}")
    if bad:
        annotate(f"{bad} key(s) differ from or are missing in {ctx.bundle}. Run migrate --apply.")
        return 1
    print("OK: every per-value secret that has a value matches the bundle.")
    return 0


def read_new_value(allow_empty: bool) -> str:
    if sys.stdin.isatty():
        value = getpass.getpass("value: ")
        if not same(value, getpass.getpass("again: ")):
            raise Fail("the two entries differ")
    else:
        value = sys.stdin.read()
        if value.endswith("\r\n"):
            value = value[:-2]
        elif value.endswith("\n"):
            value = value[:-1]
    if not value and not allow_empty:
        raise Fail("refusing to store an empty value (pass --allow-empty to mean it)")
    return value


def guard_legacy_owner(ctx: Context, key: str, force: bool) -> None:
    name = ctx.key_map.get(key)
    if name is None:
        print(f"note: {key} is not in {ctx.key_map_path.name}; no task definition reads it until Terraform wires it.")
        return
    if not force and ctx.stages(name) is not None:
        raise Fail(
            f"{name} still exists and migrate treats it as the source of truth for {key}, so a bundle-only "
            f"change would be reverted. Change it there and run migrate --apply, or pass --force."
        )


def cmd_set(ctx: Context, args: argparse.Namespace) -> int:
    key = args.key
    if not KEY_PATTERN.match(key):
        raise Fail(f"{key!r} is not a valid key (A-Z, 0-9 and _, starting with a letter)")
    guard_legacy_owner(ctx, key, args.force)
    value = read_new_value(args.allow_empty)
    version, data = ctx.read_bundle()
    if key in data and same(data[key], value):
        print(f"{key} already holds that value; nothing written.")
        return 0
    action = "updated" if key in data else "added"
    data[key] = value
    new_version = ctx.write_bundle(data, version)
    print(f"{key} {action}: {ctx.bundle} version {short(new_version)} (previous {short(version)}).")
    print("Running tasks keep the old value until they restart; force a new deployment to pick it up.")
    return 0


def cmd_unset(ctx: Context, args: argparse.Namespace) -> int:
    key = args.key
    guard_legacy_owner(ctx, key, args.force)
    version, data = ctx.read_bundle()
    if key not in data:
        print(f"{key} is not in {ctx.bundle}; nothing written.")
        return 0
    if not args.yes:
        raise Fail(
            f"removing {key} makes every task whose definition still references it fail to start, including "
            f"Spot replacements and scale-outs. Remove it from Terraform and deploy first, then re-run with --yes."
        )
    del data[key]
    new_version = ctx.write_bundle(data, version)
    print(f"{key} removed: {ctx.bundle} version {short(new_version)} (previous {short(version)}).")
    return 0


def cmd_rollback(ctx: Context, args: argparse.Namespace) -> int:
    stages = ctx.stages(ctx.bundle)
    if stages is None:
        raise Fail(f"{ctx.bundle} does not exist")
    current = next((vid for vid, labels in stages.items() if "AWSCURRENT" in labels), None)
    previous = next((vid for vid, labels in stages.items() if "AWSPREVIOUS" in labels), None)
    if not current or not previous:
        raise Fail(f"{ctx.bundle} has no AWSPREVIOUS version to roll back to")
    print(f"AWSCURRENT {short(current)} -> {short(previous)}")
    if not args.yes:
        print("Dry run. Re-run with --yes to move AWSCURRENT.")
        return 0
    ctx.aws(
        "update-secret-version-stage",
        "--secret-id", ctx.bundle,
        "--version-stage", "AWSCURRENT",
        "--move-to-version-id", previous,
        "--remove-from-version-id", current,
    )
    print("Rolled back. Running tasks keep their values until they restart.")
    return 0


def cmd_check_keys(ctx: Context, args: argparse.Namespace) -> int:
    required = sorted(set(args.keys))
    if not required:
        raise Fail("no keys given")
    _version, data = ctx.read_bundle()
    missing = [key for key in required if key not in data]
    empty = [key for key in required if key in data and not data[key]]
    if missing:
        annotate(f"{ctx.bundle} is missing {', '.join(missing)}. Run scripts/secrets/app_secret.py migrate --apply (or set KEY) before deploying with the bundle on.")
    if empty:
        annotate(f"{ctx.bundle} has an empty value for {', '.join(empty)}. ECS would inject an empty string; populate it or turn the integration off.")
    if missing or empty:
        return 1
    print(f"{ctx.bundle} provides all {len(required)} keys the planned task definitions read.")
    return 0


def cmd_present(ctx: Context, args: argparse.Namespace) -> int:
    """Names only, one per line: lets a deploy wire an optional key by presence."""
    asked = sorted(set(args.keys))
    if not asked:
        raise Fail("no keys given")
    _version, data = ctx.read_bundle()
    for key in asked:
        if key in data and data[key]:
            print(key)
    return 0


def parser() -> argparse.ArgumentParser:
    root = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    root.add_argument("--region", default=os.environ.get("AWS_REGION") or "us-east-1")
    root.add_argument("--bundle", default=DEFAULT_BUNDLE)
    root.add_argument("--key-map", type=Path, default=DEFAULT_KEY_MAP)
    sub = root.add_subparsers(dest="command", required=True)

    sub.add_parser("keys").set_defaults(func=cmd_keys)

    migrate = sub.add_parser("migrate")
    migrate.add_argument("--apply", action="store_true")
    migrate.set_defaults(func=cmd_migrate)

    sub.add_parser("verify").set_defaults(func=cmd_verify)

    set_ = sub.add_parser("set")
    set_.add_argument("key")
    set_.add_argument("--force", action="store_true")
    set_.add_argument("--allow-empty", action="store_true")
    set_.set_defaults(func=cmd_set)

    unset = sub.add_parser("unset")
    unset.add_argument("key")
    unset.add_argument("--yes", action="store_true")
    unset.add_argument("--force", action="store_true")
    unset.set_defaults(func=cmd_unset)

    rollback = sub.add_parser("rollback")
    rollback.add_argument("--yes", action="store_true")
    rollback.set_defaults(func=cmd_rollback)

    check = sub.add_parser("check-keys")
    check.add_argument("keys", nargs="*")
    check.set_defaults(func=cmd_check_keys)

    present = sub.add_parser("present")
    present.add_argument("keys", nargs="*")
    present.set_defaults(func=cmd_present)
    return root


def main(argv: list[str] | None = None) -> int:
    args = parser().parse_args(argv)
    ctx = Context(args.region, args.bundle, args.key_map)
    try:
        return args.func(ctx, args)
    except Fail as error:
        annotate(str(error))
        return 1
    except KeyboardInterrupt:
        return 130
    except Exception as error:  # a traceback could carry state out; report the type only
        annotate(f"unexpected {type(error).__name__}")
        return 2


if __name__ == "__main__":
    sys.exit(main())
