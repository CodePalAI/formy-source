<?php

use App\Exceptions\PlanLimitException;
use App\Jobs\Enterprise\EvaluateEnterpriseAlerts;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseQuotaGrant;
use App\Models\Enterprise\EnterpriseUsageCounter;
use App\Models\Enterprise\EnterpriseUsageLedgerEntry;
use App\Models\User;
use App\Service\Enterprise\EnterpriseAiQuota;
use App\Service\Enterprise\EnterpriseContractLifecycle;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\Enterprise\EnterpriseMessagingQuota;
use App\Service\Enterprise\EnterpriseQuota;
use App\Service\Plans\MessagingCreditReceipt;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\Support\EnterpriseFixtures;

/*
 * The pooled yearly AI quota of an enterprise contract, at the service level:
 * the generic ledger (EnterpriseQuota) and the AI rules on top of it
 * (EnterpriseAiQuota). Alerts are someone else's concern here, so the
 * evaluation a crossing charge queues is faked.
 */

beforeEach(function () {
    Mail::fake();
    Queue::fake([EvaluateEnterpriseAlerts::class]);
});

it('uses only the final contract year remaining AI units during grace without resetting them', function () {
    $start = CarbonImmutable::parse('2026-01-01', 'UTC');
    $end = $start->addYear();
    $this->travelTo($end->subDay());
    ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = quotaTestContract([], $start, $end);
    quotaTestSpend($contract, 4999);
    $this->travelTo($end->addDay());
    app(EnterpriseContracts::class)->forgetAll();
    $ai = app(EnterpriseAiQuota::class);
    expect($contract->phase())->toBe(EnterpriseContract::PHASE_GRACE)
        ->and($ai->snapshot($contract))->toMatchArray(['used' => 4999, 'remaining' => 1, 'limit' => 5000]);
    $ai->chargeOperation($workspace->fresh(), $user, EnterpriseAiQuota::OP_FORM_CHAT, 'grace-last-unit');
    expect($ai->snapshot($contract))->toMatchArray(['used' => 5000, 'remaining' => 0])
        ->and(EnterpriseUsageCounter::query()->where('enterprise_contract_id', $contract->id)->where('metric', 'ai_units')->count())->toBe(1);
    expect(fn () => $ai->chargeOperation($workspace->fresh(), $user, EnterpriseAiQuota::OP_FORM_CHAT, 'grace-exhausted'))
        ->toThrow(PlanLimitException::class);
});

/**
 * A contract in its term with one linked workspace and that workspace's owner.
 *
 * @param  array<string, mixed>  $attributes
 * @return array{contract: EnterpriseContract, workspace: \App\Models\Workspace, user: User}
 */
function quotaTestContract(array $attributes = [], ?CarbonInterface $startsAt = null, ?CarbonInterface $endsAt = null): array
{
    $customer = EnterpriseFixtures::customer();
    $contract = EnterpriseFixtures::activeContract($customer, $attributes, $startsAt, $endsAt);
    $user = User::factory()->create();
    $workspace = test()->createUserWorkspace($user);
    EnterpriseFixtures::link($customer, $workspace);

    return ['contract' => $contract, 'workspace' => $workspace, 'user' => $user];
}

/** The year's quotas with AI set to `$aiUnits`, everything else at the quote's defaults. */
function quotaTestQuotas(int $aiUnits): array
{
    return ['quotas' => ['ai_units' => $aiUnits] + (array) config('enterprise.defaults.quotas')];
}

/** Spend `$units` of the AI pool in one charge, the way a long run of requests would. */
function quotaTestSpend(EnterpriseContract $contract, int $units): void
{
    app(EnterpriseQuota::class)->charge($contract, EnterpriseContract::METRIC_AI, $units, 'spend:' . Str::uuid(), [
        'operation' => EnterpriseAiQuota::OP_ADJUSTMENT,
    ]);
}

