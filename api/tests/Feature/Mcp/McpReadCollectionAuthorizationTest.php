<?php

use App\Models\Forms\Form;
use App\Models\Workspace;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpGrantSet;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Contracts\Grant;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Tests\Helpers\McpOAuth;

beforeEach(fn () => McpOAuth::configure());

it('authorizes exact metadata page and lookahead IDs within form-limited consent without workspace authority', function () {
    [$user, $browser] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $peek = $this->createForm($user, $workspace);
    $excluded = $this->createForm($user, $workspace);
    $otherWorkspace = $this->createUserWorkspace($user);
    $foreign = $this->createForm($user, $otherWorkspace);
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser, [
        'account_grants' => [],
        'workspaces' => [[
            'workspace_id' => $workspace->id,
            'grants' => ['forms.metadata.read', 'workspaces.read', 'forms.drafts.write', 'forms.import', 'workspaces.settings.manage'],
            'forms' => [
                ['form_id' => $form->id, 'field_ids' => [$form->properties[0]['id']]],
                ['form_id' => $peek->id, 'field_ids' => null],
            ],
        ]],
    ], ['scope' => 'mcp:use forms.metadata.read workspaces.read forms.drafts.write forms.import workspaces.settings.manage']);
    $context = McpOAuth::context($tokens['access_token']);
    McpOAuth::policy('forms.list', fn ($context, $operation, $arguments) => new McpOperationAuthorization([
        McpAuthorizationTarget::formCollection($workspace, $arguments['resolved_ids']),
    ]));
    $authorizer = app(McpGrantAuthorizer::class);
    $result = $authorizer->authorizeDirect($context, 'forms.list', ['resolved_ids' => [$form->id, $peek->id]]);
    expect($result->targets[0]->collectionKind)->toBe('form_collection')
        ->and($result->targets[0]->collectionIds)->toBe([$form->id, $peek->id]);
    foreach ([Grant::FormsRead, Grant::WorkspacesRead, Grant::FormsDraftsWrite, Grant::FormsImport, Grant::WorkspacesSettings] as $grant) {
        expect($context->grants()->allowsWorkspace($grant, $workspace->id))->toBeFalse();
    }
    foreach ([[$excluded->id], [$foreign->id], [$form->id, $excluded->id]] as $ids) {
        expect(fn () => $authorizer->authorizeDirect($context, 'forms.list', ['resolved_ids' => $ids]))
            ->toThrow(McpOAuthException::class, 'insufficient_scope');
    }
});

it('permits empty resolved pages after every allowed form disappears without querying a broader form set', function () {
    [$user, $browser] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $this->createForm($user, $workspace);
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser, [
        'account_grants' => [],
        'workspaces' => [[
            'workspace_id' => $workspace->id, 'grants' => ['forms.metadata.read'],
            'forms' => [['form_id' => $form->id, 'field_ids' => null]],
        ]],
    ], ['scope' => 'mcp:use forms.metadata.read']);
    $context = McpOAuth::context($tokens['access_token']);
    $form->delete();
    McpOAuth::policy('forms.list', fn () => new McpOperationAuthorization([
        McpAuthorizationTarget::formCollection($workspace, []),
    ]));
    DB::flushQueryLog();
    DB::enableQueryLog();
    try {
        $result = app(McpGrantAuthorizer::class)->authorizeDirect($context, 'forms.list', []);
        $queries = array_column(DB::getQueryLog(), 'query');
    } finally {
        DB::disableQueryLog();
    }
    expect($result->targets[0]->collectionIds)->toBe([]);
    foreach ($queries as $query) {
        expect($query)->not->toMatch('/\bfrom\s+["`]?forms(?:["`]\s|\s)/i');
    }
    // An empty form list is an explicit "no forms": accepted, and never a broader set.
    $none = McpGrantSet::select($user, [
        'account_grants' => [],
        'workspaces' => [['workspace_id' => $workspace->id, 'grants' => ['forms.metadata.read'], 'forms' => []]],
    ], ['mcp:use', 'forms.metadata.read']);
    expect($none->allowsWorkspace(Grant::FormsRead, $workspace->id))->toBeFalse()
        ->and($none->allowsWorkspace(Grant::FormsRead, $workspace->id, $form->id))->toBeFalse()
        ->and($none->allowsFormCollection($workspace->id, [$form->id]))->toBeFalse()
        ->and($none->allowsFormCollection($workspace->id, []))->toBeTrue();
});

