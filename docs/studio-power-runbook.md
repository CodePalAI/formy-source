# Document Studio power switch runbook

Operational guide for Document Studio's power switch, which decides how many
docs engines and documents workers run. Open it when a Studio alarm fires,
when Studio is slow to start, before you change the mode, or when someone asks
what Studio costs. The design lives in the code comments
(`api/config/studio_power.php`, `api/app/Service/Studio/Power/`). The
infrastructure side (environment, IAM, alarms) is in `infra/README.md`, under
"Document Studio" → "Power switch".

## The rules

- **`fixed` is the safe position.** It runs exactly the deploy's counts, as
  before the switch existed. It is the default and how the switch shipped.
  When in doubt, switch to `fixed`.
- **The switch owns both desired counts, not Terraform.** `formy-docs` and
  `formy-queue-documents` have `ignore_changes = [desired_count]`. Terraform
  sets their counts only when it creates them. Do not scale them with
  `aws ecs update-service --desired-count`: the switch undoes it within a
  minute (see "Adding capacity").
- **A wake only adds.** Whatever needs an engine can start one at once. Only
  the controller removes tasks, and it does not remove any while a job or an
  engine call is in hand.
- **No configuration, no management.** Without its environment (local, CI,
  self-hosted, or production before the engine is deployed) the switch manages
  nothing and makes no AWS call. Every mode then behaves as `fixed`.

## What it does

Document Studio runs on two ECS services in the `formy-prod` cluster:

- `formy-docs` is the docs engine.
- `formy-queue-documents` is the Laravel worker for the `documents-priority`
  and `documents` queues.

`php artisan studio:power` runs every minute in the scheduler
(`formy-scheduler`). Each tick it does these steps:

1. Reads the mode.
2. Reads both services' desired, running and pending counts.
3. Measures the demand: queued and reserved documents jobs, engine calls in
   flight, runs updated in the last 15 minutes, and the last activity.
4. Decides the counts and sets `desiredCount` through the ECS API.
5. Logs its metric lines.

It never changes anything else about the services.

Anything that needs an engine wakes Studio on the spot, without waiting for
the next tick:

- a customer opening Studio
- starting a run
- queueing a documents job or Proposal Review's check
- an engine call
- the CLIs `studio:compile`, `studio:clone-library`, `studio:eval`,
  `studio:eval-form`, `review:eval` and `review:mutate`, which wait up to 3
  minutes for an engine

## Modes

| Mode | What runs | Use it when |
|---|---|---|
| `fixed` (default) | `FORMY_DOCS_DESIRED_COUNT` engines and `FORMY_DOCUMENTS_WORKERS` workers, always. It never wakes, sleeps or scales out. Tasks above those counts (left from another mode) stay while a job or an engine call is in hand, then go. | You want predictable capacity: a large planned run, an incident, or any doubt about the switch itself. |
| `always_on` | One engine and one worker, always. More under load, then back to one of each after 10 idle minutes. | Customers use Studio at any hour, and load should be met by scaling out rather than by standing capacity. |
| `auto` | One engine and one worker Sunday to Thursday, 07:15 to 19:45 Asia/Jerusalem. Outside those hours none, until something needs Studio; it sleeps again after 30 idle minutes. More under load. | Normal operation once Studio's use is mostly in Israeli working hours. The first document after a quiet spell waits for an engine to start. |
| `off` | Customers see Studio paused, and Proposal Review refuses their new checks (upload, recheck, retry) while their earlier checks stay open. Staff (moderators) and the CLIs still use both: they wake it, and it sleeps after 30 idle minutes. Jobs already queued still run. | Studio is closed to customers: a pause, a migration, or a cost freeze. |

Under load (every mode except `fixed`):

- The switch adds a worker for every 25 queued documents.
- It adds engines enough to take them. An engine takes one document per vCPU,
  so production's 2 vCPU engine takes two.
- The caps are 4 engines and 8 workers (`studio_power_max_engines` and
  `studio_power_max_workers` in `infra/terraform/variables.tf`).
