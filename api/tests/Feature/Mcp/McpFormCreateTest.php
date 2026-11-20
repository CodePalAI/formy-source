<?php

use App\Events\Models\FormCreated;
use App\Http\Middleware\Mcp\AuthenticateMcp;
use App\Models\Forms\Form;
use App\Models\Forms\FormVersion;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpFormCreationClaim;
use App\Models\Mcp\McpOperation;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\NativeFormInitialization;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Http\McpRequestScope;
use App\Service\Mcp\Lifecycle\FormCreateAdapter;
use App\Service\Mcp\Lifecycle\FormCreatePolicy;
use App\Service\Mcp\Lifecycle\FormCreateTool;
use App\Service\Mcp\Lifecycle\FormCreationDiscovery;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Route;
use Tests\Helpers\McpFormCreation;
use Tests\Helpers\McpOAuth;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    $this->creationRealQueue = Queue::getFacadeRoot();
    McpFormCreation::configure();
    $this->withExceptionHandling();
    expect(McpRequestScope::endpoint(Request::create('/mcp/__tests/blank-create', 'POST')))->toBe('control');
    Route::post('/mcp/__tests/blank-create', function (Request $request) {
        $input = json_decode($request->getContent(), flags: JSON_THROW_ON_ERROR);

        return response()->json(app(OperationLedger::class)->startDurableProjected(
            McpCredentialContext::fromRequest($request),
            'forms.create',
            $input,
            $input->idempotency_key,
        ));
    })->middleware(AuthenticateMcp::class);
});

function mcpCreationDatabaseQueueForRollback(): void
{
    config([
        'queue.default' => 'database',
        'queue.connections.database.connection' => 'sqlite',
        'queue.connections.database.retry_after' => 360,
        'queue.failed.database' => 'sqlite',
    ]);
    Queue::swap(test()->creationRealQueue);
    expect(Queue::getFacadeRoot())->toBeInstanceOf(\Illuminate\Queue\QueueManager::class)
        ->and(Queue::connection())->toBeInstanceOf(\Illuminate\Queue\DatabaseQueue::class)
        ->and(DB::table('jobs')->count())->toBe(0);
}

it('creates a real native draft and projects its first result within the owned newborn scope', function () {
    $fixture = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    $prepared = app(FormDefinitionOperations::class)->previewCreate($fixture['user'], $fixture['workspace'], [
        'title' => $input->title, 'visibility' => 'draft', 'properties' => [],
    ]);
    $started = McpFormCreation::start($fixture, $input);
    $operation = McpOperation::findOrFail($started->receipt->operation_id);
    $form = Form::findOrFail($started->result->form_id);
    $claim = McpFormCreationClaim::sole();
    foreach ($prepared['data'] as $key => $value) {
        expect($form->getAttribute($key))->toBe($value);
    }
    expect($form->title)->toBe('New blank form')
        ->and($form->creator_id)->toBe($fixture['user']->id)
        ->and($form->workspace_id)->toBe($fixture['workspace']->id)
        ->and($form->visibility)->toBe('draft')
        ->and($form->properties)->toBe([])
        ->and($form->published_at)->toBeNull()
        ->and($form->definition_revision)->toBe(1)
        ->and($form->pdf_settings['include_signature_certificate'])->toBeTrue()
        ->and(Form::count())->toBe(1)
        ->and(FormVersion::count())->toBe(0)
        ->and($started->result->initial_etag)->toBe($form->definitionEtag())
        ->and($started->result->outcome)->toBe('created')
        ->and($started->result->effect)->toBe('committed')
        ->and($started->result->observation)->toBe('recorded')
        ->and($started->approval)->toBeNull()
        ->and($operation->state)->toBe('succeeded')
        ->and($operation->schema_version)->toBe(2)
        ->and($operation->approval()->exists())->toBeFalse()
        ->and($operation->effects()->count())->toBe(0)
        ->and(McpExecutionGrant::where('operation_id', $operation->id)->count())->toBe(1)
        ->and($claim->source_operation_id)->toBe($operation->id)
        ->and($claim->form_id)->toBe($form->id)
        ->and($claim->state)->toBe('created')
        ->and($claim->payload_ciphertext)->not->toContain($input->title, $fixture['tokens']['access_token'])
        ->and(get_object_vars($started->result))->not->toHaveKeys(['title', 'properties', 'token', 'definition'])
        ->and(app(NativeEntitlementRoots::class)->current())->toBeNull()
        ->and(fn () => app(FormCreationDiscovery::class)->forArguments($input))->toThrow(OperationException::class)
        ->and(fn () => app(NativeFormInitialization::class)->create($fixture['user'], $fixture['workspace'], $prepared['data']))
        ->toThrow(EntitlementException::class);
    Http::assertNothingSent();
    Mail::assertNothingOutgoing();
});