it('rechecks actual form existence and workspace binding even with explicit all-form consent', function (string $case) {
    [$user, $browser] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $other = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $case === 'foreign' ? $other : $workspace);
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser, [
        'account_grants' => [],
        'workspaces' => [['workspace_id' => $workspace->id, 'grants' => ['forms.metadata.read'], 'forms' => null]],
    ], ['scope' => 'mcp:use forms.metadata.read']);
    $context = McpOAuth::context($tokens['access_token']);
    if ($case === 'deleted') {
        $form->delete();
    } elseif ($case === 'moved') {
        $form->update(['workspace_id' => $other->id]);
    }
    McpOAuth::policy('forms.list', fn () => new McpOperationAuthorization([
        McpAuthorizationTarget::formCollection($workspace, [$form->id]),
    ]));
    $authorize = fn () => app(McpGrantAuthorizer::class)->authorizeDirect($context, 'forms.list', []);
    if ($case === 'same_workspace') {
        expect($authorize()->targets[0]->collectionIds)->toBe([$form->id]);
    } else {
        expect($authorize)->toThrow(McpOAuthException::class, 'access_denied');
    }
})->with(['same_workspace', 'foreign', 'deleted', 'moved']);

it('permits navigation over exactly selected workspaces without granting their forms or administrative actions', function () {
    [$user, $browser] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $other = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser, [
        'account_grants' => [],
        'workspaces' => [[
            'workspace_id' => $workspace->id, 'grants' => ['workspaces.read'],
            'forms' => [['form_id' => $form->id, 'field_ids' => null]],
        ]],
    ], ['scope' => 'mcp:use workspaces.read']);
    $context = McpOAuth::context($tokens['access_token']);
    McpOAuth::policy('workspaces.read', fn ($context, $operation, $arguments) => new McpOperationAuthorization([
        McpAuthorizationTarget::workspaceNavigation($arguments['resolved_ids']),
    ]));
    $authorizer = app(McpGrantAuthorizer::class);
    foreach ([[$workspace->id], []] as $ids) {
        expect($authorizer->authorizeDirect($context, 'workspaces.read', ['resolved_ids' => $ids])->targets[0]->collectionIds)->toBe($ids);
    }
    expect($context->grants()->workspaceNavigationIds())->toBe([$workspace->id])
        ->and($context->grants()->allowsWorkspace(Grant::WorkspacesRead, $workspace->id))->toBeFalse()
        ->and($context->grants()->allowsFormCollection($workspace->id, []))->toBeFalse()
        ->and(fn () => $authorizer->authorizeDirect($context, 'workspaces.read', ['resolved_ids' => [$other->id]]))
        ->toThrow(McpOAuthException::class, 'insufficient_scope');
});

it('never converts absent collection permission into an empty successful result', function (string $scope) {
    [$user, $browser] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser, [
        'account_grants' => [$scope], 'workspaces' => [],
    ], ['scope' => 'mcp:use '.$scope]);
    $operation = $scope === 'workspaces.read' ? 'workspaces.read' : 'forms.list';
    $target = $scope === 'workspaces.read'
        ? McpAuthorizationTarget::workspaceNavigation([])
        : McpAuthorizationTarget::formCollection($workspace, []);
    McpOAuth::policy($operation, fn () => new McpOperationAuthorization([$target]));

    expect(fn () => app(McpGrantAuthorizer::class)->authorizeDirect(McpOAuth::context($tokens['access_token']), $operation, []))
        ->toThrow(McpOAuthException::class, 'insufficient_scope');
})->with(['workspaces.read', 'forms.metadata.read']);