- It does not scale in while work is queued or in hand. It goes back to the
  floor once Studio has been idle for 10 minutes.

## Where it lives

- **Admin page.** Admin → Studio power (`/admin/studio-power`), for admins
  only. It shows:
  - the mode, who set it, when and with what note
  - the engine's state (ready, starting or asleep)
  - desired, running and pending counts against the fixed counts and the caps
  - the last decision and change, and the demand
  - the controller's last heartbeat and the business hours
  - each mode's monthly estimate

  The API behind it is `GET /admin/studio-power`, and
  `PUT /admin/studio-power` with `{"mode": "...", "note": "..."}`.
- **Audit.** A change is audited as `studio_power.update`, with the acting
  admin and the before and after. `studio:power --set` makes the same change
  from the command line (see "Status from the command line").
- **Applying a change.** The page applies a change at once, without waiting
  for the next tick. If applying fails, the response carries
  `apply_error: apply_failed` and the API log has `studio.power.apply_failed`.
  The mode is saved all the same, and the controller acts on it within a
  minute.
- **Storage.** The mode is one row of the `settings` table, key
  `studio_power`. With no row, the mode is `fixed`. If the row cannot be read
  (database or cache trouble), the switch behaves as `fixed` (no wake, no
  sleep, nobody paused) and the controller skips its tick
  (`studio.power.skipped`).
- **Shared state.** What every task shares is in Redis database 2, the
  `studio_power` cache store (`config/studio_power.php` `cache_store`): the
  counts last asked for, the last activity, the engine calls in flight, the
  job gate's records, the scaling lock and the engine version last seen. The
  `optimize:clear` that every api task runs at boot empties the cache's
  database 1 and leaves database 2 alone. So a deploy neither puts Studio to
  sleep before its idle window nor fails a job waiting at the gate.
- **Configuration.** Terraform passes the switch's configuration to the api,
  both queue workers and the scheduler (`infra/terraform/service_common.tf`):
  - `FORMY_STUDIO_POWER_CLUSTER`, `_REGION`, `_ENGINE_SERVICE`,
    `_WORKER_SERVICE`
  - `FORMY_STUDIO_FIXED_ENGINES` and `FORMY_STUDIO_FIXED_WORKERS`: the
    repository variables' counts
  - `FORMY_STUDIO_MAX_ENGINES` and `FORMY_STUDIO_MAX_WORKERS`
  - the engine's and worker's CPU and memory

  The switch manages nothing unless the cluster, both services and both fixed
  counts are set.

## Status from the command line

The admin page shows the same thing. When the page cannot be reached,
`php artisan studio:power --status` prints it as JSON and changes nothing. Run
it as a one-off task from the api's task definition, in the api's network:

```bash
CLUSTER=formy-prod
TASK_DEFINITION=$(aws ecs describe-services --cluster "$CLUSTER" --services formy-api \
  --query 'services[0].taskDefinition' --output text)
NETWORK=$(aws ecs describe-services --cluster "$CLUSTER" --services formy-api \
  --query 'services[0].networkConfiguration' --output json)
COMMAND='["php","artisan","studio:power","--status"]'
TASK=$(aws ecs run-task --cluster "$CLUSTER" --task-definition "$TASK_DEFINITION" \
  --launch-type FARGATE --network-configuration "$NETWORK" \
  --overrides "{\"containerOverrides\":[{\"name\":\"api\",\"command\":$COMMAND}]}" \
  --started-by studio-power-cli --query 'tasks[0].taskArn' --output text)
aws ecs wait tasks-stopped --cluster "$CLUSTER" --tasks "$TASK"
aws logs get-log-events --log-group-name /ecs/formy/api --log-stream-name "api/api/${TASK##*/}" \
  --query 'events[].message' --output text
```

To move the switch without the page, run the same task with `--set`. It does
what the page does: the same checks, the same `studio_power.update` audit
entry (with `via: artisan`), and the change applied at once. `--by` names the
Formy admin the change is audited under; anyone else is refused. Add
`--status` to print the result:

