<?php

/*
 * Synthetic report fixtures only; lowered cohort floors here are never
 * publication settings. No fixture is evidence about a real customer.
 */

use App\Models\AdminAuditLog;
use App\Models\Billing\Subscription;
use App\Models\Enterprise\EnterpriseCustomer;
use App\Models\Forms\Form;
use App\Models\Template;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Enterprise\EnterpriseLinks;
use App\Service\Reports\SigningReportDataset;
use Carbon\CarbonImmutable;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

function statisticsExclusionOwner(): User
{
    return test()->createUser(['email' => 'owner-' . Str::uuid() . '@statistics-fixture.invalid']);
}

function statisticsExclusionCustomer(): EnterpriseCustomer
{
    return EnterpriseCustomer::query()->create([
        'slug' => 'statistics-fixture-' . Str::lower(Str::random(8)),
        'name' => 'Synthetic organisation',
    ]);
}

function statisticsExclusionSubscription(User $owner, string $type = 'enterprise'): int
{
    return DB::table('subscriptions')->insertGetId([
        'billable_type' => $owner->getMorphClass(),
        'billable_id' => $owner->id,
        'type' => $type,
        'paddle_id' => 'statistics-fixture-' . Str::uuid(),
        'status' => 'active',
        'created_at' => now(),
        'updated_at' => now(),
    ]);
}