it('keeps the attenuated token scope ceiling on empty and nonempty collection targets', function () {
    [$user, $browser] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $client = McpOAuth::client();
    $tokens = McpOAuth::tokens($client, $browser, [
        'account_grants' => [],
        'workspaces' => [['workspace_id' => $workspace->id, 'grants' => ['forms.metadata.read', 'workspaces.read'], 'forms' => null]],
    ], ['scope' => 'mcp:use forms.metadata.read workspaces.read']);
    $attenuated = McpOAuth::refresh($client, $tokens['refresh_token'], ['scope' => 'mcp:use'])->assertOk()->json();
    $context = McpOAuth::context($attenuated['access_token']);
    McpOAuth::policy('forms.list', fn ($context, $operation, $arguments) => new McpOperationAuthorization([
        McpAuthorizationTarget::formCollection($workspace, $arguments['resolved_ids']),
    ]));
    McpOAuth::policy('workspaces.read', fn ($context, $operation, $arguments) => new McpOperationAuthorization([
        McpAuthorizationTarget::workspaceNavigation($arguments['resolved_ids']),
    ]));
    foreach (['forms.list' => $form->id, 'workspaces.read' => $workspace->id] as $operation => $id) {
        foreach ([[], [$id]] as $ids) {
            expect(fn () => app(McpGrantAuthorizer::class)->authorizeDirect($context, $operation, ['resolved_ids' => $ids]))
                ->toThrow(McpOAuthException::class, 'insufficient_scope');
        }
    }
});

it('rejects collection targets for mutation and administration even with otherwise sufficient grants', function (string $operation) {
    [$user, $browser] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser, [
        'account_grants' => ['workspaces.create'],
        'workspaces' => [[
            'workspace_id' => $workspace->id,
            'grants' => ['forms.drafts.write', 'forms.lifecycle.manage', 'workspaces.settings.manage'],
            'forms' => null,
        ]],
    ], ['scope' => 'mcp:use workspaces.create forms.drafts.write forms.lifecycle.manage workspaces.settings.manage']);
    McpOAuth::policy($operation, fn () => new McpOperationAuthorization([
        McpAuthorizationTarget::formCollection($workspace, []),
    ]));

    expect(fn () => app(McpGrantAuthorizer::class)->authorize(McpOAuth::context($tokens['access_token']), $operation, []))
        ->toThrow(McpOAuthException::class, 'access_denied');
})->with(['forms.create', 'forms.move', 'workspaces.create', 'workspaces.update']);

it('rechecks view gates for every frozen object rather than trusting a policy target alone', function (string $kind) {
    [$user, $browser] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser, [
        'account_grants' => [],
        'workspaces' => [['workspace_id' => $workspace->id, 'grants' => ['forms.metadata.read', 'workspaces.read'], 'forms' => null]],
    ], ['scope' => 'mcp:use forms.metadata.read workspaces.read']);
    $context = McpOAuth::context($tokens['access_token']);
    $operation = $kind === 'navigation' ? 'workspaces.read' : 'forms.list';
    $target = $kind === 'navigation'
        ? McpAuthorizationTarget::workspaceNavigation([$workspace->id])
        : McpAuthorizationTarget::formCollection($workspace, $kind === 'form' ? [$form->id] : []);
    McpOAuth::policy($operation, fn () => new McpOperationAuthorization([$target]));
    $model = $kind === 'form' ? Form::class : Workspace::class;
    Gate::before(fn ($user, $ability, $arguments) => $ability === 'view' && ($arguments[0] ?? null) instanceof $model ? false : null);

    expect(fn () => app(McpGrantAuthorizer::class)->authorizeDirect($context, $operation, []))
        ->toThrow(McpOAuthException::class, 'access_denied');
})->with(['form', 'empty_forms', 'navigation']);

