<?php

use App\Models\Forms\Form;
use App\Models\UserWorkspace;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpGrantSet;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Contracts\OperationContract;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Tests\Helpers\McpOAuth;

beforeEach(fn () => McpOAuth::configure());

it('defaults every canonical operation to denied until a real domain policy is registered', function () {
    [, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser);
    $context = McpOAuth::context($tokens['access_token']);
    $authorizer = app(McpGrantAuthorizer::class);
    expect(fn () => $authorizer->authorizeDirect($context, 'account.profile.read', []))
        ->toThrow(McpOAuthException::class, 'operation_policy_unavailable')
        ->and(fn () => $authorizer->authorizeDirect($context, 'not.implemented', []))
        ->toThrow(McpOAuthException::class, 'operation_policy_unavailable')
        ->and(fn () => $authorizer->authorizeDirect($context, 'account.password', []))
        ->toThrow(McpOAuthException::class, 'access_denied');
});

it('ANDs current object policy with explicit workspace form and field scopes', function () {
    [$user, $browser] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $otherWorkspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $excluded = $this->createForm($user, $workspace);
    $other = $this->createForm($user, $otherWorkspace);
    $field = $form->properties[0]['id'];
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser, [
        'account_grants' => [],
        'workspaces' => [[
            'workspace_id' => $workspace->id, 'grants' => ['forms.metadata.read'],
            'forms' => [['form_id' => $form->id, 'field_ids' => [$field]]],
        ]],
    ], ['scope' => 'mcp:use forms.metadata.read']);
    $context = McpOAuth::context($tokens['access_token']);
    McpOAuth::policy('forms.read', function (McpCredentialContext $context, OperationContract $operation, array $arguments) {
        $form = Form::query()->findOrFail($arguments['form_id']);
        Gate::forUser($context->actor())->authorize('view', $form);

        return new McpOperationAuthorization([McpAuthorizationTarget::form($form, $arguments['field_ids'])]);
    });
    $authorizer = app(McpGrantAuthorizer::class);
    expect($authorizer->authorizeDirect($context, 'forms.read', ['form_id' => $form->id, 'field_ids' => [$field]]))
        ->toBeInstanceOf(McpOperationAuthorization::class);
    foreach ([
        ['form_id' => $excluded->id, 'field_ids' => []],
        ['form_id' => $other->id, 'field_ids' => []],
        ['form_id' => $form->id, 'field_ids' => ['ungranted-history-field']],
    ] as $arguments) {
        expect(fn () => $authorizer->authorizeDirect($context, 'forms.read', $arguments))->toThrow(McpOAuthException::class, 'insufficient_scope');
    }
    $form->update(['workspace_id' => $otherWorkspace->id]);
    expect(fn () => $authorizer->authorizeDirect($context, 'forms.read', ['form_id' => $form->id, 'field_ids' => [$field]]))
        ->toThrow(McpOAuthException::class, 'insufficient_scope');
});

it('requires sensitive grants for filters counts grouping and outputs even when output omits the field', function () {
    [$user, $browser] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $selection = [
        'account_grants' => [],
        'workspaces' => [[
            'workspace_id' => $workspace->id, 'grants' => ['submissions.read'],
            'forms' => [['form_id' => $form->id, 'field_ids' => ['public', 'historical-sensitive', 'repeater::child']]],
        ]],
    ];
    $client = McpOAuth::client();
    $tokens = McpOAuth::tokens($client, $browser, $selection, ['scope' => 'mcp:use submissions.read data.sensitive.read']);
    McpOAuth::policy('submissions.query', fn ($credential, $operation, $arguments) => new McpOperationAuthorization(
        [McpAuthorizationTarget::form($form, $arguments['used_fields'])],
        usesSensitiveData: in_array('historical-sensitive', $arguments['used_fields'], true)
    ));
    $authorizer = app(McpGrantAuthorizer::class);
    $context = McpOAuth::context($tokens['access_token']);
    expect($authorizer->authorizeDirect($context, 'submissions.query', ['used_fields' => ['public']]))
        ->toBeInstanceOf(McpOperationAuthorization::class)
        ->and(fn () => $authorizer->authorizeDirect($context, 'submissions.query', [
            'used_fields' => ['public', 'historical-sensitive'], 'requested_output' => ['public'],
        ]))->toThrow(McpOAuthException::class, 'insufficient_scope')
        ->and(fn () => $authorizer->authorizeDirect($context, 'submissions.query', ['used_fields' => ['repeater::ungranted-child']]))
        ->toThrow(McpOAuthException::class, 'insufficient_scope');
    $selection['workspaces'][0]['grants'][] = 'data.sensitive.read';
    $new = McpOAuth::tokens($client, $browser, $selection, ['scope' => 'mcp:use submissions.read data.sensitive.read']);
    expect($authorizer->authorizeDirect(McpOAuth::context($new['access_token']), 'submissions.query', [
        'used_fields' => ['historical-sensitive'], 'requested_output' => [],
    ]))->toBeInstanceOf(McpOperationAuthorization::class);
});

