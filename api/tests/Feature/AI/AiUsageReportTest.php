<?php

use App\Models\AI\AiUsageEvent;
use App\Service\AI\Usage\AiUsageReport;
use Carbon\CarbonImmutable;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Support\Facades\DB;

/*
 * The cost report reads the usage log and nothing else. Totals count only
 * what was priced; the calls that could not be priced, and the calls the
 * provider reported nothing for, are counted beside them rather than hidden.
 */

beforeEach(function () {
    $this->travelTo(CarbonImmutable::parse('2026-10-17T12:00:00Z'));
});

function usageRow(array $attributes = []): void
{
    AiUsageEvent::query()->insert(array_merge([
        'ai_form_completion_id' => null,
        'operation' => 'form',
        'step' => 'GenerateFormPrompt',
        'user_id' => null,
        'workspace_id' => null,
        'plan_tier' => 'free',
        'is_guest' => false,
        'document_units' => null,
        'model' => 'gpt-6.1-sol',
        'model_version' => 'gpt-6.1-sol',
        'service_tier' => 'default',
        'reasoning_effort' => 'low',
        'max_completion_tokens' => 16_000,
        'attempt' => 1,
        'outcome' => 'ok',
        'prompt_tokens' => 10_000,
        'cached_tokens' => 0,
        'cache_write_tokens' => null,
        'completion_tokens' => 2_000,
        'reasoning_tokens' => 500,
        'cost_micros' => 40_000,
        'price_version' => '2026-10-17',
        'request_bytes' => 1_000,
        'duration_ms' => 1_000,
        'provider_request_id' => null,
        'created_at' => '2026-10-10 10:00:00',
    ], $attributes));
}

function usageCompletion(?string $started = null, ?string $finished = null): int
{
    return DB::table('ai_form_completions')->insertGetId([
        'form_prompt' => '',
        'status' => 'completed',
        'type' => 'form',
        'ip' => '127.0.0.1',
        'created_at' => '2026-10-10 10:00:00',
        'updated_at' => '2026-10-10 10:00:00',
        'started_at' => $started,
        'finished_at' => $finished,
    ]);
}

/**
 * A: blueprint and logic pass, $0.05. B: a 3-page read, $0.12, after one
 * rate-limited attempt. C: a model the table cannot price. D: a guest's $0.08.
 * And a spam check, and a row from before the window.
 */
function seedUsage(): array
{
    $a = usageCompletion('2026-10-10 10:00:02', '2026-10-10 10:00:32');
    $b = usageCompletion('2026-10-10 10:00:10', '2026-10-10 10:01:10');
    $c = usageCompletion();
    $d = usageCompletion();

    usageRow(['ai_form_completion_id' => $a, 'cost_micros' => 40_000, 'duration_ms' => 1_000]);
    usageRow(['ai_form_completion_id' => $a, 'step' => 'GenerateFormLogicPrompt', 'cost_micros' => 10_000, 'duration_ms' => 3_000]);
    usageRow(['ai_form_completion_id' => $b, 'document_units' => 3, 'cost_micros' => 120_000, 'prompt_tokens' => 30_000, 'duration_ms' => 9_000]);
    usageRow([
        'ai_form_completion_id' => $b, 'document_units' => 3, 'outcome' => 'rate_limited',
        'prompt_tokens' => null, 'cached_tokens' => null, 'completion_tokens' => null, 'reasoning_tokens' => null,
        'cost_micros' => null, 'price_version' => null, 'duration_ms' => 200,
    ]);
    usageRow(['ai_form_completion_id' => $c, 'model' => 'gpt-9', 'cost_micros' => null, 'price_version' => null]);
    usageRow(['ai_form_completion_id' => $d, 'is_guest' => true, 'plan_tier' => 'guest', 'cost_micros' => 80_000]);
    usageRow(['operation' => 'spam_check_form', 'step' => 'CheckSpamFormPrompt', 'model' => 'gpt-5.4-nano', 'cost_micros' => 300, 'plan_tier' => null]);
    usageRow(['created_at' => '2026-09-01 10:00:00', 'cost_micros' => 999_999]);

    return compact('a', 'b', 'c', 'd');
}

function usageReport(string $groupBy = 'operation', string $guest = 'all'): array
{
    return app(AiUsageReport::class)->report(
        CarbonImmutable::parse('2026-10-01T00:00:00Z'),
        CarbonImmutable::parse('2026-10-17T00:00:00Z'),
        $groupBy,
        $guest,
    );
}

