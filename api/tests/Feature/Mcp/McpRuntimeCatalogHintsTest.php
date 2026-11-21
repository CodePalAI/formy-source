<?php

use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Runtime\McpReadDiscovery;
use App\Service\Mcp\Runtime\McpRuntimeCatalog;
use App\Service\Mcp\Runtime\McpRuntimeFailure;
use Illuminate\Support\Facades\DB;
use Tests\Helpers\McpEntitledReads;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpReadRuntime;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(fn () => McpEntitledReads::configure());

function runtimeCatalogCredential(): App\Service\Mcp\Auth\McpCredentialContext
{
    $tokens = McpReadRuntime::token(test()->createUser(), ['account_grants' => ['context.read'], 'workspaces' => []]);

    return McpOAuth::context($tokens['access_token']);
}

it('consumes actual native visibility before entering the legacy catalogue frame', function () {
    $credential = runtimeCatalogCredential();
    $catalog = app(McpRuntimeCatalog::class);
    expect(DB::transactionLevel())->toBe(0);
    $visibility = app(McpReadDiscovery::class)->visibility($credential, $catalog->discoveryBindings());
    expect($visibility)->toBe(['forms.history.read' => false, 'submissions.analytics' => false, 'workspaces.folders.read' => false]);
    $tools = app(McpCredentialValidator::class)->withLocked($credential, function ($fresh) use ($catalog, $visibility) {
        expect(DB::transactionLevel())->toBeGreaterThan(0);

        return $catalog->descriptors($fresh, $visibility);
    });
    expect(array_column($tools, 'name'))->toBe(['formy_get_context']);
});

it('rejects missing malformed or foreign native hints even when capabilities are closed', function (array $visibility) {
    $credential = runtimeCatalogCredential();
    expect(fn () => app(McpRuntimeCatalog::class)->descriptors($credential, $visibility))
        ->toThrow(McpRuntimeFailure::class, McpRuntimeFailure::unavailable()->getMessage());
})->with([
    'missing all' => [[]],
    'missing one' => [['forms.history.read' => false, 'workspaces.folders.read' => false]],
    'missing folders' => [['forms.history.read' => false, 'submissions.analytics' => false]],
    'null' => [['forms.history.read' => null, 'submissions.analytics' => false, 'workspaces.folders.read' => false]],
    'integer' => [['forms.history.read' => 0, 'submissions.analytics' => false, 'workspaces.folders.read' => false]],
    'string' => [['forms.history.read' => 'false', 'submissions.analytics' => false, 'workspaces.folders.read' => false]],
    'malformed folders' => [['forms.history.read' => false, 'submissions.analytics' => false, 'workspaces.folders.read' => null]],
    'foreign' => [['forms.history.read' => false, 'submissions.analytics' => false, 'workspaces.folders.read' => false, 'submissions.query' => false]],
]);

it('does not manufacture discovery eligibility for replaced policies', function () {
    $credential = runtimeCatalogCredential();
    app()->instance(McpOperationPolicies::class, new McpOperationPolicies());
    $catalog = app(McpRuntimeCatalog::class);
    expect($catalog->discoveryBindings())->toBe([]);
    $visibility = app(McpReadDiscovery::class)->visibility($credential, $catalog->discoveryBindings());
    expect($visibility)->toBe([])
        ->and($catalog->descriptors($credential, $visibility))->toBe([]);
});
