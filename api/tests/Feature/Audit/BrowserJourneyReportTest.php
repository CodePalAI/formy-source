<?php

use App\Models\AdminAuditLog;
use App\Service\Audit\BrowserJourneyReport;
use App\Service\Audit\CheckoutEvidencePolicy;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;

beforeEach(function () {
    Carbon::setTestNow(Carbon::parse('2026-09-05T12:00:00Z'));
    config([
        'opnform.admin_emails' => [],
        'opnform.moderator_emails' => [],
        'opnform.template_editor_emails' => [],
    ]);
    Queue::fake();
    Http::preventStrayRequests();
});

afterEach(function () {
    Carbon::setTestNow();
});

function journeyFixture(array $overrides = []): AdminAuditLog
{
    $row = new AdminAuditLog();
    $row->forceFill(array_replace([
        'category' => 'navigation', 'action' => 'navigation.page_view',
        'actor_type' => 'guest', 'status' => 'success',
        'session_id' => 'synthetic-browser', 'device' => 'mobile',
        'created_at' => '2026-09-04 10:00:00',
        'meta' => ['path' => '/tools/signature-maker', 'properties' => ['route' => 'tools-signature-maker']],
    ], $overrides))->save();

    return $row;
}

function journeyReport(array $options = []): array
{
    return app(BrowserJourneyReport::class)->report(
        '2026-09-04T00:00:00Z',
        '2026-09-05T00:00:00Z',
        ...$options,
    );
}

it('consumes real local rows through the CLI without mutating or exporting personal fields', function () {
    journeyFixture([
        'ip' => '192.0.2.88', 'user_agent' => 'PRIVATE-USER-AGENT',
        'actor_name' => 'PRIVATE-NAME', 'actor_email' => 'private@business.test',
        'url' => 'https://example.test/tools/signature-maker?private=SECRET',
        'referrer' => 'https://private.test/SECRET',
        'meta' => ['path' => '/tools/signature-maker?SECRET', 'title' => 'PRIVATE-TITLE'],
    ]);
    $before = DB::table('admin_audit_logs')->get()->toJson();
    $exit = Artisan::call('formy:browser-journeys', [
        '--from' => '2026-09-04T00:00:00Z',
        '--to' => '2026-09-05T00:00:00Z',
    ]);
    $json = Artisan::output();
    $report = json_decode($json, true, 512, JSON_THROW_ON_ERROR);
    expect($exit)->toBe(0)
        ->and($report['contract_version'])->toBe('browser-observations-v1')
        ->and($report['entries']['accepted'])->toBe(1)
        ->and($report['entries']['by_path_family'])->toBe(['tools' => 1])
        ->and(DB::table('admin_audit_logs')->get()->toJson())->toBe($before);
    foreach (['PRIVATE', 'SECRET', 'private@', '192.0.2.88', 'synthetic-browser', '/tools/', '"user_agent":', '"actor_id":'] as $private) {
        expect($json)->not->toContain($private);
    }
    Http::assertNothingSent();
});

it('uses raw identity evidence before current eligibility and historic role exclusions', function () {
    $staff = $this->createUser(['email' => 'staff@business.test']);
    $customer = $this->createUser(['email' => 'customer@business.test']);
    config(['opnform.template_editor_emails' => [' STAFF@BUSINESS.TEST ']]);
    journeyFixture();
    journeyFixture(['actor_id' => $staff->id, 'actor_type' => 'user']);
    journeyFixture(['actor_id' => $customer->id, 'actor_type' => 'user']);
    $report = journeyReport();
    expect($report['browser_identity']['multiple_recorded_accounts'])->toBe(1)
        ->and($report['entries']['identity'])->toBe(['anonymous_unassigned' => 1, 'eligible_account_on_row' => 1])
        ->and($report['entries']['excluded_by_first_reason']['current_ineligible_account'])->toBe(1);
});

it('excludes blocked internal historical staff impersonated and deleted actors without losing their evidence', function () {
    $blocked = $this->createUser(['email' => 'blocked@business.test', 'blocked_at' => now()]);
    $internal = $this->createUser(['email' => 'internal@codepal.ai']);
    journeyFixture(['actor_id' => $blocked->id, 'actor_type' => 'user']);
    journeyFixture(['actor_id' => $internal->id, 'actor_type' => 'user']);
    journeyFixture(['actor_type' => 'admin']);
    journeyFixture(['impersonator_id' => 987]);
    journeyFixture(['actor_type' => 'user', 'actor_id' => null]);
    journeyFixture();
    $report = journeyReport();
    expect($report['entries']['accepted'])->toBe(1)
        ->and($report['entries']['excluded_by_first_reason'])->toMatchArray([
            'current_ineligible_account' => 2, 'historical_staff' => 1, 'impersonated' => 1, 'unresolved_actor' => 1,
        ])
        ->and($report['browser_identity']['with_unresolved_actor_evidence'])->toBe(1)
        ->and($report['browser_identity']['with_impersonation_evidence'])->toBe(1);
});

