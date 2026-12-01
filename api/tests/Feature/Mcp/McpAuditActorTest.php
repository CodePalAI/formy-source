<?php

use App\Http\Middleware\Mcp\AuthenticateMcp;
use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\Mcp\McpOAuthPrincipal;
use App\Service\Audit\AuditLogger;
use App\Service\Forms\FormDraftChangeService;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpExecutionGrants;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Observability\McpAuditActorScope;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLedger;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpOperations;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    McpOperations::configure(durable: true);
    McpOperations::schema();
    McpOperations::nativeModelEvents();
    $this->withExceptionHandling();
    Route::post('/mcp/audit-test/{mode}', function (Request $request, string $mode) {
        $context = McpCredentialContext::fromRequest($request);
        $arguments = ['form_id' => $request->integer('form_id'), 'value' => 'Native audited change'];
        if ($mode === 'ledger') {
            $started = app(OperationLedger::class)->startDurable(
                $context,
                'forms.fields.draft',
                (object) $arguments,
                'audit-operation-key-0001',
            );
            $state = $started->receipt->state;
        } else {
            $state = app(McpGrantAuthorizer::class)->executeDirect(
                $context,
                'forms.fields.draft',
                $arguments,
                function ($actor) use ($arguments): string {
                    $form = Form::findOrFail($arguments['form_id']);
                    app(FormDraftChangeService::class)->apply($actor, $form, $form->definition_revision, [
                        'title' => $arguments['value'],
                    ]);
                    if (config('mcp_test.stale_commit')) {
                        throw new OperationException(OperationFailure::StaleProposal);
                    }

                    return 'succeeded';
                },
            );
        }

        return response()->json([
            'state' => $state,
            'guard_is_principal' => $request->user() instanceof McpOAuthPrincipal,
            'api_guard_empty' => ! auth('api')->hasUser(),
            'scope_cleared' => McpAuditActorScope::current() === null,
        ]);
    })->middleware(AuthenticateMcp::class);
    Route::post('/__tests/ordinary-audit', function () {
        $record = AuditLogger::record('form.ordinary_request');

        return response()->json(['actor_id' => $record?->actor_id, 'meta' => $record?->meta]);
    })->middleware('auth:api');
});

function mcpAuditedFixture(): array
{
    $fixture = McpOperations::fixture();
    $fixture['form']->update(['visibility' => 'draft']);
    AdminAuditLog::where('action', 'form.updated')->delete();
    config(['mcp_test.native_form_commit' => true]);

    return $fixture;
}

function mcpAuditWorkerRequest(): void
{
    app()->instance('request', Request::create('/__tests/worker'));
    McpOAuth::resetAuth();
    expect(request()->bearerToken())->toBeNull();
}

it('attributes actual OAuth native form events after the scope ends without impersonating a JWT guard', function (string $mode) {
    $fixture = mcpAuditedFixture();
    DB::beginTransaction();
    McpOAuth::resetAuth();
    $this->postJson('/mcp/audit-test/'.$mode, ['form_id' => $fixture['form']->id], [
        'Authorization' => 'Bearer '.$fixture['tokens']['access_token'],
    ])->assertOk()->assertJson([
        'state' => 'succeeded', 'guard_is_principal' => true, 'api_guard_empty' => true, 'scope_cleared' => true,
    ]);
    expect($fixture['form']->fresh()->title)->toBe('Native audited change')
        ->and(AdminAuditLog::where('action', 'form.updated')->count())->toBe(0)
        ->and(McpAuditActorScope::current())->toBeNull()
        ->and(auth('api')->hasUser())->toBeFalse();
    DB::commit();
    $record = AdminAuditLog::where('action', 'form.updated')->sole();
    expect($record->actor_id)->toBe($fixture['user']->id)
        ->and($record->actor_name)->toBe($fixture['user']->name)
        ->and($record->actor_email)->toBe($fixture['user']->email)
        ->and($record->actor_type)->toBe(AdminAuditLog::ACTOR_USER)
        ->and($record->impersonator_id)->toBeNull()
        ->and($record->meta['mcp_execution'])->toBe(['kind' => 'live', 'actor_id' => $fixture['user']->id])
        ->and($record->meta['changes']['title']['to'])->toBe('Native audited change')
        ->and(McpAuditActorScope::current())->toBeNull();
    [$ordinary, $browser] = McpOAuth::login();
    McpOAuth::browser($browser, 'POST', '/__tests/ordinary-audit')->assertOk()->assertJsonPath('actor_id', $ordinary->id);
    expect(AdminAuditLog::where('action', 'form.ordinary_request')->sole()->meta)->not->toHaveKey('mcp_execution');
})->with(['direct', 'ledger']);