```bash
COMMAND='["php","artisan","studio:power","--set=fixed","--by=<admin email>","--note=<why>","--status"]'
```

It prints the switch's move, then either the change it applied
(`Applied: engines 0 -> 1, workers 0 -> 4 (fixed).`) or that what runs
already matches. If ECS refuses the change, the mode is saved all the same,
it says `Saved, but not applied yet`, and the controller applies it within a
minute.

The api's entrypoint applies pending migrations before any command it runs.
After a deploy there are none. In the output:

- **`configured`** is false when the configuration above is missing.
- **`managed`** is true when the switch decides the counts: configured, and
  not `fixed`.
- **`engines`** and **`workers`** show `desired`, `running` and `pending` as
  of the last tick (`observed_at`), next to `fixed`, `max` and the task size.
- **`decision.reason`** says why the counts are what they are:

  | Reason | Meaning |
  |---|---|
  | `fixed` | The deploy's counts. |
  | `fixed_holding` | Above the deploy's counts while work is in hand. |
  | `baseline` | The floor of one engine and one worker. |
  | `load` | Scaling out for queued work. |
  | `busy` | Holding for queued work. |
  | `cooling_down` | Holding for 10 idle minutes. |
  | `sleeping` | Going to none. |
  | `asleep` | None. |

- **`last_change`** is the last change and who made it (`source`):

  | Source | Who made the change |
  |---|---|
  | `controller` | The tick. |
  | `admin` | The admin page. |
  | `run` | A run. |
  | `studio:open` | A customer opening Studio. |
  | `queued:<job>` | A job being queued. |
  | `job:<job>` | A job waiting for an engine. |
  | `engine:<endpoint>` | An engine call. |
  | `cli:<command>` | A CLI. |

- **`heartbeat_at`** is the controller's last completed tick.
- **`estimates_usd_month`** is each mode's monthly estimate (see "Cost").

## Logs, metrics and alarms

Every tick logs these lines to `/ecs/formy/scheduler`:

```text
StudioPowerHeartbeat 1
StudioPowerEngineShortfall 0
StudioPowerWorkerShortfall 0
StudioPowerEngineCrashes 0
StudioPowerEngines 1
StudioPowerWorkers 4
```

- **`StudioPowerHeartbeat`** shows the tick completed.
- **The shortfalls** are tasks asked for but not running.
- **`StudioPowerEngineCrashes`** counts engine tasks that died since the last
  tick: a failed health check, out of memory, or a task that could not start.
  A scale-in, a deploy or a Spot reclaim never counts.
- **`StudioPowerEngines`** and **`StudioPowerWorkers`** are the counts asked
  for after the tick.

Metric filters turn each line into a metric of the same name in
`Formy/DocumentStudio`, charted on the `formy-document-studio` dashboard. The
scheduler sends a scheduled command's output to `/dev/null`, so these lines
reach the log group only because `api/app/Console/Kernel.php` schedules
`studio:power` with `->appendOutputTo('/proc/1/fd/1')`.

A change is logged as `StudioPower change {"mode", "from", "to", "reason",
"source"}`. A wake logs it from whichever task woke Studio, so look across
the Laravel log groups. In CloudWatch Logs Insights, over `/ecs/formy/api`,
`/ecs/formy/queue`, `/ecs/formy/queue-documents` and `/ecs/formy/scheduler`:

```text
fields @timestamp, @log, @message
| filter @message like /StudioPower (change|engine crashed)|studio\.power\./
| sort @timestamp desc
| limit 200
```

The warnings, by name:

| Warning | Meaning |
|---|---|
| `studio.power.tick_failed` | The tick threw: the exception and message follow. |
| `studio.power.skipped` | The settings could not be read. |
| `studio.power.wake_failed` / `wake_out_of_time` | A wake could not reach ECS in time. The controller catches up within a minute. |
| `studio.power.crash_check_failed` | The crash count could not be read this tick. |
| `studio.power.gate_gave_up` | A job waited 15 minutes for an engine and ran anyway. |
| `studio.power.gate_worker_died` | A worker died under a waiting job, so it failed. |
| `studio.power.apply_failed` | The admin page or `studio:power --set` saved a change but could not apply it. |