it('prepares native defaults without writes callbacks provider work or a browser approval capability', function () {
    $fixture = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    $queuedBefore = Queue::pushedJobs();
    $writes = [];
    $events = 0;
    Event::listen(FormCreated::class, function () use (&$events): void {
        $events++;
    });
    DB::listen(function (QueryExecuted $query) use (&$writes): void {
        if (preg_match('/^\s*(insert|update|delete|replace)\b/i', $query->sql)) {
            $writes[] = $query->sql;
        }
    });
    McpFormCreation::within($fixture, $input, function ($context, FormCreateAdapter $adapter) use ($input): void {
        $proposal = $adapter->prepare($context, $input);
        expect($proposal->targets[0]->type)->toBe('form_initialization')
            ->and(array_keys(get_object_vars($proposal->targets[0])))->toBe(['type', 'workspace_id', 'creation_key'])
            ->and($proposal->changes->definition->language)->toBe('he')
            ->and($proposal->changes->definition->properties)->toBe([])
            ->and($proposal->effects)->toBe([])
            ->and(fn () => $adapter->preview($context, $proposal))
            ->toThrow(OperationException::class, OperationFailure::NotConfigured->message());
        foreach ([McpAuthorityPhase::Approval, McpAuthorityPhase::Execution] as $phase) {
            expect(fn () => app(FormCreatePolicy::class)->entitlementReadSet(
                OperationRegistry::application()->get('forms.create'),
                get_object_vars($input),
                $proposal,
                $phase,
            ))->toThrow(OperationException::class, OperationFailure::NotConfigured->message());
        }
    });
    expect($writes)->toBe([])->and($events)->toBe(0)
        ->and(Form::count())->toBe(0)->and(McpOperation::count())->toBe(0)->and(McpFormCreationClaim::count())->toBe(0);
    expect(Queue::pushedJobs())->toBe($queuedBefore);
    Http::assertNothingSent();
});

it('requires all current whole-workspace grants rather than silently admitting a narrower connection', function (string $missing) {
    $fixture = McpFormCreation::fixture(array_values(array_diff([
        'forms.drafts.write', 'forms.metadata.read', 'operations.read',
    ], [$missing])));
    expect(app(FormCreateTool::class)->discoverable($fixture['context']))->toBeFalse()
        ->and(fn () => McpFormCreation::start($fixture, McpFormCreation::input($fixture)))
        ->toThrow(McpOAuthException::class)
        ->and(Form::count())->toBe(0)->and(McpOperation::count())->toBe(0)->and(McpFormCreationClaim::count())->toBe(0);
})->with(['forms.drafts.write', 'forms.metadata.read', 'operations.read']);