function statisticsExclusionActivity(Workspace $workspace, User $owner, string $template = 'statistics-fixture-template'): Form
{
    $form = test()->createForm($owner, $workspace);
    $submission = [
        'form_id' => $form->id,
        'data' => '{}',
        'status' => 'completed',
        'created_at' => '2026-12-15 10:00:00',
        'updated_at' => '2026-12-15 12:00:00',
    ];
    DB::table('form_submissions')->insert([
        ...$submission,
        'public_id' => (string) Str::uuid(),
        'is_signed' => true,
        'meta' => json_encode(['signature_evidence' => [
            'signed_at' => '2026-12-15T10:00:00Z',
            'user_agent' => 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Version/17.5 Mobile/15E148 Safari/604.1',
        ]]),
    ]);
    $round = DB::table('form_submissions')->insertGetId([
        ...$submission,
        'public_id' => (string) Str::uuid(),
        'is_signed' => false,
        'routing_status' => 'completed',
        'routing_started_at' => '2026-12-15 10:00:00',
        'routing_completed_at' => '2026-12-15 12:00:00',
    ]);
    DB::table('form_submission_participants')->insert([
        'form_submission_id' => $round,
        'routing_order' => 1,
        'action' => 'sign',
        'status' => 'completed',
        'decision' => 'approved',
        'signature_kind' => 'typed',
        'email' => 'synthetic-signer@statistics-fixture.invalid',
        'invited_at' => '2026-12-15 11:00:00',
        'first_viewed_at' => '2026-12-15 11:45:00',
        'completed_at' => '2026-12-15 12:00:00',
        'meta' => json_encode(['decided_user_agent' => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/129.0.0.0 Safari/537.36']),
    ]);
    AdminAuditLog::query()->create([
        'action' => 'form.created',
        'category' => 'form',
        'actor_type' => 'user',
        'actor_id' => $owner->id,
        'target_type' => $form->getMorphClass(),
        'target_id' => (string) $form->id,
        'status' => 'success',
        'meta' => ['template_source' => [
            'contract' => 'template-origin-v1',
            'status' => 'public_template',
            'slug' => $template,
        ]],
    ])->forceFill(['created_at' => '2026-12-15 09:00:00'])->save();

    return $form;
}

function statisticsExclusionDataset(): array
{
    // PostgreSQL's read-only mode must not leak into the test's outer
    // transaction: subsequent writes arrange the next report's fixtures.
    DB::beginTransaction();
    try {
        return app(SigningReportDataset::class)->build('statistics-fixture', '2026-12-01', '2027-01-01');
    } finally {
        DB::rollBack();
    }
}

function statisticsExcludedIds(): array
{
    return DB::table('public_statistics_workspace_exclusions')->orderBy('workspace_id')
        ->pluck('workspace_id')->map(fn ($id) => (int) $id)->all();
}

beforeEach(function () {
    config([
        'reports.signing.min_workspaces' => 1,
        'reports.signing.min_events' => 1,
        'reports.signing.max_workspace_share' => 1.0,
        'reports.signing.approved_editions' => ['statistics-fixture' => ['from' => '2026-12-01', 'to' => '2027-01-01']],
        'opnform.admin_emails' => [],
    ]);
    $this->travelTo(CarbonImmutable::parse('2027-01-02T12:00:00Z'));
    Template::query()->create([
        'slug' => 'statistics-fixture-template',
        'name' => 'Synthetic template',
        'short_description' => 'Synthetic template',
        'description' => 'Synthetic template',
        'structure' => ['properties' => []],
        'questions' => [],
        'publicly_listed' => true,
        'types' => ['statistics_fixture_type'],
    ]);
    foreach (range(1, 2) as $index) {
        $owner = $this->createUser(['email' => "selfserve-{$index}@statistics-fixture.invalid"]);
        statisticsExclusionActivity($this->createUserWorkspace($owner), $owner);
    }
    $this->baseline = statisticsExclusionDataset();
});

it('excludes every enterprise aggregate without staff membership in any contract phase', function (string $status, string $endsAt) {
    $owner = $this->createUser(['email' => 'organisation@statistics-fixture.invalid']);
    $workspace = $this->createUserWorkspace($owner);
    $customer = statisticsExclusionCustomer();
    DB::table('enterprise_contracts')->insert([
        'enterprise_customer_id' => $customer->id,
        'status' => $status,
        'starts_at' => '2026-01-01 00:00:00',
        'ends_at' => $endsAt,
    ]);
    app(EnterpriseLinks::class)->link($customer, $workspace, null);
    statisticsExclusionActivity($workspace, $owner, 'private-enterprise-template');

    $dataset = statisticsExclusionDataset();
    expect($dataset['metrics'])->toBe($this->baseline['metrics'])
        ->and($dataset['suppressed'])->toBe($this->baseline['suppressed'])
        ->and($dataset['metrics']['device'])->toMatchArray(['n' => 4, 'workspaces' => 2])
        ->and($dataset['metrics']['form_origin'])->toMatchArray(['n' => 2, 'workspaces' => 2])
        ->and($dataset['metrics']['invite_to_sign'])->toMatchArray(['n' => 2, 'workspaces' => 2])
        ->and($dataset['metrics']['round_duration'])->toMatchArray(['n' => 2, 'workspaces' => 2])
        ->and($dataset['metrics']['form_templates']['cells'])->toBe([
            ['key' => 'statistics-fixture-template', 'workspaces' => 2, 'share' => 1.0],
        ])
        ->and(json_encode($dataset))->not->toContain('private-enterprise-template')
        ->and($dataset)->not->toHaveKey('excluded_workspaces');
})->with([
    'draft' => ['draft', '2028-01-01 00:00:00'],
    'active' => ['active', '2028-01-01 00:00:00'],
    'grace' => ['active', '2027-01-01 00:00:00'],
    'expired' => ['active', '2026-06-01 00:00:00'],
    'cancelled' => ['cancelled', '2028-01-01 00:00:00'],
]);

it('retains exclusions across unlinking ownership changes deletion and historical regeneration', function () {
    $owner = $this->createUser(['email' => 'former-owner@statistics-fixture.invalid']);
    $workspace = $this->createUserWorkspace($owner);
    statisticsExclusionActivity($workspace, $owner);
    $customer = statisticsExclusionCustomer();
    $links = app(EnterpriseLinks::class);
    $link = $links->link($customer, $workspace, null);
    $recorded = DB::table('public_statistics_workspace_exclusions')->where('workspace_id', $workspace->id)->first();

    $links->unlink($link, null);
    $replacement = $this->createUser(['email' => 'new-owner@statistics-fixture.invalid']);
    DB::table('user_workspace')->where('workspace_id', $workspace->id)->update(['user_id' => $replacement->id]);
    DB::table('enterprise_customer_workspaces')->where('id', $link->id)->delete();
    DB::table('enterprise_customers')->where('id', $customer->id)->delete();
    $this->travelTo(CarbonImmutable::parse('2028-01-02T12:00:00Z'));

    expect(statisticsExclusionDataset()['metrics'])->toBe($this->baseline['metrics'])
        ->and(DB::table('public_statistics_workspace_exclusions')->where('workspace_id', $workspace->id)->first())->toEqual($recorded);

    expect(Artisan::call('formy:signing-report-dataset', [
        '--slug' => 'statistics-fixture', '--from' => '2026-12-01', '--to' => '2027-01-01',
    ]))->toBe(0)
        ->and(json_decode(Artisan::output(), true)['metrics'])->toBe(json_decode(json_encode($this->baseline['metrics']), true));
});

it('retains both sides of a bulk enterprise link reassignment and rolls back aborted links', function () {
    $owner = statisticsExclusionOwner();
    $first = $this->createUserWorkspace($owner);
    $second = $this->createUserWorkspace($owner);
    $aborted = $this->createUserWorkspace($owner);
    $customer = statisticsExclusionCustomer();
    $link = app(EnterpriseLinks::class)->link($customer, $first, null);
    DB::table('enterprise_customer_workspaces')->where('id', $link->id)->update(['workspace_id' => $second->id]);
    DB::table('enterprise_customer_workspaces')->where('id', $link->id)->delete();

    DB::beginTransaction();
    app(EnterpriseLinks::class)->link($customer, $aborted, null);
    DB::rollBack();

    expect(statisticsExcludedIds())->toBe([$first->id, $second->id]);
});

it('does not use excluded enterprise events to meet publication cohort floors', function () {
    $owner = statisticsExclusionOwner();
    $workspace = $this->createUserWorkspace($owner);
    statisticsExclusionActivity($workspace, $owner);
    app(EnterpriseLinks::class)->link(statisticsExclusionCustomer(), $workspace, null);
    config(['reports.signing.min_workspaces' => 3]);

    foreach (statisticsExclusionDataset()['metrics'] as $metric) {
        expect($metric['status'])->toBe('suppressed')
            ->and($metric)->not->toHaveKey('n')
            ->and($metric)->not->toHaveKey('cells');
    }
});

it('retains workspace evidence from usage and hours even without a surviving enterprise link', function (string $table) {
    $owner = statisticsExclusionOwner();
    $first = $this->createUserWorkspace($owner);
    $second = $this->createUserWorkspace($owner);
    $customer = statisticsExclusionCustomer();
    $contract = DB::table('enterprise_contracts')->insertGetId(['enterprise_customer_id' => $customer->id]);
    $data = [
        'enterprise_contract_id' => $contract,
        'workspace_id' => $first->id,
    ];
    if ($table === 'enterprise_usage_ledger') {
        $counter = DB::table('enterprise_usage_counters')->insertGetId([
            'enterprise_contract_id' => $contract, 'metric' => 'ai_units',
            'period_start' => '2026-01-01 00:00:00', 'period_end' => '2027-01-01 00:00:00',
        ]);
        $data += [
            'enterprise_usage_counter_id' => $counter, 'metric' => 'ai_units',
            'period_start' => '2026-01-01 00:00:00', 'operation' => 'synthetic_fixture',
            'units' => 1, 'idempotency_key' => 'statistics-fixture-evidence',
        ];
    } else {
        $data += ['title' => 'Synthetic work', 'category' => 'support'];
    }
    $id = DB::table($table)->insertGetId($data);
    DB::table($table)->where('id', $id)->update(['workspace_id' => $second->id]);
    DB::table($table)->where('id', $id)->update(['workspace_id' => null]);
    DB::table($table)->where('id', $id)->delete();

    expect(statisticsExcludedIds())->toBe([$first->id, $second->id]);
})->with(['enterprise_usage_ledger', 'enterprise_hours_entries']);

it('retains legacy enterprise ownership when subscriptions expire change owner or are deleted', function () {
    $owner = statisticsExclusionOwner();
    $first = $this->createUserWorkspace($owner);
    statisticsExclusionActivity($first, $owner);
    $subscription = statisticsExclusionSubscription($owner);
    $second = $this->createUserWorkspace($owner);
    statisticsExclusionActivity($second, $owner);
    $replacement = statisticsExclusionOwner();
    $third = $this->createUserWorkspace($replacement);
    statisticsExclusionActivity($third, $replacement);

    DB::table('subscriptions')->where('id', $subscription)->update([
        'status' => 'canceled', 'ends_at' => '2026-12-31 00:00:00', 'billable_id' => $replacement->id,
    ]);
    DB::table('user_workspace')->where('user_id', $owner->id)->update(['role' => 'user']);
    DB::table('subscriptions')->where('id', $subscription)->delete();
    DB::table('user_workspace')->where('workspace_id', $third->id)->delete();

    expect(statisticsExcludedIds())->toBe([$first->id, $second->id, $third->id])
        ->and(statisticsExclusionDataset()['metrics'])->toBe($this->baseline['metrics']);
});

it('tracks legacy owner promotion but not ordinary self-serve Unlimited or guest membership', function () {
    $owner = $this->createUserOnTier('enterprise', $this->createUser(['email' => 'unlimited@statistics-fixture.invalid']));
    $workspace = $this->createUserWorkspace($owner);
    statisticsExclusionActivity($workspace, $owner);
    $legacy = statisticsExclusionOwner();
    $subscription = statisticsExclusionSubscription($legacy);
    DB::table('subscriptions')->where('id', $subscription)->update(['status' => 'canceled']);
    $workspace->users()->attach($legacy->id, ['role' => 'user']);

    expect(statisticsExcludedIds())->toBe([])
        ->and(statisticsExclusionDataset()['metrics']['device'])->toMatchArray(['n' => 6, 'workspaces' => 3]);

    DB::table('user_workspace')->where('workspace_id', $workspace->id)->where('user_id', $legacy->id)->update(['role' => 'admin']);
    DB::table('user_workspace')->where('workspace_id', $workspace->id)->where('user_id', $legacy->id)->delete();

    expect(statisticsExcludedIds())->toBe([$workspace->id])
        ->and(statisticsExclusionDataset()['metrics'])->toBe($this->baseline['metrics']);
});

it('backfills retained unlinked audit usage hours and legacy owner associations', function () {
    $migration = require database_path('migrations/2026_10_25_110000_persist_enterprise_public_statistics_exclusions.php');
    $migration->down();
    $owner = statisticsExclusionOwner();
    $workspaces = collect(range(1, 8))->map(fn () => $this->createUserWorkspace($owner));
    $customer = statisticsExclusionCustomer();
    $contractId = DB::table('enterprise_contracts')->insertGetId(['enterprise_customer_id' => $customer->id, 'status' => 'cancelled']);
    DB::table('enterprise_customer_workspaces')->insert([
        'enterprise_customer_id' => $customer->id,
        'workspace_id' => $workspaces[0]->id,
        'linked_at' => '2026-01-01 00:00:00',
        'unlinked_at' => '2026-02-01 00:00:00',
    ]);
    $counter = DB::table('enterprise_usage_counters')->insertGetId([
        'enterprise_contract_id' => $contractId, 'metric' => 'ai_units',
        'period_start' => '2026-01-01 00:00:00', 'period_end' => '2027-01-01 00:00:00',
    ]);
    DB::table('enterprise_usage_ledger')->insert([
        'enterprise_contract_id' => $contractId, 'enterprise_usage_counter_id' => $counter,
        'workspace_id' => $workspaces[1]->id, 'metric' => 'ai_units', 'period_start' => '2026-01-01 00:00:00',
        'operation' => 'synthetic_fixture', 'units' => 1, 'status' => 'refunded', 'idempotency_key' => 'statistics-fixture-refund',
    ]);
    DB::table('enterprise_hours_entries')->insert([
        'enterprise_contract_id' => $contractId, 'workspace_id' => $workspaces[2]->id,
        'title' => 'Synthetic cancelled work', 'category' => 'support', 'status' => 'cancelled',
    ]);
    AdminAuditLog::query()->create([
        'action' => 'enterprise.workspace.unlink', 'status' => 'success',
        'meta' => ['workspace_id' => $workspaces[3]->id],
    ]);
    $legacy = statisticsExclusionOwner();
    $subscription = statisticsExclusionSubscription($legacy);
    DB::table('subscriptions')->where('id', $subscription)->update(['status' => 'canceled']);
    $workspaces[4]->users()->attach($legacy->id, ['role' => 'admin']);
    AdminAuditLog::query()->create([
        'action' => 'workspace.created', 'status' => 'success',
        'workspace_id' => $workspaces[5]->id, 'meta' => ['owner_id' => $legacy->id],
    ]);
    $formerLegacy = statisticsExclusionOwner();
    $deletedSubscription = statisticsExclusionSubscription($formerLegacy);
    DB::table('subscriptions')->where('id', $deletedSubscription)->delete();
    AdminAuditLog::query()->create([
        'action' => 'subscription.created', 'status' => 'success',
        'target_type' => (new Subscription())->getMorphClass(), 'target_id' => (string) $deletedSubscription,
        'meta' => ['type' => 'enterprise', 'billable_id' => $formerLegacy->id],
    ]);
    $workspaces[6]->users()->attach($formerLegacy->id, ['role' => 'admin']);
    AdminAuditLog::query()->create([
        'action' => 'workspace.created', 'status' => 'success',
        'workspace_id' => $workspaces[7]->id, 'meta' => ['owner_id' => $formerLegacy->id],
    ]);

    $migration->up();

    expect(statisticsExcludedIds())->toBe($workspaces->pluck('id')->all());
    $recorded = DB::table('public_statistics_workspace_exclusions')->orderBy('workspace_id')->get()->all();
    // A repeat association never updates the first observation or duplicates a workspace.
    DB::table('enterprise_customer_workspaces')->where('workspace_id', $workspaces[0]->id)->update(['unlinked_at' => null]);
    expect(DB::table('public_statistics_workspace_exclusions')->orderBy('workspace_id')->get()->all())->toEqual($recorded);
});

it('refuses to build a public dataset when exclusion history is unavailable', function () {
    $migration = require database_path('migrations/2026_10_25_110000_persist_enterprise_public_statistics_exclusions.php');
    $migration->down();

    expect(fn () => statisticsExclusionDataset())->toThrow(QueryException::class);
});