function quotaTestCounter(EnterpriseContract $contract, string $metric = EnterpriseContract::METRIC_AI): EnterpriseUsageCounter
{
    return app(EnterpriseQuota::class)->counter($contract, $metric);
}

/** The refusal `$callback` throws; fails the test when it throws none. */
function quotaTestRefusal(callable $callback): PlanLimitException
{
    try {
        $callback();
    } catch (PlanLimitException $exception) {
        return $exception;
    }

    test()->fail('Expected the AI charge to be refused.');
}

describe('charges', function () {
    it('moves the counter and writes a ledger row with workspace, user, operation and units', function () {
        ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = quotaTestContract();

        $charge = app(EnterpriseQuota::class)->charge($contract, EnterpriseContract::METRIC_AI, 3, 'ai_completion:101', [
            'workspace_id' => $workspace->id,
            'user_id' => $user->id,
            'operation' => EnterpriseAiQuota::OP_FORM_GENERATE,
            'source_type' => 'ai_completion',
            'source_id' => 101,
        ]);

        expect($charge->replayed)->toBeFalse()
            ->and($charge->counter->used)->toBe(3)
            ->and($charge->counter->quota)->toBe(5000);

        $row = EnterpriseUsageLedgerEntry::query()->sole();
        expect((int) $row->enterprise_contract_id)->toBe($contract->id)
            ->and((int) $row->enterprise_usage_counter_id)->toBe($charge->counter->id)
            ->and($row->metric)->toBe(EnterpriseContract::METRIC_AI)
            ->and((int) $row->workspace_id)->toBe($workspace->id)
            ->and((int) $row->user_id)->toBe($user->id)
            ->and($row->operation)->toBe('form_generate')
            ->and($row->units)->toBe(3)
            ->and($row->status)->toBe(EnterpriseUsageLedgerEntry::STATUS_CHARGED)
            ->and($row->idempotency_key)->toBe('ai_completion:101')
            ->and($row->source_id)->toBe('101')
            ->and($row->period_start->equalTo($contract->starts_at))->toBeTrue()
            ->and(quotaTestCounter($contract)->used)->toBe(3);
    });

    it('charges an AI operation at the contract\'s weight for it', function () {
        ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = quotaTestContract();
        $ai = app(EnterpriseAiQuota::class);

        $form = $ai->chargeOperation($workspace, $user, EnterpriseAiQuota::OP_FORM_GENERATE, 'ai_completion:1');
        $chat = $ai->chargeOperation($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 'ai_completion:2');

        expect($form->units)->toBe(3)
            ->and($form->operation)->toBe('form_generate')
            ->and((int) $form->user_id)->toBe($user->id)
            ->and((int) $form->workspace_id)->toBe($workspace->id)
            ->and($chat->units)->toBe(1)
            ->and(quotaTestCounter($contract)->used)->toBe(4);
    });

    it('returns the first charge when the same key is charged again, without counting it twice', function () {
        ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = quotaTestContract();
        $quota = app(EnterpriseQuota::class);
        $attributes = ['workspace_id' => $workspace->id, 'user_id' => $user->id, 'operation' => 'form_generate'];

        $first = $quota->charge($contract, EnterpriseContract::METRIC_AI, 3, 'ai_completion:7', $attributes);
        $again = $quota->charge($contract, EnterpriseContract::METRIC_AI, 5, 'ai_completion:7', ['operation' => 'document'] + $attributes);

        expect($again->replayed)->toBeTrue()
            ->and($again->entry->id)->toBe($first->entry->id)
            ->and($again->entry->units)->toBe(3)
            ->and($again->entry->operation)->toBe('form_generate')
            ->and($again->counter->used)->toBe(3)
            ->and(EnterpriseUsageLedgerEntry::query()->count())->toBe(1);

        // The AI service replays the same way, even once AI is paused: the
        // request was already paid for.
        $ai = app(EnterpriseAiQuota::class);
        $entry = $ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 1, 'ai_completion:8');
        app(EnterpriseContractLifecycle::class)->pauseAi($contract, 'awaiting PO');
        $replay = $ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 1, 'ai_completion:8');

        expect($replay->id)->toBe($entry->id)
            ->and(EnterpriseUsageLedgerEntry::query()->count())->toBe(2)
            ->and(quotaTestCounter($contract)->used)->toBe(4);
    });

    it('gives the units back once, and nothing on a second refund of the same key', function () {
        ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = quotaTestContract();
        $ai = app(EnterpriseAiQuota::class);
        $ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_GENERATE, 3, 'ai_completion:9');
        $ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 1, 'ai_completion:10');

        expect($ai->refund('ai_completion:9', 'provider_failed'))->toBe(3)
            ->and(quotaTestCounter($contract)->used)->toBe(1);

        $refunded = $ai->entry('ai_completion:9');
        expect($refunded->status)->toBe(EnterpriseUsageLedgerEntry::STATUS_REFUNDED)
            ->and($refunded->refund_reason)->toBe('provider_failed')
            ->and($refunded->refunded_at)->not->toBeNull()
            ->and($refunded->units)->toBe(3);

        expect($ai->refund('ai_completion:9', 'provider_failed'))->toBe(0)
            ->and($ai->refund('ai_completion:unknown', 'provider_failed'))->toBe(0)
            ->and(quotaTestCounter($contract)->used)->toBe(1)
            ->and($ai->entry('ai_completion:10')->status)->toBe(EnterpriseUsageLedgerEntry::STATUS_CHARGED);
    });

    it('refunds the page top-up together with the document it extends', function () {
        ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = quotaTestContract();
        $ai = app(EnterpriseAiQuota::class);

        $ai->chargeContract($contract, $workspace, $user, EnterpriseAiQuota::OP_DOCUMENT, $contract->weight('document_base'), 'ai_completion:doc');
        $topUp = $ai->topUpDocument('ai_completion:doc', 12);

        expect($topUp->parent_key)->toBe('ai_completion:doc')
            ->and($topUp->units)->toBe(7)
            ->and(quotaTestCounter($contract)->used)->toBe(12);

        expect($ai->refund('ai_completion:doc', 'import_failed'))->toBe(12)
            ->and(quotaTestCounter($contract)->used)->toBe(0)
            ->and(EnterpriseUsageLedgerEntry::query()->where('status', EnterpriseUsageLedgerEntry::STATUS_REFUNDED)->count())->toBe(2)
            ->and($ai->refund('ai_completion:doc', 'import_failed'))->toBe(0)
            ->and(quotaTestCounter($contract)->used)->toBe(0);
    });
});