it('refuses form-limited consent even when that form grants every creation permission', function () {
    $fixture = McpFormCreation::fixture();
    $existing = app(FormDefinitionOperations::class)->create($fixture['user'], $fixture['workspace'], [
        'title' => 'Existing form', 'visibility' => 'draft', 'properties' => [],
    ])['form'];
    $selection = $fixture['selection'];
    $selection['workspaces'][0]['forms'] = [['form_id' => $existing->id, 'field_ids' => null]];
    $current = McpFormCreation::renew($fixture, selection: $selection);
    $input = McpFormCreation::input($current);
    expect(app(FormCreateTool::class)->discoverable($current['context']))->toBeFalse()
        ->and(fn () => McpFormCreation::start($current, $input))
        ->toThrow(OperationException::class, OperationFailure::NotFound->message());
    McpOAuth::resetAuth();
    $this->postJson('/mcp/__tests/blank-create', get_object_vars($input), [
        'Authorization' => 'Bearer '.$current['tokens']['access_token'],
    ])->assertNotFound()->assertJsonPath('error', OperationFailure::NotFound->value)
        ->assertExactJson([
            'error' => OperationFailure::NotFound->value,
            'error_description' => OperationFailure::NotFound->message(),
            'retryable' => false,
        ])
        ->assertJsonMissingPath('result')->assertJsonMissingPath('data')->assertDontSee($input->title, false);
    expect(Form::count())->toBe(1)->and(McpOperation::count())->toBe(0)->and(McpFormCreationClaim::count())->toBe(0);
});

it('honors the native creation and workspace ownership gates before admitting any mutation', function (string $ability) {
    $fixture = McpFormCreation::fixture();
    Gate::before(fn ($user, $requested) => $requested === $ability ? false : null);
    expect(app(FormCreateTool::class)->discoverable($fixture['context']))->toBeFalse()
        ->and(fn () => McpFormCreation::start($fixture, McpFormCreation::input($fixture)))
        ->toThrow(McpOAuthException::class)
        ->and(Form::count())->toBe(0)->and(McpFormCreationClaim::count())->toBe(0);
})->with(['create', 'ownsWorkspace']);

it('returns a lost-reply receipt after token refresh without a second create or callback', function () {
    $fixture = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    $events = 0;
    Event::listen(FormCreated::class, function () use (&$events): void {
        $events++;
    });
    $first = McpFormCreation::start($fixture, $input);
    $tokens = McpOAuth::refresh($fixture['client'], $fixture['tokens']['refresh_token'])->assertOk()->json();
    $current = array_replace($fixture, ['context' => McpOAuth::context($tokens['access_token'])]);
    $replay = McpFormCreation::start($current, (object) array_reverse(get_object_vars($input), true));
    $retained = app(OperationLedger::class)->result($current['context'], $first->receipt->operation_id);
    expect($replay->receipt->operation_id)->toBe($first->receipt->operation_id)
        ->and($replay->result)->toEqual($first->result)
        ->and($retained->result)->toEqual($first->result)
        ->and($events)->toBe(1)
        ->and(Form::count())->toBe(1)->and(McpOperation::count())->toBe(1)->and(McpFormCreationClaim::count())->toBe(1);
});

it('recovers under a new immutable consent without transferring or decrypting the original receipt as current authority', function (bool $replace) {
    $fixture = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    $first = McpFormCreation::start($fixture, $input);
    $source = McpOperation::findOrFail($first->receipt->operation_id);
    $original = $source->getAttributes();
    $formBefore = Form::findOrFail($first->result->form_id)->getAttributes();
    $claimBefore = McpFormCreationClaim::sole()->getAttributes();
    $current = McpFormCreation::renew($fixture, $replace);
    $dispatcher = Form::getEventDispatcher();
    Form::setEventDispatcher(clone $dispatcher);
    try {
        Form::creating(fn () => throw new RuntimeException('Recovery must not call the native writer.'));
        $recovered = McpFormCreation::start($current, $input);
        $repeat = McpFormCreation::start($current, $input);
    } finally {
        Form::setEventDispatcher($dispatcher);
    }
    $recovery = McpOperation::findOrFail($recovered->receipt->operation_id);
    expect($recovery->id)->not->toBe($source->id)
        ->and($repeat->receipt->operation_id)->toBe($recovery->id)
        ->and($recovered->result->form_id)->toBe($first->result->form_id)
        ->and($recovered->result->outcome)->toBe('recovered')
        ->and($recovered->result->effect)->toBe('not_reexecuted')
        ->and($recovery->consent_id)->toBe($current['context']->identifiers()['consent_id'])
        ->and($recovery->consent_id)->not->toBe($source->consent_id)
        ->and($recovery->retain_until->lte($source->retain_until))->toBeTrue()
        ->and($source->fresh()->getAttributes())->toBe($original)
        ->and(McpFormCreationClaim::sole()->getAttributes())->toBe($claimBefore)
        ->and(Form::findOrFail($first->result->form_id)->getAttributes())->toBe($formBefore)
        ->and(Form::count())->toBe(1)->and(McpOperation::count())->toBe(2)
        ->and(fn () => app(OperationLedger::class)->result($current['context'], $source->id))
        ->toThrow(OperationException::class);
})->with([true, false]);

