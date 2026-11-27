<?php

use App\Service\PaddleCheckoutFunnel;

it('reports only Formy checkout aggregates without PII', function () {
    $fetch = function () {
        return [
            'data' => [
                [
                    'id' => 'txn_formy_draft',
                    'origin' => 'api',
                    'status' => 'draft',
                    'custom_data' => ['plan_family' => 'basic', 'plan' => 'monthly'],
                    'customer_id' => 'ctm_draft',
                    'customer' => ['email' => 'private@example.com'],
                    'available_payment_methods' => ['card', 'paypal'],
                    'payments' => [],
                    'checkout' => ['url' => 'https://formy.co.il/redirect/checkout?_ptxn=txn_formy_draft'],
                ],
                [
                    'id' => 'txn_formy_failed',
                    'origin' => 'web',
                    'status' => 'ready',
                    'custom_data' => [
                        'app' => 'formy',
                        'plan_family' => 'pro',
                        'plan' => 'yearly',
                        'checkout_variant' => 'one-page',
                        'source_surface' => 'pricing_page',
                        'gate' => 'pricing_page_cta',
                    ],
                    'customer_id' => 'ctm_failed',
                    'customer' => null,
                    'available_payment_methods' => ['card', 'google_pay'],
                    'payments' => [[
                        'status' => 'error',
                        'error_code' => 'declined',
                        'method_details' => ['type' => 'card'],
                    ]],
                    'checkout' => ['url' => 'https://formy.co.il/redirect/checkout?_ptxn=txn_formy_failed'],
                ],
                [
                    'id' => 'txn_formy_paid',
                    'origin' => 'web',
                    'status' => 'completed',
                    'custom_data' => [
                        'app' => 'formy',
                        'plan_family' => 'lite',
                        'plan' => 'monthly',
                        'checkout_variant' => 'one-page',
                        'source_surface' => 'upgrade_modal',
                        'gate' => 'subscription_modal',
                    ],
                    'customer_id' => 'ctm_paid',
                    'customer' => ['email' => 'paid@example.com'],
                    'available_payment_methods' => ['card', 'paypal'],
                    'payments' => [[
                        'status' => 'captured',
                        'method_details' => ['type' => 'paypal'],
                    ]],
                    'checkout' => ['url' => 'https://formy.co.il/redirect/checkout?_ptxn=txn_formy_paid'],
                ],
                [
                    'id' => 'txn_codepal',
                    'origin' => 'web',
                    'status' => 'completed',
                    'custom_data' => ['app' => 'codepal', 'plan_family' => 'standard'],
                    'customer' => ['email' => 'other@example.com'],
                    'payments' => [],
                    'checkout' => ['url' => 'https://codepal.ai/checkout?_ptxn=txn_codepal'],
                ],
            ],
            'meta' => ['pagination' => ['has_more' => false]],
        ];
    };

    $report = (new PaddleCheckoutFunnel($fetch))->report(60);

    expect($report['transaction_records'])->toBe(3)
        ->and($report['source_transaction_records'])->toBe(4)
        ->and($report['other_app_or_unclassified_records'])->toBe(1)
        ->and($report['completed_records'])->toBe(1)
        ->and($report['draft_or_ready_records'])->toBe(2)
        ->and($report['by_origin'])->toBe(['web' => 2, 'api' => 1])
        ->and($report['by_stage'])->toBe([
            'draft' => 1,
            'ready_after_failed_attempt' => 1,
        ])
        ->and($report['by_source'])->toBe([
            'unknown' => 1,
            'pricing_page' => 1,
            'upgrade_modal' => 1,
        ])
        ->and($report['by_gate'])->toBe([
            'unknown' => 1,
            'pricing_page_cta' => 1,
            'subscription_modal' => 1,
        ])
        ->and($report['by_available_payment_method'])->toBe([
            'card' => 3,
            'paypal' => 2,
            'google_pay' => 1,
        ])
        ->and($report['by_payment_method'])->toBe(['card' => 1, 'paypal' => 1])
        ->and($report['by_payment_error'])->toBe(['declined' => 1])
        ->and($report['checkout_links'])->toBe(['valid' => 3])
        ->and($report['customer_email'])->toBe(['present' => 2, 'missing' => 1])
        ->and($report['customer_reference'])->toBe(['present' => 3, 'missing' => 0]);

    $encoded = json_encode($report);
    expect($encoded)->not->toContain('private@example.com')
        ->and($encoded)->not->toContain('paid@example.com')
        ->and($encoded)->not->toContain('txn_formy');
});

