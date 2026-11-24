#!/usr/bin/env python3
"""A fake `aws` for scripts/native-entitlement-seal.sh.

Implements the ECS, ELB and CloudWatch Logs calls the script makes against a
JSON state file ($FAKE_AWS_STATE), and appends every call's argv to
$FAKE_AWS_LOG. Service tasks scaled to zero keep running for
`stop_after_polls` polls, the way ECS keeps a task RUNNING after its desired
status flips to STOPPED. `rules` are the HTTPS listener's rules by ARN
(default: the www redirect and the API forward, untagged);
`healthy_after_polls` is how many target-health polls answer 0 healthy
targets first; `lost_create_responses` makes create-rule land and still fail.

`services` are ECS services by name for the freeze re-seal: `taskDefinition`,
`desiredCount` (default 2), `runningCount` (default: desiredCount),
`networkConfiguration`, `rolloutState` (FAILED fails the rollout) and
`rollout_polls`, how many polls the rollout is still IN_PROGRESS beside the
previous deployment. `update-service --force-new-deployment` restarts one for
`restart_polls` polls. `exit_codes` are the one-off tasks' exit codes in run
order (then `exit_code`, default 0).

`task_definitions` are registered task definitions by ARN (each the
`taskDefinition` object, with its `tags` beside it under `task_definition_tags`),
for `set-generation` and the seal gate's authority generation guard; any other
ARN describes as `live_task_definition`. Registering a family other than the
gate's adds one at the family's next revision (from 100) and records it in
`registrations`; `update-service --task-definition` points a service at one and
records it in `pointed`.
"""

import json
import os
import sys

STATE = os.environ["FAKE_AWS_STATE"]
LOG = os.environ["FAKE_AWS_LOG"]

argv = sys.argv[1:]
with open(LOG, "a", encoding="utf-8") as log:
    log.write(json.dumps(argv) + "\n")

with open(STATE, encoding="utf-8") as fh:
    state = json.load(fh)
# PHP encodes an empty array as a JSON list.
for key in ("tasks", "desired", "fail", "services", "task_definitions", "task_definition_tags"):
    if not state.get(key):
        state[key] = {}
RULE_PREFIX = "arn:aws:elasticloadbalancing:us-east-1:111111111111:listener-rule/app/formy-alb/abc/443/"
if "rules" not in state:
    state["rules"] = {
        RULE_PREFIX + "www": {"priority": "50", "tags": [{"Key": "Name", "Value": "formy-www"}]},
        RULE_PREFIX + "api": {"priority": "100", "tags": []},
    }
elif not state["rules"]:
    state["rules"] = {}


def save():
    with open(STATE, "w", encoding="utf-8") as fh:
        json.dump(state, fh)


def option(name, default=None):
    if name not in argv:
        return default
    return argv[argv.index(name) + 1]


def options(name):
    if name not in argv:
        return []
    values = []
    for value in argv[argv.index(name) + 1:]:
        if value.startswith("--"):
            break
        values.append(value)
    return values


def fail_if_injected(key):
    remaining = state.get("fail", {}).get(key, 0)
    if remaining:
        state["fail"][key] = remaining - 1
        save()
        sys.stderr.write(f"An error occurred (ThrottlingException) when calling {key}\n")
        sys.exit(255)


def elb_error(code):
    sys.stderr.write(f"An error occurred ({code})\n")
    sys.exit(254)


service, op = argv[0], argv[1]
query = option("--query", "")

def service_view(name):
    svc = state["services"][name]
    desired = svc.get("desiredCount", 2)
    deployments = [{
        "status": "PRIMARY",
        "taskDefinition": svc["taskDefinition"],
        "rolloutState": svc.get("rolloutState", "COMPLETED"),
    }]
    running = svc.get("runningCount", desired)
    if svc.get("rollout_polls", 0) > 0:
        svc["rollout_polls"] -= 1
        deployments[0]["rolloutState"] = "IN_PROGRESS"
        deployments.append({"status": "ACTIVE", "taskDefinition": svc.get("previous", "arn:previous"), "rolloutState": "COMPLETED"})
        running = max(desired - 1, 0)
    return {
        "serviceName": name,
        "taskDefinition": svc["taskDefinition"],
        "desiredCount": desired,
        "runningCount": running,
        "deployments": deployments,
    }


if (service, op) == ("ecs", "update-service") and "--force-new-deployment" in argv:
    fail_if_injected("update-service")
    name = option("--service")
    state["services"][name]["rollout_polls"] = state.get("restart_polls", 1)
    state.setdefault("restarted", []).append(name)
    save()
    print(name)
