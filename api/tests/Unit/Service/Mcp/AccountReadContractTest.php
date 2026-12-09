<?php

use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Projections\MetadataProjector;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\ResultEnvelope;
use App\Service\Mcp\Schemas\SafeContractValidator;
use Tests\Helpers\McpContractSources;
use Tests\Helpers\McpSafeFixtures;

beforeEach(function () {
    $this->accountSchemas = McpSafeFixtures::registry();
    $this->accountContracts = new SafeContractValidator($this->accountSchemas);
});

it('binds the existing version one principal self read without expanding the inventory', function () {
    $operations = McpContractSources::registry();
    $operation = $operations->get('account.profile.read');
    $schema = $this->accountSchemas->get($operation->id);

    expect($operations->all())->toHaveCount(229)
        ->and(Grant::cases())->toHaveCount(71)
        ->and($operation->version)->toBe(1)
        ->and($operation->plannedTool)->toBe('formy_get_account')
        ->and($operation->semantics->target)->toBe('principal')
        ->and($operation->authorization->grants)->toBe([Grant::AccountRead])
        ->and($schema->variants)->toBe(['profile', 'verification_status', 'security_status'])
        ->and($schema->requiresFields)->toBeFalse()
        ->and($schema->input->properties)->toBe([])
        ->and($schema->inputJsonSchema()['additionalProperties'])->toBeFalse()
        ->and(array_keys($schema->output->cases['read']->properties['data']->properties))
        ->toBe(['user_id', 'name', 'email', 'email_verified', 'two_factor_enabled', 'can_change_email']);
});

it('accepts only an empty closed account argument object', function () {
    expect($this->accountContracts->input('account.profile.read', new stdClass()))->toEqual(new stdClass());
    foreach ([
        [], null, 1, 'account', (object) ['user_id' => 2], (object) ['workspace_id' => 3],
        (object) ['role' => 'admin'], (object) ['filter' => 'foreign'], (object) ['fields' => ['password']],
        (object) ['variant' => 'security_status'], (object) ['approved' => true],
    ] as $input) {
        try {
            $this->accountContracts->input('account.profile.read', $input);
            $this->fail('Account read accepted a nonempty or non-object input.');
        } catch (ContractViolation $exception) {
            expect($exception->errorCode)->toBe(ErrorCode::InvalidInput);
        }
    }
});

it('projects only the six bounded account scalars and rejects invalid scalar types', function () {
    $projector = new MetadataProjector($this->accountSchemas);
    $row = [
        'id' => 17, 'name' => 'Account owner', 'email' => 'owner@example.test',
        'email_verified' => true, 'two_factor_enabled' => false, 'can_change_email' => true,
    ];
    $data = $projector->account($row + [
        'password' => 'ACCOUNT_SECRET_CANARY', 'remember_token' => 'ACCOUNT_SECRET_CANARY',
        'shared_secret' => 'ACCOUNT_SECRET_CANARY', 'recovery_codes' => ['ACCOUNT_SECRET_CANARY'],
        'workspaces' => [['id' => 99]], 'admin' => true, 'provider_url' => 'ACCOUNT_SECRET_CANARY',
    ], 17);
    expect($data)->toEqual((object) ['user_id' => 17, ...array_diff_key($row, ['id' => true])])
        ->and(json_encode($data, JSON_THROW_ON_ERROR))->not->toContain('ACCOUNT_SECRET_CANARY');
    $envelopes = new ResultEnvelope($this->accountSchemas, $this->accountContracts);
    $envelope = $envelopes->make('account.profile.read', 'read', $data);
    expect($this->accountContracts->output('account.profile.read', $envelope))->toEqual($envelope);
    foreach (['password', 'workspace_id', 'role', 'plan', 'avatar_url', 'provider', 'verified_at'] as $key) {
        $invalid = clone $envelope;
        $invalid->data = (object) [...get_object_vars($data), $key => 'ACCOUNT_SECRET_CANARY'];
        expect(fn () => $this->accountContracts->output('account.profile.read', $invalid))->toThrow(ContractViolation::class);
    }
    foreach ([
        ['id', '17'], ['id', 0], ['id', 18], ['name', null], ['name', str_repeat('a', 256)],
        ['email', null], ['email', str_repeat('a', 256)], ['email_verified', 1],
        ['two_factor_enabled', 'false'], ['can_change_email', null],
    ] as [$key, $value]) {
        expect(fn () => $projector->account(array_replace($row, [$key => $value]), 17))->toThrow(ContractViolation::class);
    }
});
