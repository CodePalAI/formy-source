#!/usr/bin/env python3
"""A stand-in for `aws secretsmanager` used by AppSecretBundleTest.

State lives in $FAKE_AWS_STATE; every argv is appended to $FAKE_AWS_LOG so the
test can assert that no secret value ever reached a command line. Mirrors the
real service where the tool depends on it: the first version of a secret is
labelled AWSCURRENT whatever stages were asked for, AWSPREVIOUS follows a moved
AWSCURRENT, and RemoveFromVersionId is rejected unless the label is on it.
"""
import json
import os
import sys
import uuid

args = sys.argv[1:]
with open(os.environ["FAKE_AWS_LOG"], "a", encoding="utf-8") as log:
    log.write(json.dumps(args) + "\n")

with open(os.environ["FAKE_AWS_STATE"], encoding="utf-8") as handle:
    state = json.load(handle)


def opt(name, default=None):
    return args[args.index(name) + 1] if name in args else default


def fail(code, message, operation):
    sys.stderr.write(f"\nAn error occurred ({code}) when calling the {operation} operation: {message}\n")
    sys.exit(254)


def save():
    with open(os.environ["FAKE_AWS_STATE"], "w", encoding="utf-8") as handle:
        json.dump(state, handle)


def holder(secret, stage):
    return next((vid for vid, version in secret["versions"].items() if stage in version["stages"]), None)


def move_current(secret, to, frm):
    for version in secret["versions"].values():
        version["stages"] = [s for s in version["stages"] if s != "AWSPREVIOUS"]
    if frm:
        secret["versions"][frm]["stages"].remove("AWSCURRENT")
        secret["versions"][frm]["stages"].append("AWSPREVIOUS")
    secret["versions"][to]["stages"].append("AWSCURRENT")


if args[:1] != ["secretsmanager"]:
    fail("ValidationException", "only secretsmanager is faked", "Unknown")
operation = args[1]
secret_id = opt("--secret-id")
secret = state["secrets"].get(secret_id)
if secret is None:
    fail("ResourceNotFoundException", "Secrets Manager can't find the specified secret.", operation)

if operation == "describe-secret":
    out = {"Name": secret_id, "VersionIdsToStages": {vid: v["stages"] for vid, v in secret["versions"].items() if v["stages"]}}
    if secret.get("deleted"):
        out["DeletedDate"] = "2026-10-04T00:00:00+00:00"
    print(json.dumps(out))

elif operation == "get-secret-value":
    if secret.get("deleted"):
        fail("InvalidRequestException", "You can't perform this operation on the secret because it was marked for deletion.", "GetSecretValue")
    vid = holder(secret, opt("--version-stage", "AWSCURRENT"))
    if vid is None:
        fail("ResourceNotFoundException", "Secrets Manager can't find the specified secret value for staging label: AWSCURRENT", "GetSecretValue")
    print(json.dumps({"Name": secret_id, "VersionId": vid, "SecretString": secret["versions"][vid]["string"]}))

elif operation == "put-secret-value":
    source = opt("--secret-string")
    if not source.startswith("file://"):
        fail("ValidationException", "the value must arrive via file://", "PutSecretValue")
    path = source[len("file://"):]
    file_mode = os.stat(path).st_mode & 0o777
    dir_mode = os.stat(os.path.dirname(path)).st_mode & 0o777
    if file_mode != 0o600 or dir_mode != 0o700:
        fail("ValidationException", f"temp file mode {oct(file_mode)} in dir {oct(dir_mode)}", "PutSecretValue")
    with open(path, encoding="utf-8") as handle:
        value = handle.read()
    state.setdefault("value_files", []).append(path)
    stages = [opt("--version-stages")]
    first = not secret["versions"]
    for version in secret["versions"].values():
        version["stages"] = [s for s in version["stages"] if s not in stages]
    vid = str(uuid.uuid4())
    secret["versions"][vid] = {"string": value, "stages": stages + (["AWSCURRENT"] if first else [])}
    if os.environ.get("FAKE_AWS_RACE"):
        rival = str(uuid.uuid4())
        secret["versions"][rival] = {"string": '{"RIVAL":"x"}', "stages": []}
        move_current(secret, rival, holder(secret, "AWSCURRENT"))
    save()
    print(json.dumps({"Name": secret_id, "VersionId": vid}))

elif operation == "update-secret-version-stage":
    stage = opt("--version-stage")
    to = opt("--move-to-version-id")
    frm = opt("--remove-from-version-id")
    on = holder(secret, stage)
    if frm and on != frm:
        fail("InvalidParameterException", f"The staging label {stage} is currently attached to version {on}, but you have attempted to remove it from version {frm}.", "UpdateSecretVersionStage")
    if to and on and not frm:
        fail("InvalidParameterException", f"The staging label {stage} is already attached; specify RemoveFromVersionId.", "UpdateSecretVersionStage")
    if stage == "AWSCURRENT" and to:
        move_current(secret, to, frm)
    else:
        if frm:
            secret["versions"][frm]["stages"].remove(stage)
        if to:
            secret["versions"][to]["stages"].append(stage)
    save()
    print(json.dumps({"Name": secret_id}))

else:
    fail("ValidationException", f"{operation} is not faked", operation)