describe('documents', function () {
    it('prices a document at 5 for up to five pages and 1 more for each page beyond', function (int $pages, int $units) {
        ['contract' => $contract] = quotaTestContract();

        expect(app(EnterpriseAiQuota::class)->documentUnits($contract, $pages))->toBe($units);
    })->with([
        '1 page' => [1, 5],
        '5 pages' => [5, 5],
        '6 pages' => [6, 6],
        '12 pages (5 + 7)' => [12, 12],
    ]);

    it('raises a document charged at its base to its full weight once', function () {
        ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = quotaTestContract();
        $ai = app(EnterpriseAiQuota::class);
        $ai->chargeContract($contract, $workspace, $user, EnterpriseAiQuota::OP_DOCUMENT, 5, 'ai_completion:scan', [
            'source_type' => 'ai_completion',
            'source_id' => 'scan',
        ]);

        // Five pages or fewer: the base already covers them.
        expect($ai->topUpDocument('ai_completion:scan', 3))->toBeNull()
            ->and($ai->topUpDocument('ai_completion:scan', 5))->toBeNull()
            ->and(quotaTestCounter($contract)->used)->toBe(5);

        $topUp = $ai->topUpDocument('ai_completion:scan', 12);
        $again = $ai->topUpDocument('ai_completion:scan', 12);

        expect($topUp->idempotency_key)->toBe('ai_completion:scan:pages')
            ->and($topUp->operation)->toBe(EnterpriseAiQuota::OP_DOCUMENT_PAGES)
            ->and($topUp->units)->toBe(7)
            ->and($topUp->parent_key)->toBe('ai_completion:scan')
            ->and((int) $topUp->workspace_id)->toBe($workspace->id)
            ->and((int) $topUp->user_id)->toBe($user->id)
            ->and($topUp->source_id)->toBe('scan')
            ->and($topUp->meta)->toMatchArray(['pages' => 12, 'base_operation' => 'document'])
            ->and($again->id)->toBe($topUp->id)
            ->and(quotaTestCounter($contract)->used)->toBe(12)
            ->and(EnterpriseUsageLedgerEntry::query()->count())->toBe(2);
    });

    it('does not top up a document that was never charged to a contract, or was refunded', function () {
        ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = quotaTestContract();
        $ai = app(EnterpriseAiQuota::class);
        $ai->chargeContract($contract, $workspace, $user, EnterpriseAiQuota::OP_DOCUMENT, 5, 'ai_completion:failed');
        $ai->refund('ai_completion:failed', 'import_failed');

        expect($ai->topUpDocument('ai_completion:never-charged', 12))->toBeNull()
            ->and($ai->topUpDocument('ai_completion:failed', 12))->toBeNull()
            ->and(quotaTestCounter($contract)->used)->toBe(0)
            ->and(EnterpriseUsageLedgerEntry::query()->count())->toBe(1);
    });
});