### formy-studio-power-controller-down

No completed tick in 10 minutes. In `fixed` nothing changes while the
controller is down. In the other modes Studio still wakes when something needs
it, but nothing scales it back in or puts it to sleep, so it costs more until
the controller is back. The deploy that first created this alarm could set it
off once, before the first tick's lines arrived; it cleared by itself. Check,
in this order:

1. **Is the scheduler running?**
   `aws ecs describe-services --cluster formy-prod --services formy-scheduler`.
   A native entitlement re-seal (Deploy to Production run with
   `reseal: true`) holds the api, queue and scheduler at zero on purpose. The
   alarm then clears once the re-seal restores them.
2. **Is the command failing?** Look for `studio.power.tick_failed` or
   `studio.power.skipped` in `/ecs/formy/scheduler`.
   - An `AccessDenied` from ECS means the task role lost
     `task_app_studio_power` (`infra/terraform/ecs.tf`).
   - A settings or Redis error points at the database or the cache.
3. **Does the scheduler run it at all?** It prints
   `Running ['artisan' studio:power]` every minute. If those lines are there
   but the `StudioPower*` lines are not, the `appendOutputTo` above is gone.

To stop paying for capacity nobody uses while the controller is down, switch
to `fixed`. The admin page applies it itself, without the controller, unless
the cause is the IAM policy, which the page needs too.

### formy-docs-engine-down and formy-queue-documents-down

For 10 minutes the service has run fewer tasks than the switch asks for. Jobs
wait, then fail. The switch asked, and ECS could not start the tasks. Read the
service's events:

```bash
aws ecs describe-services --cluster formy-prod --services formy-docs \
  --query 'services[0].events[:10].[createdAt,message]' --output text
```

Causes include:

- an image that cannot be pulled or does not start
- a failing `/healthz`
- no Fargate capacity, Spot in particular
- a task killed for memory (see `formy-docs-engine-memory-high`)

The worker also waits up to five minutes for pending migrations before it
starts. Switching modes does not help here: the switch is already asking.

### formy-docs-engine-crashed

An engine task died in the last 5 minutes, and the documents it had in flight
failed:

1. The `StudioPower engine crashed` warning in `/ecs/formy/scheduler` names
   the task, its stop code, reason and containers.
2. ECS keeps a stopped task for about an hour:

   ```bash
   aws ecs list-tasks --cluster formy-prod --service-name formy-docs --desired-status STOPPED
   aws ecs describe-tasks --cluster formy-prod --tasks <task-arn> \
     --query 'tasks[0].{stopCode:stopCode,stoppedReason:stoppedReason,containers:containers[].reason}'
   ```

3. The engine's last lines are in `/ecs/formy/docs`.
4. For a task killed for memory, raise `FORMY_DOCS_MEMORY` (see
   `infra/README.md`, "Scaling").

Only the scheduler's tick counts crashes. Saving a mode on the admin page
applies it without counting them, or logging a heartbeat or metric lines, so
every crash reaches this alarm.

### formy-documents-jobs-failing

Check the alarms above first. Then:

- Look for `studio.power.gate_gave_up` in `/ecs/formy/queue-documents`. These
  are jobs that waited 15 minutes for an engine that never answered, which is
  the same cause as an engine-down.
- Look at the job exceptions in Sentry (`server_name formy-queue-documents`).

## While Studio is asleep

- **A customer who opens Studio wakes it.** The page shows a "Studio is
  waking up" banner while the engine starts. An engine call made before the
  engine answers is told that Studio is starting, rather than that the engine
  is unavailable.
