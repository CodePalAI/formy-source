<?php

use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthorityPhases;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpEntitlementPolicy;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Runtime\McpEntitledReadAdapter;
use App\Service\Mcp\Runtime\McpReadDiscovery;
use App\Service\Mcp\Runtime\McpReadRegistry;
use App\Service\Mcp\Runtime\McpRuntimeFailure;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementCapabilities;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Support\Facades\DB;
use Tests\Helpers\McpEntitledReads;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpReadRuntime;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    McpEntitledReads::configure();
});

function entitledReadFixture(?array $fields = null, ?array $grants = null): array
{
    $actor = test()->createUserOnTier('pro');
    $workspace = test()->createUserWorkspace($actor);
    $form = test()->createForm($actor, $workspace, [
        'properties' => [['id' => 'name', 'type' => 'text', 'name' => 'Name']],
    ]);
    $tokens = McpReadRuntime::token($actor, [
        'account_grants' => ['context.read'],
        'workspaces' => [[
            'workspace_id' => $workspace->id,
            'grants' => $grants ?? ['forms.history.read', 'forms.metadata.read', 'submissions.read', 'submissions.aggregate', 'data.sensitive.read'],
            'forms' => $fields === null ? null : [['form_id' => $form->id, 'field_ids' => $fields]],
        ]],
    ]);

    return [
        'actor' => $actor, 'workspace' => $workspace, 'form' => $form,
        'tokens' => $tokens, 'context' => McpOAuth::context($tokens['access_token']),
        'history' => (object) ['workspace_id' => $workspace->id, 'form_id' => $form->id, 'limit' => 1, 'cursor' => null],
        'query' => (object) [
            'workspace_id' => $workspace->id, 'form_id' => $form->id, 'status' => 'completed',
            'fields' => ['name'], 'filters' => [], 'order' => [], 'limit' => 1, 'cursor' => null,
        ],
    ];
}

it('declares only actual native predicates and preserves plan-independent detail', function () {
    $bindings = app(McpReadRegistry::class)->all();
    foreach (['forms.history.read', 'submissions.analytics', 'submissions.query'] as $id) {
        expect($bindings[$id]->policy)->toBeInstanceOf(McpEntitlementPolicy::class)
            ->and($bindings[$id]->adapter)->toBeInstanceOf(McpEntitledReadAdapter::class);
    }
    foreach (['submissions.detail', 'forms.read', 'forms.fields.inspect', 'context.current'] as $id) {
        expect($bindings[$id]->policy)->not->toBeInstanceOf(McpEntitlementPolicy::class)
            ->and($bindings[$id]->adapter)->not->toBeInstanceOf(McpEntitledReadAdapter::class);
    }
    $fixture = entitledReadFixture();
    $policy = $bindings['submissions.query']->policy;
    $contract = OperationRegistry::application()->get('submissions.query');
    expect(McpAuthorityPhases::requiresNativeEntitlements($policy, $contract, (array) $fixture['query'], McpAuthorityPhase::Direct))->toBeFalse();
    $fixture['query']->status = 'partial';
    expect(McpAuthorityPhases::requiresNativeEntitlements($policy, $contract, (array) $fixture['query'], McpAuthorityPhase::Direct))->toBeTrue();
});

it('never treats missing null unknown or caller-added native selectors as completed input', function (string $case) {
    $fixture = entitledReadFixture();
    $input = $fixture['query'];
    match ($case) {
        'missing' => (function () use ($input) {
            unset($input->status);
        })(),
        'null' => $input->status = null,
        'unknown' => $input->status = 'all',
        'owner' => $input->billable_owner_id = $fixture['actor']->id,
        'profile' => $input->entitlement_profile = 'none',
    };
    $policy = app(McpReadRegistry::class)->all()['submissions.query']->policy;
    expect(fn () => $policy->requiresNativeEntitlements(OperationRegistry::application()->get('submissions.query'), (array) $input))
        ->toThrow(ContractViolation::class)
        ->and(app(NativeEntitlementRoots::class)->current())->toBeNull();
})->with(['missing', 'null', 'unknown', 'owner', 'profile']);

