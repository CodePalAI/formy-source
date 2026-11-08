<?php

use App\Models\Enterprise\EnterpriseContract;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Enterprise\EnterpriseAiQuota;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\Enterprise\EnterpriseHoursBank;
use App\Service\Enterprise\EnterpriseMessagingQuota;
use Carbon\CarbonImmutable;
use Illuminate\Testing\TestResponse;
use Tests\Support\EnterpriseFixtures;

/**
 * The customer's own usage page, its breakdown and its CSV export. Every
 * member of a covered workspace sees the pool's totals; a workspace admin
 * also sees who used it inside their own workspace; the organisation's admin
 * sees all of it, by workspace too. Anyone else learns nothing, and a
 * workspace no contract covers says so with `enterprise: null`.
 */
beforeEach(function () {
    $this->travelTo(CarbonImmutable::parse('2026-05-10 06:00:00', 'UTC'));

    $this->customer = EnterpriseFixtures::customer(['name' => 'רשות הדוגמה']);
    $this->contract = EnterpriseFixtures::activeContract($this->customer, [], now()->subMonths(2));

    $this->firstAdmin = $this->createUser(['name' => 'מנהלת הרווחה']);
    $this->first = usageApiWorkspace('לשכת הרווחה', $this->firstAdmin);
    $this->secondAdmin = $this->createUser(['name' => 'מנהל ההנדסה']);
    $this->second = usageApiWorkspace('לשכת ההנדסה', $this->secondAdmin);

    $this->member = $this->createUser(['name' => 'חבר צוות']);
    EnterpriseFixtures::addMember($this->first, $this->member);
    $this->viewer = $this->createUser(['name' => 'צופה בלבד']);
    EnterpriseFixtures::addMember($this->first, $this->viewer, 'readonly');
    // An engineer whose name a spreadsheet would read as a formula.
    $this->engineer = $this->createUser(['name' => '=SUM(A1:A9)']);
    EnterpriseFixtures::addMember($this->second, $this->engineer);

    // The organisation's admin: a plain member of the first workspace, and
    // of no other.
    $this->orgAdmin = $this->createUser(['name' => 'מנהלת הארגון']);
    EnterpriseFixtures::customerAdmin($this->customer, $this->orgAdmin);
    EnterpriseFixtures::addMember($this->first, $this->orgAdmin);

    // Someone else entirely, with a workspace no contract covers.
    $this->outsider = $this->createUser(['name' => 'אורח']);
    $this->unlinked = $this->createUserWorkspace($this->outsider);

    // Yesterday: four AI requests charged and one given back, then a text message.
    $ai = app(EnterpriseAiQuota::class);
    foreach ([
        ['07:00', $this->first, $this->member, EnterpriseAiQuota::OP_FORM_GENERATE, 'usage:1'],
        ['07:05', $this->first, $this->firstAdmin, EnterpriseAiQuota::OP_FORM_CHAT, 'usage:2'],
        ['07:10', $this->first, $this->member, EnterpriseAiQuota::OP_STUDIO_RUN, 'usage:3'],
        ['07:15', $this->second, $this->secondAdmin, EnterpriseAiQuota::OP_STUDIO_CHAT, 'usage:4'],
        ['07:20', $this->second, $this->engineer, EnterpriseAiQuota::OP_STUDIO_DESCRIBE, 'usage:5'],
    ] as [$time, $workspace, $user, $operation, $key]) {
        $this->travelTo(CarbonImmutable::parse('2026-05-09 ' . $time . ':00', 'UTC'));
        expect($ai->chargeOperation($workspace, $user, $operation, $key))->not->toBeNull();
    }
    $ai->refund('usage:3', 'model_failed');

    $this->travelTo(CarbonImmutable::parse('2026-05-09 07:25:00', 'UTC'));
    expect(app(EnterpriseMessagingQuota::class)->reserve($this->first, ['channel' => 'sms', 'purpose' => 'otp']))->not->toBeNull();

    $this->travelTo(CarbonImmutable::parse('2026-05-10 06:00:00', 'UTC'));
});

afterEach(function () {
    $this->travelBack();
});

