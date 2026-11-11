<?php

use App\Mcp\Tools\McpToolTitles;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Runtime\McpReadOperation;
use Tests\Helpers\McpReadRuntime;
use Tests\TestHelpers\McpCommittedDatabase;

/*
 * Claude's connector directory flags a tool without a title, and assistants
 * show the title instead of the machine name. Every tool the catalogue can
 * expose, including the ones production hides today, has its own title here
 * before it can be switched on.
 */

uses(McpCommittedDatabase::class);

/** Operation ids whose tools the runtime can expose: reads, operation modules and their records. */
function exposableToolOperations(): array
{
    return [
        ...array_column(McpReadOperation::cases(), 'value'),
        'forms.create', 'forms.fields.draft', 'forms.settings.draft', 'forms.calculations.draft', 'forms.logic.draft',
        'forms.visibility', 'forms.trash', 'submissions.export', 'operations.cancel',
        'operations.status', 'operations.result',
    ];
}

it('titles every tool the catalogue can expose, and nothing else', function () {
    $registry = OperationRegistry::application();
    $tools = array_values(array_unique(array_map(
        fn (string $id): string => $registry->get($id)->plannedTool,
        exposableToolOperations(),
    )));
    sort($tools);
    $titled = array_keys(McpToolTitles::TITLES);
    sort($titled);

    expect($titled)->toBe($tools);
    foreach (McpToolTitles::TITLES as $name => $title) {
        expect($title, $name)->toBeString()->not->toBeEmpty()
            ->and(mb_strlen($title), $name)->toBeLessThanOrEqual(60)
            ->and($title, $name)->toMatch('/^[A-Z][a-z]/');
    }
});

it('sends the title as the tool title and as annotations.title in tools/list', function (string $version) {
    McpReadRuntime::configure();
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $token = McpReadRuntime::token($user, [
        'account_grants' => ['context.read', 'account.read'],
        'workspaces' => [[
            'workspace_id' => $workspace->id,
            'grants' => ['workspaces.read', 'forms.metadata.read', 'integrations.read', 'submissions.read', 'data.sensitive.read'],
            'forms' => null,
        ]],
    ]);
    $tools = McpReadRuntime::request($token['access_token'], version: $version)->assertOk()->json('result.tools');

    expect(count($tools))->toBeGreaterThan(3);
    foreach ($tools as $tool) {
        expect($tool['title'], $tool['name'])->toBe(McpToolTitles::TITLES[$tool['name']])
            ->and($tool['annotations']['title'], $tool['name'])->toBe($tool['title']);
    }
})->with(['2026-07-28', '2025-11-25', '2025-06-18']);