it('reads only supported canonical authoring entries and keeps checkout entries separate from exits', function () {
    $author = $this->createUser(['email' => 'author@business.test']);
    foreach ([
        ['navigation.page_view', '/forms/[form]/edit', ['audit_contract' => 'authoring-v1', 'route' => 'forms-slug-edit', 'phase' => 'enter']],
        ['navigation.page_view', '/forms/[form]/edit', ['audit_contract' => 'authoring-v1', 'route' => 'forms-slug-edit', 'phase' => 'exit']],
        ['navigation.page_view', '/forms/PRIVATE/edit', ['route' => 'forms-slug-edit']],
        ['navigation.page_view', '/forms/[form]/edit', ['audit_contract' => 'authoring-v2', 'route' => 'forms-slug-edit', 'phase' => 'enter']],
        ['checkout.viewed', '/pricing', ['route' => 'pricing']],
        ['navigation.page_view', '/pricing', ['phase' => 'exit']],
    ] as [$action, $path, $properties]) {
        journeyFixture([
            'actor_id' => $author->id, 'actor_type' => 'user',
            'action' => $action, 'meta' => ['path' => $path, 'properties' => $properties],
        ]);
    }
    $report = journeyReport();
    expect($report['entries']['accepted'])->toBe(2)
        ->and($report['entries']['by_contract'])->toBe(['authoring-v1' => 1, 'checkout_view' => 1])
        ->and($report['entries']['excluded_by_first_reason']['exit_sample'])->toBe(2)
        ->and($report['entries']['excluded_by_first_reason']['unsupported_entry'])->toBe(2);
});

it('keeps null geography unknown and reports recorded bot labels without claiming accurate human traffic', function () {
    journeyFixture(['device' => 'bot']);
    journeyFixture(['device' => null, 'country' => null]);
    journeyFixture(['device' => 'desktop', 'country' => 'IL']);
    $report = journeyReport();
    expect($report['entries']['accepted'])->toBe(2)
        ->and($report['entries']['country_coverage'])->toBe(['recorded_code' => 1, 'unknown' => 1])
        ->and($report['entries']['excluded_by_first_reason']['heuristic_bot'])->toBe(1)
        ->and($report['coverage']['vendor_consent'])->toBe('not_recorded_in_audit');
});

function journeyCheckoutMeta(string $path = '/pricing', array $properties = []): array
{
    return [
        'path' => $path, 'reported_by' => 'client',
        'properties' => array_replace([
            'checkout_contract' => CheckoutEvidencePolicy::CONTRACT,
            'attempt_id' => '12345678-1234-4123-8123-123456789012',
        ], $properties),
    ];
}

it('reports actual persisted checkout v1 pricing and return pages through the CLI', function () {
    config([
        'audit.enabled' => true, 'audit.tracking.enabled' => true,
        'audit.categories.billing' => true, 'audit.sample_rates.billing' => 1,
    ]);
    Carbon::setTestNow(Carbon::parse('2026-09-04T10:00:00Z'));
    foreach ([
        ['pricing.viewed', '/pricing', []],
        ['checkout.return_viewed', '/subscriptions/success', ['return_status' => 'success']],
        ['checkout.return_viewed', '/subscriptions/error', ['return_status' => 'error']],
    ] as [$event, $path, $properties]) {
        $this->postJson('/audit/events', [
            'event' => $event, 'url' => $path, 'path' => $path,
            'visitor_id' => 'synthetic-browser',
            'properties' => journeyCheckoutMeta($path, $properties)['properties'],
        ])->assertStatus(202);
    }
    expect(AdminAuditLog::count())->toBe(3);
    Carbon::setTestNow(Carbon::parse('2026-09-05T12:00:00Z'));
    $exit = Artisan::call('formy:browser-journeys', [
        '--from' => '2026-09-04T00:00:00Z', '--to' => '2026-09-05T00:00:00Z',
    ]);
    $json = Artisan::output();
    $report = json_decode($json, true, 512, JSON_THROW_ON_ERROR);
    expect($exit)->toBe(0)
        ->and($report['entries']['accepted'])->toBe(3)
        ->and($report['entries']['by_contract'])->toBe([CheckoutEvidencePolicy::CONTRACT => 3])
        ->and($report['entries']['by_path_family'])->toBe(['marketing' => 1, 'other_or_unknown' => 2])
        ->and($report['observations']['windows_with_report_entries'])->toBe(1)
        ->and($report['entries']['identity']['anonymous_unassigned'])->toBe(3);
    foreach (['attempt_id', '12345678-1234', '/subscriptions/', 'synthetic-browser'] as $private) {
        expect($json)->not->toContain($private);
    }
    Http::assertNothingSent();
});

