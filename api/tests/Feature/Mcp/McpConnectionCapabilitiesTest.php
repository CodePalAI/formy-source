<?php

use App\Service\Plans\NativeEntitlementCapabilities;
use Tests\Helpers\McpOAuth;

beforeEach(fn () => McpOAuth::configure());

function mcpCapabilitiesVerifiedEntitlements(): NativeEntitlementCapabilities
{
    return Closure::bind(fn () => new NativeEntitlementCapabilities(true), null, NativeEntitlementCapabilities::class)();
}

function mcpConnectionCapabilities(): array
{
    [, $browser] = McpOAuth::login();

    return McpOAuth::browser($browser, 'GET', '/mcp/connections')->assertOk()->json('capabilities');
}

it('does not promise draft authoring while the native entitlement authority is unverified', function () {
    config([
        'mcp.formy.operations.modules' => '["draft_authoring","form_lifecycle"]',
        'mcp.formy.operations.admission_enabled' => true,
    ]);

    expect(mcpConnectionCapabilities())->toBe(['draft_authoring' => false]);
});

it('promises draft authoring only when creation and editing are installed, admitted and natively entitled', function () {
    app()->instance(NativeEntitlementCapabilities::class, mcpCapabilitiesVerifiedEntitlements());
    config([
        'mcp.formy.operations.modules' => '["draft_authoring","form_lifecycle","submission_exports"]',
        'mcp.formy.operations.admission_enabled' => true,
    ]);
    expect(mcpConnectionCapabilities())->toBe(['draft_authoring' => true]);

    config(['mcp.formy.operations.admission_enabled' => false]);
    expect(mcpConnectionCapabilities())->toBe(['draft_authoring' => false]);

    foreach (['["draft_authoring"]', '["form_lifecycle"]', '["submission_exports"]'] as $modules) {
        config([
            'mcp.formy.operations.modules' => $modules,
            'mcp.formy.operations.admission_enabled' => true,
        ]);
        expect(mcpConnectionCapabilities())->toBe(['draft_authoring' => false]);
    }
});

it('fails closed on an invalid operation configuration', function () {
    app()->instance(NativeEntitlementCapabilities::class, mcpCapabilitiesVerifiedEntitlements());
    config([
        'mcp.formy.operations.modules' => 'not json',
        'mcp.formy.operations.admission_enabled' => true,
    ]);

    expect(mcpConnectionCapabilities())->toBe(['draft_authoring' => false]);
});
