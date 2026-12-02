<?php

use App\Service\Mcp\Auth\McpGrantSet;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\Scalars;
use Tests\Helpers\McpOAuth;

beforeEach(fn () => McpOAuth::configure());

it('preserves exact field selection across canonical maximum-length repeater IDs and legacy stored IDs', function (string $field) {
    [$user] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $selection = [
        'account_grants' => [],
        'workspaces' => [[
            'workspace_id' => $workspace->id,
            'grants' => [Grant::FormsDraftsWrite->value],
            'forms' => [['form_id' => $form->id, 'field_ids' => [$field]]],
        ]],
    ];
    $grants = McpGrantSet::select($user, $selection, ['mcp:use', Grant::FormsDraftsWrite->value]);
    $proposal = new SemanticProposal(
        1,
        [(object) ['type' => 'form', 'id' => $form->id, 'workspace_id' => $workspace->id, 'revision' => 1]],
        [(object) ['form_id' => $form->id, 'field_ids' => [$field]]],
        [],
        [],
        null,
        null,
        new stdClass(),
        new stdClass(),
        [],
    );

    expect(SemanticProposal::fromValue($proposal->value())->fields[0]->field_ids)->toBe([$field])
        ->and(McpGrantSet::restore($grants->snapshot())->allowsWorkspace(Grant::FormsDraftsWrite, $workspace->id, $form->id, [$field]))->toBeTrue()
        ->and($grants->allowsWorkspace(Grant::FormsDraftsWrite, $workspace->id, $form->id, ['different_field']))->toBeFalse();
    if (strlen($field) === 202) {
        $scalar = Scalars::field();
        expect(strlen($field))->toBe($scalar->constraints['maxLength'])
            ->and(preg_match('~'.$scalar->constraints['pattern'].'~uD', $field))->toBe(1);
    }
})->with([
    'maximum canonical repeater' => str_repeat('g', 100).'::'.str_repeat('c', 100),
    'legacy persisted grammar' => 'legacy.field:identifier',
]);

it('rejects field IDs beyond the shared bound in both consent and immutable proposals', function () {
    [$user] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $field = str_repeat('g', 100).'::'.str_repeat('c', 101);
    expect(strlen($field))->toBe(Scalars::field()->constraints['maxLength'] + 1);
    expect(fn () => McpGrantSet::select($user, [
        'account_grants' => [],
        'workspaces' => [[
            'workspace_id' => $workspace->id,
            'grants' => [Grant::FormsDraftsWrite->value],
            'forms' => [['form_id' => $form->id, 'field_ids' => [$field]]],
        ]],
    ], ['mcp:use', Grant::FormsDraftsWrite->value]))->toThrow(McpOAuthException::class, 'invalid_scope');
    expect(fn () => new SemanticProposal(
        1,
        [(object) ['type' => 'form', 'id' => $form->id, 'workspace_id' => $workspace->id, 'revision' => 1]],
        [(object) ['form_id' => $form->id, 'field_ids' => [$field]]],
        [],
        [],
        null,
        null,
        new stdClass(),
        new stdClass(),
        [],
    ))->toThrow(OperationException::class);
});
