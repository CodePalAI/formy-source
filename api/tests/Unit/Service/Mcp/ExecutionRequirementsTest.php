<?php

use App\Service\Mcp\Auth\McpExecutionBinding;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Operations\OperationException;
use Tests\TestCase;
use Tests\TestHelpers\McpCommittedDatabase;

uses(TestCase::class, McpCommittedDatabase::class);

function recordedMcpRequirements(): stdClass
{
    return (object) [
        'targets' => [(object) [
            'workspace_id' => 4, 'form_id' => 8, 'field_ids' => ['amount', 'private'],
            'collection_kind' => null, 'collection_ids' => [],
        ]],
        'uses_sensitive_data' => true,
        'requires_approval' => true,
        'additional_grants' => [Grant::SensitiveDataRead->value, Grant::JobsRead->value],
    ];
}

it('restores exact detached original requirements rather than promoting them to authority', function () {
    $binding = app(McpExecutionBinding::class);
    $value = recordedMcpRequirements();
    $requirements = $binding->restoreAuthorization($value);
    expect($binding->authorization($requirements))->toEqual($value)
        ->and($requirements->usesSensitiveData)->toBeTrue()
        ->and($requirements->requiresApproval)->toBeTrue()
        ->and($requirements->additionalGrants)->toBe([Grant::SensitiveDataRead, Grant::JobsRead]);
    $value->targets[0]->field_ids[] = 'later';
    $value->targets[0]->workspace_id = 12;
    expect($requirements->targets[0]->fieldIds)->toBe(['amount', 'private'])
        ->and($requirements->targets[0]->workspaceId)->toBe(4);
});

it('rejects malformed or noncanonical recorded requirements without dropping authority constraints', function (string $change) {
    $value = recordedMcpRequirements();
    match ($change) {
        'extra' => $value->approved = true,
        'missing' => (static function () use ($value): void {
            unset($value->uses_sensitive_data);
        })(),
        'bool' => $value->requires_approval = 1,
        'target' => $value->targets[0]->form_id = '8',
        'empty' => $value->targets = [],
        'unknown_grant' => $value->additional_grants[] = 'internal.staff',
        'target_extra' => $value->targets[0]->owner_id = 7,
        'mixed_collection' => $value->targets[0]->collection_kind = 'workspace_navigation',
        'unbound_collection' => $value->targets[0]->collection_ids = [8],
        'unsorted_fields' => $value->targets[0]->field_ids = ['private', 'amount'],
        'account_fields' => $value->targets[0]->form_id = null,
    };
    expect(fn () => app(McpExecutionBinding::class)->restoreAuthorization($value))->toThrow(OperationException::class);
})->with([
    'extra', 'missing', 'bool', 'target', 'empty', 'unknown_grant', 'target_extra',
    'mixed_collection', 'unbound_collection', 'unsorted_fields', 'account_fields',
]);