- **"Starting" is a 503, and `formy-api-5xx` leaves it out.** The browser
  gets a 503 `studio_starting` with Retry-After and asks again every 15
  seconds, so one wake is several 503s, which the load balancer counts as
  5xx. The API logs one `StudioStartingAnswered` line per such answer, a
  metric filter on `/ecs/formy/api` counts them in `Formy/DocumentStudio`,
  and the alarm subtracts them from the load balancer's count. CloudWatch can
  evaluate a period before all its data is in, so a wake can still trip the
  alarm now and then when the log metric arrives late; look for
  `StudioStartingAnswered` in `/ecs/formy/api` around the alarm before
  treating it as an outage.
- **Jobs wait for the engine.**
  - A documents job, or Proposal Review's check, wakes Studio when it is
    queued.
  - Each job then checks for an engine before it runs. While none is asked
    for, or one started from none has not answered yet, it is put back for 15
    seconds, again and again, for up to 15 minutes.
  - After 15 minutes it runs anyway. If there is still no engine, it fails as
    it would in an outage (`studio.power.gate_gave_up`).
  - A job tried more often than it was put back had a worker die under it, and
    fails then (`studio.power.gate_worker_died`), as it would have with one
    try.
- **How long a queued job keeps.** A job queued while the switch manages
  capacity can be put back for up to 24 hours. A job queued in `fixed` keeps
  its single try, as before the switch.
- **Switching to `fixed` while Studio sleeps.** The deploy's counts are asked
  for at once, but an engine still takes a minute or two to start. Until it
  answers (at most 15 minutes), `fixed` behaves like the other modes: jobs
  wait for it, engine calls say Studio is starting, and the page shows the
  banner. Once the engine has answered, `fixed` changes nothing again.
- **The CLIs wait for the engine.** They wait up to 3 minutes. If no engine
  answers by then, they stop with an error.
- **Once an engine has answered, work goes straight to it**, as in `fixed`.
  Nothing asks its health first, so a health check made slow by busy
  engines never holds work back. A call that then finds no engine asks the
  engine's health: if none answers, the call says Studio is starting and
  wakes it. A page asks again by itself; a job that was already running
  fails, as it would in `fixed`. That is also what happens while a crashed
  engine is replaced. The one exception is when the counts asked for are not
  on record from the last 2½ minutes (the controller is down, or there was no
  tick yet): work then asks the engine's health first, until the next wake
  looks up what runs and records it again.
- **Deploys leave it asleep.** A deploy leaves a sleeping service at zero, on
  the new task definition. The next wake starts the new engine. Production's
  `docs-verify` job skips its probe of the engine while `formy-docs` asks for
  no task, and says so in a notice.
- **Known limit: scale-in and a job that has just started.** Before it removes
  workers, the controller checks under its lock that nothing is queued, held
  or in an engine call. A worker can still take a job in the moment between
  that check and ECS stopping it. That worker gets SIGTERM, finishes the job
  it holds within the 120-second stop timeout, and exits. A job longer than
  that is cut off and fails as it would in a deploy. Steady `fixed` never
  scales in, so use it for long planned runs. ECS task scale-in protection
  would close the gap and is a possible follow-up.

## Emergencies

**Studio is short of capacity, or the switch misbehaves.** Switch to `fixed`
(Admin → Studio power, with a note). Use `always_on` instead if you want
scaling out to continue. The page applies the change at once. Check
`last_change` on the page, or the service's desired count:

```bash
aws ecs describe-services --cluster formy-prod --services formy-docs formy-queue-documents \
  --query 'services[].[serviceName,desiredCount,runningCount,pendingCount]' --output table
```

**The admin page cannot be reached.** Studio is most likely down with the rest
of the app. Restore that first.

