<?php

use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Schemas\ContractViolation;
use Tests\TestCase;

uses(TestCase::class);

beforeEach(function () {
    config(['app.key' => 'base64:'.base64_encode(str_repeat('k', 32))]);
});

it('canonicalizes objects without erasing semantic JSON distinctions', function () {
    $payloads = new OperationPayloads();
    expect($payloads->digest((object) ['b' => 2, 'a' => 1], 100))
        ->toBe($payloads->digest((object) ['a' => 1, 'b' => 2], 100));

    foreach ([
        [(object) [], []],
        [1, 1.0],
        [1, '1'],
        [false, 0],
        [[1, 2], [2, 1]],
        [(object) ['x' => null], (object) []],
    ] as [$left, $right]) {
        expect($payloads->digest($left, 100))->not->toBe($payloads->digest($right, 100));
    }
});

it('encrypts typed payloads and fails closed on malformed or removed ciphertext', function () {
    $payloads = new OperationPayloads();
    $value = (object) ['private' => 'synthetic-sensitive-value', 'empty' => (object) [], 'items' => []];
    $ciphertext = $payloads->seal($value, 1000);

    expect($ciphertext)->not->toContain('synthetic-sensitive-value')
        ->and($payloads->open($ciphertext, 1000))->toEqual($value);
    expect(fn () => $payloads->open('corrupt', 1000))->toThrow(OperationException::class);
    expect(fn () => $payloads->open(null, 1000))->toThrow(OperationException::class);
    expect(fn () => $payloads->open($ciphertext, 10))->toThrow(OperationException::class);
});

it('enforces exact finite byte limits before storage', function () {
    $payloads = new OperationPayloads();
    expect($payloads->canonical((object) ['x' => 'aaa'], 11))->toBe('{"x":"aaa"}');
    expect(fn () => $payloads->canonical((object) ['x' => 'aaaa'], 11))->toThrow(ContractViolation::class);
    expect(fn () => $payloads->canonical(['x' => 1], 100))->toThrow(ContractViolation::class);
    expect(fn () => $payloads->canonical(INF, 100))->toThrow(ContractViolation::class);
});

it('refuses unsafe configured limits rather than silently widening them', function (string $key, int $value) {
    config(['mcp-operations.'.$key => $value]);
    expect(fn () => app(OperationLimits::class)->get($key))->toThrow(OperationException::class);
})->with([
    ['max_items', 501], ['max_attempts', 4], ['lease_seconds', 59],
    ['lease_seconds', 91], ['proposal_bytes', 131073], ['retention_seconds', 604801],
    ['decision_seconds', 301], ['approval_seconds', 0],
]);