it('totals cost per operation, and counts apart what could not be priced', function () {
    seedUsage();
    $report = usageReport();

    expect($report['totals'])->toMatchArray([
        'calls' => 7,
        'completions' => 4,
        'cost_usd' => 0.2503,
        'unpriced_calls' => 1,
        'calls_without_usage' => 1,
        'completions_with_unpriced_calls' => 1,
    ])->and(array_column($report['groups'], 'key'))->toBe(['form', 'spam_check_form']);

    $form = $report['groups'][0];

    expect($form)->toMatchArray([
        'calls' => 6,
        'completions' => 4,
        'cost_usd' => 0.25,
        'outcomes' => ['ok' => 5, 'rate_limited' => 1],
    ])
        // Per completion: C 0 (unpriced), A 0.05, D 0.08, B 0.12.
        ->and($form['cost_per_completion_usd'])->toBe(['mean' => 0.0625, 'p50' => 0.05, 'p95' => 0.12, 'max' => 0.12])
        ->and($form['call_latency_ms'])->toBe(['p50' => 1_000, 'p95' => 9_000, 'max' => 9_000])
        // Only A and B have a recorded start and finish.
        ->and($form['completion_latency_ms'])->toBe([
            'queue_p50' => 2_000, 'queue_p95' => 10_000,
            'processing_p50' => 30_000, 'processing_p95' => 60_000,
            'total_p50' => 32_000, 'total_p95' => 70_000,
        ])
        ->and($report['groups'][1])->toMatchArray(['calls' => 1, 'completions' => 0, 'cost_usd' => 0.0003, 'cost_per_completion_usd' => null])
        ->and($report['pricing'])->toBe([
            'version' => '2026-10-24',
            'source' => 'https://developers.openai.com/api/docs/pricing',
            'read_at' => '2026-10-24',
        ]);
});

it('splits a completion between the steps it took', function () {
    seedUsage();
    $steps = collect(usageReport('step')['groups'])->keyBy('key');

    expect($steps['GenerateFormPrompt']['completions'])->toBe(4)
        ->and($steps['GenerateFormLogicPrompt'])->toMatchArray(['calls' => 1, 'completions' => 1, 'cost_usd' => 0.01]);
});

it('buckets cost by the pages a completion sent', function () {
    seedUsage();
    $groups = collect(usageReport('units')['groups']);

    expect($groups->pluck('key')->sort()->values()->all())->toBe(['3', 'none'])
        ->and($groups->firstWhere('key', '3'))->toMatchArray(['calls' => 2, 'completions' => 1, 'cost_usd' => 0.12])
        ->and(AiUsageReport::unitsBucket(null))->toBe('none')
        ->and(AiUsageReport::unitsBucket(2))->toBe('2')
        ->and(AiUsageReport::unitsBucket(7))->toBe('4-10')
        ->and(AiUsageReport::unitsBucket(40))->toBe('11+');
});

it('reads guests apart from accounts', function () {
    $ids = seedUsage();

    expect(usageReport(guest: 'only')['totals'])->toMatchArray(['calls' => 1, 'completions' => 1, 'cost_usd' => 0.08])
        ->and(usageReport(guest: 'exclude')['totals'])->toMatchArray(['calls' => 6, 'completions' => 3, 'cost_usd' => 0.1703])
        ->and(collect(usageReport('tier')['groups'])->pluck('key')->sort()->values()->all())->toBe(['free', 'guest', 'none'])
        ->and($ids)->toHaveCount(4);
});

it('groups by day on Israel time', function () {
    usageRow(['created_at' => '2026-10-10 20:59:59', 'cost_micros' => 1_000]);
    usageRow(['created_at' => '2026-10-10 21:00:00', 'cost_micros' => 2_000]);

    expect(collect(usageReport('day')['groups'])->pluck('cost_usd', 'key')->sortKeys()->all())->toBe([
        '2026-10-10' => 0.001,
        '2026-10-11' => 0.002,
    ]);
});

it('refuses a window it cannot answer', function (string $from, string $to, string $groupBy, string $guest) {
    expect(fn () => app(AiUsageReport::class)->report(CarbonImmutable::parse($from), CarbonImmutable::parse($to), $groupBy, $guest))
        ->toThrow(InvalidArgumentException::class);
})->with([
    'backwards' => ['2026-10-17T00:00:00Z', '2026-10-01T00:00:00Z', 'operation', 'all'],
    'empty' => ['2026-10-17T00:00:00Z', '2026-10-17T00:00:00Z', 'operation', 'all'],
    'too long' => ['2025-01-01T00:00:00Z', '2026-10-17T00:00:00Z', 'operation', 'all'],
    'unknown grouping' => ['2026-10-01T00:00:00Z', '2026-10-17T00:00:00Z', 'prompt', 'all'],
    'unknown guest filter' => ['2026-10-01T00:00:00Z', '2026-10-17T00:00:00Z', 'operation', 'some'],
]);

