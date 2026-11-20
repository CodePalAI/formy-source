<?php

use App\Jobs\Enterprise\EvaluateEnterpriseAlerts;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseQuotaGrant;
use App\Models\Enterprise\EnterpriseUsageCounter;
use App\Models\User;
use App\Service\Enterprise\EnterpriseContractLifecycle;
use App\Service\Enterprise\EnterpriseQuota;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\Support\EnterpriseFixtures;

/*
 * formy:enterprise:usage, the debug view of a customer's pools: each
 * contract year's counter next to what its ledger and grants say it must
 * hold, the charges by operation, and the latest ledger rows. It changes
 * nothing and exits 1 when a counter has drifted.
 */

beforeEach(function () {
    Mail::fake();
    Queue::fake([EvaluateEnterpriseAlerts::class]);
});

/** Run the command and return its exit code and its output with runs of spaces collapsed. */
function usageCommand(array $arguments): array
{
    $code = Artisan::call('formy:enterprise:usage', $arguments);

    return [$code, preg_replace('/[ \t]+/', ' ', Artisan::output())];
}

/** @return array{customer: \App\Models\Enterprise\EnterpriseCustomer, contract: EnterpriseContract, workspace: \App\Models\Workspace, user: User} */
function usageCommandCustomer(): array
{
    $customer = EnterpriseFixtures::customer(['slug' => 'btl', 'name' => 'הביטוח הלאומי']);
    $contract = EnterpriseFixtures::activeContract(
        $customer,
        [],
        CarbonImmutable::parse('2026-11-01 00:00:00', 'UTC'),
        CarbonImmutable::parse('2027-11-01 00:00:00', 'UTC'),
    );
    $user = User::factory()->create(['email' => 'dana@btl.example.test']);
    $workspace = test()->createUserWorkspace($user);
    EnterpriseFixtures::link($customer, $workspace);

    return compact('customer', 'contract', 'workspace', 'user');
}

it('shows each pool next to its ledger and grants, and passes when they agree', function () {
    $this->travelTo(CarbonImmutable::parse('2027-02-10 09:00:00', 'UTC'));
    ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = usageCommandCustomer();
    $quota = app(EnterpriseQuota::class);
    $who = ['workspace_id' => $workspace->id, 'user_id' => $user->id];

    $quota->charge($contract, EnterpriseContract::METRIC_AI, 3, 'gen-1', $who + ['operation' => 'studio_generate_first']);
    $quota->charge($contract, EnterpriseContract::METRIC_AI, 1, 'chat-1', $who + ['operation' => 'studio_chat']);
    $quota->charge($contract, EnterpriseContract::METRIC_AI, 5, 'doc-1', $who + ['operation' => 'document']);
    $quota->refund('doc-1', 'provider_failed');
    $quota->addGrant($contract, EnterpriseContract::METRIC_AI, EnterpriseQuotaGrant::KIND_PACK, 1000, ['packs' => 1]);
    $quota->charge($contract, EnterpriseContract::METRIC_MESSAGES, 2, 'sms-1', $who + ['operation' => 'sms']);

    [$code, $output] = usageCommand(['customer' => 'btl']);

    expect($code)->toBe(0)
        ->and($output)->toContain("הביטוח הלאומי (btl): contract #{$contract->id}, quote TEST-")
        ->toContain('the current contract')
        ->toContain('Phase active · term 2026-11-01 to 2027-10-31 · this year 2026-11-01 to 2027-10-31')
        ->toContain('Pools open · AI answering · overage policy pause')
        // Pool | Year | Quota | Granted | Limit | Used | Left | Used % | Ledger charged | Refunded | Check
        ->toContain('| ai_units | 2026-11-01 to 2027-10-31 | 5000 | 1000 | 6000 | 4 | 5996 | 0% | 4 | 5 | ok |')
        ->toContain('| messages | 2026-11-01 to 2027-10-31 | 6000 | 0 | 6000 | 2 | 5998 | 0% | 2 | 0 | ok |')
        // Pool | Operation | Charges | Units | Refunds | Units refunded
        ->toContain('| ai_units | document | 0 | 0 | 1 | 5 |')
        ->toContain('| ai_units | studio_generate_first | 1 | 3 | 0 | 0 |')
        ->toContain('| messages | sms | 1 | 2 | 0 | 0 |')
        ->toContain('The latest 4 ledger rows (Israel time):')
        ->toContain('| ai_units | document | 5 | refunded (provider_failed) | ' . $workspace->id . ' | dana@btl.example.test | doc-1 |')
        ->toContain('2027-02-10 11:00')
        ->toContain('The counters agree with the ledger and the grants.');
});

