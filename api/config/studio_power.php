<?php

/*
|--------------------------------------------------------------------------
| Document Studio power switch
|--------------------------------------------------------------------------
|
| Who decides how many docs engines (formy-docs) and documents workers
| (formy-queue-documents) run. The admin screen's switch picks a mode, kept
| in the `settings` table (App\Service\Studio\Power\StudioPowerSettings):
|
|   fixed      the deploy's counts below, as before the switch existed
|   off        customers see Studio paused and Proposal Review refuse new
|              checks; staff and the CLIs still wake it, and it sleeps
|              after the idle window
|   auto       one engine and one worker in business hours, nothing outside
|              them until someone needs it; more under load
|   always_on  one engine and one worker around the clock; more under load
|
| `studio:power` (every minute, in the scheduler) applies the mode through
| the ECS API; anything that needs an engine wakes it on the spot. Without a
| cluster (local, CI, self-hosted) nothing is managed: every mode behaves as
| `fixed` and no AWS call is made.
|
| See docs/studio-power-runbook.md.
|
*/

return [

    'cluster' => env('FORMY_STUDIO_POWER_CLUSTER'),

    'region' => env('FORMY_STUDIO_POWER_REGION', env('AWS_DEFAULT_REGION', 'us-east-1')),

    'engine_service' => env('FORMY_STUDIO_POWER_ENGINE_SERVICE'),

    'worker_service' => env('FORMY_STUDIO_POWER_WORKER_SERVICE'),

    // Where the switch keeps what every task shares: the counts asked for,
    // the last activity, the engine calls in flight, the job gate's records
    // and the scaling lock. Not the default store: every API boot runs
    // `optimize:clear`, which empties it, and each deploy would then forget
    // the activity (and put Studio to sleep) and fail the jobs waiting at the
    // gate. With Redis as the cache, a Redis database of its own
    // (`studio_power` in config/cache.php and config/database.php);
    // otherwise (tests, a file cache) the default store.
    'cache_store' => env('FORMY_STUDIO_POWER_CACHE_STORE', env('CACHE_STORE', 'file') === 'redis' ? 'studio_power' : null),

    // What `fixed` holds: the deploy's own counts (FORMY_DOCS_DESIRED_COUNT
    // and FORMY_DOCUMENTS_WORKERS), passed through by Terraform. Required:
    // without both, nothing is managed, so a missing variable can never
    // scale Studio to a guessed count.
    'fixed' => [
        'engines' => is_numeric(env('FORMY_STUDIO_FIXED_ENGINES')) ? max(0, (int) env('FORMY_STUDIO_FIXED_ENGINES')) : null,
        'workers' => is_numeric(env('FORMY_STUDIO_FIXED_WORKERS')) ? max(0, (int) env('FORMY_STUDIO_FIXED_WORKERS')) : null,
    ],

    // The most the other modes scale out to under load.
    'max' => [
        'engines' => max(1, (int) env('FORMY_STUDIO_MAX_ENGINES', 4)),
        'workers' => max(1, (int) env('FORMY_STUDIO_MAX_WORKERS', 8)),
    ],

    // One task of each, as the task definitions size them. An engine runs
    // floor(cpu / 1024) documents at once (DOCS_ENGINE_WORKERS), and the
    // workers never outnumber what the engines can take.
    'sizes' => [
        'engine_cpu' => max(256, (int) env('FORMY_STUDIO_ENGINE_CPU', 2048)),
        'engine_memory' => max(512, (int) env('FORMY_STUDIO_ENGINE_MEMORY', 4096)),
        'worker_cpu' => max(256, (int) env('FORMY_STUDIO_WORKER_CPU', 512)),
        'worker_memory' => max(512, (int) env('FORMY_STUDIO_WORKER_MEMORY', 2048)),
    ],

    // Queued documents one worker is given before another is started.
    'jobs_per_worker' => 25,

    // When `auto` keeps one engine and one worker up. Days are Carbon's
    // dayOfWeek: 0 is Sunday.
    'business_hours' => [
        'timezone' => 'Asia/Jerusalem',
        'days' => [0, 1, 2, 3, 4],
        'open' => env('FORMY_STUDIO_HOURS_OPEN', '07:15'),
        'close' => env('FORMY_STUDIO_HOURS_CLOSE', '19:45'),
    ],

    // Idle this long, what scaled out goes back to one engine and one worker.
    'cool_down_minutes' => 10,

    // Idle this long outside business hours (or in `off`), Studio sleeps.
    'sleep_after_minutes' => 30,

    // A run in progress (running, previewing, planning) touched this recently
    // counts as demand even between its jobs.
    'active_run_minutes' => 15,

    // One wake per size within this window; the rest find it already asked.
    'wake_debounce_seconds' => 30,

    // A Studio job that finds no engine ready is put back this long, for at
    // most `max_wait_seconds`; after that it runs and fails as an outage did.
    'gate' => [
        'release_seconds' => 15,
        'max_wait_seconds' => 900,
    ],

    // How long a queued Studio job stays runnable once the switch manages
    // capacity (Laravel's retryUntil). Generous: a large run's last document
    // waits behind the rest.
    'job_retry_hours' => 24,

    // `studio:eval` and friends wait this long for an engine they woke.
    'cli_wait_seconds' => 180,

    // AWS SDK limits. A wake runs inside a request, a dispatch or a job and
    // must never hold it up for long; the controller has a minute.
    'aws' => [
        'wake' => ['connect_timeout' => 2, 'timeout' => 5, 'retries' => 1],
        'controller' => ['connect_timeout' => 3, 'timeout' => 10, 'retries' => 2],
    ],

    // On-demand Fargate (Linux/ARM, us-east-1) list prices, for the admin
    // screen's monthly estimates only.
    'prices' => [
        'vcpu_hour' => 0.03238,
        'gb_hour' => 0.00356,
    ],

];