describe('contract years', function () {
    it('counts the day before the anniversary in year one and the anniversary in a fresh year two', function () {
        $start = CarbonImmutable::parse('2025-03-15 00:00:00');
        $anniversary = $start->addYear();
        $this->travelTo($anniversary->subDay()->setTime(12, 0));
        ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = quotaTestContract([], $start, $start->addYears(2));
        $ai = app(EnterpriseAiQuota::class);

        $yearOne = $ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_GENERATE, 3, 'ai_completion:eve');

        $this->travelTo($anniversary);
        $yearTwo = $ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_GENERATE, 3, 'ai_completion:anniversary');

        expect($yearOne->period_start->equalTo($start))->toBeTrue()
            ->and($yearTwo->period_start->equalTo($anniversary))->toBeTrue()
            ->and($yearTwo->enterprise_usage_counter_id)->not->toBe($yearOne->enterprise_usage_counter_id);

        $quota = app(EnterpriseQuota::class);
        $first = $quota->snapshot($contract, EnterpriseContract::METRIC_AI, $anniversary->subSecond());
        $second = $quota->snapshot($contract, EnterpriseContract::METRIC_AI);

        expect($first)->toMatchArray(['used' => 3, 'limit' => 5000, 'period_start' => $start->toIso8601String(), 'period_end' => $anniversary->toIso8601String()])
            ->and($second)->toMatchArray(['used' => 3, 'limit' => 5000, 'remaining' => 4997, 'period_start' => $anniversary->toIso8601String(), 'period_end' => $start->addYears(2)->toIso8601String()]);
    });

    it('resets the limit on the anniversary: a spent year and its packs carry nothing over', function () {
        $start = CarbonImmutable::parse('2025-03-15 00:00:00');
        $anniversary = $start->addYear();
        $this->travelTo($anniversary->subDay());
        ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = quotaTestContract([], $start, $start->addYears(2));
        $ai = app(EnterpriseAiQuota::class);
        $quota = app(EnterpriseQuota::class);

        $quota->addGrant($contract, EnterpriseContract::METRIC_AI, EnterpriseQuotaGrant::KIND_PACK, 1000, ['packs' => 1]);
        quotaTestSpend($contract, 6000);
        $refusal = quotaTestRefusal(fn () => $ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 1, 'ai_completion:late'));
        expect($refusal->context['reason'])->toBe('exhausted')
            ->and($refusal->limit)->toBe(6000);

        $this->travelTo($anniversary);
        $ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 1, 'ai_completion:new-year');

        $counter = quotaTestCounter($contract);
        expect($counter->period_start->equalTo($anniversary))->toBeTrue()
            ->and($counter->quota)->toBe(5000)
            ->and($counter->granted)->toBe(0)
            ->and($counter->used)->toBe(1)
            ->and($ai->snapshot($contract))->toMatchArray(['limit' => 5000, 'granted' => 0, 'remaining' => 4999, 'paused' => false]);

        expect($quota->snapshot($contract, EnterpriseContract::METRIC_AI, $anniversary->subSecond()))
            ->toMatchArray(['used' => 6000, 'limit' => 6000, 'granted' => 1000, 'remaining' => 0]);
    });
});