/** A workspace of the organisation's, named `$name`, with `$admin` as its admin. */
function usageApiWorkspace(string $name, User $admin): Workspace
{
    $test = test();
    $workspace = $test->createUserWorkspace($admin);
    $workspace->forceFill(['name' => $name])->save();
    EnterpriseFixtures::link($test->customer, $workspace, $admin);

    return $workspace->fresh();
}

/** One of the usage endpoints (`usage`, `usage.breakdown`, `usage.export`) for a workspace, as `$viewer`. */
function usageApiGet(User $viewer, string $endpoint, Workspace $workspace, array $query = []): TestResponse
{
    test()->actingAs($viewer);

    return test()->getJson(route('open.workspaces.enterprise.' . $endpoint, ['workspace' => $workspace->id] + $query));
}

/**
 * Breakdown rows keyed by their key and sorted, without the key itself.
 *
 * @param  list<array<string, mixed>>  $rows
 */
function usageApiRows(array $rows): array
{
    $keyed = [];
    foreach ($rows as $row) {
        $keyed[$row['key']] = array_diff_key($row, ['key' => true]);
    }
    ksort($keyed);

    return $keyed;
}

/** The CSV's rows, header first, after checking and removing the BOM Excel needs for Hebrew. */
function usageApiCsv(TestResponse $response): array
{
    $body = $response->streamedContent();
    expect(substr($body, 0, 3))->toBe("\xEF\xBB\xBF");

    return array_map(
        fn (string $line) => str_getcsv($line, ',', '"', '\\'),
        preg_split('/\r?\n/', rtrim(substr($body, 3), "\r\n")),
    );
}

/** The CSV's header row. */
function usageApiCsvHeader(bool $withEmail): array
{
    return array_values(array_filter([
        __('enterprise.csv.date'),
        __('enterprise.csv.operation'),
        __('enterprise.csv.units'),
        __('enterprise.csv.status'),
        __('enterprise.csv.user'),
        $withEmail ? __('enterprise.csv.email') : null,
        __('enterprise.csv.workspace'),
    ]));
}

it('shows every member the pool\'s totals, and no one but admins who used it', function () {
    foreach ([$this->member, $this->viewer] as $user) {
        $enterprise = usageApiGet($user, 'usage', $this->first)->assertOk()->json('enterprise');

        expect($enterprise['ai']['used'])->toBe(6)
            ->and($enterprise['messages']['used'])->toBe(1)
            ->and($enterprise['customer'])->toBe(['name' => 'רשות הדוגמה'])
            ->and($enterprise['is_customer_admin'])->toBeFalse()
            ->and($enterprise['can_see_breakdown'])->toBeFalse()
            ->and($enterprise['breakdown_scope'])->toBeNull();

        usageApiGet($user, 'usage.breakdown', $this->first, ['by' => 'user'])->assertForbidden();
        usageApiGet($user, 'usage.breakdown', $this->first, ['by' => 'workspace'])->assertForbidden();
        usageApiGet($user, 'usage.export', $this->first)->assertForbidden();
    }
});

it('shows a workspace admin who used the pool inside their own workspace, and only there', function () {
    $enterprise = usageApiGet($this->firstAdmin, 'usage', $this->first)->assertOk()->json('enterprise');
    expect($enterprise['is_customer_admin'])->toBeFalse()
        ->and($enterprise['can_see_breakdown'])->toBeTrue()
        ->and($enterprise['breakdown_scope'])->toBe('workspace')
        ->and($enterprise['ai']['used'])->toBe(6);

    $byUser = usageApiGet($this->firstAdmin, 'usage.breakdown', $this->first, ['by' => 'user'])->assertOk();
    expect($byUser->json('scope'))->toBe('workspace')
        ->and($byUser->json('metric'))->toBe(EnterpriseContract::METRIC_AI)
        ->and($byUser->json('by'))->toBe('user')
        // The refunded run is not counted.
        ->and(usageApiRows($byUser->json('data')))->toBe(usageApiRows([
            ['key' => $this->member->id, 'label' => 'חבר צוות', 'units' => 3, 'count' => 1],
            ['key' => $this->firstAdmin->id, 'label' => 'מנהלת הרווחה', 'units' => 1, 'count' => 1],
        ]));

    expect(usageApiGet($this->firstAdmin, 'usage.breakdown', $this->first, ['by' => 'workspace'])->assertOk()->json('data'))
        ->toBe([['key' => $this->first->id, 'label' => 'לשכת הרווחה', 'units' => 4, 'count' => 2]]);

    // The other workspace's admin sees theirs, and only theirs.
    expect(usageApiRows(usageApiGet($this->secondAdmin, 'usage.breakdown', $this->second, ['by' => 'user'])->assertOk()->json('data')))
        ->toBe(usageApiRows([
            ['key' => $this->secondAdmin->id, 'label' => 'מנהל ההנדסה', 'units' => 1, 'count' => 1],
            ['key' => $this->engineer->id, 'label' => '=SUM(A1:A9)', 'units' => 1, 'count' => 1],
        ]));

    // Admin of one workspace, stranger to the other.
    usageApiGet($this->firstAdmin, 'usage', $this->second)->assertForbidden();
    usageApiGet($this->firstAdmin, 'usage.breakdown', $this->second, ['by' => 'user'])->assertForbidden();
    usageApiGet($this->firstAdmin, 'usage.export', $this->second)->assertForbidden();
});

