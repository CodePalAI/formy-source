<?php

/*
|--------------------------------------------------------------------------
| AI usage metering
|--------------------------------------------------------------------------
|
| Every request Formy sends to the AI provider leaves one row in
| `ai_usage_events`: its token counts, model, outcome, latency and who it was
| for. Never the prompt, the answer, the files or anything read from them.
| See App\Service\AI\Usage\AiUsageMeter.
|
| `formy:ai-usage-report` (and GET admin/analytics/ai-usage) turns the rows into
| cost per operation; `formy:ai-usage-prune` keeps `retention_days` of them.
|
*/

return [
    'enabled' => (bool) env('AI_USAGE_LOGGING', true),

    // About thirteen months, so one month can be read against the same month
    // a year earlier. A row holds ids and numbers, nothing an author wrote.
    'retention_days' => max(1, (int) env('AI_USAGE_RETENTION_DAYS', 395)),

    // The day boundary the report uses when it groups by day or reads a bare
    // date on the command line.
    'report_timezone' => env('AI_USAGE_REPORT_TIMEZONE', 'Asia/Jerusalem'),

    /*
    | USD per one million tokens, copied from OpenAI's pricing page on the date
    | below. A model, tier or context length the page did not price is left out
    | on purpose: its calls are reported as unpriced rather than guessed at.
    |
    | Rates are for the global API endpoint the completer calls. Regional
    | (data-residency) endpoints add 10% for models released from 5 March 2026,
    | which this table does not include.
    |
    | `cache_write` is the GPT-5.6-and-later charge for writing the prompt cache.
    | The completer sends those models `prompt_cache_options.mode = explicit`
    | with no breakpoint, which writes nothing, so it should stay unused; it is
    | here so a write that does happen is priced rather than missed.
    */
    'pricing' => [
        'version' => '2026-10-24',
        'source' => 'https://developers.openai.com/api/docs/pricing',
        'read_at' => '2026-10-24',

        // "Short context: ≤272K input tokens. Long context: >272K input tokens."
        'long_context_threshold' => 272_000,

        // The `service_tier` a response reports, to the column of the pricing
        // page it is billed under. Priority processing was renamed Fast on
        // 30 July 2026; both names map to it.
        'service_tiers' => [
            'default' => 'standard',
            'standard' => 'standard',
            'flex' => 'flex',
            'priority' => 'fast',
            'fast' => 'fast',
            'ultrafast' => 'ultrafast',
        ],

        'models' => [
            // The authoring model: every form, chat turn, field, formula and
            // document read.
            'gpt-6.1-sol' => [
                'standard' => [
                    'short' => ['input' => 2.00, 'cached_input' => 0.10, 'cache_write' => 2.50, 'output' => 10.00],
                    'long' => ['input' => 4.00, 'cached_input' => 0.20, 'cache_write' => 5.00, 'output' => 15.00],
                ],
                'flex' => [
                    'short' => ['input' => 1.00, 'cached_input' => 0.05, 'cache_write' => 1.25, 'output' => 5.00],
                    'long' => ['input' => 2.00, 'cached_input' => 0.10, 'cache_write' => 2.50, 'output' => 7.50],
                ],
                'fast' => [
                    'short' => ['input' => 4.00, 'cached_input' => 0.20, 'cache_write' => 5.00, 'output' => 20.00],
                    'long' => ['input' => 8.00, 'cached_input' => 0.40, 'cache_write' => 10.00, 'output' => 30.00],
                ],
                'ultrafast' => [
                    'short' => ['input' => 12.00, 'cached_input' => 0.60, 'cache_write' => 15.00, 'output' => 60.00],
                    'long' => ['input' => 24.00, 'cached_input' => 1.20, 'cache_write' => 30.00, 'output' => 90.00],
                ],
            ],

            // The cheaper candidate for guest conversions, not yet in use.
            'gpt-6-luna' => [
                'standard' => [
                    'short' => ['input' => 0.10, 'cached_input' => 0.01, 'cache_write' => 0.125, 'output' => 0.50],
                    'long' => ['input' => 0.20, 'cached_input' => 0.02, 'cache_write' => 0.25, 'output' => 0.75],
                ],
                'flex' => [
                    'short' => ['input' => 0.05, 'cached_input' => 0.005, 'cache_write' => 0.0625, 'output' => 0.25],
                    'long' => ['input' => 0.10, 'cached_input' => 0.01, 'cache_write' => 0.125, 'output' => 0.375],
                ],
                'fast' => [
                    'short' => ['input' => 0.20, 'cached_input' => 0.02, 'cache_write' => 0.25, 'output' => 1.00],
                    'long' => ['input' => 0.40, 'cached_input' => 0.04, 'cache_write' => 0.50, 'output' => 1.50],
                ],
            ],

            // The models Document Studio may ask besides the authoring one
            // (`studio:ai-calls`, its eval's candidates), read from
            // https://developers.openai.com/api/docs/pricing on 2026-10-24.
            // `cache_write` is the page's 30-minute write. None has an
            // Ultrafast row there but gpt-6-astra.
            'gpt-6-sol' => [
                'standard' => [
                    'short' => ['input' => 2.00, 'cached_input' => 0.20, 'cache_write' => 2.50, 'output' => 10.00],
                    'long' => ['input' => 4.00, 'cached_input' => 0.40, 'cache_write' => 5.00, 'output' => 15.00],
                ],
                'flex' => [
                    'short' => ['input' => 1.00, 'cached_input' => 0.10, 'cache_write' => 1.25, 'output' => 5.00],
                    'long' => ['input' => 2.00, 'cached_input' => 0.20, 'cache_write' => 2.50, 'output' => 7.50],
                ],
                'fast' => [
                    'short' => ['input' => 4.00, 'cached_input' => 0.40, 'cache_write' => 5.00, 'output' => 20.00],
                    'long' => ['input' => 8.00, 'cached_input' => 0.80, 'cache_write' => 10.00, 'output' => 30.00],
                ],
            ],
            'gpt-6-astra' => [
                'standard' => [
                    'short' => ['input' => 10.00, 'cached_input' => 1.00, 'cache_write' => 12.50, 'output' => 50.00],
                    'long' => ['input' => 20.00, 'cached_input' => 2.00, 'cache_write' => 25.00, 'output' => 75.00],
                ],
                'flex' => [
                    'short' => ['input' => 5.00, 'cached_input' => 0.50, 'cache_write' => 6.25, 'output' => 25.00],
                    'long' => ['input' => 10.00, 'cached_input' => 1.00, 'cache_write' => 12.50, 'output' => 37.50],
                ],
                'fast' => [
                    'short' => ['input' => 20.00, 'cached_input' => 2.00, 'cache_write' => 25.00, 'output' => 100.00],
                    'long' => ['input' => 40.00, 'cached_input' => 4.00, 'cache_write' => 50.00, 'output' => 150.00],
                ],
                'ultrafast' => [
                    'short' => ['input' => 60.00, 'cached_input' => 6.00, 'cache_write' => 75.00, 'output' => 300.00],
                    'long' => ['input' => 120.00, 'cached_input' => 12.00, 'cache_write' => 150.00, 'output' => 450.00],
                ],
            ],
            // Promotional pricing, "available at least through November 21, 2026" (the page).
            'gpt-5.6-sol' => [
                'standard' => [
                    'short' => ['input' => 4.00, 'cached_input' => 0.40, 'cache_write' => 5.00, 'output' => 20.00],
                    'long' => ['input' => 8.00, 'cached_input' => 0.80, 'cache_write' => 10.00, 'output' => 30.00],
                ],
                'flex' => [
                    'short' => ['input' => 2.00, 'cached_input' => 0.20, 'cache_write' => 2.50, 'output' => 10.00],
                    'long' => ['input' => 4.00, 'cached_input' => 0.40, 'cache_write' => 5.00, 'output' => 15.00],
                ],
                'fast' => [
                    'short' => ['input' => 8.00, 'cached_input' => 0.80, 'cache_write' => 10.00, 'output' => 40.00],
                    'long' => ['input' => 16.00, 'cached_input' => 1.60, 'cache_write' => 20.00, 'output' => 60.00],
                ],
            ],
            'gpt-5.6-terra' => [
                'standard' => [
                    'short' => ['input' => 2.00, 'cached_input' => 0.20, 'cache_write' => 2.50, 'output' => 12.00],
                    'long' => ['input' => 4.00, 'cached_input' => 0.40, 'cache_write' => 5.00, 'output' => 18.00],
                ],
                'flex' => [
                    'short' => ['input' => 1.00, 'cached_input' => 0.10, 'cache_write' => 1.25, 'output' => 6.00],
                    'long' => ['input' => 2.00, 'cached_input' => 0.20, 'cache_write' => 2.50, 'output' => 9.00],
                ],
                'fast' => [
                    'short' => ['input' => 4.00, 'cached_input' => 0.40, 'cache_write' => 5.00, 'output' => 24.00],
                    'long' => ['input' => 8.00, 'cached_input' => 0.80, 'cache_write' => 10.00, 'output' => 36.00],
                ],
            ],
            'gpt-5.6-luna' => [
                'standard' => [
                    'short' => ['input' => 0.20, 'cached_input' => 0.02, 'cache_write' => 0.25, 'output' => 1.20],
                    'long' => ['input' => 0.40, 'cached_input' => 0.04, 'cache_write' => 0.50, 'output' => 1.80],
                ],
                'flex' => [
                    'short' => ['input' => 0.10, 'cached_input' => 0.01, 'cache_write' => 0.125, 'output' => 0.60],
                    'long' => ['input' => 0.20, 'cached_input' => 0.02, 'cache_write' => 0.25, 'output' => 0.90],
                ],
                'fast' => [
                    'short' => ['input' => 0.40, 'cached_input' => 0.04, 'cache_write' => 0.50, 'output' => 2.40],
                    'long' => ['input' => 0.80, 'cached_input' => 0.08, 'cache_write' => 1.00, 'output' => 3.60],
                ],
            ],

            // Template metadata, Studio disambiguation, translation commands.
            'gpt-5.4-mini' => [
                'standard' => ['short' => ['input' => 0.75, 'cached_input' => 0.075, 'output' => 4.50]],
                'flex' => ['short' => ['input' => 0.375, 'cached_input' => 0.0375, 'output' => 2.25]],
                'fast' => ['short' => ['input' => 1.50, 'cached_input' => 0.15, 'output' => 9.00]],
            ],

            // Spam checks.
            'gpt-5.4-nano' => [
                'standard' => ['short' => ['input' => 0.20, 'cached_input' => 0.02, 'output' => 1.25]],
                'flex' => ['short' => ['input' => 0.10, 'cached_input' => 0.01, 'output' => 0.625]],
            ],
        ],
    ],
];