it('keeps the stable key spent across consent changes and conflicting titles or workspaces', function (bool $renew, string $change) {
    $fixture = McpFormCreation::fixture();
    $other = $this->createUserWorkspace($fixture['user']);
    $selection = $fixture['selection'];
    $selection['workspaces'][] = ['workspace_id' => $other->id, 'grants' => $fixture['grants'], 'forms' => null];
    $fixture = McpFormCreation::renew($fixture, selection: $selection);
    $input = McpFormCreation::input($fixture);
    $first = McpFormCreation::start($fixture, $input);
    if ($renew) {
        $fixture = McpFormCreation::renew($fixture);
    }
    $changed = clone $input;
    $changed->{$change} = $change === 'title' ? 'Different request' : $other->id;
    expect(fn () => McpFormCreation::start($fixture, $changed))
        ->toThrow(OperationException::class, OperationFailure::IdempotencyConflict->message())
        ->and(Form::count())->toBe(1)
        ->and(Form::firstOrFail()->id)->toBe($first->result->form_id)
        ->and(McpOperation::count())->toBe(1)->and(McpFormCreationClaim::count())->toBe(1);
})->with([false, true])->with(['title', 'workspace_id']);

it('keeps actor and client creation namespaces independent even for the same workspace key and payload', function (string $changed) {
    $fixture = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    $first = McpFormCreation::start($fixture, $input);
    $claimBefore = McpFormCreationClaim::sole()->getAttributes();
    $client = $fixture['client'];
    $user = $fixture['user'];
    $browser = $fixture['browser'];
    if ($changed === 'actor') {
        [$user, $browser] = McpOAuth::login();
        $fixture['workspace']->users()->attach($user, ['role' => 'admin']);
    } else {
        $client = McpOAuth::client();
    }
    $tokens = McpOAuth::tokens($client, $browser, $fixture['selection'], [
        'scope' => 'mcp:use '.implode(' ', $fixture['grants']),
    ]);
    $current = array_replace($fixture, [
        'user' => $user, 'browser' => $browser, 'client' => $client, 'tokens' => $tokens,
        'context' => McpOAuth::context($tokens['access_token']),
    ]);
    $second = McpFormCreation::start($current, $input);
    expect($second->result->outcome)->toBe('created')
        ->and($second->result->form_id)->not->toBe($first->result->form_id)
        ->and(McpFormCreationClaim::count())->toBe(2)
        ->and(McpFormCreationClaim::distinct()->count('identity_scope'))->toBe(2)
        ->and(McpFormCreationClaim::distinct()->count('key_hash'))->toBe(1)
        ->and(McpFormCreationClaim::findOrFail($claimBefore['id'])->getAttributes())->toBe($claimBefore)
        ->and(Form::findOrFail($second->result->form_id)->creator_id)->toBe($user->id);
})->with(['actor', 'client']);

