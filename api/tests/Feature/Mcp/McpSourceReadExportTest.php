<?php

use App\Models\UserWorkspace;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Auth\McpSourceReadExportPolicy;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Contracts\OperationRegistry;
use Illuminate\Support\Facades\Gate;
use Tests\Helpers\McpOAuth;

beforeEach(fn () => McpOAuth::configure());

function mcpSourceExportFixture(?array $grants = null, string $role = 'readonly'): array
{
    [$user, $browser] = McpOAuth::login();
    $workspace = test()->createUserWorkspace($user);
    $form = test()->createForm($user, $workspace);
    UserWorkspace::where('workspace_id', $workspace->id)->sole()->update(['role' => $role]);
    $field = $form->properties[0]['id'];
    $grants ??= ['data.export', 'submissions.read', 'artifacts.read', 'operations.read'];
    $client = McpOAuth::client();
    $tokens = McpOAuth::tokens($client, $browser, [
        'account_grants' => [],
        'workspaces' => [[
            'workspace_id' => $workspace->id,
            'grants' => $grants,
            'forms' => [['form_id' => $form->id, 'field_ids' => [$field]]],
        ]],
    ], ['scope' => 'mcp:use '.implode(' ', $grants)]);
    $context = McpOAuth::context($tokens['access_token']);

    return compact('user', 'browser', 'workspace', 'form', 'field', 'client', 'tokens', 'context');
}

function mcpRegisterSourceExportPolicy(Closure $authorize, string $id = 'submissions.export'): void
{
    app(McpOperationPolicies::class)->register($id, new class ($authorize) implements McpSourceReadExportPolicy {
        public function __construct(private Closure $callback)
        {
        }

        public function authorize(McpPolicyContext $context, OperationContract $operation, array $arguments): McpOperationAuthorization
        {
            return ($this->callback)($context, $operation, $arguments);
        }

        public function lockAuthorization(McpPolicyContext $context, OperationContract $operation, array $arguments): void
        {
            throw new LogicException('This boundary-only test policy has no durable domain adapter.');
        }
    });
}

it('preserves native readonly view access for exact source-read exports without making export direct or nonmutating', function () {
    $fixture = mcpSourceExportFixture();
    $target = McpAuthorizationTarget::form($fixture['form'], [$fixture['field']]);
    mcpRegisterSourceExportPolicy(fn () => new McpOperationAuthorization([$target]));
    $authorizer = app(McpGrantAuthorizer::class);
    $authorization = $authorizer->authorize($fixture['context'], 'submissions.export', []);
    expect(Gate::forUser($fixture['context']->actor())->allows('view', $fixture['form']))->toBeTrue()
        ->and(Gate::forUser($fixture['context']->actor())->allows('update', $fixture['form']))->toBeFalse()
        ->and(OperationRegistry::application()->get('submissions.export')->semantics->mutates)->toBeTrue()
        ->and($authorization->requiresApproval)->toBeTrue()
        ->and($authorization->additionalGrants)->toContain(Grant::JobsRead)
        ->and(fn () => $authorizer->authorizeDirect($fixture['context'], 'submissions.export', ['approved' => true]))
        ->toThrow(McpOAuthException::class, 'approval_required');
    McpOAuth::policy('forms.fields.draft', fn () => new McpOperationAuthorization([$target]));
    expect(fn () => $authorizer->authorizeDirect($fixture['context'], 'forms.fields.draft', []))
        ->toThrow(McpOAuthException::class, 'access_denied');
});

it('does not exempt an export policy which lacks explicit source-read opt-in', function () {
    $fixture = mcpSourceExportFixture();
    McpOAuth::policy('submissions.export', fn () => new McpOperationAuthorization([
        McpAuthorizationTarget::form($fixture['form'], [$fixture['field']]),
    ]));
    expect(fn () => app(McpGrantAuthorizer::class)->authorize($fixture['context'], 'submissions.export', []))
        ->toThrow(McpOAuthException::class, 'access_denied');
});

it('never extends the source-read marker to another operation even for an admin', function (string $id, string $role) {
    $fixture = mcpSourceExportFixture(role: $role);
    mcpRegisterSourceExportPolicy(static fn () => throw new LogicException('The other operation policy must not run.'), $id);
    expect(fn () => app(McpGrantAuthorizer::class)->authorize($fixture['context'], $id, []))
        ->toThrow(McpOAuthException::class, 'access_denied');
})->with(['forms.fields.draft', 'submissions.delete', 'sending.dispatch', 'forms.create'])->with(['readonly', 'admin']);

it('requires every export action disclosure and JobsRead grant independently', function (string $missing) {
    $grants = array_values(array_diff(['data.export', 'submissions.read', 'artifacts.read', 'operations.read'], [$missing]));
    $fixture = mcpSourceExportFixture($grants);
    mcpRegisterSourceExportPolicy(fn () => new McpOperationAuthorization([
        McpAuthorizationTarget::form($fixture['form'], [$fixture['field']]),
    ]));
    expect(fn () => app(McpGrantAuthorizer::class)->authorize($fixture['context'], 'submissions.export', []))
        ->toThrow(McpOAuthException::class, 'insufficient_scope');
})->with(['data.export', 'submissions.read', 'artifacts.read', 'operations.read']);

