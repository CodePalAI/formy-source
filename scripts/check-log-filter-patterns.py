#!/usr/bin/env python3
"""Check the CloudWatch metric filters that count Laravel log lines.

Reads every `pattern = "[time, level = ...]"` filter in infra/terraform
(alarms.tf, alarms_readiness.tf), expands the PDF filters over `pdf_events`,
and asks CloudWatch (`aws logs test-metric-filter`, free, needs only
`logs:TestMetricFilter`) whether each one:

  - matches the line its emitter writes (APP_LINES below), and
  - matches none of the lines anyone outside can make the API log group
    carry: nginx access lines with the filter's words in the URL, the
    Referer, the user agent and the Basic auth user name, the MCP access
    line, an nginx error line and php-fpm's own lines; and app lines whose
    logged value carries a whole forged line, kept on the record's own line
    as BoundedLineFormatter (api/app/Logging) writes it.

It checks the documents worker's DONE and FAIL filters, and the scheduler's
filters read from the end of a line (queue depth, StudioPower*), the same way:
each must match its own lines and none of the forged ones.

Run it after changing one of those filters or the message an emitter logs:

    python3 scripts/check-log-filter-patterns.py

Exits 1 when a filter misses its line or matches an outside one.
"""

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TERRAFORM = ROOT / "infra" / "terraform"
FILES = ["alarms.tf", "alarms_readiness.tf"]
T = "[2026-11-27 22:15:19]"

# The lines as Laravel writes them through App\\Logging\\BoundedLineFormatter:
# `[time] env.LEVEL: message context extra`, one physical line, an empty
# context or extra leaving its trailing space, a trace inline in the JSON.
TRACE = "\\n[stacktrace]\\n#0 /app/Jobs/X.php(12): handle()\\n#1 {main}\\n"

APP_LINES = [
    f'{T} production.INFO: StudioStartingAnswered {{"endpoint":"documents.compile"}} ',
    f'{T} production.INFO: EntitlementWritesFrozenAnswered {{"where":"billing","retry_after":30}} ',
    f'{T} production.CRITICAL: AiProviderUnavailable: every AI feature is failing until the OpenAI account is fixed (credit balance, spend limit, API key). {{"reason":"insufficient_quota"}} ',
    f'{T} production.CRITICAL: NativeEntitlementConfigStale: the deployed plan, price or feature-flag configuration no longer matches the sealed native entitlement state.  ',
    f'{T} production.ERROR: Native entitlement generation is unavailable. {{"exception":"[object] (App\\\\Service\\\\Plans\\\\EntitlementException(code: 0): Native entitlement generation is unavailable. at /app/Service/Plans/NativeEntitlementRoots.php:88){TRACE}"}} ',
    f'{T} production.ERROR: MCP execution failed. {{"mcp":{{"App\\\\Service\\\\Mcp\\\\Http\\\\McpLogEvent":{{"error_reference":"00000000-0000-4000-8000-000000000000","endpoint":"worker","exception_type":"App\\\\Service\\\\Mcp\\\\Observability\\\\McpQueuePayloadRejected","source":"McpQueuePayloadGuard.php","line":209}}}}}} ',
    f'{T} production.ERROR: MCP execution privacy configuration failed. {{"mcp":{{"App\\\\Service\\\\Mcp\\\\Http\\\\McpLogEvent":{{"error_reference":"00000000-0000-4000-8000-000000000000","endpoint":"worker","exception_type":"App\\\\Service\\\\Mcp\\\\Observability\\\\McpQueuePayloadRejected","privacy_configuration":"trace_arguments"}}}}}} ',
    f'{T} production.ERROR: MCP queue payload does not match its private execution contract. {{"exception":"[object] (App\\\\Service\\\\Mcp\\\\Observability\\\\McpQueuePayloadRejected(code: 0): MCP queue payload does not match its private execution contract. at /app/Service/Mcp/Observability/McpQueuePayloadGuard.php:209){TRACE}"}} ',
    f'{T} production.WARNING: Studio model call stalled {{"call":"understand","attempt":1,"retry":true,"timeout_s":18}} ',
]
PDF_LINE = f'{T} production.WARNING: {{event}}: what happened. {{{{"event":"{{event}}","reason":"r"}}}} '

# Lines that must not count: these say what a filter counts without being it.
APP_NEGATIVE = [
    f'{T} production.ERROR: MCP execution failed. {{"mcp":{{"endpoint":"worker","exception_type":"RuntimeException","source":"X.php","line":1}}}} ',
    f'{T} production.ERROR: Native entitlement roots changed. {{"exception":"[object] (App\\\\Service\\\\Plans\\\\EntitlementException(code: 0))"}} ',
]


