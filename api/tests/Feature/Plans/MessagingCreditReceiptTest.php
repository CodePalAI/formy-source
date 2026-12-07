<?php

use App\Service\Plans\MessagingCreditReceipt;
use App\Service\Plans\PlanPolicy;
use App\Service\Plans\PlanUsageCounter;
use Carbon\CarbonImmutable;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\DB;

beforeEach(function () {
    config(['formy.pricing_enabled' => true]);
    foreach (['free', 'lite', 'basic', 'pro', 'enterprise'] as $tier) {
        config([
            "plans.tiers.{$tier}.features.phone_delivery" => true,
            "plans.tiers.{$tier}.limits.messaging_credits_per_month" => 5,
        ]);
    }
    $this->creditOwner = $this->createUserOnTier('lite');
    $this->creditWorkspace = $this->createUserWorkspace($this->creditOwner);
});

afterEach(function () {
    $this->travelBack();
});

it('keeps a counter increment in its written period across a clock rollover', function () {
    $this->travelTo(CarbonImmutable::parse('2026-09-30 23:59:59', 'UTC'));
    $advanced = false;
    DB::listen(function (QueryExecuted $query) use (&$advanced): void {
        if (!$advanced && str_starts_with(strtolower($query->sql), 'insert')
            && str_contains($query->sql, 'plan_usage_counters')) {
            $advanced = true;
            $this->travelTo(CarbonImmutable::parse('2026-10-01 00:00:00', 'UTC'));
        }
    });

    $used = PlanUsageCounter::increment(
        PlanUsageCounter::SCOPE_WORKSPACE,
        $this->creditWorkspace->id,
        PlanUsageCounter::METRIC_MESSAGING_CREDITS,
    );

    expect($advanced)->toBeTrue()
        ->and($used)->toBe(1)
        ->and(DB::table('plan_usage_counters')->where('period', '2026-09')->value('used'))->toBe(1)
        ->and(DB::table('plan_usage_counters')->where('period', '2026-10')->exists())->toBeFalse();
});

it('returns the exact persisted workspace and period for a charged messaging credit', function () {
    $this->travelTo(CarbonImmutable::parse('2026-09-21 12:00:00', 'UTC'));

    $receipt = PlanPolicy::reserveMessagingCreditWithReceipt($this->creditWorkspace);

    expect($receipt)->toBeInstanceOf(MessagingCreditReceipt::class)
        ->and($receipt->allowed)->toBeTrue()
        ->and($receipt->charged)->toBeTrue()
        ->and($receipt->toArray())->toBe([
            'format_version' => 1,
            'status' => 'charged',
            'workspace_id' => $this->creditWorkspace->id,
            'period' => '2026-09',
        ])
        ->and(PlanPolicy::messagingCreditsUsed($this->creditWorkspace))->toBe(1);
});

it('binds an accepted credit receipt to the increment period rather than the later clock', function () {
    $this->travelTo(CarbonImmutable::parse('2026-09-30 23:59:59', 'UTC'));
    $advanced = false;
    DB::listen(function (QueryExecuted $query) use (&$advanced): void {
        if (!$advanced && str_starts_with(strtolower($query->sql), 'insert')
            && str_contains($query->sql, 'plan_usage_counters')) {
            $advanced = true;
            $this->travelTo(CarbonImmutable::parse('2026-10-01 00:00:00', 'UTC'));
        }
    });

    $receipt = PlanPolicy::reserveMessagingCreditWithReceipt($this->creditWorkspace);

    expect($advanced)->toBeTrue()
        ->and($receipt->allowed)->toBeTrue()
        ->and($receipt->charged)->toBeTrue()
        ->and($receipt->period)->toBe('2026-09')
        ->and(PlanUsageCounter::used(
            PlanUsageCounter::SCOPE_WORKSPACE,
            $this->creditWorkspace->id,
            PlanUsageCounter::METRIC_MESSAGING_CREDITS,
            period: $receipt->period,
        ))->toBe(1)
        ->and(PlanPolicy::messagingCreditsUsed($this->creditWorkspace))->toBe(0);
});

it('refuses and releases an over-limit increment in its original period after rollover', function () {
    $this->travelTo(CarbonImmutable::parse('2026-09-30 23:59:59', 'UTC'));
    PlanUsageCounter::increment(
        PlanUsageCounter::SCOPE_WORKSPACE,
        $this->creditWorkspace->id,
        PlanUsageCounter::METRIC_MESSAGING_CREDITS,
        5,
    );
    $advanced = false;
    DB::listen(function (QueryExecuted $query) use (&$advanced): void {
        if (!$advanced && str_starts_with(strtolower($query->sql), 'insert')
            && str_contains($query->sql, 'plan_usage_counters')) {
            $advanced = true;
            $this->travelTo(CarbonImmutable::parse('2026-10-01 00:00:00', 'UTC'));
        }
    });

    $receipt = PlanPolicy::reserveMessagingCreditWithReceipt($this->creditWorkspace);

    expect($advanced)->toBeTrue()
        ->and($receipt->allowed)->toBeFalse()
        ->and($receipt->charged)->toBeFalse()
        ->and($receipt->status)->toBe(MessagingCreditReceipt::DENIED)
        ->and($receipt->period)->toBeNull()
        ->and(DB::table('plan_usage_counters')->where('period', '2026-09')->value('used'))->toBe(5)
        ->and(DB::table('plan_usage_counters')->where('period', '2026-10')->exists())->toBeFalse();
});