elif (service, op) == ("ecs", "update-service") and "--task-definition" in argv:
    fail_if_injected("update-service")
    assert "--desired-count" not in argv, argv
    name, task_definition = option("--service"), option("--task-definition")
    assert task_definition in state["task_definitions"], task_definition
    state["services"][name]["taskDefinition"] = task_definition
    state.setdefault("pointed", []).append([name, task_definition])
    save()
    print(f"{name}\t{task_definition}")
elif (service, op) == ("ecs", "update-service"):
    fail_if_injected("update-service")
    name, count = option("--service"), int(option("--desired-count"))
    state.setdefault("desired", {})[name] = count
    if count == 0:
        for task in state.get("tasks", {}).values():
            if task.get("service") == name:
                task["desired"] = "STOPPED"
    save()
    print(f"{name}\t{count}")
elif (service, op) == ("ecs", "list-tasks"):
    fail_if_injected("list-tasks")
    name, started_by, desired = option("--service-name"), option("--started-by"), option("--desired-status", "RUNNING")
    print(json.dumps([
        arn for arn, t in state["tasks"].items()
        if t["desired"] == desired
        and (name is None or t.get("service") == name)
        and (started_by is None or t.get("started_by") == started_by)
    ]))
elif (service, op) == ("ecs", "describe-services") and query == "services[0].taskDefinition":
    fail_if_injected("describe-services")
    svc = state["services"].get(options("--services")[0])
    print(svc["taskDefinition"] if svc else "None")
elif (service, op) == ("ecs", "describe-services") and query == "services[0].networkConfiguration":
    fail_if_injected("describe-services")
    svc = state["services"].get(options("--services")[0]) or {}
    print(json.dumps(svc.get("networkConfiguration")))
elif (service, op) == ("ecs", "describe-services") and not query:
    fail_if_injected("describe-services")
    views = [service_view(name) for name in options("--services") if name in state["services"]]
    save()
    print(json.dumps({"services": views, "failures": []}))
elif (service, op) == ("ecs", "describe-services"):
    fail_if_injected("describe-services")
    counts = state.get("desired", {})
    for name in options("--services"):
        if name in counts:
            print(f"{name}\t{counts[name]}")
elif (service, op) == ("ecs", "describe-tasks") and query.startswith("length("):
    fail_if_injected("describe-tasks")
    live = 0
    for arn in options("--tasks"):
        task = state["tasks"][arn]
        if task["lastStatus"] != "STOPPED" and task["desired"] == "STOPPED":
            task["stop_after_polls"] -= 1
            if task["stop_after_polls"] <= 0:
                task["lastStatus"] = "STOPPED"
        live += task["lastStatus"] != "STOPPED"
    save()
    print(live)
elif (service, op) == ("ecs", "describe-tasks") and query == "tasks[0].lastStatus":
    print("STOPPED")
elif (service, op) == ("ecs", "describe-tasks"):
    exit_codes = state.get("exit_codes") or []
    exit_code = exit_codes.pop(0) if exit_codes else state.get("exit_code", 0)
    state["exit_codes"] = exit_codes
    save()
    print(json.dumps({"tasks": [{
        "stopCode": "EssentialContainerExited",
        "stoppedReason": "Essential container in task exited",
        "containers": [{"name": name, "exitCode": exit_code} for name in ("gate", "queue")],
    }]}))
elif (service, op) == ("ecs", "run-task"):
    fail_if_injected("run-task")
    state.setdefault("runs", []).append({
        "task_definition": option("--task-definition"),
        "started_by": option("--started-by"),
        "network": json.loads(option("--network-configuration")),
        "overrides": json.loads(option("--overrides", "null")),
    })
    save()
    print("arn:aws:ecs:us-east-1:111111111111:task/formy/0123456789abcdef")
elif (service, op) == ("ecs", "register-task-definition"):
    fail_if_injected("register-task-definition")
    path = option("--cli-input-json")[len("file://"):]
    with open(path, encoding="utf-8") as fh:
        definition = json.load(fh)
    if "native-entitlement-gate" in definition["family"]:
        state["registered"] = definition
        save()
        print("arn:aws:ecs:us-east-1:111111111111:task-definition/formy-native-entitlement-gate:7")
    else:
        revisions = state.setdefault("revisions", {})
        revisions[definition["family"]] = revision = revisions.get(definition["family"], 100) + 1
        arn = f"arn:aws:ecs:us-east-1:111111111111:task-definition/{definition['family']}:{revision}"
        tags = definition.pop("tags", [])
        state["task_definitions"][arn] = dict(definition, taskDefinitionArn=arn, revision=revision, status="ACTIVE")
        state["task_definition_tags"][arn] = tags
        state.setdefault("registrations", []).append({"arn": arn, "input": dict(definition, tags=tags)})
        save()
        print(arn)