it('shows the organisation\'s admin all of it, by workspace too, from a workspace they are a plain member of', function () {
    $enterprise = usageApiGet($this->orgAdmin, 'usage', $this->first)->assertOk()->json('enterprise');
    expect($enterprise['is_customer_admin'])->toBeTrue()
        ->and($enterprise['can_see_breakdown'])->toBeTrue()
        ->and($enterprise['breakdown_scope'])->toBe('customer');

    $byWorkspace = usageApiGet($this->orgAdmin, 'usage.breakdown', $this->first, ['by' => 'workspace'])->assertOk();
    expect($byWorkspace->json('scope'))->toBe('customer')
        ->and(usageApiRows($byWorkspace->json('data')))->toBe(usageApiRows([
            ['key' => $this->first->id, 'label' => 'לשכת הרווחה', 'units' => 4, 'count' => 2],
            ['key' => $this->second->id, 'label' => 'לשכת ההנדסה', 'units' => 2, 'count' => 2],
        ]));

    expect(usageApiRows(usageApiGet($this->orgAdmin, 'usage.breakdown', $this->first, ['by' => 'user'])->assertOk()->json('data')))
        ->toBe(usageApiRows([
            ['key' => $this->member->id, 'label' => 'חבר צוות', 'units' => 3, 'count' => 1],
            ['key' => $this->firstAdmin->id, 'label' => 'מנהלת הרווחה', 'units' => 1, 'count' => 1],
            ['key' => $this->secondAdmin->id, 'label' => 'מנהל ההנדסה', 'units' => 1, 'count' => 1],
            ['key' => $this->engineer->id, 'label' => '=SUM(A1:A9)', 'units' => 1, 'count' => 1],
        ]));

    $label = fn (string $operation) => __('enterprise.operations.' . $operation);
    expect(usageApiRows(usageApiGet($this->orgAdmin, 'usage.breakdown', $this->first, ['by' => 'operation'])->assertOk()->json('data')))
        ->toBe(usageApiRows([
            ['key' => 'form_generate', 'label' => $label('form_generate'), 'units' => 3, 'count' => 1],
            ['key' => 'form_chat', 'label' => $label('form_chat'), 'units' => 1, 'count' => 1],
            ['key' => 'studio_chat', 'label' => $label('studio_chat'), 'units' => 1, 'count' => 1],
            ['key' => 'studio_describe', 'label' => $label('studio_describe'), 'units' => 1, 'count' => 1],
        ]));

    expect(usageApiGet($this->orgAdmin, 'usage.breakdown', $this->first, ['by' => 'month'])->assertOk()->json('data'))
        ->toBe([['key' => '2026-05', 'label' => '2026-05', 'units' => 6, 'count' => 4]]);

    // The text messages' pool, by the same views.
    $messages = usageApiGet($this->orgAdmin, 'usage.breakdown', $this->first, ['by' => 'operation', 'metric' => 'messages'])->assertOk();
    expect($messages->json('metric'))->toBe(EnterpriseContract::METRIC_MESSAGES)
        ->and($messages->json('data'))->toBe([['key' => 'sms', 'label' => __('enterprise.operations.message_sms'), 'units' => 1, 'count' => 1]])
        ->and(usageApiGet($this->orgAdmin, 'usage.breakdown', $this->first, ['by' => 'workspace', 'metric' => 'messages'])->assertOk()->json('data'))
        ->toBe([['key' => $this->first->id, 'label' => 'לשכת הרווחה', 'units' => 1, 'count' => 1]]);

    // Only the dimensions and metrics there are.
    usageApiGet($this->orgAdmin, 'usage.breakdown', $this->first)->assertUnprocessable()->assertJsonValidationErrors('by');
    usageApiGet($this->orgAdmin, 'usage.breakdown', $this->first, ['by' => 'colour'])->assertUnprocessable()->assertJsonValidationErrors('by');
    usageApiGet($this->orgAdmin, 'usage.breakdown', $this->first, ['by' => 'user', 'metric' => 'hours'])->assertUnprocessable()->assertJsonValidationErrors('metric');

    // Being the organisation's admin opens no workspace they are not a member of.
    usageApiGet($this->orgAdmin, 'usage', $this->second)->assertForbidden();
    usageApiGet($this->orgAdmin, 'usage.breakdown', $this->second, ['by' => 'workspace'])->assertForbidden();
    usageApiGet($this->orgAdmin, 'usage.export', $this->second)->assertForbidden();
});