it('keeps legacy checkout views distinct from recognized v1 page contracts', function () {
    journeyFixture(['action' => 'checkout.viewed', 'meta' => ['path' => '/pricing']]);
    journeyFixture(['action' => 'pricing.viewed', 'meta' => journeyCheckoutMeta('/pricing', ['source_surface' => 'pricing_page'])]);
    $report = journeyReport();
    expect($report['entries']['accepted'])->toBe(2)
        ->and($report['entries']['by_contract'])->toBe([CheckoutEvidencePolicy::CONTRACT => 1, 'checkout_view' => 1]);
});

it('rejects nonpage or unsupported checkout evidence instead of treating it as legacy navigation', function (string $action, array $meta) {
    journeyFixture(['action' => $action, 'meta' => $meta]);
    $report = journeyReport();
    expect($report['entries']['candidate_rows'])->toBe(1)
        ->and($report['entries']['accepted'])->toBe(0)
        ->and($report['entries']['excluded_by_first_reason']['unsupported_entry'])->toBe(1);
})->with([
    ['pricing.viewed', journeyCheckoutMeta('/pricing', ['checkout_contract' => null])],
    ['pricing.viewed', journeyCheckoutMeta('/pricing', ['checkout_contract' => 'checkout-evidence-v2'])],
    ['pricing.viewed', journeyCheckoutMeta('/pricing', ['attempt_id' => null])],
    ['pricing.viewed', journeyCheckoutMeta('/pricing', ['attempt_id' => 'not-an-attempt'])],
    ['pricing.viewed', journeyCheckoutMeta('/pricing', ['source_surface' => 'upgrade_modal'])],
    ['pricing.viewed', journeyCheckoutMeta('/pricing', ['source_surface' => 'home_pricing'])],
    ['pricing.viewed', journeyCheckoutMeta('/pricing', ['gate' => 'subscription_modal'])],
    ['pricing.viewed', journeyCheckoutMeta('/pricing?private=SECRET')],
    ['pricing.viewed', journeyCheckoutMeta('https://example.test/pricing')],
    ['pricing.viewed', journeyCheckoutMeta('/')],
    ['pricing.viewed', journeyCheckoutMeta('/redirect/checkout')],
    ['pricing.viewed', journeyCheckoutMeta('/forms/PRIVATE')],
    ['pricing.viewed', array_replace(journeyCheckoutMeta(), ['reported_by' => null])],
    ['checkout.return_viewed', journeyCheckoutMeta('/subscriptions/success')],
    ['checkout.return_viewed', journeyCheckoutMeta('/subscriptions/success', ['return_status' => 'error'])],
    ['checkout.return_viewed', journeyCheckoutMeta('/subscriptions/error', ['return_status' => 'success'])],
    ['checkout.return_viewed', journeyCheckoutMeta('/subscriptions/error', ['return_status' => 'error', 'source_surface' => 'upgrade_modal'])],
    ['checkout.return_viewed', journeyCheckoutMeta('/redirect/checkout', ['return_status' => 'success'])],
    ['navigation.page_view', journeyCheckoutMeta()],
    ['checkout.viewed', journeyCheckoutMeta()],
]);

it('retains v1 raw excluded actors and history boundaries without assigning their guests', function () {
    $staff = $this->createUser(['email' => 'staff@business.test']);
    $customer = $this->createUser(['email' => 'customer@business.test']);
    config(['opnform.template_editor_emails' => [$staff->email]]);
    journeyFixture(['created_at' => '2026-09-03 23:50:00', 'action' => 'pricing.viewed', 'meta' => journeyCheckoutMeta()]);
    journeyFixture([
        'created_at' => '2026-09-04 00:00:00', 'action' => 'checkout.opened',
        'actor_type' => 'user', 'actor_id' => $staff->id,
        'meta' => journeyCheckoutMeta('/redirect/checkout'),
    ]);
    journeyFixture([
        'created_at' => '2026-09-04 00:05:00', 'action' => 'checkout.return_viewed',
        'actor_type' => 'user', 'actor_id' => $customer->id,
        'meta' => journeyCheckoutMeta('/subscriptions/success', ['return_status' => 'success']),
    ]);
    $report = journeyReport(['historyFrom' => '2026-09-03T23:00:00Z']);
    expect($report['entries']['candidate_rows'])->toBe(1)
        ->and($report['entries']['accepted'])->toBe(1)
        ->and($report['entries']['identity'])->toBe(['anonymous_unassigned' => 0, 'eligible_account_on_row' => 1])
        ->and($report['browser_identity']['multiple_recorded_accounts'])->toBe(1)
        ->and($report['browser_identity']['with_excluded_actor_evidence'])->toBe(1)
        ->and($report['first_observed_entry_families'])->toBe(['marketing' => 1])
        ->and($report['observations']['started_before_report'])->toBe(1);
});

