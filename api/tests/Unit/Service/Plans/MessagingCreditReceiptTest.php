<?php

use App\Service\Plans\MessagingCreditReceipt;
use App\Service\Plans\PlanUsageCounter;

it('round-trips only the closed messaging credit receipt facts', function () {
    foreach ([
        MessagingCreditReceipt::charged(4, '2026-09'),
        MessagingCreditReceipt::denied(4),
        MessagingCreditReceipt::denied(null),
        MessagingCreditReceipt::pricingDisabled(4),
        MessagingCreditReceipt::pricingDisabled(null),
        MessagingCreditReceipt::unlimited(4),
    ] as $receipt) {
        $restored = MessagingCreditReceipt::fromArray($receipt->toArray());
        expect($restored->toArray())->toBe($receipt->toArray())
            ->and($restored->allowed)->toBe($receipt->allowed)
            ->and($restored->charged)->toBe($receipt->charged);
    }
});

it('refuses malformed or incoherent persisted messaging credit receipts', function (array $change) {
    $value = [
        'format_version' => 1,
        'status' => 'charged',
        'workspace_id' => 4,
        'period' => '2026-09',
    ];

    expect(fn () => MessagingCreditReceipt::fromArray(array_replace($value, $change)))
        ->toThrow(InvalidArgumentException::class);
})->with([
    'unsupported version' => [['format_version' => 2]],
    'coerced version' => [['format_version' => '1']],
    'unknown status' => [['status' => 'sent']],
    'coerced workspace' => [['workspace_id' => '4']],
    'boolean workspace' => [['workspace_id' => true]],
    'missing charged workspace' => [['workspace_id' => null]],
    'zero workspace' => [['workspace_id' => 0]],
    'negative workspace' => [['workspace_id' => -4]],
    'missing charged period' => [['period' => null]],
    'imprecise period' => [['period' => '2026-9']],
    'invalid month' => [['period' => '2026-13']],
    'coerced period' => [['period' => 202609]],
    'period suffix' => [['period' => "2026-09\n"]],
    'uncharged with period' => [['status' => 'unlimited']],
    'denied with period' => [['status' => 'denied']],
    'extra grant-shaped data' => [['allowed' => true]],
]);

it('refuses a receipt with missing facts instead of manufacturing defaults', function () {
    expect(fn () => MessagingCreditReceipt::fromArray([
        'format_version' => 1,
        'status' => 'denied',
        'workspace_id' => 4,
    ]))->toThrow(InvalidArgumentException::class);
});

it('requires a persisted workspace for an unlimited receipt', function () {
    expect(fn () => MessagingCreditReceipt::fromArray([
        'format_version' => 1,
        'status' => 'unlimited',
        'workspace_id' => null,
        'period' => null,
    ]))->toThrow(InvalidArgumentException::class);
});

it('keeps receipt facts immutable', function () {
    $receipt = MessagingCreditReceipt::charged(4, '2026-09');

    expect(fn () => $receipt->period = '2026-10')->toThrow(Error::class)
        ->and(fn () => $receipt->workspaceId = 5)->toThrow(Error::class)
        ->and(fn () => $receipt->charged = false)->toThrow(Error::class);
});

it('rejects an invalid explicit counter period before any database access', function (string $period) {
    expect(fn () => PlanUsageCounter::increment(
        PlanUsageCounter::SCOPE_WORKSPACE,
        4,
        PlanUsageCounter::METRIC_MESSAGING_CREDITS,
        period: $period,
    ))->toThrow(InvalidArgumentException::class)
        ->and(fn () => PlanUsageCounter::used(
            PlanUsageCounter::SCOPE_WORKSPACE,
            4,
            PlanUsageCounter::METRIC_MESSAGING_CREDITS,
            period: $period,
        ))->toThrow(InvalidArgumentException::class);
})->with(['', '2026-9', '2026-00', '2026-13', '202609', "2026-09\n"]);