it('tells someone outside the workspace nothing', function () {
    // Read as text, the way it would leak: Hebrew decoded, not \u-escaped.
    $text = fn (TestResponse $response) => json_encode($response->json(), JSON_UNESCAPED_UNICODE);
    // What a member is told, so the check below is known to look in the right place.
    expect($text(usageApiGet($this->member, 'usage', $this->first)))->toContain('רשות הדוגמה');

    foreach ([
        usageApiGet($this->outsider, 'usage', $this->first),
        usageApiGet($this->outsider, 'usage.breakdown', $this->first, ['by' => 'workspace']),
        usageApiGet($this->outsider, 'usage.export', $this->first),
    ] as $response) {
        $response->assertForbidden()->assertJsonMissingPath('enterprise')->assertJsonMissingPath('data');
        expect($text($response))->not->toContain('רשות הדוגמה')
            ->not->toContain('לשכת')
            ->not->toContain('חבר צוות')
            ->not->toContain('ai_units');
    }
});

it('answers enterprise: null for a workspace no contract covers, and has no breakdown or export for it', function () {
    usageApiGet($this->outsider, 'usage', $this->unlinked)->assertOk()->assertExactJson(['enterprise' => null]);
    usageApiGet($this->outsider, 'usage.breakdown', $this->unlinked, ['by' => 'user'])->assertNotFound();
    usageApiGet($this->outsider, 'usage.export', $this->unlinked)->assertNotFound();

    // Not even to the organisation's admin, once the workspace is theirs to look at.
    EnterpriseFixtures::addMember($this->unlinked, $this->orgAdmin, 'admin');
    usageApiGet($this->orgAdmin, 'usage', $this->unlinked)->assertOk()->assertExactJson(['enterprise' => null]);
    usageApiGet($this->orgAdmin, 'usage.breakdown', $this->unlinked, ['by' => 'workspace'])->assertNotFound();
    usageApiGet($this->orgAdmin, 'usage.export', $this->unlinked)->assertNotFound();
});