it('distinguishes pricing-disabled admission without writing a counter', function () {
    config(['formy.pricing_enabled' => false]);

    foreach ([$this->creditWorkspace, null] as $workspace) {
        $receipt = PlanPolicy::reserveMessagingCreditWithReceipt($workspace);
        expect($receipt->allowed)->toBeTrue()
            ->and($receipt->charged)->toBeFalse()
            ->and($receipt->status)->toBe(MessagingCreditReceipt::PRICING_DISABLED)
            ->and($receipt->workspaceId)->toBe($workspace?->id)
            ->and($receipt->period)->toBeNull();
    }
    expect(DB::table('plan_usage_counters')->count())->toBe(0);
});

it('distinguishes unlimited admission without inventing a refundable charge', function () {
    foreach (['free', 'lite', 'basic', 'pro', 'enterprise'] as $tier) {
        config(["plans.tiers.{$tier}.limits.messaging_credits_per_month" => null]);
    }

    $receipt = PlanPolicy::reserveMessagingCreditWithReceipt($this->creditWorkspace);

    expect($receipt->allowed)->toBeTrue()
        ->and($receipt->charged)->toBeFalse()
        ->and($receipt->status)->toBe(MessagingCreditReceipt::UNLIMITED)
        ->and($receipt->workspaceId)->toBe($this->creditWorkspace->id)
        ->and($receipt->period)->toBeNull()
        ->and(DB::table('plan_usage_counters')->count())->toBe(0);
});

it('refuses a missing workspace while pricing is enabled', function () {
    $receipt = PlanPolicy::reserveMessagingCreditWithReceipt(null);

    expect($receipt->allowed)->toBeFalse()
        ->and($receipt->charged)->toBeFalse()
        ->and($receipt->workspaceId)->toBeNull()
        ->and($receipt->period)->toBeNull()
        ->and(DB::table('plan_usage_counters')->count())->toBe(0);
});

it('preserves phone feature and zero-allowance refusal without a charge', function (bool $phone, int $limit) {
    foreach (['free', 'lite', 'basic', 'pro', 'enterprise'] as $tier) {
        config([
            "plans.tiers.{$tier}.features.phone_delivery" => $phone,
            "plans.tiers.{$tier}.limits.messaging_credits_per_month" => $limit,
        ]);
    }

    $receipt = PlanPolicy::reserveMessagingCreditWithReceipt($this->creditWorkspace);

    expect($receipt->allowed)->toBeFalse()
        ->and($receipt->charged)->toBeFalse()
        ->and($receipt->status)->toBe(MessagingCreditReceipt::DENIED)
        ->and($receipt->workspaceId)->toBe($this->creditWorkspace->id)
        ->and($receipt->period)->toBeNull()
        ->and(DB::table('plan_usage_counters')->count())->toBe(0);
})->with([
    'phone unavailable' => [false, 5],
    'zero allowance' => [true, 0],
]);

it('lets an owner refund the recorded period without consulting a later plan or month', function () {
    $this->travelTo(CarbonImmutable::parse('2026-09-30 23:59:59', 'UTC'));
    $receipt = PlanPolicy::reserveMessagingCreditWithReceipt($this->creditWorkspace);
    $this->travelTo(CarbonImmutable::parse('2026-10-01 00:00:00', 'UTC'));
    PlanUsageCounter::increment(
        PlanUsageCounter::SCOPE_WORKSPACE,
        $this->creditWorkspace->id,
        PlanUsageCounter::METRIC_MESSAGING_CREDITS,
        3,
    );
    config(['formy.pricing_enabled' => false]);

    PlanUsageCounter::refund(
        PlanUsageCounter::SCOPE_WORKSPACE,
        $receipt->workspaceId,
        PlanUsageCounter::METRIC_MESSAGING_CREDITS,
        period: $receipt->period,
    );

    expect($receipt->charged)->toBeTrue()
        ->and(DB::table('plan_usage_counters')->where('period', '2026-09')->value('used'))->toBe(0)
        ->and(DB::table('plan_usage_counters')->where('period', '2026-10')->value('used'))->toBe(3);
});

it('rolls a receipt charge back with its owning database transaction', function () {
    expect(fn () => DB::transaction(function (): void {
        $receipt = PlanPolicy::reserveMessagingCreditWithReceipt($this->creditWorkspace);
        expect($receipt->charged)->toBeTrue();
        throw new RuntimeException('cancel owning intent');
    }))->toThrow(RuntimeException::class, 'cancel owning intent');

    expect(DB::table('plan_usage_counters')->count())->toBe(0);
});

it('keeps the ordinary reservation caller boolean and its original refusal behavior', function () {
    for ($i = 0; $i < 5; $i++) {
        expect(PlanPolicy::reserveMessagingCredit($this->creditWorkspace))->toBeTrue();
    }

    expect(PlanPolicy::reserveMessagingCredit($this->creditWorkspace))->toBeFalse()
        ->and(PlanPolicy::messagingCreditsUsed($this->creditWorkspace))->toBe(5);
});

it('uses one explicit period for both a counter write and its reread', function () {
    $this->travelTo(CarbonImmutable::parse('2026-10-01 00:00:00', 'UTC'));

    $used = PlanUsageCounter::increment(
        PlanUsageCounter::SCOPE_WORKSPACE,
        $this->creditWorkspace->id,
        PlanUsageCounter::METRIC_MESSAGING_CREDITS,
        2,
        period: '2026-09',
    );

    expect($used)->toBe(2)
        ->and(PlanUsageCounter::used(
            PlanUsageCounter::SCOPE_WORKSPACE,
            $this->creditWorkspace->id,
            PlanUsageCounter::METRIC_MESSAGING_CREDITS,
            period: '2026-09',
        ))->toBe(2)
        ->and(PlanPolicy::messagingCreditsUsed($this->creditWorkspace))->toBe(0);
});