it('prints the same report on the command line, as JSON or a table', function () {
    seedUsage();
    $options = ['--from' => '2026-10-01T00:00:00Z', '--to' => '2026-10-17T00:00:00Z'];

    $this->artisan('formy:ai-usage-report', $options)
        ->expectsOutput(json_encode(usageReport(), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR))
        ->assertSuccessful();

    $this->artisan('formy:ai-usage-report', $options + ['--format' => 'table'])
        ->expectsOutputToContain('spam_check_form')
        ->assertSuccessful();

    // A bare date is midnight in the report timezone.
    $this->artisan('formy:ai-usage-report', ['--from' => '2026-10-01', '--to' => '2026-10-17', '--by' => 'model'])
        ->expectsOutputToContain('"from": "2026-09-30T21:00:00+00:00"')
        ->assertSuccessful();

    $this->artisan('formy:ai-usage-report', $options + ['--by' => 'prompt'])->assertExitCode(2);
    $this->artisan('formy:ai-usage-report', ['--from' => '2026-02-30'])->assertExitCode(2);
    $this->artisan('formy:ai-usage-report', ['--from' => '2026-10-17T00:00:00Z', '--to' => '2026-10-01T00:00:00Z'])->assertExitCode(2);
});

it('serves the report to admins only, never cached', function () {
    seedUsage();
    $url = '/admin/analytics/ai-usage?' . http_build_query(['from' => '2026-10-01T00:00:00Z', 'to' => '2026-10-17T00:00:00Z']);

    $this->getJson($url)->assertUnauthorized();
    $this->actingAs($this->createUser(), 'api')->getJson($url)->assertForbidden();

    $admin = $this->createUser(['email' => 'usage-admin@example.test']);
    config(['opnform.admin_emails' => [$admin->email]]);
    $this->actingAs($admin, 'api');
    $response = $this->getJson($url)->assertSuccessful()
        ->assertJsonPath('totals.calls', 7)
        ->assertJsonPath('groups.0.key', 'form');

    expect($response->headers->get('Cache-Control'))->toContain('no-store');

    $this->getJson($url . '&group_by=units&guest=only')->assertSuccessful()->assertJsonPath('totals.calls', 1);
    $this->getJson('/admin/analytics/ai-usage')->assertUnprocessable()->assertJsonValidationErrors(['from', 'to']);
    $this->getJson($url . '&group_by=prompt')->assertUnprocessable()->assertJsonValidationErrors('group_by');
    $this->getJson('/admin/analytics/ai-usage?' . http_build_query(['from' => '2026-10-17T00:00:00Z', 'to' => '2026-10-01T00:00:00Z']))
        ->assertUnprocessable()->assertJsonValidationErrors('from');
});

it('deletes usage rows past the retention window and keeps the rest', function () {
    usageRow(['created_at' => '2025-09-16 11:59:59']);
    usageRow(['created_at' => '2025-09-17 12:00:01']);
    usageRow(['created_at' => '2026-10-17 11:00:00']);

    $this->artisan('formy:ai-usage-prune', ['--dry-run' => true])
        ->expectsOutput('Would delete 1 AI usage row(s) older than 395 days.')
        ->assertSuccessful();
    expect(AiUsageEvent::count())->toBe(3);

    $this->artisan('formy:ai-usage-prune')->expectsOutput('Deleted 1 AI usage row(s) older than 395 days.')->assertSuccessful();
    expect(AiUsageEvent::count())->toBe(2);

    config(['ai_usage.retention_days' => 30]);
    $this->artisan('formy:ai-usage-prune')->assertSuccessful();
    expect(AiUsageEvent::pluck('created_at')->map->toDateTimeString()->all())->toBe(['2026-10-17 11:00:00']);
});

it('prunes the usage log every night, under the watchdog', function () {
    $events = collect(app(Schedule::class)->events())
        ->filter(fn ($event) => str_contains((string) $event->command, 'formy:ai-usage-prune'));

    expect($events)->toHaveCount(1)
        ->and($events->first()->expression)->toBe('25 3 * * *')
        ->and($events->first()->withoutOverlapping)->toBeTrue();
});