it('exports the ledger as CSV to the same people, as far as they can see, in Israel time', function () {
    $label = fn (string $operation) => __('enterprise.operations.' . $operation);
    $charged = __('enterprise.csv.charged');
    $refunded = __('enterprise.csv.refunded');

    // The organisation's admin: every workspace, every row, with emails.
    $export = usageApiGet($this->orgAdmin, 'usage.export', $this->first)->assertOk()->assertDownload('formy-usage-ai-units-2026-05-10.csv');
    expect($export->headers->get('Content-Type'))->toContain('text/csv')
        ->and($export->headers->get('Cache-Control'))->toContain('no-store')
        ->and(usageApiCsv($export))->toBe([
            usageApiCsvHeader(withEmail: true),
            ['2026-05-09 10:00', $label('form_generate'), '3', $charged, 'חבר צוות', $this->member->email, 'לשכת הרווחה'],
            ['2026-05-09 10:05', $label('form_chat'), '1', $charged, 'מנהלת הרווחה', $this->firstAdmin->email, 'לשכת הרווחה'],
            ['2026-05-09 10:10', $label('studio_run'), '1', $refunded, 'חבר צוות', $this->member->email, 'לשכת הרווחה'],
            ['2026-05-09 10:15', $label('studio_chat'), '1', $charged, 'מנהל ההנדסה', $this->secondAdmin->email, 'לשכת ההנדסה'],
            // A name a spreadsheet would run as a formula is kept as text.
            ['2026-05-09 10:20', $label('studio_describe'), '1', $charged, "'=SUM(A1:A9)", $this->engineer->email, 'לשכת ההנדסה'],
        ]);

    // A workspace admin: their own workspace's rows, without emails.
    expect(usageApiCsv(usageApiGet($this->firstAdmin, 'usage.export', $this->first)->assertOk()))->toBe([
        usageApiCsvHeader(withEmail: false),
        ['2026-05-09 10:00', $label('form_generate'), '3', $charged, 'חבר צוות', 'לשכת הרווחה'],
        ['2026-05-09 10:05', $label('form_chat'), '1', $charged, 'מנהלת הרווחה', 'לשכת הרווחה'],
        ['2026-05-09 10:10', $label('studio_run'), '1', $refunded, 'חבר צוות', 'לשכת הרווחה'],
    ])->and(usageApiCsv(usageApiGet($this->secondAdmin, 'usage.export', $this->second)->assertOk()))->toBe([
        usageApiCsvHeader(withEmail: false),
        ['2026-05-09 10:15', $label('studio_chat'), '1', $charged, 'מנהל ההנדסה', 'לשכת ההנדסה'],
        ['2026-05-09 10:20', $label('studio_describe'), '1', $charged, "'=SUM(A1:A9)", 'לשכת ההנדסה'],
    ]);

    // The text messages' ledger, on its own.
    $messages = usageApiGet($this->orgAdmin, 'usage.export', $this->first, ['metric' => 'messages'])->assertOk()->assertDownload('formy-usage-messages-2026-05-10.csv');
    expect(usageApiCsv($messages))->toBe([
        usageApiCsvHeader(withEmail: true),
        ['2026-05-09 10:25', __('enterprise.operations.message_sms'), '1', $charged, '', '', 'לשכת הרווחה'],
    ]);
});

it('keeps hours hidden for legacy customers and all non-customer-admin members', function () {
    foreach ([$this->member, $this->viewer, $this->firstAdmin, $this->orgAdmin] as $viewer) {
        expect(usageApiGet($viewer, 'usage', $this->first)->assertOk()->json('enterprise'))->not->toHaveKey('hours');
    }
    $this->contract->forceFill([
        'readiness_version' => EnterpriseContract::READINESS_VERSION,
        'quotas' => array_replace($this->contract->quotas, ['support_hours' => 12]),
    ])->save();
    app(EnterpriseContracts::class)->forgetAll();
    foreach ([
        ['feature', 'bank', 40], ['support', 'support', 4], ['feature', 'overage', 2],
    ] as [$category, $allocation, $halfHours]) {
        $this->contract->hoursEntries()->create([
            'title' => 'Synthetic approved work', 'category' => $category, 'deduct_from' => $allocation,
            'status' => 'done', 'accounting_version' => 2, 'actual_half_hours' => $halfHours,
            'approved_half_hours' => $halfHours, 'approved_hour_rate_agorot' => 35000, 'completed_at' => now(),
        ]);
    }
    expect(app(EnterpriseHoursBank::class)->summary($this->contract)['overage_agorot'])->toBe(35000);
    foreach ([$this->member, $this->viewer, $this->firstAdmin] as $viewer) {
        expect(usageApiGet($viewer, 'usage', $this->first)->assertOk()->json('enterprise'))->not->toHaveKey('hours');
    }
    $hours = usageApiGet($this->orgAdmin, 'usage', $this->first)->assertOk()->json('enterprise.hours');
    expect($hours)->toEqual([
        'bank_hours' => 20, 'used_hours' => 20, 'remaining_hours' => 0, 'committed_hours' => 0,
        'overage_hours' => 1, 'overage_committed_hours' => 0, 'free_hours' => 0,
        'support_hours' => 12, 'support_used_hours' => 2, 'support_remaining_hours' => 10, 'support_committed_hours' => 0,
    ]);
});

