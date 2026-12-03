<?php

declare(strict_types=1);

use App\Models\Forms\FormSubmission;
use App\Services\Signature\Seal\NullSealProvider;
use App\Services\Signature\Seal\SealResult;

/*
| Pure unit tests for the sealing value objects + default no-op provider.
*/

it('builds seal-result factories with the right shape', function () {
    $reportedAt = '2026-09-01T12:00:00Z';
    $sealed = SealResult::sealed('test-seal', 'test-receipt', $reportedAt);
    expect($sealed->toArray())->toBe([
        'status' => 'sealed',
        'provider' => 'test-seal',
        'sealed_at' => $reportedAt,
        'reference' => 'test-receipt',
    ]);
    expect($sealed->isSealed())->toBeTrue();

    expect(SealResult::pending('test-seal', 'test-receipt')->toArray())
        ->toBe(['status' => 'pending', 'provider' => 'test-seal', 'reference' => 'test-receipt']);

    expect(SealResult::failed('test-seal', 'test-error')->toArray())
        ->toBe(['status' => 'failed', 'provider' => 'test-seal', 'error' => 'test-error']);

    expect(SealResult::skipped('null')->toArray())->toBe(['status' => 'skipped', 'provider' => 'null']);
    expect(SealResult::skipped('null')->isSealed())->toBeFalse();
});

it('requires an explicit provider timestamp instead of inventing one', function () {
    expect(fn () => SealResult::sealed('test-seal', 'test-receipt'))
        ->toThrow(ArgumentCountError::class);
});

it('preserves valid provider timestamps without replacing them with local time', function (string $reportedAt) {
    expect(SealResult::sealed('test-seal', 'test-receipt', $reportedAt)->sealedAt)->toBe($reportedAt);
})->with([
    'UTC' => ['2026-09-01T12:00:00Z'],
    'offset' => ['2026-09-01T15:00:00+03:00'],
    'milliseconds' => ['2026-09-01T12:00:00.123Z'],
    'microseconds' => ['2026-09-01T12:00:00.123456-04:00'],
]);

it('rejects malformed or contradictory provider reports', function (array $overrides) {
    $values = array_replace([
        'status' => 'sealed',
        'provider' => 'test-seal',
        'sealedAt' => '2026-09-01T12:00:00Z',
        'reference' => 'test-receipt',
        'error' => null,
    ], $overrides);

    expect(fn () => new SealResult(...$values))->toThrow(InvalidArgumentException::class);
})->with([
    'unknown status' => [['status' => 'success']],
    'blank status' => [['status' => '']],
    'missing provider identifier' => [['provider' => '']],
    'blank provider identifier' => [['provider' => '  ']],
    'noncanonical provider identifier' => [['provider' => 'Test Seal']],
    'provider identifier with controls' => [['provider' => "test-seal\n"]],
    'null provider claiming completion' => [['provider' => 'null']],
    'null provider claiming pending work' => [['provider' => 'null', 'status' => 'pending', 'sealedAt' => null]],
    'missing receipt' => [['reference' => null]],
    'blank receipt' => [['reference' => '  ']],
    'missing timestamp' => [['sealedAt' => null]],
    'relative timestamp' => [['sealedAt' => 'now']],
    'timestamp without timezone' => [['sealedAt' => '2026-09-01T12:00:00']],
    'invalid calendar date' => [['sealedAt' => '2026-02-30T12:00:00Z']],
    'invalid clock time' => [['sealedAt' => '2026-09-01T25:00:00Z']],
    'invalid offset' => [['sealedAt' => '2026-09-01T12:00:00+99:99']],
    'pending report with sealing time' => [['status' => 'pending']],
    'failed report with sealing time' => [['status' => 'failed']],
    'skipped report with sealing time' => [['status' => 'skipped', 'reference' => null]],
    'completed report with error' => [['error' => 'test-error']],
    'pending report without reference' => [['status' => 'pending', 'sealedAt' => null, 'reference' => null]],
    'pending report with error' => [['status' => 'pending', 'sealedAt' => null, 'error' => 'test-error']],
    'skipped report with reference' => [['status' => 'skipped', 'sealedAt' => null]],
    'skipped report with error' => [['status' => 'skipped', 'sealedAt' => null, 'reference' => null, 'error' => 'test-error']],
    'blank failure reason' => [['status' => 'failed', 'sealedAt' => null, 'error' => '  ']],
]);

it('null provider reports skipped without touching anything', function () {
    $provider = new NullSealProvider();

    expect($provider->name())->toBe('null');

    $result = $provider->seal(new FormSubmission());
    expect($result->status)->toBe(SealResult::STATUS_SKIPPED);
    expect($result->isSealed())->toBeFalse();
});
