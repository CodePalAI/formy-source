<?php

use App\Jobs\Marketing\SendMetaConversion;
use App\Service\Marketing\MetaConversions;
use App\Service\Marketing\PaddlePurchaseEvidence;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;

beforeEach(function () {
    Carbon::setTestNow('2026-09-05T12:00:00Z');
    Queue::fake();
    Http::preventStrayRequests();
    config(['services.meta_conversions.pixel_id' => 'synthetic', 'services.meta_conversions.access_token' => 'synthetic']);
});
afterEach(fn () => Carbon::setTestNow());

function purchaseEvidenceFixture(): array
{
    $user = test()->createUser(['email' => 'buyer@billing.test']);
    $customer = $user->customer()->create(['paddle_id' => 'ctm_'.str_repeat('a', 26)]);
    $record = $user->transactions()->create([
        'paddle_id' => 'txn_'.str_repeat('b', 26), 'status' => 'completed',
        'currency' => 'ILS', 'total' => '11800', 'tax' => '1800', 'billed_at' => now()->subHour(),
    ]);
    $payload = [
        'occurred_at' => now()->toIso8601String(),
        'data' => [
            'id' => $record->paddle_id, 'customer_id' => $customer->paddle_id,
            'status' => 'completed', 'currency_code' => 'ILS', 'origin' => 'web',
            'custom_data' => ['app' => 'formy', 'marketing_consent' => 'granted', 'plan_family' => 'basic', 'plan' => 'monthly'],
            'payments' => [[
                'payment_attempt_id' => (string) Str::uuid(), 'status' => 'captured',
                'amount' => '10000', 'captured_at' => now()->subMinute()->toIso8601String(),
            ]],
        ],
    ];

    return [$user, $record, $payload];
}

it('sums distinct positive captures, not failed attempts, original totals or duplicate records', function () {
    [$user, $record, $payload] = purchaseEvidenceFixture();
    $first = $payload['data']['payments'][0];
    $payload['data']['payments'] = [
        ['payment_attempt_id' => (string) Str::uuid(), 'status' => 'error', 'amount' => '11800', 'captured_at' => null],
        $first, $first,
        ['payment_attempt_id' => (string) Str::uuid(), 'status' => 'captured', 'amount' => '500', 'captured_at' => now()->subSeconds(30)->toIso8601String()],
    ];
    $result = app(PaddlePurchaseEvidence::class)->classify($user, $record, $payload);
    expect($result['gross_captured_minor_units'])->toBe('10500')
        ->and($result['distinct_positive_captures'])->toBe(2)
        ->and($result['captured_at'])->toBe(now()->subSeconds(30)->timestamp);
    Http::assertNothingSent();
});