If the page alone is broken and you must leave a mode other than `fixed`, run
`studio:power --set=fixed` as a one-off task (see "Status from the command
line"). It is audited and applied at once, like the page.

If no api task can run either, delete the `studio_power` row from the
`settings` table. That means `fixed`. The setting is cached for 60 seconds
and the next tick applies it, so the change lands within about two minutes.
It bypasses the audit log, so record it.

**The switch cannot reach ECS.** That shows as `AccessDenied` or a network
error in `studio.power.tick_failed`. Nothing will undo a manual
`aws ecs update-service --desired-count` then, so set the counts by hand until
the cause is fixed:

```bash
aws ecs update-service --cluster formy-prod --service formy-docs --desired-count 2
aws ecs update-service --cluster formy-prod --service formy-queue-documents --desired-count 4
```

Then switch to `fixed`.

## Adding capacity

- **For good, or for a planned run.** Set the repository variables and
  deploy:
  - `FORMY_DOCS_DESIRED_COUNT` and `FORMY_DOCUMENTS_WORKERS`, which are what
    `fixed` holds
  - `FORMY_DOCS_CPU` and `FORMY_DOCS_MEMORY` for the engine's size

  See `infra/README.md`, "Scaling", for the commands. A change of count rolls
  the api, both queue workers and the scheduler, because their environment
  carries the fixed counts. `fixed` applies the new counts within a minute of
  the new scheduler task starting.
- **Without a deploy.** Switch to `always_on`, or to `auto`. Both scale out
  with queued documents, up to the caps.
- **More than the caps.** Raise `studio_power_max_engines` (at most 4) or
  `studio_power_max_workers` (at most 8) in `infra/terraform/variables.tf`,
  then deploy.
- **Not by hand.** Do not run `aws ecs update-service --desired-count` on
  these two services:
  - In `fixed`, a lowered count is restored within a minute, and a raise is
    removed within a minute once no work is in hand.
  - In the other modes, a raise lasts until Studio has been idle for 10
    minutes, and a count below what the switch wants is restored within a
    minute.

## Cost

These are compute estimates at on-demand ARM64 Fargate list prices in
us-east-1 ($0.03238 per vCPU-hour and $0.00356 per GB-hour, a 730-hour
month), before any scale-out. They use production's sizes since 2026-11-05
(from 2026-10-14 to then the engine was 4 vCPU and 8 GB, at $0.158 an hour):

- engines of 2 vCPU and 4 GB (the defaults), at $0.079 an hour each
- workers of 0.5 vCPU and 2 GB, at $0.023 an hour each
- `FORMY_DOCS_DESIRED_COUNT=2` and `FORMY_DOCUMENTS_WORKERS=4`, so `fixed`
  still takes four documents at once, one per worker

| Mode | Per month | How |
|---|---|---|
| `fixed` | about $183 | 2 engines and 4 workers, 730 hours |
| `always_on` | about $75 | 1 engine and 1 worker, 730 hours |
| `auto` | about $28 | 1 engine and 1 worker for 62.5 hours a week, plus wakes outside hours |
| `off` | $0 | plus the wakes staff and the CLIs cause, and the checks queued before the switch |

Each wake outside hours also costs:

- the time Studio works
- at least 30 idle minutes of one engine and one worker afterwards, about
  $0.05

Each engine added under load costs about $0.08 an hour, and each worker about
$0.02. The admin page computes the same estimates from the sizes actually
deployed (`StudioPower::estimates()`). The switch's metrics and its one extra
alarm add about $1.90 a month in CloudWatch.

## Rollback

1. **Switch to `fixed`.** This is the fast rollback. Capacity returns to the
   repository variables' counts within seconds, nobody is paused, and nothing
   wakes or sleeps.
2. **Revert the backend.** Switch to `fixed` first, and wait until both
   services run the fixed counts. Without the controller nothing changes the
   counts, so a Studio left asleep at the revert would stay asleep.
3. **Revert the infrastructure.** This removes:
   - the environment
   - the IAM policy
   - the metric filters
   - the power alarms, bringing back the task-count alarms and
     `formy-docs-engine-restarted`

   Terraform re-owns the desired counts only if `ignore_changes` is removed
   from both services. The next apply then sets them to the repository
   variables' counts. As long as `ignore_changes` stays, nothing resets them,
   and a count set by hand stays.
