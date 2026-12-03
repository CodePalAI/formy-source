<?php

use App\Models\Mcp\McpAuthorizationRequest;
use App\Models\Mcp\McpConsent;
use App\Service\Mcp\Clients\McpClientConfiguration;
use App\Service\Mcp\Clients\McpClientProfiles;
use Illuminate\Config\Repository;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpReadRuntime;
use Tests\TestHelpers\McpCommittedDatabase;

/*
 * Replays the connection Claude.ai makes against the production client
 * profiles (infra/terraform/mcp-client-profiles.json), through the consent
 * decision the /settings/mcp/consent page sends.
 *
 * On 2026-10-17 the owner connected Claude to formy.co.il and the consent page
 * ended with "ההרשאות האלה לא התקבלו" (invalid_scope). Authorization had
 * succeeded: the consent page only opens for a stored request. The decision
 * failed because the page sends an explicit empty list for what the owner left
 * unselected (a workspace's grants, its forms, a form's fields), which the page
 * presents as "nothing", while the server required at least one entry and
 * refused the whole consent.
 */

uses(McpCommittedDatabase::class);

beforeEach(function () {
    McpReadRuntime::configure();
    config(['mcp.formy.oauth.registration_enabled' => true]);
    $json = file_get_contents(dirname(base_path()).'/infra/terraform/mcp-client-profiles.json');
    app()->instance(McpClientProfiles::class, (new McpClientConfiguration(new Repository([
        'mcp' => ['formy' => ['clients' => ['profiles' => $json]]],
    ])))->profiles());
    McpOAuth::publishProfiles();
});

/** Claude's "Register automatically" registration, as Claude sends it (see McpHostedClientRegistrationTest). */
function registerClaudeAutomatically(): array
{
    $advertised = test()->getJson('/.well-known/oauth-authorization-server')->assertOk()->json('scopes_supported');
    $client = test()->postJson('/mcp/oauth/register', [
        'client_name' => 'Claude',
        'redirect_uris' => ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'],
        'grant_types' => ['authorization_code', 'refresh_token'],
        'response_types' => ['code'],
        'token_endpoint_auth_method' => 'none',
        'scope' => implode(' ', $advertised),
    ])->assertCreated()->json();

    return [$client, $advertised];
}

/** The decision body the consent page sends for an owner who ticked one form of one workspace. */
function consentPageSelection(int $workspaceId, int $formId, array $grants, array $fieldIds = []): array
{
    return [
        'account_grants' => [],
        'workspaces' => [[
            'workspace_id' => $workspaceId,
            'grants' => $grants,
            'forms' => [['form_id' => $formId, 'field_ids' => $fieldIds]],
        ]],
    ];
}

function decideConsent(string $browser, array $request, array $authority)
{
    $path = '/mcp/consent-requests/'.$request['request_id'];
    $bound = McpOAuth::browser($browser, 'POST', $path.'/bind', ['handoff' => $request['handoff']])->assertOk()->json();

    return [$bound, McpOAuth::browser($browser, 'POST', $path.'/decision', [
        'decision' => 'approve', 'decision_token' => $bound['decision_token'], 'authority' => $authority,
    ])];
}

it('connects Claude when the owner leaves a ticked form\'s fields unselected', function () {
    [$client, $advertised] = registerClaudeAutomatically();
    [$user, $browser] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    // Claude requests every advertised scope (the MCP scope selection strategy).
    $request = McpOAuth::begin($client, ['scope' => implode(' ', $advertised)]);

    [$bound, $decision] = decideConsent($browser, $request, consentPageSelection(
        $workspace->id, $form->id, ['workspaces.read', 'forms.metadata.read'],
    ));

    expect(array_column($bound['requested_grants'], 'value'))->toEqual(array_values(array_diff($advertised, ['mcp:use'])));
    $decision->assertOk();
    parse_str(parse_url($decision->json('redirect_url'), PHP_URL_QUERY), $query);
    $tokens = McpOAuth::exchange($client, [...$request, 'code' => $query['code']])->assertOk()->json();
    expect(explode(' ', $tokens['scope']))->toEqualCanonicalizing(['mcp:use', 'workspaces.read', 'forms.metadata.read'])
        ->and(McpConsent::query()->firstOrFail()->authority['selection']['workspaces'][0]['forms'])
        ->toBe([['form_id' => $form->id, 'field_ids' => []]]);
    // An empty field list is no field access, never a wildcard.
    $authority = McpOAuth::resource($tokens['access_token'])->assertOk()->json('authority');
    expect($authority['workspaces'][0]['forms'][0]['field_ids'])->toBe([]);
});

it('connects Claude when the owner ticks a workspace but none of its forms or grants', function (array $workspace) {
    [$client, $advertised] = registerClaudeAutomatically();
    [$user, $browser] = McpOAuth::login();
    $owned = $this->createUserWorkspace($user);
    $request = McpOAuth::begin($client, ['scope' => implode(' ', $advertised)]);

    [, $decision] = decideConsent($browser, $request, [
        'account_grants' => ['context.read'],
        'workspaces' => [['workspace_id' => $owned->id, ...$workspace]],
    ]);

    $decision->assertOk();
    expect(McpAuthorizationRequest::query()->firstOrFail()->consumed_at)->not->toBeNull();
})->with([
    'no forms chosen' => [['grants' => ['workspaces.read'], 'forms' => []]],
    'no grants chosen' => [['grants' => [], 'forms' => null]],
]);

it('connects Claude when it omits scope and resource, as its published identity does', function () {
    [$client] = registerClaudeAutomatically();
    [$user, $browser] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $request = McpOAuth::begin($client, ['scope' => null, 'resource' => null]);

    [, $decision] = decideConsent($browser, $request, consentPageSelection(
        $workspace->id, $form->id, ['workspaces.read', 'forms.metadata.read', 'submissions.read', 'data.sensitive.read'], [$form->properties[0]['id']],
    ));

    $decision->assertOk();
});

it('still refuses a consent that grants more than the request asked for', function () {
    [$client] = registerClaudeAutomatically();
    [$user, $browser] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $request = McpOAuth::begin($client, ['scope' => 'mcp:use workspaces.read']);

    [, $decision] = decideConsent($browser, $request, [
        'account_grants' => [],
        'workspaces' => [['workspace_id' => $workspace->id, 'grants' => ['workspaces.read', 'forms.metadata.read'], 'forms' => null]],
    ]);

    $decision->assertBadRequest()->assertJsonPath('error', 'invalid_scope');
    expect(McpAuthorizationRequest::query()->firstOrFail()->consumed_at)->toBeNull();
    $this->assertDatabaseCount('mcp_consents', 0);
});
