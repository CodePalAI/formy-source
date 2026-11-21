<?php

use App\Jobs\Forms\CheckFormSafety;
use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Mcp\Lifecycle\FormTrashTool;
use App\Service\Mcp\Lifecycle\FormUnpublishTool;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementCapabilities;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\FormRevisionPostgresTestCase;
use Tests\Helpers\FormParentRace;
use Tests\Helpers\McpFormLifecycle;
use Tests\Helpers\McpFormUnpublish;
use Tests\Helpers\McpOperations;

uses(FormRevisionPostgresTestCase::class);

dataset('postgres rooted lifecycle profiles', [
    'trash' => [McpFormLifecycle::class, FormTrashTool::class],
    'draft unpublish' => [McpFormUnpublish::class, FormUnpublishTool::class],
]);

beforeEach(function () {
    McpFormLifecycle::configure();
    config(['formy.pricing_enabled' => true]);
    McpFormLifecycle::adoptNativeFixtureConfiguration();
});

it('serializes real non-actor owner grants with genuine lifecycle approval in both orders', function (string $helper, string $toolClass, string $first) {
    $fixture = $helper::fixture();
    $owner = $this->createUser();
    $fixture['workspace']->users()->attach($owner, ['role' => 'admin']);
    $ownerRevision = $owner->fresh()->entitlement_revision;
    $started = $helper::start($fixture, $helper::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    $operation = McpOperations::operation($started);
    $proposal = app(StoredOperation::class)->proposal($operation);
    expect(array_column($proposal->entitlementWitness->value()->owners, 'user_id'))
        ->toBe([$fixture['user']->id, $owner->id]);
    $ownerId = $owner->id;
    $results = FormParentRace::run($fixture['form']->id, $first, [
        'owner' => fn () => function () use ($ownerId): array {
            $subscription = app(AdminSubscriptionService::class)->grantTier(User::findOrFail($ownerId), 'pro', 30);

            return ['status' => 200, 'subscription_id' => $subscription->id];
        },
        'approval' => fn () => function () use ($fixture, $started, $bound): array {
            $response = McpOperations::approve($fixture, $started, $bound);

            return ['status' => $response->status(), 'body' => $response->json()];
        },
    ], fn () => User::whereKey($ownerId)->lockForUpdate()->firstOrFail());
    expect($results['owner']['status'])->toBe(200, json_encode($results, JSON_THROW_ON_ERROR))
        ->and($owner->fresh()->entitlement_revision)->toBeGreaterThan($ownerRevision);
    $form = Form::withTrashed()->findOrFail($fixture['form']->id);
    $operation->refresh();
    if ($first === 'owner') {
        expect($results['approval']['status'])->toBe(409)
            ->and($results['approval']['body']['error'])->toBe('stale_proposal')
            ->and($operation->state)->toBe('stale')
            ->and($operation->committed_at)->toBeNull()
            ->and($operation->approval->consumed_at)->toBeNull()
            ->and($operation->executionGrant)->toBeNull()
            ->and($form->trashed())->toBeFalse()
            ->and($form->definition_revision)->toBe(1)
            ->and($form->visibility)->toBe($fixture['form']->visibility);
    } else {
        expect($results['approval']['status'])->toBe(200)
            ->and($operation->state)->toBe('succeeded')
            ->and($operation->approval->consumed_at)->not->toBeNull()
            ->and($operation->executionGrant)->not->toBeNull()
            ->and($form->definition_revision)->toBe(2)
            ->and($form->trashed())->toBe($toolClass === FormTrashTool::class)
            ->and(fn () => app(OperationLedger::class)->result($fixture['context'], $operation->id))
            ->toThrow(OperationException::class, OperationFailure::StaleProposal->message());
    }
    expect(app(OperationLedger::class)->status($fixture['context'], $operation->id)->state)->toBe($operation->state)
        ->and($operation->effects()->count())->toBe(0)
        ->and(app($toolClass)->ready())->toBeFalse();
})->with('postgres rooted lifecycle profiles')->with(['owner', 'approval']);

it('holds actual owner roots through retained result and projected replay without repeating native changes', function (string $helper, string $toolClass, string $entry, string $first) {
    $fixture = $helper::fixture();
    $owner = $this->createUser();
    $fixture['workspace']->users()->attach($owner, ['role' => 'admin']);
    $input = $helper::arguments($fixture);
    $started = $helper::start($fixture, $input);
    McpOperations::approve($fixture, $started)->assertOk();
    $operation = McpOperations::operation($started);
    $ledger = app(OperationLedger::class);
    $recorded = $ledger->result($fixture['context'], $operation->id)->result;
    $before = Form::withTrashed()->findOrFail($fixture['form']->id)->getAttributes();
    $beforeOperation = $operation->getAttributes();
    $ownerId = $owner->id;
    $id = app($toolClass)->adapter()->operationId();
    $results = FormParentRace::run($fixture['form']->id, $first, [
        'owner' => fn () => function () use ($ownerId): array {
            $subscription = app(AdminSubscriptionService::class)->grantTier(User::findOrFail($ownerId), 'pro', 30);

            return ['status' => 200, 'subscription_id' => $subscription->id];
        },
        'read' => fn () => function () use ($entry, $fixture, $input, $operation, $id): array {
            $ledger = app(OperationLedger::class);
            try {
                $outcome = $entry === 'result'
                    ? $ledger->result($fixture['context'], $operation->id)
                    : $ledger->startDurableProjected($fixture['context'], $id, $input, $input->idempotency_key);

                return [
                    'status' => 200, 'operation_id' => $outcome->receipt->operation_id, 'result' => $outcome->result,
                    'scope_closed' => app(NativeEntitlementRoots::class)->current() === null,
                ];
            } catch (OperationException $exception) {
                return ['status' => $exception->failure->status(), 'error' => $exception->failure->value];
            }
        },
    ], fn () => User::whereKey($ownerId)->lockForUpdate()->firstOrFail());
    expect($results['owner']['status'])->toBe(200, json_encode($results, JSON_THROW_ON_ERROR));
    if ($first === 'owner') {
        expect($results['read']['status'])->toBe(409)
            ->and($results['read']['error'])->toBe('stale_proposal');
    } else {
        expect($results['read']['status'])->toBe(200)
            ->and($results['read']['operation_id'])->toBe($operation->id)
            ->and($results['read']['scope_closed'])->toBeTrue()
            ->and($results['read']['result'])->toBe(json_decode(json_encode($recorded, JSON_THROW_ON_ERROR), true, flags: JSON_THROW_ON_ERROR));
    }
    expect(Form::withTrashed()->findOrFail($fixture['form']->id)->getAttributes())->toBe($before)
        ->and($operation->fresh()->getAttributes())->toBe($beforeOperation)
        ->and($ledger->status($fixture['context'], $operation->id)->state)->toBe('succeeded')
        ->and(fn () => $ledger->result($fixture['context'], $operation->id))
        ->toThrow(OperationException::class, OperationFailure::StaleProposal->message());
    foreach (EntitlementProfile::cases() as $profile) {
        expect(app(NativeEntitlementCapabilities::class)->supports($profile))->toBeFalse();
    }
})->with('postgres rooted lifecycle profiles')->with(['result', 'replay'])->with(['owner', 'read']);

it('commits real PostgreSQL native callbacks exactly once and leaves replay and true no-op inert', function (string $helper, string $toolClass) {
    config([
        'queue.default' => 'database',
        'queue.connections.database.connection' => 'pgsql',
        'queue.connections.database.retry_after' => 360,
        'queue.failed.database' => 'pgsql',
        'audit.enabled' => true,
        'audit.categories.form' => true,
        'audit.sample_rates.form' => 1.0,
    ]);
    $fixture = $helper::fixture();
    Queue::swap($this->realQueue);
    app()->instance('request', Request::create('/ordinary'));
    $input = $helper::arguments($fixture);
    $started = $helper::start($fixture, $input);
    $bound = McpOperations::bind($fixture, $started);
    expect(DB::table('jobs')->count())->toBe(0);
    McpOperations::approve($fixture, $started, $bound)->assertOk();
    $action = $toolClass === FormTrashTool::class ? 'form.deleted' : 'form.visibility_changed';
    $audit = AdminAuditLog::where('action', $action)->where('target_id', $fixture['form']->id)->sole();
    expect($audit->actor_id)->toBe($fixture['user']->id)
        ->and($audit->actor_type)->toBe(AdminAuditLog::ACTOR_USER);
    if ($toolClass === FormUnpublishTool::class) {
        $job = DB::table('jobs')->sole();
        $payload = json_decode($job->payload, true, flags: JSON_THROW_ON_ERROR);
        expect($payload['displayName'])->toBe(CheckFormSafety::class)
            ->and($payload['data']['command'])->toBe(serialize(new CheckFormSafety($fixture['form']->id)))
            ->and($payload['timeout'])->toBe(300)
            ->and($payload['maxTries'])->toBe(1)
            ->and($job->payload)->not->toContain($fixture['tokens']['access_token'], $fixture['form']->title);
    } else {
        expect(DB::table('jobs')->count())->toBe(0);
    }
    $jobs = DB::table('jobs')->get()->toArray();
    $fixture['form'] = Form::withTrashed()->findOrFail($fixture['form']->id);
    $before = $fixture['form']->getAttributes();
    $id = app($toolClass)->adapter()->operationId();
    $replay = app(OperationLedger::class)->startDurableProjected($fixture['context'], $id, $input, $input->idempotency_key);
    expect($replay->receipt->operation_id)->toBe($started->receipt->operation_id)
        ->and($replay->result->items[0]->revision)->toBe(2);
    $noOp = $helper::start($fixture, $helper::arguments($fixture));
    McpOperations::approve($fixture, $noOp)->assertOk();
    $result = app(OperationLedger::class)->result($fixture['context'], $noOp->receipt->operation_id);
    expect($result->result->items[0]->outcome)->toBe($toolClass === FormTrashTool::class ? 'already_trashed' : 'already_draft')
        ->and($result->result->items[0]->revision)->toBe(2)
        ->and(Form::withTrashed()->findOrFail($fixture['form']->id)->getAttributes())->toBe($before)
        ->and(DB::table('jobs')->get()->toArray())->toEqual($jobs)
        ->and(AdminAuditLog::where('action', $action)->where('target_id', $fixture['form']->id)->count())->toBe(1);
    Http::assertNothingSent();
    Mail::assertNothingOutgoing();
})->with('postgres rooted lifecycle profiles');

it('rolls back real rooted unpublish callbacks and approval consumption after a later native save veto', function () {
    config([
        'queue.default' => 'database',
        'queue.connections.database.connection' => 'pgsql',
        'queue.connections.database.retry_after' => 360,
        'audit.enabled' => true,
        'audit.categories.form' => true,
        'audit.sample_rates.form' => 1.0,
    ]);
    $fixture = McpFormUnpublish::fixture();
    $second = $this->createForm($fixture['user'], $fixture['workspace'], ['visibility' => 'public']);
    $input = McpFormUnpublish::arguments($fixture);
    $input->targets[] = (object) ['form_id' => $second->id, 'expected_revision' => 1];
    $before = [$fixture['form']->fresh()->getAttributes(), $second->fresh()->getAttributes()];
    Queue::swap($this->realQueue);
    app()->instance('request', Request::create('/ordinary'));
    $started = McpFormUnpublish::start($fixture, $input);
    $bound = McpOperations::bind($fixture, $started);
    $operation = McpOperations::operation($started);
    $operationBefore = $operation->getAttributes();
    $approvalBefore = $operation->approval->getAttributes();
    $dispatcher = Form::getEventDispatcher();
    Form::setEventDispatcher(clone $dispatcher);
    $vetoes = 0;
    try {
        Form::saving(function (Form $form) use ($second, &$vetoes): ?bool {
            if ($form->id === $second->id) {
                $vetoes++;

                return false;
            }

            return null;
        });
        McpOperations::approve($fixture, $started, $bound)->assertStatus(500)->assertJsonPath('error', 'server_error')
            ->assertDontSee('The native form save', false);
    } finally {
        Form::setEventDispatcher($dispatcher);
    }
    expect($vetoes)->toBe(1)
        ->and([$fixture['form']->fresh()->getAttributes(), $second->fresh()->getAttributes()])->toBe($before)
        ->and($operation->fresh()->getAttributes())->toBe($operationBefore)
        ->and($operation->fresh()->approval->getAttributes())->toBe($approvalBefore)
        ->and($operation->fresh()->executionGrant)->toBeNull()
        ->and($operation->effects()->count())->toBe(0)
        ->and(DB::table('jobs')->count())->toBe(0)
        ->and(AdminAuditLog::where('action', 'form.visibility_changed')->whereIn('target_id', [$fixture['form']->id, $second->id])->count())->toBe(0)
        ->and(app(NativeEntitlementRoots::class)->current())->toBeNull();
    McpOperations::approve($fixture, $started, $bound)->assertOk();
    expect($fixture['form']->fresh()->definition_revision)->toBe(2)
        ->and($second->fresh()->definition_revision)->toBe(2)
        ->and(DB::table('jobs')->count())->toBe(2)
        ->and(AdminAuditLog::where('action', 'form.visibility_changed')->whereIn('target_id', [$fixture['form']->id, $second->id])->count())->toBe(2);
    foreach (DB::table('jobs')->get() as $job) {
        expect(json_decode($job->payload, true, flags: JSON_THROW_ON_ERROR)['displayName'])->toBe(CheckFormSafety::class);
    }
    Http::assertNothingSent();
    Mail::assertNothingOutgoing();
});