it('rejects the completed-read exemption in every non-direct authority phase', function (McpAuthorityPhase $phase) {
    $fixture = entitledReadFixture();
    $binding = app(McpReadRegistry::class)->all()['submissions.query'];
    expect(fn () => McpAuthorityPhases::requiresNativeEntitlements($binding->policy, $binding->operation, (array) $fixture['query'], $phase))
        ->toThrow(OperationException::class);
})->with(array_values(array_filter(McpAuthorityPhase::cases(), fn ($phase) => $phase !== McpAuthorityPhase::Direct)));

it('executes actual history projection through current native roots without opening capability readiness', function () {
    $fixture = entitledReadFixture();
    $calls = 0;
    $result = McpEntitledReads::read($fixture['context'], 'forms.history.read', $fixture['history'], function () use (&$calls) {
        $scope = app(NativeEntitlementRoots::class)->current();
        expect($scope)->not->toBeNull()
            ->and($scope->witness()->profile)->toBe(EntitlementProfile::WorkspaceRead);
        $calls++;
    });
    expect($result->kind)->toBe('result')
        ->and($calls)->toBe(1)
        ->and(app(NativeEntitlementRoots::class)->current())->toBeNull();
    foreach (EntitlementProfile::cases() as $profile) {
        expect(app(NativeEntitlementCapabilities::class)->supports($profile))->toBeFalse();
    }
    McpReadRuntime::call($fixture['tokens']['access_token'], 'forms.history.read', $fixture['history'])
        ->assertStatus(400)->assertJsonPath('error.code', -32602);
});

it('rejects history outside its actual scope and rechecks live downgrade before disclosure', function () {
    $fixture = entitledReadFixture();
    expect(fn () => app(McpGrantAuthorizer::class)->authorize($fixture['context'], 'forms.history.read', (array) $fixture['history']))
        ->toThrow(OperationException::class);
    McpEntitledReads::read($fixture['context'], 'forms.history.read', $fixture['history']);
    $fixture['actor']->subscriptions()->firstOrFail()->forceFill(['status' => 'canceled', 'ends_at' => now()->subDay()])->save();
    expect(fn () => McpEntitledReads::read($fixture['context'], 'forms.history.read', $fixture['history']))
        ->toThrow(McpRuntimeFailure::class, McpRuntimeFailure::entitlementRequired()->getMessage());
});

it('preserves exact rooted history metadata and invalidates cursors on a real definition change', function () {
    $fixture = entitledReadFixture();
    $fixture['form']->versions()->create(['creator_id' => $fixture['actor']->id, 'snapshot' => ['password' => 'PRIVATE_HISTORY_CANARY']]);
    $fixture['form']->versions()->create(['creator_id' => null, 'snapshot' => ['title' => 'PRIVATE_HISTORY_CANARY']]);
    $result = McpEntitledReads::read($fixture['context'], 'forms.history.read', $fixture['history']);
    expect(array_keys(get_object_vars($result->data->items[0])))->toBe(['version_id', 'form_id', 'created_at', 'creator_id'])
        ->and(json_encode($result, JSON_THROW_ON_ERROR))->not->toContain('PRIVATE_HISTORY_CANARY', 'snapshot', 'password')
        ->and($result->data->next_cursor)->toBeString();
    $fixture['history']->cursor = $result->data->next_cursor;
    $fixture['form']->title = 'New native title';
    $fixture['form']->save();
    try {
        McpEntitledReads::read($fixture['context'], 'forms.history.read', $fixture['history']);
        test()->fail('A stale definition cursor was accepted.');
    } catch (ContractViolation $exception) {
        expect($exception->errorCode)->toBe(ErrorCode::InvalidCursor);
    }
});

it('does not return a projection when native configuration changes during its active scope', function () {
    $fixture = entitledReadFixture();
    expect(fn () => McpEntitledReads::read(
        $fixture['context'],
        'forms.history.read',
        $fixture['history'],
        fn () => config(['plans.tiers.pro.features.analytics' => false]),
    ))->toThrow(OperationException::class)
        ->and(app(NativeEntitlementRoots::class)->current())->toBeNull();
});