it('requires action and disclosure grants together and never treats consent as operation approval', function () {
    [$user, $browser] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    McpOAuth::policy('submissions.export', fn () => new McpOperationAuthorization([McpAuthorizationTarget::form($form)]));
    $authorizer = app(McpGrantAuthorizer::class);
    foreach ([
        ['data.export'],
        ['submissions.read', 'data.export'],
        ['data.export', 'submissions.read', 'artifacts.read'],
        ['data.export', 'submissions.read', 'operations.read'],
        ['data.export', 'submissions.read', 'artifacts.read', 'operations.read'],
    ] as $grants) {
        $tokens = McpOAuth::tokens(McpOAuth::client(), $browser, [
            'account_grants' => [], 'workspaces' => [['workspace_id' => $workspace->id, 'grants' => $grants, 'forms' => null]],
        ], ['scope' => 'mcp:use '.implode(' ', $grants)]);
        $context = McpOAuth::context($tokens['access_token']);
        if (count($grants) < 4) {
            expect(fn () => $authorizer->authorize($context, 'submissions.export', []))->toThrow(McpOAuthException::class, 'insufficient_scope');
        } else {
            expect($authorizer->authorize($context, 'submissions.export', [])->requiresApproval)->toBeTrue()
                ->and(fn () => $authorizer->authorizeDirect($context, 'submissions.export', ['approved' => true]))
                ->toThrow(McpOAuthException::class, 'approval_required');
        }
    }
});

it('checks move destinations separately and form-scoped grants cannot create import or administer workspaces', function () {
    [$user, $browser] = McpOAuth::login();
    $source = $this->createUserWorkspace($user);
    $destination = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $source);
    $client = McpOAuth::client();
    $selection = [
        'account_grants' => [],
        'workspaces' => [[
            'workspace_id' => $source->id,
            'grants' => ['forms.lifecycle.manage', 'forms.drafts.write', 'forms.import', 'workspaces.create'],
            'forms' => [['form_id' => $form->id, 'field_ids' => null]],
        ]],
    ];
    $scopes = 'mcp:use '.implode(' ', $selection['workspaces'][0]['grants']);
    $tokens = McpOAuth::tokens($client, $browser, $selection, ['scope' => $scopes]);
    $context = McpOAuth::context($tokens['access_token']);
    $authorizer = app(McpGrantAuthorizer::class);
    McpOAuth::policy('forms.move', fn () => new McpOperationAuthorization([
        McpAuthorizationTarget::form($form), McpAuthorizationTarget::workspace($destination),
    ]));
    McpOAuth::policy('forms.create', fn () => new McpOperationAuthorization([McpAuthorizationTarget::workspace($source)]));
    McpOAuth::policy('workspaces.create', fn () => new McpOperationAuthorization([McpAuthorizationTarget::account()]));
    foreach (['forms.move', 'forms.create', 'workspaces.create'] as $operation) {
        expect(fn () => $authorizer->authorize($context, $operation, []))->toThrow(McpOAuthException::class, 'insufficient_scope');
    }
    expect($context->grants()->allowsWorkspace(Grant::FormsImport, $source->id))->toBeFalse();
    $selection['workspaces'][] = [
        'workspace_id' => $destination->id, 'grants' => ['forms.lifecycle.manage'], 'forms' => null,
    ];
    $new = McpOAuth::tokens($client, $browser, $selection, ['scope' => $scopes]);
    expect($authorizer->authorize(McpOAuth::context($new['access_token']), 'forms.move', [])->requiresApproval)->toBeTrue();
});

it('keeps role and domain policy refusals even when explicit grants would permit a mutation', function () {
    [$user, $browser] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    UserWorkspace::query()->where('workspace_id', $workspace->id)->update(['role' => 'readonly']);
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser, [
        'account_grants' => [],
        'workspaces' => [['workspace_id' => $workspace->id, 'grants' => ['forms.drafts.write'], 'forms' => null]],
    ], ['scope' => 'mcp:use forms.drafts.write']);
    McpOAuth::policy('forms.fields.draft', fn () => new McpOperationAuthorization([McpAuthorizationTarget::form($form)]));
    expect(fn () => app(McpGrantAuthorizer::class)->authorizeDirect(
        McpOAuth::context($tokens['access_token']),
        'forms.fields.draft',
        []
    ))->toThrow(McpOAuthException::class, 'access_denied');
});