it('intersects export grants with the actual refreshed token scope ceiling', function () {
    $fixture = mcpSourceExportFixture();
    mcpRegisterSourceExportPolicy(fn () => new McpOperationAuthorization([
        McpAuthorizationTarget::form($fixture['form'], [$fixture['field']]),
    ]));
    $tokens = McpOAuth::refresh($fixture['client'], $fixture['tokens']['refresh_token'], [
        'scope' => 'mcp:use data.export submissions.read artifacts.read',
    ])->assertOk()->json();
    $context = McpOAuth::context($tokens['access_token']);
    expect($context->grants()->allowsWorkspace(Grant::JobsRead, $fixture['workspace']->id, $fixture['form']->id))->toBeTrue()
        ->and(fn () => app(McpGrantAuthorizer::class)->authorize($context, 'submissions.export', []))
        ->toThrow(McpOAuthException::class, 'insufficient_scope');
});

it('requires sensitive authority for source queries even when no sensitive value is projected', function (bool $sensitive) {
    $grants = ['data.export', 'submissions.read', 'artifacts.read', 'operations.read'];
    if ($sensitive) {
        $grants[] = 'data.sensitive.read';
    }
    $fixture = mcpSourceExportFixture($grants);
    mcpRegisterSourceExportPolicy(fn () => new McpOperationAuthorization([
        McpAuthorizationTarget::form($fixture['form'], [$fixture['field']]),
    ], usesSensitiveData: true));
    $authorize = fn () => app(McpGrantAuthorizer::class)->authorize($fixture['context'], 'submissions.export', ['output_fields' => []]);
    if ($sensitive) {
        expect($authorize()->requiresApproval)->toBeTrue();
    } else {
        expect($authorize)->toThrow(McpOAuthException::class, 'insufficient_scope');
    }
})->with([false, true]);

it('requires exact explicit form and field targets rather than workspace or empty-selector authority', function (string $kind) {
    $fixture = mcpSourceExportFixture();
    $target = match ($kind) {
        'account' => McpAuthorizationTarget::account(),
        'workspace' => McpAuthorizationTarget::workspace($fixture['workspace']),
        'collection' => McpAuthorizationTarget::formCollection($fixture['workspace'], [$fixture['form']->id]),
        'empty_fields' => McpAuthorizationTarget::form($fixture['form']),
        'associative_fields' => McpAuthorizationTarget::form($fixture['form'], ['field' => $fixture['field']]),
        'empty_identifier' => McpAuthorizationTarget::form($fixture['form'], ['']),
        'untyped_identifier' => McpAuthorizationTarget::form($fixture['form'], [1]),
        'duplicate_identifiers' => McpAuthorizationTarget::form($fixture['form'], [$fixture['field'], $fixture['field']]),
    };
    mcpRegisterSourceExportPolicy(fn () => new McpOperationAuthorization([$target]));
    expect(fn () => app(McpGrantAuthorizer::class)->authorize($fixture['context'], 'submissions.export', []))
        ->toThrow(McpOAuthException::class, 'access_denied');
})->with(['account', 'workspace', 'collection', 'empty_fields', 'associative_fields', 'empty_identifier', 'untyped_identifier', 'duplicate_identifiers']);

it('checks all source forms and field IDs against consent independently of native membership', function (string $change) {
    $fixture = mcpSourceExportFixture();
    $other = $this->createForm($fixture['user'], $fixture['workspace']);
    $target = $change === 'form'
        ? McpAuthorizationTarget::form($other, [$fixture['field']])
        : McpAuthorizationTarget::form($fixture['form'], ['ungranted-history-field']);
    mcpRegisterSourceExportPolicy(fn () => new McpOperationAuthorization([$target]));
    expect(fn () => app(McpGrantAuthorizer::class)->authorize($fixture['context'], 'submissions.export', []))
        ->toThrow(McpOAuthException::class, 'insufficient_scope');
})->with(['form', 'field']);

it('rechecks current native Form view and excludes deleted sources', function (string $change) {
    $fixture = mcpSourceExportFixture();
    mcpRegisterSourceExportPolicy(fn () => new McpOperationAuthorization([
        McpAuthorizationTarget::form($fixture['form'], [$fixture['field']]),
    ]));
    if ($change === 'native_policy') {
        Gate::before(static fn ($user, $ability) => $ability === 'view' ? false : null);
    } else {
        $fixture['form']->delete();
    }
    expect(fn () => app(McpGrantAuthorizer::class)->authorize($fixture['context'], 'submissions.export', []))
        ->toThrow(McpOAuthException::class, 'access_denied');
})->with(['native_policy', 'deleted']);
