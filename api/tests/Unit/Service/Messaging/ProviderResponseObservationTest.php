<?php

use App\Services\Messaging\MessageResult;
use App\Services\Messaging\ProviderResponseObservation;
use App\Services\Signing\SigningReminderDiagnostics;

it('keeps bounded response facts on only the exact original driver result', function () {
    $result = MessageResult::sent('twilio', 'SM'.str_repeat('1', 32));
    $public = get_object_vars($result);
    $audit = $result->toAudit();
    $serialized = serialize($result);
    expect($result->providerResponseObservation())->toBeNull();

    expect($result->observeProviderResponse(201, true))->toBe($result)
        ->and($result->providerResponseObservation()->httpStatus)->toBe(201)
        ->and($result->providerResponseObservation()->acknowledgementWasString)->toBeTrue()
        ->and(get_object_vars($result))->toBe($public)
        ->and($result->toAudit())->toBe($audit)
        ->and(serialize($result))->toBe($serialized)
        ->and((clone $result)->providerResponseObservation())->toBeNull()
        ->and(unserialize(serialize($result))->providerResponseObservation())->toBeNull()
        ->and($result->withDeliveryId('delivery')->providerResponseObservation())->toBeNull();
});

it('never replaces an observed provider result', function () {
    MessageResult::failed('green_api')->observeProviderResponse(500, false)->observeProviderResponse(400, false);
})->throws(LogicException::class);

it('rejects noncanonical provider observation types and ranges', function ($status, $string) {
    ProviderResponseObservation::capture($status, $string);
})->with([
    ['200', true], [200.0, true], [true, true], [null, true], [99, true], [600, true],
    [200, 1], [200, 'true'], [200, null], [200, []],
])->throws(InvalidArgumentException::class);

it('cannot serialize a response observation into another worker', function () {
    serialize(ProviderResponseObservation::capture(400, false));
})->throws(LogicException::class);

it('allows only bounded numeric Twilio diagnostic codes', function ($input, string $expected) {
    expect(SigningReminderDiagnostics::twilioCode($input))->toBe($expected);
})->with([
    [21610, '21610'],
    ['21610', '21610'],
    ['999999', '999999'],
    ['1000000', 'provider_rejected'],
    [' https://example.test/signing/credential ', 'provider_rejected'],
    [['code' => 21610], 'provider_rejected'],
    [(object) ['code' => 21610], 'provider_rejected'],
    [true, 'provider_rejected'],
    [null, 'provider_rejected'],
    [21610.0, 'provider_rejected'],
]);