it('recovers under new live entitlement history without rewriting the original native definition', function () {
    $fixture = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    $first = McpFormCreation::start($fixture, $input);
    $formBefore = Form::findOrFail($first->result->form_id)->getAttributes();
    $claimBefore = McpFormCreationClaim::sole()->getAttributes();
    $subscription = $fixture['user']->subscriptions()->create([
        'type' => 'default', 'paddle_id' => 'creation-history-'.\Illuminate\Support\Str::uuid(), 'status' => 'active',
    ]);
    $subscription->items()->create([
        'product_id' => 'manual_pro', 'price_id' => 'creation-history-'.\Illuminate\Support\Str::uuid(),
        'status' => 'active', 'quantity' => 1,
    ]);
    $current = McpFormCreation::renew($fixture);
    $dispatcher = Form::getEventDispatcher();
    Form::setEventDispatcher(clone $dispatcher);
    try {
        Form::creating(fn () => throw new RuntimeException('Recovery cannot create under changed defaults.'));
        $recovered = McpFormCreation::start($current, $input);
    } finally {
        Form::setEventDispatcher($dispatcher);
    }
    $source = app(StoredOperation::class)->proposal(McpOperation::findOrFail($first->receipt->operation_id));
    $recovery = app(StoredOperation::class)->proposal(McpOperation::findOrFail($recovered->receipt->operation_id));
    expect($recovered->result->outcome)->toBe('recovered')
        ->and($recovered->result->form_id)->toBe($first->result->form_id)
        ->and($source->entitlementWitness->equals($recovery->entitlementWitness))->toBeFalse()
        ->and($recovery->changes->definition)->toEqual($source->changes->definition)
        ->and(Form::findOrFail($first->result->form_id)->getAttributes())->toBe($formBefore)
        ->and(McpFormCreationClaim::sole()->getAttributes())->toBe($claimBefore)
        ->and(Form::count())->toBe(1);
});

it('refuses recovery after an actual ordinary workspace move even when both workspaces are currently granted', function () {
    $fixture = McpFormCreation::fixture();
    $destination = $this->createUserWorkspace($fixture['user']);
    $input = McpFormCreation::input($fixture);
    $first = McpFormCreation::start($fixture, $input);
    $form = Form::findOrFail($first->result->form_id);
    McpOAuth::resetAuth();
    $this->postJson('/open/forms/'.$form->id.'/workspace/'.$destination->id, [], [
        'Authorization' => 'Bearer '.$fixture['browser'], 'If-Match' => $form->definitionEtag(),
    ])->assertOk();
    expect($form->fresh()->workspace_id)->toBe($destination->id);
    $selection = $fixture['selection'];
    $selection['workspaces'][] = [
        'workspace_id' => $destination->id, 'grants' => $fixture['grants'], 'forms' => null,
    ];
    $current = McpFormCreation::renew($fixture, selection: $selection);
    try {
        McpFormCreation::start($current, $input);
        $this->fail('A relocated target was accepted as the originally initialized Form.');
    } catch (OperationException|EntitlementException) {
        expect(Form::count())->toBe(1)
            ->and($form->fresh()->workspace_id)->toBe($destination->id)
            ->and(McpFormCreationClaim::sole()->workspace_id)->toBe($fixture['workspace']->id)
            ->and(McpOperation::count())->toBe(1);
    }
});

it('requires fresh current creation authority for no-write recovery and never replays effects after revocation', function () {
    $fixture = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    $first = McpFormCreation::start($fixture, $input);
    $selection = $fixture['selection'];
    $selection['workspaces'][0]['grants'] = ['forms.metadata.read', 'operations.read'];
    $current = McpFormCreation::renew($fixture, selection: $selection);
    expect(fn () => McpFormCreation::start($fixture, $input))->toThrow(McpOAuthException::class)
        ->and(fn () => McpFormCreation::start($current, $input))->toThrow(McpOAuthException::class)
        ->and(Form::findOrFail($first->result->form_id)->visibility)->toBe('draft')
        ->and(Form::count())->toBe(1)->and(McpOperation::count())->toBe(1);
});