it('keeps billed, paid, fully credited completed and recurring records separate from checkout conversion', function () {
    $records = [];
    foreach (['billed', 'paid', 'completed', 'draft', 'ready'] as $status) {
        $records[] = [
            'id' => 'txn_'.$status, 'status' => $status,
            'origin' => $status === 'paid' ? 'subscription_recurring' : 'web',
            'custom_data' => ['app' => 'formy'], 'payments' => [],
            'details' => ['totals' => ['total' => '11800', 'credit' => '11800', 'grand_total' => '0']],
        ];
    }
    $report = (new PaddleCheckoutFunnel(fn () => [
        'data' => $records, 'meta' => ['pagination' => ['has_more' => false]],
    ]))->report();
    expect($report['billed_records'])->toBe(1)
        ->and($report['paid_records'])->toBe(1)
        ->and($report['completed_records'])->toBe(1)
        ->and($report['draft_or_ready_records'])->toBe(2)
        ->and($report['checkout_conversion_rate']['value'])->toBeNull()
        ->and($report['captured_payment_accounts']['value'])->toBeNull()
        ->and($report['net_retained_revenue']['value'])->toBeNull()
        ->and($report['by_origin']['subscription_recurring'])->toBe(1);
    foreach (['sessions', 'completed', 'abandoned', 'conversion_rate', 'abandonment_rate'] as $legacy) {
        expect($report)->not->toHaveKey($legacy);
    }
});

it('does not echo customer-controlled custom-data dimensions', function () {
    $private = 'someone@private.test';
    $report = (new PaddleCheckoutFunnel(fn () => [
        'data' => [[
            'id' => 'txn_private', 'status' => 'ready',
            'custom_data' => [
                'app' => 'formy', 'plan_family' => $private, 'plan' => $private,
                'checkout_variant' => $private, 'source_surface' => $private, 'gate' => $private,
            ],
        ]],
        'meta' => ['pagination' => ['has_more' => false]],
    ]))->report();
    expect(json_encode($report))->not->toContain($private);
    foreach (['by_plan', 'by_interval', 'by_variant', 'by_source', 'by_gate'] as $dimension) {
        expect($report[$dimension])->toBe(['unknown' => 1]);
    }
});

it('deduplicates transaction entities across completed pagination', function () {
    $calls = 0;
    $record = ['id' => 'txn_once', 'status' => 'completed', 'custom_data' => ['app' => 'formy']];
    $report = (new PaddleCheckoutFunnel(function () use (&$calls, $record) {
        $calls++;
        return [
            'data' => [$record],
            'meta' => ['pagination' => ['has_more' => $calls === 1, 'next' => 'https://api.paddle.com/transactions?after=txn_once']],
        ];
    }))->report();
    expect($calls)->toBe(2)->and($report['transaction_records'])->toBe(1);
});

it('rejects incomplete provider coverage rather than reporting a successful zero', function (array $response) {
    expect(fn () => (new PaddleCheckoutFunnel(fn () => $response))->report())
        ->toThrow(UnexpectedValueException::class);
})->with([
    [['error' => ['detail' => 'unavailable']]],
    [['data' => [], 'meta' => ['pagination' => ['has_more' => true]]]],
    [['data' => [['status' => 'completed']], 'meta' => ['pagination' => ['has_more' => false]]]],
]);

it('keeps failures from other products on the shared Paddle account out of Formy failures', function () {
    $failed = fn (string $code) => ['status' => 'error', 'error_code' => $code, 'method_details' => ['type' => 'card']];
    $report = (new PaddleCheckoutFunnel(fn () => [
        'data' => [
            [
                'id' => 'txn_formy_retried', 'origin' => 'web', 'status' => 'completed',
                'custom_data' => ['app' => 'formy'],
                'payments' => [['status' => 'captured', 'method_details' => ['type' => 'card']], $failed('declined')],
            ],
            [
                'id' => 'txn_formy_renewal', 'origin' => 'subscription_recurring', 'status' => 'past_due',
                'custom_data' => ['app' => 'formy'],
                'payments' => [$failed('blocked_card'), $failed('canceled')],
            ],
            [
                'id' => 'txn_sibling', 'origin' => 'subscription_recurring', 'status' => 'past_due',
                'custom_data' => ['app' => 'codepal'],
                'payments' => [$failed('insufficient_funds'), $failed('insufficient_funds'), $failed('declined')],
            ],
        ],
        'meta' => ['pagination' => ['has_more' => false]],
    ]))->report();

    expect($report['by_payment_error'])->toBe(['declined' => 1, 'blocked_card' => 1, 'canceled' => 1])
        ->and($report['failed_transactions_by_origin_status'])->toBe([
            'web|completed' => 1,
            'subscription_recurring|past_due' => 1,
        ])
        ->and($report['other_app_failed_payment_attempts'])->toBe(3)
        ->and(json_encode($report))->not->toContain('insufficient_funds')
        ->and(json_encode($report))->not->toContain('txn_sibling');
});
