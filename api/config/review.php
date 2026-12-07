<?php

/*
|--------------------------------------------------------------------------
| "עין שנייה" — proposal review
|--------------------------------------------------------------------------
|
| A back office drops signed insurance proposals (PDF); a queued job draws
| the pages with the docs engine (`services.docs_engine`), reads them with a
| vision model, reasons over the whole document, re-checks every "missing"
| claim on a zoomed crop, and writes a verdict with every problem pinned to
| its page. Opened per workspace by `php artisan review:access` (an
| allowlist table, not a flag: no seal input). Contract:
| docs/features/proposal-review.mdx.
|
*/

return [

    /*
    | The queue the review job runs on: `default`, which the shared
    | formy-queue workers take after `mcp-effects` and which never holds
    | Document Studio's work, so a check never runs ahead of the studio
    | (infra/terraform/service_queue.tf). The job sets its own timeout (280 s)
    | and is never retried by the queue.
    */
    'queue' => env('FORMY_REVIEW_QUEUE', 'default'),

    // Private disk for originals and page thumbnails; the default disk when unset.
    'disk' => env('FORMY_REVIEW_DISK'),

    /*
    | Health declarations and ID numbers: kept no longer than this, then
    | `review:purge` deletes the rows and every stored file. A person can
    | delete a document sooner ("מחיקה עכשיו").
    */
    'retention_days' => (int) env('FORMY_REVIEW_RETENTION_DAYS', 30),

    'limits' => [
        'max_file_mb' => (int) env('FORMY_REVIEW_MAX_FILE_MB', 25),
        'max_files_per_upload' => 40,
        // The docs engine refuses a longer proposal (0.5.3.5): never above 12.
        'max_pages' => min(12, (int) env('FORMY_REVIEW_MAX_PAGES', 12)),
        // Documents one workspace may have checked per day — a cost guard,
        // not a product limit (a busy agency checks a few dozen a day).
        'daily_documents' => (int) env('FORMY_REVIEW_DAILY_DOCUMENTS', 400),
    ],

    /*
    | Models. The reading, reasoning and verification calls use the
    | authoring model unless overridden; the overrides exist because the
    | right vision model is settled by measuring it against real proposals
    | (`php artisan review:eval`), not by picking well in advance.
    */
    'model' => env('OPEN_AI_REVIEW_MODEL') ?: \App\Service\AI\Prompts\Prompt::AUTHORING_MODEL,
    'verify_model' => env('OPEN_AI_REVIEW_VERIFY_MODEL'),
    'identify_model' => env('OPEN_AI_REVIEW_IDENTIFY_MODEL'),

    /*
    | OpenAI service tier per stage: `default` (Standard) or `priority`
    | (Fast — about twice the speed at twice the price). The reasoning call
    | sits alone on the critical path, so it runs Fast by default; the page
    | reads run in parallel and stay Standard.
    */
    'service_tier' => [
        'identify' => env('FORMY_REVIEW_TIER_IDENTIFY', 'priority'),
        'read' => env('FORMY_REVIEW_TIER_READ', 'default'),
        'reason' => env('FORMY_REVIEW_TIER_REASON', 'priority'),
        'verify' => env('FORMY_REVIEW_TIER_VERIFY', 'default'),
        // Short answers read after the reasoning, while someone waits: the fast tier.
        'compare' => env('FORMY_REVIEW_TIER_COMPARE', 'priority'),
    ],

    'reasoning_effort' => env('FORMY_REVIEW_REASONING_EFFORT', 'low'),

    // How many model calls one document makes at the same time.
    'concurrency' => (int) env('FORMY_REVIEW_CONCURRENCY', 16),

    /*
    | The reading instructions are the same for every page of every proposal,
    | and the provider serves them from its prompt cache at a twentieth of the
    | price once a request has written them. When they have not been used in
    | the last 25 minutes, a tiny request writes them first and the pages wait
    | for it — at most this long (0 turns the warm-up off).
    */
    'cache_warmup_ms' => (int) env('FORMY_REVIEW_CACHE_WARMUP_MS', 4000),

    'render' => [
        // Pages are read at this resolution: at most 150, the engine's cap for
        // review (it shares its workers with Document Studio). 200 read small
        // ticks beside little circles better (one more required finding of 24
        // in the eval); asking for it needs the engine's cap raised first.
        'dpi' => min(150, (int) env('FORMY_REVIEW_DPI', 150)),
        'quality' => 82,
        'thumb_width' => 160,
        // Drop each page's white margins before it is sent: pixels are billed.
        'trim' => true,
    ],

    /*
    | The docs engine's workers are shared with Document Studio, so a review
    | makes one engine call at a time across every worker: each call holds
    | this lock (released when it ends, expiring by itself after
    | `lock_seconds` should a worker die), and waits for it at most
    | `wait_seconds` before the check fails out loud with a retry.
    */
    'engine' => [
        'lock_seconds' => 40,
        'wait_seconds' => (int) env('FORMY_REVIEW_ENGINE_WAIT', 45),
    ],

    'verify' => [
        'enabled' => (bool) env('FORMY_REVIEW_VERIFY', true),
        // At most this many findings get a zoomed second look per document.
        'max' => (int) env('FORMY_REVIEW_VERIFY_MAX', 10),
        'dpi' => 260,
        // Context around the suspected spot, in 0..1000 page units each side.
        'margin' => 110,
        // A crop is never smaller than this (0..1000 units), so labels around the spot are in it.
        'min_size' => 220,
    ],

    /*
    | A detail said to differ between pages (a name, the agent's name, an ID
    | number, a date) is read again, letter by letter, in each place it is said
    | to appear; code compares the readings (ReviewTranscriptions).
    */
    'compare' => [
        'enabled' => (bool) env('FORMY_REVIEW_COMPARE', true),
        'max' => (int) env('FORMY_REVIEW_COMPARE_MAX', 8),
        'dpi' => 200,
        'margin' => 35,
        // A finding with one place: a wider crop, so the other occurrence on the same page is in it.
        'margin_single' => 140,
        'min_size' => 150,
    ],

    // Per-form overlays (resources/review/rulebooks/overlays): hints only; the
    // general rulebook and the form's own printed instructions are the mechanism.
    'overlays' => (bool) env('FORMY_REVIEW_OVERLAYS', true),

    /*
    | What one document may cost and take before it is reported as over
    | budget in the eval and the logs (it is never cut short for it).
    */
    'budget' => [
        'seconds' => 60,
        'usd' => 0.30,
    ],

    // A job that has not moved for this long is failed by `review:watchdog`.
    'stale_after_minutes' => (int) env('FORMY_REVIEW_STALE_MINUTES', 8),

    /*
    | USD per million tokens at the Standard tier, for the cost recorded with
    | each document (https://developers.openai.com/api/docs/pricing). A tier
    | multiplies them. A model missing here is recorded at the first row.
    */
    'prices' => [
        'gpt-6.1-sol' => ['input' => 2.00, 'cached_input' => 0.10, 'output' => 10.00],
        'gpt-6-sol' => ['input' => 2.00, 'cached_input' => 0.20, 'output' => 10.00],
        'gpt-6-luna' => ['input' => 0.10, 'cached_input' => 0.01, 'output' => 0.50],
        'gpt-6-astra' => ['input' => 10.00, 'cached_input' => 1.00, 'output' => 50.00],
        'gpt-5.6-sol' => ['input' => 4.00, 'cached_input' => 0.40, 'output' => 20.00],
        'gpt-5.6-terra' => ['input' => 2.00, 'cached_input' => 0.20, 'output' => 12.00],
        'gpt-5.6-luna' => ['input' => 0.20, 'cached_input' => 0.02, 'output' => 1.20],
        'gpt-5.4-mini' => ['input' => 0.75, 'cached_input' => 0.075, 'output' => 4.50],
    ],
    'tier_multipliers' => ['default' => 1.0, 'priority' => 2.0, 'fast' => 2.0, 'flex' => 0.5],

    /*
    | Israeli insurers, for naming the carrier as soon as the text layer is
    | read (the model confirms it from the page). General knowledge, not a
    | list of supported forms: an insurer missing here is still checked.
    | `match` entries are compared against the text of the first pages.
    */
    'carriers' => [
        ['key' => 'harel', 'he' => 'הראל', 'match' => ['הראל חברה לביטוח', 'הראל ביטוח', 'harel-group', 'harel.co.il']],
        ['key' => 'migdal', 'he' => 'מגדל', 'match' => ['מגדל חברה לביטוח', 'מגדל ביטוח', 'migdal.co.il']],
        ['key' => 'clal', 'he' => 'כלל ביטוח', 'match' => ['כלל חברה לביטוח', 'כלל ביטוח', 'clalbit', 'clal-ins']],
        ['key' => 'phoenix', 'he' => 'הפניקס', 'match' => ['הפניקס', 'fnx.co.il', 'phoenix']],
        ['key' => 'menora', 'he' => 'מנורה מבטחים', 'match' => ['מנורה מבטחים', 'menoramivt', 'menora']],
        ['key' => 'ayalon', 'he' => 'איילון', 'match' => ['איילון חברה לביטוח', 'איילון ביטוח', 'ayalon-ins', 'ayalon']],
        ['key' => 'hachshara', 'he' => 'הכשרה', 'match' => ['הכשרה חברה לביטוח', 'הכשרה ביטוח', 'hachshara']],
        ['key' => 'libra', 'he' => 'ליברה', 'match' => ['ליברה', 'libra.co.il', 'libra insurance']],
        ['key' => 'aig', 'he' => 'AIG', 'match' => ['AIG ישראל', 'aig.co.il', 'AIG Israel']],
        ['key' => 'direct', 'he' => 'ביטוח ישיר', 'match' => ['ביטוח ישיר', 'idi.co.il', '555.co.il']],
        ['key' => 'shomera', 'he' => 'שומרה', 'match' => ['שומרה חברה לביטוח', 'shomera']],
        ['key' => 'wesure', 'he' => 'ווישור', 'match' => ['ווישור', 'wesure']],
    ],
];