it('hydrates only ownership identifiers for collection gates, not stored definitions or settings', function (string $kind) {
    [$user, $browser] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser, [
        'account_grants' => [],
        'workspaces' => [[
            'workspace_id' => $workspace->id, 'grants' => ['forms.metadata.read', 'workspaces.read'], 'forms' => null,
        ]],
    ], ['scope' => 'mcp:use forms.metadata.read workspaces.read']);
    $context = McpOAuth::context($tokens['access_token']);
    DB::table('forms')->where('id', $form->id)->update([
        'properties' => json_encode([['private_definition' => str_repeat('x', 300_000)]], JSON_THROW_ON_ERROR),
        'settings' => json_encode(['private_settings' => str_repeat('y', 300_000)], JSON_THROW_ON_ERROR),
    ]);
    $operation = $kind === 'navigation' ? 'workspaces.read' : 'forms.list';
    $target = $kind === 'navigation'
        ? McpAuthorizationTarget::workspaceNavigation([$workspace->id])
        : McpAuthorizationTarget::formCollection($workspace, $kind === 'form' ? [$form->id] : []);
    McpOAuth::policy($operation, fn () => new McpOperationAuthorization([$target]));
    $columns = [];
    Gate::before(function ($user, $ability, $arguments) use (&$columns) {
        $model = $arguments[0] ?? null;
        if ($ability === 'view' && ($model instanceof Form || $model instanceof Workspace)) {
            $columns[$model::class] = array_keys($model->getAttributes());
        }

        return null;
    });

    expect(app(McpGrantAuthorizer::class)->authorizeDirect($context, $operation, [])->targets)->toBe([$target])
        ->and($columns[Workspace::class])->toBe(['id']);
    if ($kind === 'form') {
        expect($columns[Form::class])->toBe(['id', 'workspace_id']);
    } else {
        expect($columns)->not->toHaveKey(Form::class);
    }
})->with(['form', 'empty_forms', 'navigation']);

it('requires the explicit collection kind and refuses additional disclosure shortcuts', function (string $kind) {
    [$user, $browser] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser, [
        'account_grants' => [],
        'workspaces' => [[
            'workspace_id' => $workspace->id, 'grants' => ['forms.metadata.read', 'workspaces.read', 'data.sensitive.read'], 'forms' => null,
        ]],
    ], ['scope' => 'mcp:use forms.metadata.read workspaces.read data.sensitive.read']);
    $context = McpOAuth::context($tokens['access_token']);
    $target = match ($kind) {
        'ordinary_workspace' => McpAuthorizationTarget::workspace($workspace),
        'ordinary_form' => McpAuthorizationTarget::form($form),
        'wrong_collection' => McpAuthorizationTarget::workspaceNavigation([$workspace->id]),
        default => McpAuthorizationTarget::formCollection($workspace, [$form->id]),
    };
    McpOAuth::policy('forms.list', fn () => new McpOperationAuthorization([$target], usesSensitiveData: $kind === 'sensitive'));

    expect(fn () => app(McpGrantAuthorizer::class)->authorizeDirect($context, 'forms.list', []))
        ->toThrow(McpOAuthException::class, $kind === 'sensitive' ? 'insufficient_scope' : 'access_denied');
})->with(['ordinary_workspace', 'ordinary_form', 'wrong_collection', 'sensitive']);

it('accepts only finite positive unique integer collection IDs', function () {
    [$user] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    foreach ([[0], [-1], ['1'], [1.0], [true], [null], [1, 1], ['id' => 1], range(1, 1001)] as $ids) {
        expect(fn () => McpAuthorizationTarget::formCollection($workspace, $ids))->toThrow(McpOAuthException::class)
            ->and(fn () => McpAuthorizationTarget::workspaceNavigation($ids))->toThrow(McpOAuthException::class);
    }
    expect(McpAuthorizationTarget::workspaceNavigation(range(1, 1000))->collectionIds)->toHaveCount(1000)
        ->and(fn () => McpAuthorizationTarget::formCollection(new Workspace(), []))->toThrow(McpOAuthException::class);
});
