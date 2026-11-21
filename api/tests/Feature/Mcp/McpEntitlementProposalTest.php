<?php

use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Plans\EntitlementWitness;
use Tests\Helpers\NativeEntitlements;

function nativeEntitlementProposal(?EntitlementWitness $witness = null): SemanticProposal
{
    return new SemanticProposal(
        1,
        [(object) ['type' => 'form', 'id' => 5, 'workspace_id' => 11, 'revision' => 2]],
        [(object) ['form_id' => 5, 'field_ids' => ['amount']]],
        [],
        [],
        null,
        null,
        (object) [],
        (object) ['title' => 'Example'],
        [],
        $witness,
    );
}

it('keeps legacy absent witness proposal bytes and hashes unchanged', function () {
    $proposal = nativeEntitlementProposal();
    $wire = '{"schema_version":1,"targets":[{"type":"form","id":5,"workspace_id":11,"revision":2}],'
        .'"fields":[{"form_id":5,"field_ids":["amount"]}],"row_ids":[],"recipient_ids":[],'
        .'"destination":null,"cost":null,"quota":{},"changes":{"title":"Example"},"effects":[]}';
    $value = json_decode($wire, false, 64, JSON_THROW_ON_ERROR);
    $roundtrip = SemanticProposal::fromValue($value);
    $payloads = app(OperationPayloads::class);

    expect(json_encode($proposal->value(), JSON_THROW_ON_ERROR))->toBe($wire)
        ->and(json_encode($roundtrip->value(), JSON_THROW_ON_ERROR))->toBe($wire)
        ->and($payloads->digest($proposal->value(), 131072))->toBe($payloads->digest($value, 131072))
        ->and($roundtrip->entitlementWitness)->toBeNull();
});

it('binds the optional actual witness without mutating original proposal values', function () {
    $value = NativeEntitlements::witnessValue();
    $proposal = nativeEntitlementProposal(EntitlementWitness::fromValue($value));
    $roundtrip = SemanticProposal::fromValue($proposal->value());
    $payloads = app(OperationPayloads::class);
    $digest = $payloads->digest($proposal->value(), 131072);
    $detached = $roundtrip->value();
    $detached->entitlement_witness->operator_revision++;

    expect($roundtrip->entitlementWitness->equals($proposal->entitlementWitness))->toBeTrue()
        ->and($payloads->digest($roundtrip->value(), 131072))->toBe($digest)
        ->and($digest)->not->toBe($payloads->digest(nativeEntitlementProposal()->value(), 131072))
        ->and(array_keys(get_object_vars($proposal->value())))->toHaveCount(11);
});

it('never treats a present invalid or null witness as a legacy proposal', function (mixed $witness) {
    $value = nativeEntitlementProposal()->value();
    $value->entitlement_witness = $witness;
    expect(fn () => SemanticProposal::fromValue($value))->toThrow(OperationException::class);
})->with([[null], [false], [1], ['ignored'], [[]], [(object) []]]);