it('flags a counter that drifted from its ledger or grants, and exits 1', function () {
    $this->travelTo(CarbonImmutable::parse('2027-02-10 09:00:00', 'UTC'));
    ['contract' => $contract, 'workspace' => $workspace] = usageCommandCustomer();
    app(EnterpriseQuota::class)->charge($contract, EnterpriseContract::METRIC_AI, 3, 'gen-1', ['workspace_id' => $workspace->id, 'operation' => 'studio_generate_first']);

    EnterpriseUsageCounter::query()
        ->where('enterprise_contract_id', $contract->id)
        ->where('metric', EnterpriseContract::METRIC_AI)
        ->update(['used' => 10, 'granted' => 500]);
    $before = EnterpriseUsageCounter::query()->orderBy('id')->get()->toArray();

    [$code, $output] = usageCommand(['customer' => 'btl', '--recent' => '0']);

    expect($code)->toBe(1)
        ->and($output)->toContain('MISMATCH: used 10, ledger 3; granted 500, grants 0')
        ->toContain('1 contract year(s) disagree with the ledger or the grants.')
        ->not->toContain('ledger rows')
        // It reports; it never corrects.
        ->and(EnterpriseUsageCounter::query()->orderBy('id')->get()->toArray())->toBe($before);
});

it('lists every contract year with --all-periods, and a past contract with --contract', function () {
    $this->travelTo(CarbonImmutable::parse('2026-03-01 09:00:00', 'UTC'));
    $customer = EnterpriseFixtures::customer(['slug' => 'btl']);
    $contract = EnterpriseFixtures::activeContract(
        $customer,
        [],
        CarbonImmutable::parse('2025-01-01 00:00:00', 'UTC'),
        CarbonImmutable::parse('2027-01-01 00:00:00', 'UTC'),
    );
    $quota = app(EnterpriseQuota::class);
    $quota->charge($contract, EnterpriseContract::METRIC_AI, 7, 'y1', ['operation' => 'studio_chat'], at: CarbonImmutable::parse('2025-06-01', 'UTC'));
    $quota->charge($contract, EnterpriseContract::METRIC_AI, 2, 'y2', ['operation' => 'studio_chat']);

    [, $thisYear] = usageCommand(['customer' => 'btl']);
    expect($thisYear)->toContain('| ai_units | 2026-01-01 to 2026-12-31 | 5000 | 0 | 5000 | 2 | 4998 | 0% | 2 | 0 | ok |')
        ->not->toContain('2025-01-01 to 2025-12-31 |');

    [$code, $everyYear] = usageCommand(['customer' => 'btl', '--all-periods' => true]);
    expect($code)->toBe(0)
        ->and($everyYear)->toContain('| ai_units | 2025-01-01 to 2025-12-31 | 5000 | 0 | 5000 | 7 | 4993 | 0.1% | 7 | 0 | ok |')
        ->toContain('| ai_units | 2026-01-01 to 2026-12-31 | 5000 | 0 | 5000 | 2 | 4998 | 0% | 2 | 0 | ok |')
        ->toContain('| ai_units | studio_chat | 2 | 9 | 0 | 0 |');

    // A renewal takes over; the old contract stays readable by id.
    $this->travelTo(CarbonImmutable::parse('2027-03-01 09:00:00', 'UTC'));
    $renewal = EnterpriseFixtures::activeContract(
        $customer,
        [],
        CarbonImmutable::parse('2027-01-01 00:00:00', 'UTC'),
        CarbonImmutable::parse('2028-01-01 00:00:00', 'UTC'),
    );

    [, $current] = usageCommand(['customer' => 'btl']);
    expect($current)->toContain("contract #{$renewal->id}")
        ->toContain('Pools open');

    [$code, $past] = usageCommand(['customer' => 'btl', '--contract' => (string) $contract->id]);
    expect($code)->toBe(0)
        ->and($past)->toContain("contract #{$contract->id}")
        ->not->toContain('the current contract')
        ->toContain('Pools closed (history)')
        ->toContain('| ai_units | 2026-01-01 to 2026-12-31 | 5000 | 0 | 5000 | 2 | 4998 | 0% | 2 | 0 | ok |');

    // The next draft's pools open when it is activated.
    $draft = app(EnterpriseContractLifecycle::class)->renew($renewal, ['support_hours' => 12]);
    [$code, $next] = usageCommand(['customer' => 'btl', '--contract' => (string) $draft->id]);
    expect($code)->toBe(0)
        ->and($next)->toContain("contract #{$draft->id}")
        ->toContain('Pools not open until activation');
});

it('refuses an unknown customer, another customer\'s contract and a bad --recent', function () {
    $this->travelTo(CarbonImmutable::parse('2027-02-10 09:00:00', 'UTC'));
    ['contract' => $contract] = usageCommandCustomer();
    $other = EnterpriseFixtures::activeContract(EnterpriseFixtures::customer(['slug' => 'other']));

    [$code, $output] = usageCommand(['customer' => 'nobody']);
    expect($code)->toBe(1)->and($output)->toContain('No enterprise customer [nobody].');

    [$code, $output] = usageCommand(['customer' => 'btl', '--contract' => (string) $other->id]);
    expect($code)->toBe(1)->and($output)->toContain("has no contract [{$other->id}].");

    [$code, $output] = usageCommand(['customer' => 'btl', '--recent' => '-1']);
    expect($code)->toBe(1)->and($output)->toContain('--recent takes a whole number from 0 to 500.');

    [$code] = usageCommand(['customer' => (string) $contract->enterprise_customer_id]);
    expect($code)->toBe(0);
});