it('requires operation-result read authority before a draft mutation callback can run', function (string $missing) {
    [$user, $browser] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $revision = $form->definition_revision;
    $grants = ['forms.drafts.write', 'forms.metadata.read'];
    if ($missing === 'token') {
        $grants[] = 'operations.read';
    }
    $client = McpOAuth::client();
    $tokens = McpOAuth::tokens($client, $browser, [
        'account_grants' => [],
        'workspaces' => [[
            'workspace_id' => $workspace->id, 'grants' => $grants,
            'forms' => [['form_id' => $form->id, 'field_ids' => null]],
        ]],
    ], ['scope' => 'mcp:use forms.drafts.write forms.metadata.read operations.read']);
    if ($missing === 'token') {
        $tokens = McpOAuth::refresh($client, $tokens['refresh_token'], [
            'scope' => 'mcp:use forms.drafts.write forms.metadata.read',
        ])->assertOk()->json();
    }
    McpOAuth::policy('forms.fields.draft', fn () => new McpOperationAuthorization([McpAuthorizationTarget::form($form)]));
    $called = false;
    expect(fn () => app(McpGrantAuthorizer::class)->executeDirect(
        McpOAuth::context($tokens['access_token']),
        'forms.fields.draft',
        [],
        function () use (&$called): void {
            $called = true;
        },
    ))->toThrow(McpOAuthException::class, 'insufficient_scope');
    expect($called)->toBeFalse()
        ->and($form->fresh()->definition_revision)->toBe($revision)
        ->and(DB::table('mcp_operations')->count())->toBe(0);
})->with(['consent', 'token']);

it('serializes direct execution with revocation and repeats authorization after a preview', function () {
    [, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser);
    $context = McpOAuth::context($tokens['access_token']);
    McpOAuth::policy('account.profile.read', fn () => new McpOperationAuthorization([McpAuthorizationTarget::account()]));
    $authorizer = app(McpGrantAuthorizer::class);
    $authorizer->authorizeDirect($context, 'account.profile.read', []);
    $level = DB::transactionLevel();
    $result = $authorizer->executeDirect($context, 'account.profile.read', [], function ($actor, $current, $authorization) use ($level, $context) {
        expect(DB::transactionLevel())->toBe($level + 1)
            ->and($current->identifiers())->toBe($context->identifiers())
            ->and($authorization->requiresApproval)->toBeFalse();

        return $actor->id;
    });
    expect($result)->toBe($context->identifiers()['user_id']);
    app(McpRevocationService::class)->connection($tokens['connection_id']);
    $called = false;
    expect(fn () => $authorizer->executeDirect($context, 'account.profile.read', [], function () use (&$called) {
        $called = true;
    }))->toThrow(McpOAuthException::class);
    expect($called)->toBeFalse();
});

it('honors token-level scope attenuation and domain risk upgrades during direct execution', function () {
    [, $browser] = McpOAuth::login();
    $client = McpOAuth::client();
    $tokens = McpOAuth::tokens($client, $browser);
    McpOAuth::policy('account.profile.read', fn () => new McpOperationAuthorization(
        [McpAuthorizationTarget::account()],
        requiresApproval: true
    ));
    $authorizer = app(McpGrantAuthorizer::class);
    expect(fn () => $authorizer->authorizeDirect(McpOAuth::context($tokens['access_token']), 'account.profile.read', []))
        ->toThrow(McpOAuthException::class, 'approval_required');
    $attenuated = McpOAuth::refresh($client, $tokens['refresh_token'], ['scope' => 'mcp:use'])->assertOk()->json();
    expect(fn () => $authorizer->authorize(McpOAuth::context($attenuated['access_token']), 'account.profile.read', []))
        ->toThrow(McpOAuthException::class, 'insufficient_scope');
});

it('rejects foreign nonexistent duplicate and wildcard scope selection', function () {
    [$user] = McpOAuth::login();
    $other = $this->createUserWorkspace($this->createUser());
    foreach ([
        ['account_grants' => ['*'], 'workspaces' => []],
        ['account_grants' => ['account.read', 'account.read'], 'workspaces' => []],
        ['account_grants' => [], 'workspaces' => [['workspace_id' => $other->id, 'grants' => ['workspaces.read'], 'forms' => null]]],
    ] as $selection) {
        expect(fn () => McpGrantSet::select($user, $selection, ['mcp:use', 'account.read', 'workspaces.read', '*']))
            ->toThrow(McpOAuthException::class);
    }
});