it('keeps history whole-form disclosure and rejects mismapped or deleted target discovery', function () {
    $fixture = entitledReadFixture(['name']);
    expect(fn () => McpEntitledReads::read($fixture['context'], 'forms.history.read', $fixture['history']))
        ->toThrow(McpRuntimeFailure::class, McpRuntimeFailure::denied()->getMessage());
    $adapter = app(McpReadRegistry::class)->all()['forms.history.read']->adapter;
    $other = $this->createUserWorkspace($fixture['actor']);
    $input = clone $fixture['history'];
    $input->workspace_id = $other->id;
    expect(fn () => $adapter->entitlementReadSet($input))->toThrow(McpRuntimeFailure::class);
    $fixture['form']->delete();
    expect(fn () => $adapter->entitlementReadSet($fixture['history']))->toThrow(McpRuntimeFailure::class);
});

it('derives domain discovery under real roots but exposes no unqualified native catalogue capability', function () {
    $fixture = entitledReadFixture();
    $bindings = app(McpReadRegistry::class)->all();
    $discovery = app(McpReadDiscovery::class);
    expect($discovery->discoverable($fixture['context'], $bindings['forms.history.read']->adapter))->toBeTrue()
        ->and($discovery->visibility($fixture['context'], array_values($bindings)))
        ->toBe(['forms.history.read' => false, 'submissions.analytics' => false, 'workspaces.folders.read' => false]);
    $fixture['actor']->subscriptions()->firstOrFail()->forceFill(['status' => 'canceled', 'ends_at' => now()->subDay()])->save();
    expect($discovery->discoverable($fixture['context'], $bindings['forms.history.read']->adapter))->toBeFalse();
    app(McpCredentialValidator::class)->withLocked($fixture['context'], function ($context) use ($discovery, $bindings) {
        expect(fn () => $discovery->visibility($context, array_values($bindings)))->toThrow(OperationException::class);
    });
});

it('does not acquire native roots for an empty or field-limited history discovery', function () {
    $fixture = entitledReadFixture(['name']);
    $adapter = app(McpReadRegistry::class)->all()['forms.history.read']->adapter;
    $rootQueries = [];
    DB::listen(function ($event) use (&$rootQueries) {
        if (str_contains($event->sql, 'native_entitlement_policy_state')) {
            $rootQueries[] = $event->sql;
        }
    });
    expect(app(McpReadDiscovery::class)->discoverable($fixture['context'], $adapter))->toBeFalse()
        ->and($rootQueries)->toBe([]);
});

it('rejects an over-budget native discovery without truncating the consented workspace set', function () {
    $fixture = entitledReadFixture();
    $other = $this->createUserWorkspace($fixture['actor']);
    $this->createForm($fixture['actor'], $other);
    $tokens = McpReadRuntime::token($fixture['actor'], [
        'account_grants' => [],
        'workspaces' => array_map(fn ($workspace) => [
            'workspace_id' => $workspace->id, 'grants' => ['forms.history.read'], 'forms' => null,
        ], [$fixture['workspace'], $other]),
    ]);
    config(['native-entitlements.max_workspace_roots' => 1]);
    $adapter = app(McpReadRegistry::class)->all()['forms.history.read']->adapter;
    try {
        app(McpReadDiscovery::class)->discoverable(McpOAuth::context($tokens['access_token']), $adapter);
        test()->fail('Native discovery silently truncated its candidate set.');
    } catch (ContractViolation $exception) {
        expect($exception->errorCode)->toBe(ErrorCode::Limit);
    }
    expect(app(NativeEntitlementRoots::class)->current())->toBeNull();
});

it('rejects a substituted registry policy during code-only native discovery', function () {
    $fixture = entitledReadFixture();
    $bindings = array_values(app(McpReadRegistry::class)->all());
    app()->instance(McpOperationPolicies::class, new McpOperationPolicies());
    expect(fn () => app(McpReadDiscovery::class)->visibility($fixture['context'], $bindings))->toThrow(LogicException::class);
});