def forged_lines(phrase: str) -> list[str]:
    """App lines whose logged value tried to write a line saying `phrase`."""
    out = []
    for level in ["INFO", "WARNING", "ERROR", "CRITICAL"]:
        forged = f"1 production.{level}: {phrase} x"
        out += [
            f"{T} production.WARNING: Integration failed x {forged}  ",
            f'{T} production.WARNING: Paddle webhook signature rejected {{"event_type":"x\\n{forged}"}} ',
            f'{T} production.ERROR: Integration failed {{"message":"HTTP 422: x\\r\\n{forged}"}} ',
        ]
    return out


def outside_lines(phrase: str) -> list[str]:
    """Lines an outside request can put in the api group, carrying `phrase`."""
    path = "/" + phrase.replace(" ", "%20")
    raw = f"{T} production.WARNING: {phrase} "
    access = '192.0.2.10 - {user} [27/Nov/2026:22:15:19 +0000] "{request}" 404 105 "{referer}" "{agent}" rt=0.010'
    return [
        access.format(user="-", request=f"GET {path} HTTP/1.1", referer="-", agent="curl/8"),
        access.format(user="-", request=f"GET /api/x?q={phrase} HTTP/1.1", referer="-", agent="curl/8"),
        access.format(user="-", request="GET / HTTP/1.1", referer=f"https://x.example/{phrase}", agent="curl/8"),
        access.format(user="-", request="GET / HTTP/1.1", referer="-", agent=raw),
        access.format(user=raw, request="GET / HTTP/1.1", referer="-", agent="curl/8"),
        access.format(user=f"production.WARNING: {phrase}", request="GET / HTTP/1.1", referer="-", agent="curl/8"),
        access.format(user=f"- {raw}", request="GET / HTTP/1.1", referer="-", agent="curl/8"),
        access.format(user="-", request=f"{phrase} HTTP/1.1", referer="-", agent="-"),
        "mcp request_id=0f8e5c2a1d3b4c6e status=200 bytes=10 duration=0.010 upstream_status=200",
        f'2026/11/27 22:15:19 [error] 31#31: *5 open() "/usr/share/nginx/html/public{path}" failed, request: "GET {path} HTTP/1.1"',
        f'[27-Nov-2026 22:15:19] WARNING: [pool www] child 12 said into stderr: "{raw}"',
        f'[27-Nov-2026 22:15:19] NOTICE: {phrase}',
        f'192.0.2.10 -  27/Nov/2026:22:15:19 +0000 "GET {path}" 404',
    ]


def patterns() -> list[tuple[str, str]]:
    """(name, pattern) for every positional Laravel-line filter."""
    out = []
    for name in FILES:
        text = (TERRAFORM / name).read_text()
        events = re.search(r"pdf_events\s*=\s*\[(.*?)\]", text, re.S)
        for raw in re.findall(r'^\s*pattern\s*=\s*"(\[time, level.*)"\s*$', text, re.M):
            pattern = raw.replace('\\"', '"')
            if "${each.value.event}" in pattern:
                for event in re.findall(r'"(\w+)"', events.group(1)):
                    out.append((event, pattern.replace("${each.value.event}", event)))
            else:
                out.append((name, pattern))
    return out


def words(pattern: str) -> str:
    """The values a pattern requires after the level, as one phrase."""
    after_level = pattern.split("level = ", 1)[1].split(",", 1)[1]
    return " ".join(v.strip("*") for v in re.findall(r'= "([^"]*)"', after_level))


def matches(pattern: str, lines: list[str]) -> list[int]:
    # As JSON: the CLI would read a message that starts with "[" as a list.
    request = json.dumps({"filterPattern": pattern, "logEventMessages": lines})
    result = subprocess.run(
        ["aws", "logs", "test-metric-filter", "--cli-input-json", request, "--output", "json"],
        check=True, capture_output=True, text=True,
    )
    return [m["eventNumber"] - 1 for m in json.loads(result.stdout)["matches"]]


def worker_line(status: str, job: str = "App\\Jobs\\Studio\\RunDocumentJob", dots: int = 20, took: str = "1.23s") -> str:
    """A line queue:work prints for a job (Illuminate's writeOutputForCli):
    no dots leaves two spaces, and a starting job has no run time."""
    if status == "RUNNING":
        return f"  2026-11-27 22:15:19 {job} {'.' * dots} RUNNING"
    return f"  2026-11-27 22:15:19 {job} {'.' * dots} {took} {status}"