it('uses declared history and a fixed high-water mark without making a lifetime start claim', function () {
    $earliest = journeyFixture(['created_at' => '2026-09-03 23:50:00', 'meta' => ['path' => '/blog/article']]);
    journeyFixture(['created_at' => '2026-09-04 00:05:00']);
    $highWater = AdminAuditLog::max('id');
    journeyFixture(['created_at' => '2026-09-04 00:06:00']);
    $report = journeyReport(['historyFrom' => '2026-09-03T23:00:00Z', 'highWaterId' => $highWater]);
    expect($report['entries']['accepted'])->toBe(1)
        ->and($report['source']['history_rows'])->toBe(2)
        ->and($report['source']['high_water_id'])->toBe($highWater)
        ->and($report['source']['earliest_retained_navigation_at'])->toBe($earliest->created_at->utc()->toIso8601String())
        ->and($report['first_observed_entry_families'])->toBe(['blog' => 1])
        ->and($report['observations']['started_before_report'])->toBe(1)
        ->and($report['coverage']['collection_started_at'])->toBe('unknown');
});

it('fails explicitly when the extraction budget is exceeded', function () {
    journeyFixture();
    journeyFixture();
    journeyReport(['rowLimit' => 1]);
})->throws(InvalidArgumentException::class, 'Audit extraction exceeds the row limit');

it('rejects a future high-water mark instead of allowing the extraction to grow', function () {
    journeyFixture();
    journeyReport(['highWaterId' => AdminAuditLog::max('id') + 1]);
})->throws(InvalidArgumentException::class, 'The source high-water ID cannot exceed');

it('does not count an anonymous private authoring claim as an admitted entry', function () {
    journeyFixture(['meta' => [
        'path' => '/forms/[form]/edit',
        'properties' => ['route' => 'forms-slug-edit', 'audit_contract' => 'authoring-v1', 'phase' => 'enter'],
    ]]);
    expect(journeyReport()['entries']['excluded_by_first_reason']['unsupported_entry'])->toBe(1);
});

it('does not normalize malformed metadata into supported legacy entries', function () {
    journeyFixture(['meta' => ['path' => '/pricing', 'properties' => ['phase' => 0]]]);
    journeyFixture(['meta' => ['path' => '/pricing', 'properties' => ['audit_contract' => false]]]);
    expect(journeyReport()['entries']['accepted'])->toBe(0)
        ->and(journeyReport()['entries']['excluded_by_first_reason']['unsupported_entry'])->toBe(2);
});

it('normalizes offset bounds and excludes entries at the exact upper boundary', function () {
    journeyFixture(['created_at' => '2026-09-04 00:00:00']);
    journeyFixture(['created_at' => '2026-09-05 00:00:00']);
    $report = app(BrowserJourneyReport::class)->report('2026-09-04T03:00:00+03:00', '2026-09-05T03:00:00+03:00');
    expect($report['window']['from'])->toBe('2026-09-04T00:00:00+00:00')
        ->and($report['entries']['accepted'])->toBe(1);
});

it('returns a CLI error without partial JSON when non-entry history exhausts the budget', function () {
    journeyFixture(['action' => 'auth.login']);
    journeyFixture(['action' => 'auth.logout']);
    $exit = Artisan::call('formy:browser-journeys', [
        '--from' => '2026-09-04T00:00:00Z', '--to' => '2026-09-05T00:00:00Z', '--row-limit' => '1',
    ]);
    expect($exit)->toBe(2)
        ->and(Artisan::output())->toContain('Audit extraction exceeds the row limit')
        ->and(Artisan::output())->not->toContain('"contract_version"');
});

it('rejects invalid CLI boundaries and model limits instead of printing a partial report', function (array $options) {
    $exit = Artisan::call('formy:browser-journeys', $options);
    expect($exit)->toBe(2)
        ->and(Artisan::output())->not->toContain('"contract_version"');
})->with([
    [[]],
    [['--from' => '2026-09-04', '--to' => '2026-09-05T00:00:00Z']],
    [['--from' => '2026-02-30T00:00:00Z', '--to' => '2026-09-05T00:00:00Z']],
    [['--from' => '2026-09-04T00:00:00Z', '--to' => '2026-09-06T00:00:00Z']],
    [['--from' => '2026-09-05T00:00:00Z', '--to' => '2026-09-04T00:00:00Z']],
    [['--from' => '2026-09-04T00:00:00Z', '--to' => '2026-09-05T00:00:00Z', '--idle-minutes' => 'bad']],
    [['--from' => '2026-09-04T00:00:00Z', '--to' => '2026-09-05T00:00:00Z', '--row-limit' => '100001']],
]);
