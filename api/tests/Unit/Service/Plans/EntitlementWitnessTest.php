<?php

use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\EntitlementWitness;
use Tests\Helpers\NativeEntitlements;

it('deep copies native witness input output and deadlines without renewing time', function () {
    $input = NativeEntitlements::witnessValue();
    $witness = EntitlementWitness::fromValue($input);
    $input->owners[0]->entitlement_revision++;
    $output = $witness->value();
    $output->workspaces[0]->owners[0]->authorization_revision++;
    $deadline = $witness->deadline();

    expect($witness->profile)->toBe(EntitlementProfile::FormDefinition)
        ->and($witness->value())->toEqual(NativeEntitlements::witnessValue())
        ->and($witness->equals(EntitlementWitness::fromValue(NativeEntitlements::witnessValue())))->toBeTrue()
        ->and($witness->deadline())->not->toBe($deadline)
        ->and($witness->deadline()->format('Y-m-d\TH:i:s.u\Z'))->toBe('2026-09-25T01:02:03.000004Z')
        ->and($witness->validUntil)->toBe('2026-09-25T01:02:03.000004Z')
        ->and($witness->equals(EntitlementWitness::fromValue($input)))->toBeFalse();
});

it('accepts native clock boundaries without inventing an activity timestamp', function () {
    $input = NativeEntitlements::witnessValue();
    $input->valid_until = null;
    expect(EntitlementWitness::fromValue($input)->deadline())->toBeNull();
    $input->valid_until = '2000-01-01T00:00:00.000000Z';
    expect(EntitlementWitness::fromValue($input)->deadline()->year)->toBe(2000);
});

it('rejects nonobject native witnesses', function (mixed $value) {
    expect(fn () => EntitlementWitness::fromValue($value))->toThrow(EntitlementException::class);
})->with([[null], [false], [1], ['native'], [[]], [[[]]]]);

it('rejects malformed unknown duplicated and widened native witness structures', function (Closure $change) {
    $input = NativeEntitlements::witnessValue();
    $change($input);
    expect(fn () => EntitlementWitness::fromValue($input))->toThrow(EntitlementException::class);
})->with([
    'unknown key' => [fn ($v) => $v->allow = true],
    'missing key' => [function ($v) {
        unset($v->writer_generation);
    }],
    'unknown profile' => [fn ($v) => $v->profile = 'empty'],
    'wrong format' => [fn ($v) => $v->format_version = 2],
    'wrong profile version' => [fn ($v) => $v->profile_version = 2],
    'wrong writer generation' => [fn ($v) => $v->writer_generation = 2],
    'string revision' => [fn ($v) => $v->operator_revision = '3'],
    'zero revision' => [fn ($v) => $v->global_flag_revision = 0],
    'exhausted revision' => [fn ($v) => $v->operator_revision = 2147483648],
    'missing workspace' => [fn ($v) => $v->workspaces = []],
    'duplicate workspace' => [fn ($v) => $v->workspaces[] = clone $v->workspaces[0]],
    'duplicate owner' => [fn ($v) => $v->owners[] = clone $v->owners[0]],
    'unknown owner key' => [fn ($v) => $v->owners[0]->tier = 'enterprise'],
    'missing owner history' => [fn ($v) => $v->owners = []],
    'string membership ID' => [fn ($v) => $v->workspaces[0]->owners[0]->membership_id = '19'],
    'nonpositive membership history' => [fn ($v) => $v->workspaces[0]->owners[0]->authorization_revision = 0],
    'duplicate membership' => [function ($v) {
        $other = clone $v->workspaces[0];
        $other->id = 12;
        $v->workspaces[] = $other;
    }],
    'nullable owners' => [fn ($v) => $v->workspaces[0]->owners = null],
    'unknown workspace key' => [fn ($v) => $v->workspaces[0]->permit = true],
    'bad timestamp' => [fn ($v) => $v->valid_until = '2026-02-31T01:02:03.000004Z'],
    'local timestamp' => [fn ($v) => $v->valid_until = '2026-09-25T01:02:03.000004+00:00'],
    'timestamp precision' => [fn ($v) => $v->valid_until = '2026-09-25T01:02:03Z'],
    'timestamp type' => [fn ($v) => $v->valid_until = 1234],
    'excess workspace roots' => [function ($v) {
        $v->workspaces = array_fill(0, 129, $v->workspaces[0]);
    }],
    'excess user roots' => [function ($v) {
        $v->owners = array_fill(0, 1025, $v->owners[0]);
    }],
]);

it('normalizes bounded read hints without accepting caller supplied owner roots', function () {
    $readSet = new EntitlementReadSet(EntitlementProfile::FormDefinition, [11, 4], [99 => 11, 23 => 4]);
    expect($readSet->workspaceIds)->toBe([4, 11])
        ->and($readSet->formWorkspaces)->toBe([23 => 4, 99 => 11])
        ->and((new EntitlementReadSet(EntitlementProfile::AccountWorkspaces, []))->workspaceIds)->toBe([]);
    foreach ([
        [[], []],
        [['11'], []],
        [[11, 11], []],
        [[11], [99 => 4]],
        [[11], [0 => 11]],
        [[0], []],
        [[9007199254740992], []],
    ] as [$workspaces, $forms]) {
        expect(fn () => new EntitlementReadSet(EntitlementProfile::FormDefinition, $workspaces, $forms))
            ->toThrow(EntitlementException::class);
    }
});