def worker_checks() -> bool:
    """The documents worker's DONE and FAIL filters (alarms.tf)."""
    text = (TERRAFORM / "alarms.tf").read_text()
    ok = True
    for status in ["DONE", "FAIL"]:
        found = re.search(r'^\s*pattern\s*=\s*"(\[date, .*status = \\"' + status + r'\\"\])"\s*$', text, re.M)
        if not found:
            print(f"FAIL  no positional {status} filter in alarms.tf")
            ok = False
            continue
        pattern = found.group(1).replace('\\"', '"')
        other = "FAIL" if status == "DONE" else "DONE"
        positive = [worker_line(status), worker_line(status, dots=0, took="301,005.44ms"), worker_line(status, took="2m 3s")]
        negative = [
            worker_line(other),
            worker_line("RUNNING"),
            f"{T} production.ERROR: Studio run failed x {status}",
            f'{T} production.ERROR: Studio run failed {{"engine":"x {status}"}} {status}',
            f"{T} production.WARNING: x {worker_line(status).strip()}",
            *forged_lines(status),
            f"#0 /app/x.php(1): {status}",
            f"Traceback {status}",
        ]
        hits, wrong = matches(pattern, positive), matches(pattern, negative)
        good = len(hits) == len(positive) and not wrong
        ok &= good
        print(f"{'ok' if good else 'FAIL'}  {pattern}\n      worker lines matched: {len(hits)} of {len(positive)}  other lines matched: {len(wrong)} of {len(negative)}")
        for i in wrong:
            print(f"      matched other line: {negative[i]}")
    return ok


def scheduler_line(marker: str, value: str = "12") -> str:
    """A scheduler marker line as Laravel writes it: no context, two spaces."""
    return f"{T} production.INFO: {marker} {value}  "


def scheduler_checks() -> bool:
    """The scheduler group's filters read from the end (alarms.tf).

    They hold only while no line there ends in outside text shaped
    `<x>.INFO: <marker> <number>`; the negatives are the ways outside text
    reaches the end of a line in that group."""
    text = (TERRAFORM / "alarms.tf").read_text()
    markers = re.search(r"studio_power_metrics\s*=\s*\{(.*?)\}", text, re.S)
    found = []
    for raw in re.findall(r'^\s*pattern\s*=\s*"(\[\.\.\., .*)"\s*$', text, re.M):
        pattern = raw.replace('\\"', '"')
        if "${each.value}" in pattern:
            found += [pattern.replace("${each.value}", m) for m in re.findall(r'=\s*"(\w+)"', markers.group(1))]
        else:
            found.append(pattern)
    if len(found) < 8:
        print(f"FAIL  expected the 8 scheduler filters read from the end, found {len(found)}")
        return False
    ok = True
    for pattern in found:
        marker = re.search(r'marker = "(\w+)"', pattern).group(1)
        forged = f"production.INFO: {marker} 99999"
        positive = [
            scheduler_line(marker),
            scheduler_line(marker, "0"),
            f"Running ['artisan' studio:watchdog] {scheduler_line(marker)}",
            f"  2026-11-27 22:15:19 Running ['artisan' studio:power] ... {scheduler_line(marker, '1')}",
        ]
        negative = [
            f'{T} production.ERROR: studio.power.tick_failed {{"exception":"RuntimeException","error":"x {forged}"}} ',
            f'{T} production.ERROR: studio.power.tick_failed {{"exception":"RuntimeException","error":"x\\n{T} {forged}"}} ',
            f'{T} production.WARNING: Studio queue depth unavailable {{"queue":"documents","error":"x {forged}"}} ',
            f"{T} production.WARNING: x {marker} 99999  ",
            f"{T} production.INFO: x {marker} 99999  ",
            f"{T} production.INFO: {marker} x  ",
            f"{T} production.INFO: {marker} -1  ",
            f'{T} production.INFO: {marker} 12 {{"a":1}} ',
            f'Studio power: "x {forged}"',
            f'Saved, but not applied yet ("x {forged}"). The controller applies it within a minute.',
            *forged_lines(f"{marker} 99999"),
        ]
        hits, wrong = matches(pattern, positive), matches(pattern, negative)
        good = len(hits) == len(positive) and not wrong
        ok &= good
        print(f"{'ok' if good else 'FAIL'}  {pattern}\n      scheduler lines matched: {len(hits)} of {len(positive)}  forged lines matched: {len(wrong)} of {len(negative)}")
        for i in wrong:
            print(f"      matched forged line: {negative[i]}")
    return ok


def main() -> int:
    found = patterns()
    if not found:
        print("no positional filters found", file=sys.stderr)
        return 1
    failed = False
    for name, pattern in found:
        positive = APP_LINES + [PDF_LINE.format(event=name)] if name.startswith("Pdf") else APP_LINES
        hits = matches(pattern, positive)
        phrase = words(pattern)
        negative = outside_lines(phrase) + forged_lines(phrase) + APP_NEGATIVE
        wrong = matches(pattern, negative)
        status = "ok" if hits and not wrong else "FAIL"
        failed |= status == "FAIL"
        print(f"{status}  {pattern}\n      app lines matched: {len(hits)}  outside lines matched: {len(wrong)} of {len(negative)}")
        for i in wrong:
            print(f"      matched outside line: {negative[i]}")
    failed |= not worker_checks()
    failed |= not scheduler_checks()
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