describe('grants', function () {
    it('raises the limit with a pack of 1,000', function () {
        ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = quotaTestContract();
        $staff = User::factory()->create();
        $ai = app(EnterpriseAiQuota::class);
        quotaTestSpend($contract, 5000);
        quotaTestRefusal(fn () => $ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 1, 'ai_completion:before-pack'));

        $grant = app(EnterpriseQuota::class)->addGrant($contract, EnterpriseContract::METRIC_AI, EnterpriseQuotaGrant::KIND_PACK, 1000, [
            'packs' => 1,
            'price_agorot' => 100_000,
            'invoice_ref' => 'INV-PACK-7',
        ], $staff);

        expect($grant->kind)->toBe('pack')
            ->and($grant->units)->toBe(1000)
            ->and($grant->packs)->toBe(1)
            ->and($grant->price_agorot)->toBe(100_000)
            ->and($grant->invoice_ref)->toBe('INV-PACK-7')
            ->and((int) $grant->created_by_id)->toBe($staff->id)
            ->and($grant->period_start->equalTo($contract->starts_at))->toBeTrue()
            ->and($ai->snapshot($contract))->toMatchArray(['quota' => 5000, 'granted' => 1000, 'limit' => 6000, 'used' => 5000, 'remaining' => 1000, 'paused' => false]);

        expect($ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 1, 'ai_completion:after-pack')->units)->toBe(1)
            ->and(quotaTestCounter($contract)->used)->toBe(5001);
    });

    it('lowers the limit with a negative adjustment and records its reason', function () {
        ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = quotaTestContract();
        $ai = app(EnterpriseAiQuota::class);

        $grant = app(EnterpriseQuota::class)->addGrant($contract, EnterpriseContract::METRIC_AI, EnterpriseQuotaGrant::KIND_ADJUSTMENT, -200, [
            'reason' => 'ייבוא כפול שחויב פעמיים',
        ]);

        expect($grant->fresh()->reason)->toBe('ייבוא כפול שחויב פעמיים')
            ->and($grant->kind)->toBe('adjustment')
            ->and($grant->units)->toBe(-200)
            ->and($ai->snapshot($contract))->toMatchArray(['quota' => 5000, 'granted' => -200, 'limit' => 4800, 'remaining' => 4800]);

        quotaTestSpend($contract, 4800);
        $refusal = quotaTestRefusal(fn () => $ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 1, 'ai_completion:over'));

        expect($refusal->context['reason'])->toBe('exhausted')
            ->and($refusal->limit)->toBe(4800)
            ->and(quotaTestCounter($contract)->used)->toBe(4800);
    });
});