it('clears the scope and discards native audit callbacks when real direct or ledger execution rolls back', function (string $mode) {
    $fixture = mcpAuditedFixture();
    $original = $fixture['form']->fresh()->title;
    config(['mcp_test.stale_commit' => true]);
    McpOAuth::resetAuth();
    $this->postJson('/mcp/audit-test/'.$mode, ['form_id' => $fixture['form']->id], [
        'Authorization' => 'Bearer '.$fixture['tokens']['access_token'],
    ])->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
    expect($fixture['form']->fresh()->title)->toBe($original)
        ->and(AdminAuditLog::where('action', 'form.updated')->count())->toBe(0)
        ->and(McpAuditActorScope::current())->toBeNull()
        ->and(auth('api')->hasUser())->toBeFalse();
    McpOAuth::resetAuth();
    $later = AuditLogger::record('form.after_failed_execution');
    expect($later->actor_id)->toBeNull()->and($later->meta)->not->toHaveKey('mcp_execution');
})->with(['direct', 'ledger']);

it('uses genuine durable phase identity after access expiry and restores unrelated private worker attribution', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    $this->travel(301)->seconds();
    mcpAuditWorkerRequest();
    app(McpPrivateExecution::class)->run(function () use ($operation, $fixture): void {
        app(McpExecutionGrants::class)->withLocked($operation, function ($context) use ($fixture): void {
            expect($context->actor()->id)->toBe($fixture['user']->id)
                ->and(auth('api')->hasUser())->toBeFalse()
                ->and(McpAuditActorScope::current()['kind'])->toBe('durable');
            AuditLogger::recordAfterCommit('form.authorized_worker_phase');
        });
    });
    $record = AdminAuditLog::where('action', 'form.authorized_worker_phase')->sole();
    expect($record->actor_id)->toBe($fixture['user']->id)
        ->and($record->meta['mcp_execution']['kind'])->toBe('durable')
        ->and($record->impersonator_id)->toBeNull()
        ->and(McpAuditActorScope::current())->toBeNull()
        ->and(McpPrivateExecution::currentEvent())->toBeNull();
    app(McpPrivateExecution::class)->run(static function (): void {
        AuditLogger::recordAfterCommit('form.operator_system_task');
    });
    $operator = AdminAuditLog::where('action', 'form.operator_system_task')->sole();
    expect($operator->actor_id)->toBeNull()
        ->and($operator->actor_type)->toBe(AdminAuditLog::ACTOR_GUEST)
        ->and($operator->meta)->not->toHaveKey('mcp_execution');
});

it('restores nested scalar scopes through failures and never retains a model in the bound scope or deferred callback', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    mcpAuditWorkerRequest();
    $weak = null;
    DB::beginTransaction();
    app(McpExecutionGrants::class)->withLocked($operation, function ($context) use (&$weak): void {
        $outer = McpAuditActorScope::current();
        $actor = $context->actor();
        $weak = WeakReference::create($actor);
        expect(fn () => DB::transaction(function () use ($actor): void {
            AuditLogger::withMcpActor($actor, 'live', static function (): void {
                expect(McpAuditActorScope::current()['kind'])->toBe('live');
                AuditLogger::recordAfterCommit('form.inner_rolled_back');
                throw new RuntimeException('Synthetic nested scope failure.');
            });
        }))->toThrow(RuntimeException::class, 'Synthetic nested scope failure.');
        expect(McpAuditActorScope::current())->toBe($outer);
        foreach ($outer['actor'] as $value) {
            expect(is_scalar($value) || $value === null)->toBeTrue();
        }
        AuditLogger::recordAfterCommit('form.outer_scalar_scope');
        AuditLogger::recordAfterCommit('form.explicit_guest', ['actor' => null]);
    });
    gc_collect_cycles();
    expect($weak->get())->toBeNull()->and(McpAuditActorScope::current())->toBeNull();
    DB::commit();
    expect(AdminAuditLog::where('action', 'form.inner_rolled_back')->count())->toBe(0)
        ->and(AdminAuditLog::where('action', 'form.outer_scalar_scope')->sole()->actor_id)->toBe($fixture['user']->id)
        ->and(AdminAuditLog::where('action', 'form.outer_scalar_scope')->sole()->meta['mcp_execution']['kind'])->toBe('durable')
        ->and(AdminAuditLog::where('action', 'form.explicit_guest')->sole()->actor_id)->toBeNull();
});

