<?php

use App\Service\Mcp\Runtime\McpEntitledReadAdapter;
use App\Service\Mcp\Runtime\McpOperationConfiguration;
use App\Service\Mcp\Runtime\McpReadRegistry;
use App\Service\Mcp\Runtime\McpRuntimeRegistration;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Schemas\CursorCodec;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Transport\McpToolCallHandler;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementCapabilities;
use Tests\Helpers\McpReadRuntime;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(fn () => McpReadRuntime::configure());

it('registers the folder read without inventing native readiness or activating mutable modules', function () {
    $binding = app(McpReadRegistry::class)->all()['workspaces.folders.read'] ?? null;
    expect($binding)->not->toBeNull()
        ->and($binding->adapter)->toBeInstanceOf(McpEntitledReadAdapter::class)
        ->and($binding->adapter->requiresNativeDiscovery())->toBeTrue()
        ->and(app(NativeEntitlementCapabilities::class)->supports(EntitlementProfile::WorkspaceRead))->toBeFalse()
        ->and(app(McpOperationConfiguration::class)->modules())->toBe([])
        ->and(config('mcp.formy.operations.admission_enabled'))->toBeFalse();
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $token = McpReadRuntime::token($user, [
        'account_grants' => [],
        'workspaces' => [['workspace_id' => $workspace->id, 'grants' => ['workspaces.read'], 'forms' => null]],
    ]);
    $catalog = McpReadRuntime::request($token['access_token'])->assertOk();
    expect(array_column($catalog->json('result.tools'), 'name'))->toBe(['formy_list_workspaces']);
    McpReadRuntime::call($token['access_token'], 'workspaces.folders.read', (object) [
        'workspace_id' => $workspace->id, 'limit' => 1, 'cursor' => null,
    ])->assertBadRequest()->assertJsonPath('error.code', -32602);
});

it('does not bind folder pagination without the dedicated codec', function () {
    app()->offsetUnset(McpReadRegistry::class);
    app()->offsetUnset(McpToolCallHandler::class);
    app()->offsetUnset(CursorCodec::class);
    app()->instance(McpOperationPolicies::class, new McpOperationPolicies());
    McpRuntimeRegistration::register(app());
    expect(app(McpReadRegistry::class)->all())->not->toHaveKey('workspaces.folders.read');
});

it('does not manufacture an executable folder schema when only its adapter is present', function () {
    $schemas = app(OperationSchemaRegistry::class);
    $remaining = $schemas->all();
    unset($remaining['workspaces.folders.read']);
    (new ReflectionProperty($schemas, 'schemas'))->setValue($schemas, $remaining);
    app()->offsetUnset(McpReadRegistry::class);
    app()->offsetUnset(McpToolCallHandler::class);
    app()->instance(McpOperationPolicies::class, new McpOperationPolicies());
    McpRuntimeRegistration::register(app());
    expect(app(McpReadRegistry::class)->all())->not->toHaveKey('workspaces.folders.read');
});