it('withholds unsupported evidence without fallback amounts or raw diagnostic payloads', function (string $case, string $reason) {
    [$user, $record, $payload] = purchaseEvidenceFixture();
    switch ($case) {
        case 'full-credit':
            $payload['data']['payments'] = [];
            $payload['data']['details']['totals'] = ['total' => '11800', 'credit' => '11800', 'grand_total' => '0'];
            break;
        case 'missing': unset($payload['data']['payments']);
            break;
        case 'zero': $payload['data']['payments'][0]['amount'] = '0';
            break;
        case 'negative': $payload['data']['payments'][0]['amount'] = '-1';
            break;
        case 'decimal': $payload['data']['payments'][0]['amount'] = '1.5';
            break;
        case 'huge': $payload['data']['payments'][0]['amount'] = (string) PHP_INT_MAX;
            break;
        case 'authorized': $payload['data']['payments'][0]['status'] = 'authorized';
            break;
        case 'flagged': $payload['data']['payments'][0]['status'] = 'authorized_flagged';
            break;
        case 'failed': $payload['data']['payments'][0]['status'] = 'error';
            break;
        case 'missing-time': unset($payload['data']['payments'][0]['captured_at']);
            break;
        case 'bad-time': $payload['data']['payments'][0]['captured_at'] = '2026-02-30T12:00:00Z';
            break;
        case 'future': $payload['data']['payments'][0]['captured_at'] = now()->addMinute()->toIso8601String();
            break;
        case 'after-event': $payload['occurred_at'] = now()->subHours(2)->toIso8601String();
            break;
        case 'conflict':
            $payload['data']['payments'][] = array_merge($payload['data']['payments'][0], ['amount' => '20000']);
            break;
        case 'currency': $payload['data']['currency_code'] = 'USD';
            break;
        case 'customer': $payload['data']['customer_id'] = 'ctm_'.str_repeat('z', 26);
            break;
        case 'id': $payload['data']['id'] = 'txn_'.str_repeat('z', 26);
            break;
        case 'morph': $record->forceFill(['billable_type' => App\Models\Workspace::class])->save();
            break;
        case 'owner': $record->forceFill(['billable_id' => $user->id + 100])->save();
            break;
        case 'unpersisted': $record->exists = false;
            break;
        case 'status': $payload['data']['status'] = 'paid';
            break;
        case 'event-time': $payload['occurred_at'] = now()->addMinute()->toIso8601String();
            break;
        case 'attempt-id': $payload['data']['payments'][0]['payment_attempt_id'] = 'invalid';
            break;
        case 'attempt-state': $payload['data']['payments'][0]['status'] = 'malformed';
            break;
        case 'sum-overflow':
            $payload['data']['payments'][0]['amount'] = '9007199254740991';
            $payload['data']['payments'][] = array_merge($payload['data']['payments'][0], [
                'payment_attempt_id' => (string) Str::uuid(), 'amount' => '1',
            ]);
            break;
    }
    Log::spy();
    expect(app(PaddlePurchaseEvidence::class)->classify($user, $record, $payload))->toBe([
        'status' => 'unavailable', 'contract_version' => PaddlePurchaseEvidence::VERSION, 'reason' => $reason,
    ]);
    expect(app(MetaConversions::class)->recordPurchase($user, $record, $payload))->toBeNull();
    Queue::assertNotPushed(SendMetaConversion::class);
    Log::shouldHaveReceived('info')->with('Meta Purchase withheld: gross capture evidence unavailable', [
        'evidence_contract' => PaddlePurchaseEvidence::VERSION, 'reason' => $reason,
    ]);
})->with([
    ['full-credit', 'no_positive_capture_observed'], ['missing', 'payment_attempts_missing_or_malformed'],
    ['zero', 'no_positive_capture_observed'], ['negative', 'capture_amount_invalid'], ['decimal', 'capture_amount_invalid'],
    ['huge', 'capture_sum_not_safely_representable'], ['authorized', 'no_positive_capture_observed'],
    ['flagged', 'no_positive_capture_observed'], ['failed', 'no_positive_capture_observed'],
    ['missing-time', 'capture_time_invalid'], ['bad-time', 'capture_time_invalid'],
    ['future', 'capture_time_invalid'], ['after-event', 'capture_time_invalid'],
    ['conflict', 'conflicting_payment_attempt'], ['currency', 'currency_mismatch'],
    ['customer', 'customer_mismatch'], ['id', 'transaction_identity_mismatch'],
    ['morph', 'billable_mismatch'], ['owner', 'billable_mismatch'],
    ['unpersisted', 'transaction_not_persisted'], ['status', 'transaction_not_completed'],
    ['event-time', 'event_time_invalid'], ['attempt-id', 'payment_attempt_invalid'],
    ['attempt-state', 'payment_attempt_invalid'], ['sum-overflow', 'capture_sum_not_safely_representable'],
]);

it('accepts out-of-order attempts using the actual latest capture time and correct currency exponent', function () {
    [$user, $record, $payload] = purchaseEvidenceFixture();
    $record->forceFill(['currency' => 'JPY'])->save();
    $payload['data']['currency_code'] = 'JPY';
    $payload['data']['payments'][] = [
        'payment_attempt_id' => (string) Str::uuid(), 'status' => 'captured',
        'amount' => '200', 'captured_at' => now()->subHours(2)->toIso8601String(),
    ];
    app(MetaConversions::class)->recordPurchase($user, $record, $payload);
    Queue::assertPushed(
        SendMetaConversion::class,
        fn ($job) =>
        $job->event['event_time'] === now()->subMinute()->timestamp
        && $job->event['custom_data']['value'] === 10200.0
        && $job->event['custom_data']['currency'] === 'JPY'
    );
});
