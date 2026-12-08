#!/usr/bin/env python3
"""A fake `aws` for infra/prod-readonly/run.sh.

Answers the ECS and CloudWatch Logs calls the runner makes from a JSON state
file ($FAKE_AWS_STATE) and appends every call's argv to $FAKE_AWS_LOG.

State: `lines`, the messages the task printed (served two per page);
`stop_after_polls`, how many lastStatus polls answer RUNNING first (null: the
task never stops by itself, only after stop-task); `streams`, the log streams
that exist (run-task creates the task's one); `fail`, operations that fail.
"""

import json
import os
import sys

STATE = os.environ["FAKE_AWS_STATE"]
argv = sys.argv[1:]
with open(os.environ["FAKE_AWS_LOG"], "a", encoding="utf-8") as log:
    log.write(json.dumps(argv) + "\n")
with open(STATE, encoding="utf-8") as fh:
    state = json.load(fh)


def save():
    with open(STATE, "w", encoding="utf-8") as fh:
        json.dump(state, fh)


def option(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


service, op = argv[0], argv[1]
query = option("--query", "")
if op in state.get("fail", []):
    sys.stderr.write(f"An error occurred (AccessDeniedException) when calling {op}\n")
    sys.exit(254)

TASK = "arn:aws:ecs:us-east-1:111111111111:task/formy-prod/0123456789abcdef0123456789abcdef"
STREAM = "adhoc-research/api/0123456789abcdef0123456789abcdef"

if (service, op) == ("ecs", "describe-services") and query == "services[0].taskDefinition":
    print("arn:aws:ecs:us-east-1:111111111111:task-definition/formy-api:7")
elif (service, op) == ("ecs", "describe-services"):
    print(json.dumps({"awsvpcConfiguration": {"subnets": ["subnet-a"], "securityGroups": ["sg-1"]}}))
elif (service, op) == ("ecs", "describe-task-definition"):
    print(json.dumps({
        "family": "formy-api", "networkMode": "awsvpc", "requiresCompatibilities": ["FARGATE"],
        "executionRoleArn": "arn:exec", "taskRoleArn": "arn:task",
        "containerDefinitions": [{
            "name": "api", "image": "formy-api:abc", "environment": [{"name": "APP_ENV", "value": "production"}],
            "logConfiguration": {"logDriver": "awslogs", "options": {"awslogs-group": "/ecs/formy/api", "awslogs-stream-prefix": "api"}},
        }],
    }))
elif (service, op) == ("ecs", "register-task-definition"):
    print("arn:aws:ecs:us-east-1:111111111111:task-definition/formy-adhoc-research-readonly:1")
elif (service, op) == ("ecs", "run-task"):
    state["status"] = "RUNNING"
    if state.get("lines") is not None:
        state.setdefault("streams", []).append(STREAM)
    save()
    print(json.dumps({"tasks": [{"taskArn": TASK}], "failures": []}))
elif (service, op) == ("ecs", "describe-tasks") and query == "tasks[0].lastStatus":
    if state["status"] == "RUNNING" and state.get("stop_after_polls") is not None:
        if state["stop_after_polls"] <= 0:
            state["status"] = "STOPPED"
        state["stop_after_polls"] -= 1
        save()
    print(state["status"])
elif (service, op) == ("ecs", "describe-tasks"):
    print(json.dumps({"status": state["status"], "exit": 0}))
elif (service, op) == ("ecs", "stop-task"):
    state["status"] = "STOPPED"
    state["stopped"] = True
    save()
    print("{}")
elif (service, op) == ("logs", "get-log-events"):
    if option("--log-stream-name") not in state.get("streams", []):
        sys.stderr.write("An error occurred (ResourceNotFoundException) when calling GetLogEvents\n")
        sys.exit(254)
    start = int(option("--next-token", "f/0").split("/")[1])
    lines = state["lines"]
    page = lines[start:start + 2]
    end = start + len(page)
    print(json.dumps({"events": [{"message": line} for line in page], "nextForwardToken": f"f/{end}"}))
elif (service, op) == ("logs", "delete-log-stream"):
    name = option("--log-stream-name")
    if name not in state.get("streams", []):
        sys.stderr.write("An error occurred (ResourceNotFoundException) when calling DeleteLogStream\n")
        sys.exit(254)
    state["streams"].remove(name)
    save()
elif (service, op) in (("ecs", "deregister-task-definition"), ("ecs", "delete-task-definitions")):
    print("{}")
else:
    sys.stderr.write(f"fake aws: unexpected call {argv}\n")
    sys.exit(255)