it('clears failed durable scopes before the next job and discards their deferred audit writes', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    mcpAuditWorkerRequest();
    expect(fn () => app(McpExecutionGrants::class)->withLocked($operation, static function (): void {
        AuditLogger::recordAfterCommit('form.failed_worker_phase');
        throw new OperationException(OperationFailure::StaleProposal);
    }))->toThrow(OperationException::class, OperationFailure::StaleProposal->message());
    expect(McpAuditActorScope::current())->toBeNull()
        ->and(auth('api')->hasUser())->toBeFalse()
        ->and(AdminAuditLog::where('action', 'form.failed_worker_phase')->count())->toBe(0);
    $record = AuditLogger::record('form.next_worker_task');
    expect($record->actor_id)->toBeNull()->and($record->meta)->not->toHaveKey('mcp_execution');
});

it('does not enter an identity scope when live or durable authority was revoked before the callback', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    app(McpRevocationService::class)->connection($fixture['context']->identifiers()['connection_id']);
    $callback = static fn () => throw new LogicException('The unauthorized callback must never run.');
    expect(fn () => app(McpGrantAuthorizer::class)->executeDirect(
        $fixture['context'],
        'forms.fields.draft',
        ['form_id' => $fixture['form']->id],
        $callback,
    ))->toThrow(McpOAuthException::class, 'invalid_token')
        ->and(fn () => app(McpExecutionGrants::class)->withLocked($operation, $callback))
        ->toThrow(OperationException::class, OperationFailure::Revoked->message())
        ->and(McpAuditActorScope::current())->toBeNull();
});

it('rejects unregistered scopes and unbounded or unknown actor snapshots rather than treating them as authority', function () {
    $fixture = McpOperations::fixture();
    $actor = [
        'actor_id' => $fixture['user']->id, 'actor_type' => AdminAuditLog::ACTOR_USER,
        'actor_role' => null, 'actor_name' => $fixture['user']->name, 'actor_email' => $fixture['user']->email,
    ];
    $callback = static fn () => throw new RuntimeException('The invalid scope callback must not run.');
    expect(fn () => (new McpAuditActorScope())->run($actor, 'live', $callback))->toThrow(LogicException::class)
        ->and(fn () => app(McpAuditActorScope::class)->run($actor + ['request' => request()], 'live', $callback))
        ->toThrow(LogicException::class)
        ->and(fn () => app(McpAuditActorScope::class)->run([...$actor, 'actor_name' => str_repeat('x', 481)], 'live', $callback))
        ->toThrow(LogicException::class)
        ->and(fn () => AuditLogger::withMcpActor($fixture['user'], 'operator', $callback))->toThrow(LogicException::class)
        ->and(McpAuditActorScope::current())->toBeNull()
        ->and(auth('api')->hasUser())->toBeFalse();
    $unicode = [...$actor, 'actor_name' => str_repeat("\u{1F600}", 120), 'actor_email' => str_repeat("\u{00E9}", 178).'@example.test'];
    expect(app(McpAuditActorScope::class)->run($unicode, 'live', fn () => McpAuditActorScope::current()['actor']))->toBe($unicode)
        ->and(McpAuditActorScope::current())->toBeNull();
});