it('describes the contract, both meters and the weights in the shape the usage page reads', function () {
    $enterprise = usageApiGet($this->member, 'usage', $this->first)->assertOk()->json('enterprise');

    expect(array_keys($enterprise))->toEqualCanonicalizing([
        'contract', 'ai', 'messages', 'weights', 'document_conversion', 'alert_level', 'customer', 'is_customer_admin', 'can_see_breakdown', 'breakdown_scope',
    ]);

    // A year from 10 March 2026, then 14 days of grace and 30 to export.
    expect($enterprise['contract'])->toEqual([
        'id' => $this->contract->id,
        'phase' => 'active',
        'starts_at' => '2026-03-10T06:00:00+00:00',
        'ends_at' => '2027-03-10T06:00:00+00:00',
        'grace_ends_at' => '2027-03-24T06:00:00+00:00',
        'export_ends_at' => '2027-04-23T06:00:00+00:00',
        'period_start' => '2026-03-10T06:00:00+00:00',
        'period_end' => '2027-03-10T06:00:00+00:00',
        'days_left' => 304,
    ]);

    expect($enterprise['ai'])
        ->toHaveKeys(['used', 'limit', 'remaining', 'percent', 'paused', 'paused_manually', 'overage_policy', 'pack_units', 'level', 'period_end'])
        ->toMatchArray([
            'metric' => EnterpriseContract::METRIC_AI,
            'limited' => true,
            'quota' => 5000,
            'granted' => 0,
            'limit' => 5000,
            'used' => 6,
            'remaining' => 4994,
            'overage' => 0,
            'percent' => 0.1,
            'period_start' => '2026-03-10T06:00:00+00:00',
            'period_end' => '2027-03-10T06:00:00+00:00',
            'paused' => false,
            'paused_manually' => false,
            'overage_policy' => EnterpriseContract::OVERAGE_PAUSE,
            'pack_units' => 1000,
            'level' => 'ok',
        ]);

    expect($enterprise['messages'])
        ->toHaveKeys(['used', 'limit', 'remaining', 'percent', 'level', 'period_end'])
        ->toMatchArray([
            'metric' => EnterpriseContract::METRIC_MESSAGES,
            'limit' => 6000,
            'used' => 1,
            'remaining' => 5999,
            'level' => 'ok',
            'period_end' => '2027-03-10T06:00:00+00:00',
        ]);

    $weights = config('enterprise.ai_weights');
    $label = fn (string $operation) => __('enterprise.operations.' . $operation);
    $operations = ['studio_chat', 'studio_run', 'studio_describe', 'studio_generate_first', 'studio_generate_followup', 'form_generate', 'form_chat_first', 'form_chat', 'form_fields', 'form_formula'];
    expect($enterprise['weights'])->toBe([
        ...array_map(fn (string $operation) => ['operation' => $operation, 'units' => $weights[$operation], 'label' => $label($operation)], $operations),
        [
            'operation' => 'document',
            'units' => $weights['document_base'],
            'included_pages' => $weights['document_included_pages'],
            'extra_page_units' => $weights['document_extra_page'],
            'label' => $label('document'),
        ],
    ]);

    expect($enterprise['alert_level'])->toBe('ok')
        ->and($enterprise['customer'])->toBe(['name' => 'רשות הדוגמה']);
});

it('keeps the usage page through the export window, and has nothing to say once the contract closes', function () {
    $this->travelTo($this->contract->graceEndsAt()->addHour());

    expect(usageApiGet($this->member, 'usage', $this->first)->assertOk()->json('enterprise.contract.phase'))->toBe(EnterpriseContract::PHASE_EXPORT_ONLY);
    expect(usageApiGet($this->orgAdmin, 'usage.breakdown', $this->first, ['by' => 'workspace'])->assertOk()->json('data'))->toHaveCount(2);
    expect(usageApiCsv(usageApiGet($this->orgAdmin, 'usage.export', $this->first)->assertOk()))->toHaveCount(1 + 5);

    $this->travelTo($this->contract->exportEndsAt()->addHour());

    usageApiGet($this->member, 'usage', $this->first)->assertOk()->assertExactJson(['enterprise' => null]);
    usageApiGet($this->orgAdmin, 'usage.breakdown', $this->first, ['by' => 'workspace'])->assertNotFound();
    usageApiGet($this->orgAdmin, 'usage.export', $this->first)->assertNotFound();
});