it('preserves the initial recorded result through later ordinary definition edits', function () {
    $fixture = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    $first = McpFormCreation::start($fixture, $input);
    $form = Form::findOrFail($first->result->form_id);
    $definitions = app(FormDefinitionOperations::class);
    $data = $definitions->editableData($form);
    $data['title'] = 'Later native change';
    $data['properties'][] = ['id' => 'later', 'name' => 'Later field', 'type' => 'text'];
    $definitions->replace($fixture['user'], $form, 1, $data);
    $after = $form->fresh()->getAttributes();
    $replay = McpFormCreation::start($fixture, $input);
    expect($replay->result)->toEqual($first->result)
        ->and($replay->result->initial_revision)->toBe(1)
        ->and($replay->result->initial_etag)->toBe('"form-'.$form->id.'-v1"')
        ->and($form->fresh()->definition_revision)->toBe(2)
        ->and($form->fresh()->getAttributes())->toBe($after);
    $proposal = app(StoredOperation::class)->proposal(McpOperation::findOrFail($first->receipt->operation_id));
    expect($proposal->changes->definition->properties)->toBe([]);
});

it('rolls back real native vetoes and lost identities through the default exception Handler', function (string $failure) {
    $fixture = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    mcpCreationDatabaseQueueForRollback();
    $dispatcher = Form::getEventDispatcher();
    Form::setEventDispatcher(clone $dispatcher);
    try {
        if (in_array($failure, ['saving', 'creating'], true)) {
            Form::{$failure}(fn () => false);
        } else {
            Form::saved(function (Form $form) use ($failure): void {
                if ($failure === 'id') {
                    $form->id = null;
                } else {
                    $form->{$failure} = false;
                }
            });
        }
        McpOAuth::resetAuth();
        $this->postJson('/mcp/__tests/blank-create', get_object_vars($input), [
            'Authorization' => 'Bearer '.$fixture['tokens']['access_token'],
        ])->assertStatus(500)->assertJsonMissingPath('result.form_id')->assertDontSee($input->title, false);
    } finally {
        Form::setEventDispatcher($dispatcher);
    }
    expect(Form::withTrashed()->count())->toBe(0)
        ->and(McpOperation::count())->toBe(0)->and(McpFormCreationClaim::count())->toBe(0)
        ->and(McpExecutionGrant::count())->toBe(0)->and(DB::transactionLevel())->toBe(0)
        ->and(app(NativeEntitlementRoots::class)->current())->toBeNull();
    expect(DB::table('jobs')->count())->toBe(0);
    Http::assertNothingSent();
    // A fully rolled-back, never-admitted attempt has no persistent effect or spent key.
    expect(McpFormCreation::start($fixture, $input)->result->outcome)->toBe('created');
})->with(['saving', 'creating', 'exists', 'wasRecentlyCreated', 'id']);

it('rolls back the form claim execution grant and ledger when real first-result verification fails', function (bool $projected) {
    $fixture = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    mcpCreationDatabaseQueueForRollback();
    $reached = false;
    Event::listen('eloquent.updated: '.McpOperation::class, function (McpOperation $operation) use (&$reached): void {
        if ($operation->operation_type === 'forms.create' && $operation->state === 'succeeded') {
            expect(Form::count())->toBe(1)->and(McpFormCreationClaim::count())->toBe(1);
            // Corrupt the just-written private commitment to exercise the actual first Result verifier.
            DB::table('mcp_form_creation_claims')->where('source_operation_id', $operation->id)
                ->update(['result_hash' => str_repeat('0', 64)]);
            $reached = true;
        }
    });
    expect(fn () => $projected ? McpFormCreation::start($fixture, $input)
        : app(OperationLedger::class)->startDurable($fixture['context'], 'forms.create', $input, $input->idempotency_key))
        ->toThrow(OperationException::class, OperationFailure::PayloadUnavailable->message())
        ->and($reached)->toBeTrue()->and(Form::count())->toBe(0)->and(McpOperation::count())->toBe(0)
        ->and(McpFormCreationClaim::count())->toBe(0)->and(McpExecutionGrant::count())->toBe(0)
        ->and(app(NativeEntitlementRoots::class)->current())->toBeNull();
    expect(DB::table('jobs')->count())->toBe(0);
})->with([true, false]);