describe('overage policy', function () {
    it('refuses the charge that would pass the limit under pause, and writes nothing', function () {
        ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = quotaTestContract();
        quotaTestSpend($contract, 4998);
        $rows = EnterpriseUsageLedgerEntry::query()->count();

        $refusal = quotaTestRefusal(fn () => app(EnterpriseAiQuota::class)
            ->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_GENERATE, 3, 'ai_completion:over'));

        expect($refusal->limitCode)->toBe('enterprise_ai_quota')
            ->and($refusal->feature)->toBe('ai_units')
            ->and($refusal->context['reason'])->toBe('exhausted')
            ->and($refusal->context['scope'])->toBe('contract')
            ->and($refusal->limit)->toBe(5000)
            ->and($refusal->current)->toBe(4998)
            ->and($refusal->toArray())->toMatchArray(['type' => 'plan_limit', 'code' => 'enterprise_ai_quota'])
            ->and(app(EnterpriseQuota::class)->find('ai_completion:over'))->toBeNull()
            ->and(EnterpriseUsageLedgerEntry::query()->count())->toBe($rows)
            ->and(quotaTestCounter($contract)->used)->toBe(4998);
    });

    it('lets the charge run past 100% under allow, and shows the overage', function () {
        ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = quotaTestContract(['ai_overage_policy' => EnterpriseContract::OVERAGE_ALLOW]);
        $ai = app(EnterpriseAiQuota::class);
        quotaTestSpend($contract, 4999);

        $entry = $ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_GENERATE, 3, 'ai_completion:past');
        $ai->assertAvailable($workspace);
        $ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 1, 'ai_completion:further');

        expect($entry->units)->toBe(3)
            ->and($ai->paused($contract))->toBeFalse()
            ->and($ai->snapshot($contract))->toMatchArray([
                'used' => 5003,
                'limit' => 5000,
                'remaining' => 0,
                'overage' => 3,
                // 100.06%, rounded down like every meter.
                'percent' => 100.0,
                'paused' => false,
                'paused_manually' => false,
                'overage_policy' => 'allow',
            ]);
    });

    it('refuses with reason paused while staff pause AI by hand, even with units left', function (string $policy) {
        ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = quotaTestContract(['ai_overage_policy' => $policy]);
        $ai = app(EnterpriseAiQuota::class);
        $lifecycle = app(EnterpriseContractLifecycle::class);

        $contract = $lifecycle->pauseAi($contract, 'awaiting the purchase order');

        $refusal = quotaTestRefusal(fn () => $ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 1, 'ai_completion:paused'));
        $upFront = quotaTestRefusal(fn () => $ai->assertAvailable($workspace));

        expect($refusal->limitCode)->toBe('enterprise_ai_quota')
            ->and($refusal->context['reason'])->toBe('paused')
            ->and($upFront->limitCode)->toBe('enterprise_ai_quota')
            ->and($upFront->context['reason'])->toBe('paused')
            ->and($ai->paused($contract))->toBeTrue()
            ->and(EnterpriseUsageLedgerEntry::query()->count())->toBe(0)
            ->and(quotaTestCounter($contract)->used)->toBe(0);

        $contract = $lifecycle->resumeAi($contract);
        $ai->assertAvailable($workspace);

        expect($ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 1, 'ai_completion:resumed')->units)->toBe(1)
            ->and($ai->paused($contract))->toBeFalse();
    })->with([EnterpriseContract::OVERAGE_PAUSE, EnterpriseContract::OVERAGE_ALLOW]);

    it('refuses up front with reason exhausted once the pool is spent under pause', function () {
        ['contract' => $contract, 'workspace' => $workspace] = quotaTestContract();
        $ai = app(EnterpriseAiQuota::class);
        $ai->assertAvailable($workspace);

        quotaTestSpend($contract, 5000);
        $refusal = quotaTestRefusal(fn () => $ai->assertAvailable($workspace));

        expect($refusal->limitCode)->toBe('enterprise_ai_quota')
            ->and($refusal->context['reason'])->toBe('exhausted')
            ->and($ai->paused($contract))->toBeTrue();
    });
});