elif (service, op) == ("ecs", "stop-task"):
    task = state["tasks"].get(option("--task"))
    if task:
        task["desired"] = "STOPPED"
        save()
    print("{}")
elif (service, op) in (("ecs", "deregister-task-definition"), ("ecs", "delete-task-definitions")):
    print("{}")
elif (service, op) == ("ecs", "describe-task-definition"):
    fail_if_injected("describe-task-definition")
    ref = option("--task-definition")
    if "native-entitlement-gate" in ref:
        described = {"taskDefinition": state["registered"]}
    elif ref in state["task_definitions"]:
        described = {"taskDefinition": state["task_definitions"][ref]}
        if options("--include") == ["TAGS"]:
            described["tags"] = state["task_definition_tags"].get(ref, [])
    else:
        described = {"taskDefinition": state["live_task_definition"]}
    print(json.dumps(described))
elif (service, op) == ("elbv2", "describe-load-balancers"):
    fail_if_injected("describe-load-balancers")
    if options("--names") != ["formy-alb"]:
        elb_error("LoadBalancerNotFound")
    print("arn:aws:elasticloadbalancing:us-east-1:111111111111:loadbalancer/app/formy-alb/abc")
elif (service, op) == ("elbv2", "describe-listeners"):
    assert option("--load-balancer-arn").endswith("loadbalancer/app/formy-alb/abc"), argv
    assert "Port==`443`" in query, query
    print("arn:aws:elasticloadbalancing:us-east-1:111111111111:listener/app/formy-alb/abc/443")
elif (service, op) == ("elbv2", "describe-rules"):
    fail_if_injected("describe-rules")
    assert option("--listener-arn").endswith("listener/app/formy-alb/abc/443"), argv
    assert query == "Rules[?IsDefault==`false`].RuleArn", query
    print(json.dumps(sorted(state["rules"], key=lambda arn: int(state["rules"][arn]["priority"]))))
elif (service, op) == ("elbv2", "describe-tags"):
    fail_if_injected("describe-tags")
    arns = options("--resource-arns")
    if not 1 <= len(arns) <= 20:
        elb_error("ValidationError")
    print(json.dumps({"TagDescriptions": [
        {"ResourceArn": arn, "Tags": state["rules"][arn].get("tags", [])} for arn in arns if arn in state["rules"]
    ]}))
elif (service, op) == ("elbv2", "create-rule"):
    fail_if_injected("create-rule")
    priority = option("--priority")
    if any(rule["priority"] == priority for rule in state["rules"].values()):
        elb_error("PriorityInUse")
    arn = RULE_PREFIX + f"created-{len(state.get('created', []))}"
    state["rules"][arn] = {
        "priority": priority,
        "listener": option("--listener-arn"),
        "conditions": json.loads(option("--conditions")),
        "actions": json.loads(option("--actions")),
        "tags": json.loads(option("--tags")),
    }
    state.setdefault("created", []).append(arn)
    lost = state.get("lost_create_responses", 0)
    if lost:
        state["lost_create_responses"] = lost - 1
        save()
        sys.stderr.write("Read timeout on endpoint URL\n")
        sys.exit(255)
    save()
    print(arn)
elif (service, op) == ("elbv2", "delete-rule"):
    fail_if_injected("delete-rule")
    if state["rules"].pop(option("--rule-arn"), None) is None:
        elb_error("RuleNotFound")
    save()
    print("{}")
elif (service, op) == ("elbv2", "describe-target-groups"):
    assert options("--names") == ["formy-api"], argv
    print("arn:aws:elasticloadbalancing:us-east-1:111111111111:targetgroup/formy-api/abc")
elif (service, op) == ("elbv2", "describe-target-health"):
    fail_if_injected("describe-target-health")
    assert "healthy" in query, query
    waiting = state.get("healthy_after_polls", 0)
    if waiting:
        state["healthy_after_polls"] = waiting - 1
        save()
    print(0 if waiting else 2)
elif (service, op) == ("logs", "get-log-events"):
    print("Deploy gate: output line one\toutput line two")
else:
    sys.stderr.write(f"fake aws: unexpected call {argv}\n")
    sys.exit(2)