describe('exact fill', function () {
    it('lets a 1-unit charge take the last unit and refuses the next one', function () {
        ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = quotaTestContract();
        $ai = app(EnterpriseAiQuota::class);
        quotaTestSpend($contract, 4999);

        expect($ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 1, 'ai_completion:last')->units)->toBe(1)
            ->and(quotaTestCounter($contract)->used)->toBe(5000);

        $refusal = quotaTestRefusal(fn () => $ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 1, 'ai_completion:one-more'));
        expect($refusal->context['reason'])->toBe('exhausted')
            ->and($refusal->current)->toBe(5000)
            ->and(quotaTestCounter($contract)->used)->toBe(5000);
    });

    it('never charges part of a request that does not fit under pause', function () {
        ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = quotaTestContract();
        $ai = app(EnterpriseAiQuota::class);
        quotaTestSpend($contract, 4998);

        $refusal = quotaTestRefusal(fn () => $ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_GENERATE, 3, 'ai_completion:three'));

        expect($refusal->context['reason'])->toBe('exhausted')
            ->and(quotaTestCounter($contract)->used)->toBe(4998)
            ->and($ai->entry('ai_completion:three'))->toBeNull();

        // What does fit still goes through, to the last unit.
        expect($ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 2, 'ai_completion:two')->units)->toBe(2)
            ->and(quotaTestCounter($contract)->used)->toBe(5000);
    });
});

it('refuses only AI: messages keep flowing while AI is paused or spent', function () {
    ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = quotaTestContract();
    $ai = app(EnterpriseAiQuota::class);
    $messaging = app(EnterpriseMessagingQuota::class);
    $lifecycle = app(EnterpriseContractLifecycle::class);

    $contract = $lifecycle->pauseAi($contract, 'awaiting the purchase order');
    quotaTestRefusal(fn () => $ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 1, 'ai_completion:paused'));
    $whilePaused = $messaging->reserve($workspace, ['channel' => 'sms', 'purpose' => 'otp']);

    $contract = $lifecycle->resumeAi($contract);
    quotaTestSpend($contract, 5000);
    quotaTestRefusal(fn () => $ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 1, 'ai_completion:spent'));
    $whileSpent = $messaging->reserve($workspace, ['channel' => 'whatsapp', 'purpose' => 'reminder']);

    expect($whilePaused->status)->toBe(MessagingCreditReceipt::CONTRACT)
        ->and($whilePaused->allowed)->toBeTrue()
        ->and($whileSpent->status)->toBe(MessagingCreditReceipt::CONTRACT)
        ->and($whileSpent->allowed)->toBeTrue()
        ->and($messaging->snapshot($contract))->toMatchArray(['used' => 2, 'limit' => 6000]);
});

it('reports used, limit, remaining, percent and the pause state in the snapshot', function () {
    ['contract' => $contract] = quotaTestContract();
    $ai = app(EnterpriseAiQuota::class);
    quotaTestSpend($contract, 4000);

    $snapshot = $ai->snapshot($contract);
    expect($snapshot)->toMatchArray([
        'metric' => 'ai_units',
        'limited' => true,
        'quota' => 5000,
        'granted' => 0,
        'limit' => 5000,
        'used' => 4000,
        'remaining' => 1000,
        'overage' => 0,
        'percent' => 80.0,
        'paused' => false,
        'paused_manually' => false,
        'overage_policy' => 'pause',
        'pack_units' => 1000,
        'period_start' => $contract->starts_at->toIso8601String(),
        'period_end' => $contract->ends_at->toIso8601String(),
    ]);

    quotaTestSpend($contract, 1000);
    expect($ai->snapshot($contract))->toMatchArray(['used' => 5000, 'remaining' => 0, 'percent' => 100.0, 'paused' => true, 'paused_manually' => false]);

    $contract = app(EnterpriseContractLifecycle::class)->pauseAi($contract);
    expect($ai->snapshot($contract))->toMatchArray(['paused' => true, 'paused_manually' => true]);
});

it('carries a quota edited through the lifecycle into the year\'s counters', function () {
    ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = quotaTestContract();
    $ai = app(EnterpriseAiQuota::class);
    $lifecycle = app(EnterpriseContractLifecycle::class);
    quotaTestSpend($contract, 5000);
    quotaTestRefusal(fn () => $ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 1, 'ai_completion:full'));

    $contract = $lifecycle->update($contract, ['quotas' => ['ai_units' => 6000, 'messages' => 7000] + (array) $contract->quotas]);

    expect(quotaTestCounter($contract)->quota)->toBe(6000)
        ->and(quotaTestCounter($contract, EnterpriseContract::METRIC_MESSAGES)->quota)->toBe(7000)
        ->and($ai->snapshot($contract))->toMatchArray(['quota' => 6000, 'limit' => 6000, 'used' => 5000, 'remaining' => 1000, 'paused' => false])
        ->and($ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_GENERATE, 3, 'ai_completion:raised')->units)->toBe(3);

    // Lowered below what was used: the guard holds the new terms at once.
    $contract = $lifecycle->update($contract, quotaTestQuotas(4000));
    $refusal = quotaTestRefusal(fn () => $ai->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 1, 'ai_completion:lowered'));

    expect(quotaTestCounter($contract)->quota)->toBe(4000)
        ->and($refusal->context['reason'])->toBe('exhausted')
        ->and($refusal->limit)->toBe(4000)
        ->and($ai->snapshot($contract))->toMatchArray(['limit' => 4000, 'used' => 5003, 'remaining' => 0, 'overage' => 1003]);
});

describe('concurrency (sequential sanity, SQLite)', function () {
    it('never lets a run of charges from several workspaces push the pool past quota + granted under pause', function () {
        ['contract' => $contract, 'workspace' => $first, 'user' => $user] = quotaTestContract(quotaTestQuotas(100));
        $second = $this->createUserWorkspace(User::factory()->create());
        EnterpriseFixtures::link($contract->customer, $second);
        app(EnterpriseQuota::class)->addGrant($contract, EnterpriseContract::METRIC_AI, EnterpriseQuotaGrant::KIND_PACK, 20, ['packs' => 1]);
        $ai = app(EnterpriseAiQuota::class);

        $sizes = [3, 5, 1, 7, 3, 1, 5, 2];
        $charged = 0;
        $refused = 0;
        for ($i = 0; $i < 60; $i++) {
            $units = $sizes[$i % count($sizes)];
            try {
                $ai->charge($i % 2 === 0 ? $first : $second, $user, EnterpriseAiQuota::OP_FORM_CHAT, $units, 'race:' . $i);
                $charged += $units;
            } catch (PlanLimitException) {
                $refused++;
            }

            expect(quotaTestCounter($contract)->used)->toBeLessThanOrEqual(120);
        }

        $ledger = (int) EnterpriseUsageLedgerEntry::query()
            ->where('enterprise_contract_id', $contract->id)
            ->where('metric', EnterpriseContract::METRIC_AI)
            ->where('status', EnterpriseUsageLedgerEntry::STATUS_CHARGED)
            ->sum('units');

        expect($refused)->toBeGreaterThan(0)
            ->and(quotaTestCounter($contract)->used)->toBe(120)
            ->and($charged)->toBe(120)
            ->and($ledger)->toBe(120);
    });

    it('refuses a charge whose read of the counter went stale before its write', function () {
        ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = quotaTestContract();
        quotaTestSpend($contract, 4998);

        // Another request lands two units between this charge reading the
        // counter and writing it. Only the guarded UPDATE can notice.
        $interleaved = false;
        DB::listen(function (QueryExecuted $query) use (&$interleaved, $contract): void {
            if ($interleaved || ! str_starts_with(strtolower($query->sql), 'select') || ! str_contains($query->sql, 'enterprise_usage_counters')) {
                return;
            }
            $interleaved = true;
            DB::table('enterprise_usage_counters')
                ->where('enterprise_contract_id', $contract->id)
                ->where('metric', EnterpriseContract::METRIC_AI)
                ->update(['used' => DB::raw('used + 2')]);
        });

        $refusal = quotaTestRefusal(fn () => app(EnterpriseAiQuota::class)
            ->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 1, 'ai_completion:stale'));

        expect($interleaved)->toBeTrue()
            ->and($refusal->context['reason'])->toBe('exhausted')
            ->and($refusal->current)->toBe(5000)
            ->and(quotaTestCounter($contract)->used)->toBe(5000)
            ->and(app(EnterpriseQuota::class)->find('ai_completion:stale'))->toBeNull();
    });
});
