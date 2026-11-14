<?php

use App\Events\Forms\FormSaved;
use App\Exceptions\FormRevisionException;
use App\Exceptions\PlanLimitException;
use App\Jobs\Forms\CheckFormSafety;
use App\Models\Forms\Form;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpOperation;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\FormLifecycleOperations;
use App\Service\Forms\FormRevision;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthorityPhases;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Lifecycle\FormUnpublishAdapter;
use App\Service\Mcp\Lifecycle\FormUnpublishTool;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Runtime\McpRuntimeFailure;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\McpFormLifecycle;
use Tests\Helpers\McpFormPublish;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpOperations;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    McpFormPublish::configure();
    Storage::fake('journey');
});

/** A finite active-form cap, which no shipping tier has, but overrides and license records can. */
function mcpPublishActiveFormCap(int $limit): void
{
    config(['formy.pricing_enabled' => true, 'plans.tiers.free.limits.forms' => $limit]);
    McpFormLifecycle::adoptNativeFixtureConfiguration();
}

function mcpPublishEntitlementRequired(Closure $start): void
{
    try {
        $start();
        test()->fail('The publish was prepared without its native entitlement.');
    } catch (McpRuntimeFailure $exception) {
        expect($exception->reason)->toBe('entitlement_required');
    }
}

it('offers publish and unpublish through the one visibility tool with the same discovery', function () {
    $fixture = McpFormPublish::fixture();
    $tool = app(FormUnpublishTool::class);
    expect($tool->adapter()->operationId())->toBe('forms.visibility')
        ->and($tool->discoverable($fixture['context']))->toBeTrue()
        ->and($tool->ready())->toBeFalse()
        ->and($tool->description())->toContain('variant publish', 'variant draft', 'entitlement_required')
        ->and(McpOperation::count())->toBe(0);
});

it('prepares a pure exact publish preview with honest public, plan and verification consequences', function () {
    $fixture = McpFormPublish::fixture();
    $arguments = McpFormPublish::arguments($fixture);
    $before = $fixture['form']->fresh()->getAttributes();
    Event::fake([FormSaved::class]);
    $adapter = app(FormUnpublishAdapter::class);
    $preview = app(McpAuthorityPhases::class)->run(
        $fixture['context'],
        $adapter->operationId(),
        get_object_vars($arguments),
        McpAuthorityPhase::Direct,
        function (McpCredentialContext $fresh) use ($adapter, $arguments) {
            app(McpGrantAuthorizer::class)->authorize($fresh, $adapter->operationId(), get_object_vars($arguments));
            $proposal = $adapter->prepare($fresh, $arguments);

            return $adapter->preview($fresh, $proposal);
        },
    );
    expect($preview->operation_type)->toBe('forms.visibility')
        ->and($preview->variant)->toBe('publish')
        ->and($preview->targets[0]->visibility)->toBe('draft')
        ->and($preview->targets[0]->transition)->toBe('publish')
        ->and($preview->counts)->toEqual((object) ['targets' => 1, 'changes' => 1, 'unchanged' => 0])
        ->and($preview->consequences)->toBe([
            'public_form_and_links_available',
            'responses_run_integrations_and_notifications',
            'counts_toward_active_form_limit',
            'requires_verified_email',
            'first_publication_follows_native_publishing',
            'normal_platform_safety_checks',
        ])
        ->and($preview->effect)->toBe('not_executed')
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(McpOperation::count())->toBe(0);
    Event::assertNotDispatched(FormSaved::class);
    Queue::assertNothingPushed();
    Http::assertNothingSent();
    Mail::assertNothingOutgoing();
});

it('commits a genuine approved native publish that opens the public form and stamps its first publication', function () {
    $fixture = McpFormPublish::fixture();
    $form = $fixture['form'];
    $before = $form->fresh()->getAttributes();
    $this->getJson(route('forms.show', $form->slug))->assertNotFound();
    Queue::fake();

    $started = McpFormPublish::start($fixture, McpFormPublish::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    expect($bound['preview']['variant'])->toBe('publish')
        ->and($bound['preview']['targets'][0]['transition'])->toBe('publish')
        ->and($form->fresh()->getAttributes())->toBe($before);
    Queue::assertNothingPushed();
    McpOperations::approve($fixture, $started, $bound)->assertOk()->assertJsonPath('state', 'succeeded');
    $operation = McpOperations::operation($started);
    $result = app(OperationLedger::class)->result($fixture['context'], $operation->id);
    $after = $form->fresh()->getAttributes();
    $native = ['visibility', 'published_at', 'publication_observed_at', 'updated_at', 'definition_revision'];
    expect($after['visibility'])->toBe('public')
        ->and($after['published_at'])->not->toBeNull()
        ->and($after['publication_observed_at'])->not->toBeNull()
        ->and($after['definition_revision'])->toBe($before['definition_revision'] + 1)
        ->and(Arr::except($after, $native))->toBe(Arr::except($before, $native))
        ->and($operation->execution_authority_version)->toBe(1)
        ->and($operation->approval->consumed_at)->not->toBeNull()
        ->and(McpExecutionGrant::where('operation_id', $operation->id)->count())->toBe(1)
        ->and($operation->effects()->count())->toBe(0)
        ->and($result->result->variant)->toBe('publish')
        ->and($result->result->observation)->toBe('recorded')
        ->and($result->result->items[0]->outcome)->toBe('published')
        ->and($result->result->items[0]->revision)->toBe(2)
        ->and($result->result->items[0]->etag)->toBe($form->fresh()->definitionEtag())
        ->and(get_object_vars($result->result->items[0]))->not->toHaveKeys(['properties', 'title', 'visibility', 'password', 'published_at']);
    Queue::assertPushed(CheckFormSafety::class, 1);
    Http::assertNothingSent();
    Mail::assertNothingOutgoing();
    $this->getJson(route('forms.show', $form->slug))->assertOk();
});

it('keeps an earlier first-publication date when it republishes a closed or unpublished form', function (string $visibility) {
    $first = now()->subWeek()->startOfSecond();
    $fixture = McpFormPublish::fixture(formAttributes: ['visibility' => $visibility, 'published_at' => $first]);
    $started = McpFormPublish::start($fixture, McpFormPublish::arguments($fixture));
    McpOperations::approve($fixture, $started)->assertOk();
    $result = app(OperationLedger::class)->result($fixture['context'], $started->receipt->operation_id);
    expect($fixture['form']->fresh()->visibility)->toBe('public')
        ->and($fixture['form']->fresh()->published_at->equalTo($first))->toBeTrue()
        ->and($result->result->items[0]->outcome)->toBe('published');
})->with(['closed', 'draft']);

it('atomically publishes a frozen sorted mixed selection with explicit changed and no-op outcomes', function () {
    $fixture = McpFormPublish::fixture();
    $closed = $this->createForm($fixture['user'], $fixture['workspace'], ['visibility' => 'closed']);
    $public = $this->createForm($fixture['user'], $fixture['workspace'], ['visibility' => 'public']);
    $publicBefore = $public->fresh()->getAttributes();
    Queue::fake();
    $started = McpFormPublish::start($fixture, McpFormPublish::arguments($fixture, [
        'targets' => [
            (object) ['form_id' => $public->id, 'expected_revision' => 1],
            (object) ['form_id' => $closed->id, 'expected_revision' => 1],
            (object) ['form_id' => $fixture['form']->id, 'expected_revision' => 1],
        ],
    ]));
    $bound = McpOperations::bind($fixture, $started);
    expect(array_column($bound['preview']['targets'], 'form_id'))->toBe([$fixture['form']->id, $closed->id, $public->id])
        ->and(array_column($bound['preview']['targets'], 'transition'))->toBe(['publish', 'publish', 'no_op'])
        ->and($bound['preview']['counts'])->toBe(['changes' => 2, 'targets' => 3, 'unchanged' => 1]);
    McpOperations::approve($fixture, $started, $bound)->assertOk();
    $result = app(OperationLedger::class)->result($fixture['context'], $started->receipt->operation_id);
    expect(array_column($result->result->items, 'outcome'))->toBe(['published', 'published', 'already_public'])
        ->and(array_column($result->result->items, 'revision'))->toBe([2, 2, 1])
        ->and($result->result->counts)->toEqual((object) ['targets' => 3, 'changes' => 2, 'unchanged' => 1])
        ->and($public->fresh()->getAttributes())->toBe($publicBefore)
        ->and($fixture['form']->fresh()->visibility)->toBe('public')
        ->and($closed->fresh()->visibility)->toBe('public');
    Queue::assertPushed(CheckFormSafety::class, 2);
});

it('does not save dispatch or stamp an explicitly approved already-public target', function () {
    $fixture = McpFormPublish::fixture(formAttributes: ['visibility' => 'public', 'published_at' => null]);
    $before = $fixture['form']->fresh()->getAttributes();
    $started = McpFormPublish::start($fixture, McpFormPublish::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    expect($bound['preview']['targets'][0]['transition'])->toBe('no_op')
        ->and($bound['preview']['consequences'])->toBe(['no_change']);
    McpOperations::approve($fixture, $started, $bound)->assertOk();
    $result = app(OperationLedger::class)->result($fixture['context'], $started->receipt->operation_id);
    expect($result->result->items[0]->outcome)->toBe('already_public')
        ->and($result->result->items[0]->revision)->toBe(1)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before);
    Queue::assertNothingPushed();
});

it('returns historical publish metadata after later native edits and unpublishing without replaying mutation', function () {
    $fixture = McpFormPublish::fixture();
    $arguments = McpFormPublish::arguments($fixture);
    $started = McpFormPublish::start($fixture, $arguments);
    McpOperations::approve($fixture, $started)->assertOk();
    $form = $fixture['form']->fresh();
    $definitions = app(FormDefinitionOperations::class);
    $data = $definitions->editableData($form);
    $data['visibility'] = 'draft';
    $data['title'] = 'Taken down again by the owner';
    $definitions->replace($fixture['user'], $form, $form->definition_revision, $data);
    $before = $form->fresh()->getAttributes();
    Queue::fake();
    $replayed = McpFormPublish::start($fixture, $arguments);
    $result = app(OperationLedger::class)->result($fixture['context'], $started->receipt->operation_id);
    expect($replayed->receipt->operation_id)->toBe($started->receipt->operation_id)
        ->and($result->result->items[0]->outcome)->toBe('published')
        ->and($result->result->items[0]->revision)->toBe(2)
        ->and($result->result->items[0]->etag)->toBe('"form-'.$form->id.'-v2"')
        ->and($form->fresh()->getAttributes())->toBe($before)
        ->and($form->fresh()->visibility)->toBe('draft');
    Queue::assertNothingPushed();
});

it('rejects stale admission or approval instead of publishing over a newer native edit', function (bool $afterPreview) {
    $fixture = McpFormPublish::fixture();
    $arguments = McpFormPublish::arguments($fixture);
    $started = $afterPreview ? McpFormPublish::start($fixture, $arguments) : null;
    $bound = $started ? McpOperations::bind($fixture, $started) : null;
    $fixture['form']->update(['title' => 'Newer native definition']);
    $before = $fixture['form']->fresh()->getAttributes();
    Queue::fake();
    if ($started) {
        McpOperations::approve($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
        expect(McpOperations::operation($started)->state)->toBe('stale')
            ->and(McpOperations::operation($started)->approval->consumed_at)->toBeNull();
    } else {
        expect(fn () => McpFormPublish::start($fixture, $arguments))
            ->toThrow(OperationException::class, OperationFailure::StaleProposal->message());
        expect(McpOperation::count())->toBe(0);
    }
    expect($fixture['form']->fresh()->getAttributes())->toBe($before);
    Queue::assertNothingPushed();
})->with([false, true]);

it('rolls back every target and its native callbacks when a later publish fails inside commit', function () {
    $fixture = McpFormPublish::fixture();
    $second = $this->createForm($fixture['user'], $fixture['workspace'], ['visibility' => 'draft']);
    $before = [$fixture['form']->fresh()->getAttributes(), $second->fresh()->getAttributes()];
    $started = McpFormPublish::start($fixture, McpFormPublish::arguments($fixture, [
        'targets' => [
            (object) ['form_id' => $fixture['form']->id, 'expected_revision' => 1],
            (object) ['form_id' => $second->id, 'expected_revision' => 1],
        ],
    ]));
    $bound = McpOperations::bind($fixture, $started);
    Queue::fake();
    $dispatcher = Form::getEventDispatcher();
    Form::setEventDispatcher(clone $dispatcher);
    try {
        Form::updating(function (Form $form) use ($second): void {
            if ($form->id === $second->id) {
                throw new FormRevisionException('form_revision_conflict', 412, $form);
            }
        });
        McpOperations::approve($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
    } finally {
        Form::setEventDispatcher($dispatcher);
    }
    $operation = McpOperations::operation($started);
    expect([$fixture['form']->fresh()->getAttributes(), $second->fresh()->getAttributes()])->toBe($before)
        ->and($operation->state)->toBe('stale')
        ->and($operation->committed_at)->toBeNull()
        ->and($operation->approval->consumed_at)->toBeNull()
        ->and(McpExecutionGrant::where('operation_id', $operation->id)->count())->toBe(0)
        ->and(DB::table('form_email_events')->whereIn('form_id', [$fixture['form']->id, $second->id])->count())->toBe(0);
    Queue::assertNothingPushed();
});

/**
 * An account can connect before it verifies its email, so the publish asks
 * first. Losing verification afterwards through the account itself is a
 * security change that ends the connection; a lower-level write that leaves
 * the connection standing is still caught when the person approves.
 */
function mcpPublishUnverify(array $fixture, bool $securityMutation = false): void
{
    if ($securityMutation) {
        $fixture['user']->forceFill(['email_verified_at' => null])->save();

        return;
    }
    DB::table('users')->where('id', $fixture['user']->id)->update(['email_verified_at' => null]);
}

it('asks for a verified email before preparing a publish', function () {
    $fixture = McpFormPublish::fixture();
    $before = $fixture['form']->fresh()->getAttributes();
    mcpPublishUnverify($fixture);
    $fixture['context'] = McpOAuth::context($fixture['tokens']['access_token']);
    mcpPublishEntitlementRequired(fn () => McpFormPublish::start($fixture, McpFormPublish::arguments($fixture)));
    expect(McpOperation::count())->toBe(0)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before);
    Queue::assertNothingPushed();
});

it('re-checks the verified email when the person approves', function (bool $securityMutation) {
    $fixture = McpFormPublish::fixture();
    $before = $fixture['form']->fresh()->getAttributes();
    $started = McpFormPublish::start($fixture, McpFormPublish::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    mcpPublishUnverify($fixture, $securityMutation);
    Queue::fake();
    $response = McpOperations::approve($fixture, $started, $bound);
    if ($securityMutation) {
        $response->assertForbidden();
    } else {
        $response->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
        expect(McpOperations::operation($started)->state)->toBe('stale');
    }
    expect(McpOperations::operation($started)->committed_at)->toBeNull()
        ->and(McpOperations::operation($started)->approval->consumed_at)->toBeNull()
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before);
    Queue::assertNothingPushed();
})->with(['commit re-check' => false, 'security change ends the connection' => true]);

it('lets an unverified account confirm that already-public forms stay public, as the native publish does', function () {
    $fixture = McpFormPublish::fixture(formAttributes: ['visibility' => 'public']);
    mcpPublishUnverify($fixture);
    $fixture['context'] = McpOAuth::context($fixture['tokens']['access_token']);
    $started = McpFormPublish::start($fixture, McpFormPublish::arguments($fixture));
    McpOperations::approve($fixture, $started)->assertOk();
    $result = app(OperationLedger::class)->result($fixture['context'], $started->receipt->operation_id);
    expect($result->result->items[0]->outcome)->toBe('already_public')
        ->and($fixture['form']->fresh()->definition_revision)->toBe(1);
});

it('refuses a draft with more questions than the plan publishes, before asking', function () {
    config(['formy.pricing_enabled' => true]);
    McpFormLifecycle::adoptNativeFixtureConfiguration();
    $fixture = McpFormPublish::fixture(formAttributes: ['properties' => McpFormPublish::questions(31)]);
    $before = $fixture['form']->fresh()->getAttributes();
    expect(fn () => McpFormPublish::start($fixture, McpFormPublish::arguments($fixture)))
        ->toThrow(fn (PlanLimitException $exception) => expect($exception->limitCode)->toBe('fields_per_form'));
    expect(McpOperation::count())->toBe(0)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before);

    $fits = $this->createForm($fixture['user'], $fixture['workspace'], [
        'visibility' => 'draft', 'properties' => McpFormPublish::questions(30),
    ]);
    $started = McpFormPublish::start($fixture, McpFormPublish::arguments($fixture, [
        'targets' => [(object) ['form_id' => $fits->id, 'expected_revision' => 1]],
    ]));
    McpOperations::approve($fixture, $started)->assertOk();
    expect($fits->fresh()->visibility)->toBe('public');
});

it('counts the whole selection against a finite active-form cap before asking', function () {
    mcpPublishActiveFormCap(2);
    $fixture = McpFormPublish::fixture();
    $this->createForm($fixture['user'], $fixture['workspace'], ['visibility' => 'public']);
    $second = $this->createForm($fixture['user'], $fixture['workspace'], ['visibility' => 'draft']);
    mcpPublishEntitlementRequired(fn () => McpFormPublish::start($fixture, McpFormPublish::arguments($fixture, [
        'targets' => [
            (object) ['form_id' => $fixture['form']->id, 'expected_revision' => 1],
            (object) ['form_id' => $second->id, 'expected_revision' => 1],
        ],
    ])));
    expect(McpOperation::count())->toBe(0)
        ->and($fixture['form']->fresh()->visibility)->toBe('draft')
        ->and($second->fresh()->visibility)->toBe('draft');

    $started = McpFormPublish::start($fixture, McpFormPublish::arguments($fixture));
    McpOperations::approve($fixture, $started)->assertOk();
    expect($fixture['form']->fresh()->visibility)->toBe('public')
        ->and($second->fresh()->visibility)->toBe('draft');
});

it('turns an approval stale when the workspace fills its active-form cap after the preview', function () {
    mcpPublishActiveFormCap(2);
    $fixture = McpFormPublish::fixture();
    $this->createForm($fixture['user'], $fixture['workspace'], ['visibility' => 'public']);
    $other = $this->createForm($fixture['user'], $fixture['workspace'], ['visibility' => 'draft']);
    $started = McpFormPublish::start($fixture, McpFormPublish::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    app(FormLifecycleOperations::class)->publish($fixture['user'], $other, 1, 'dashboard.forms.visibility');
    $before = $fixture['form']->fresh()->getAttributes();
    Queue::fake();
    McpOperations::approve($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
    expect(McpOperations::operation($started)->state)->toBe('stale')
        ->and(McpOperations::operation($started)->approval->consumed_at)->toBeNull()
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before);
    Queue::assertNothingPushed();
});

it('keeps the native signing-document invariant and never overflows a changed revision', function (string $case) {
    $fixture = McpFormPublish::fixture();
    if ($case === 'signing') {
        // A historical unsupported definition, not a new setup allowed by current native writers.
        DB::table('forms')->where('id', $fixture['form']->id)->update([
            'signing_document_type' => 'will', 'signing_flow_enabled' => true,
        ]);
    } else {
        DB::table('forms')->where('id', $fixture['form']->id)->update(['definition_revision' => FormRevision::MAX]);
    }
    $fixture['form']->refresh();
    $before = $fixture['form']->getAttributes();
    expect(fn () => McpFormPublish::start($fixture, McpFormPublish::arguments($fixture)))
        ->toThrow(OperationException::class, ($case === 'signing' ? OperationFailure::NotConfigured : OperationFailure::LimitExceeded)->message());
    expect(McpOperation::count())->toBe(0)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before);
})->with(['signing', 'revision']);

it('keeps automation-locked fields inside the reviewed whole-form scope', function () {
    $fixture = McpFormPublish::fixture();
    $fixture['form']->update(['properties' => [['id' => 'locked', 'type' => 'text', 'name' => 'Locked', 'ai_locked' => true]]]);
    expect(fn () => McpFormPublish::start($fixture, McpFormPublish::arguments($fixture)))
        ->toThrow(OperationException::class, OperationFailure::Forbidden->message());
    expect(McpOperation::count())->toBe(0);
});

it('requires whole-form scope, the publish grant and current writable membership', function (string $change) {
    $fixture = McpFormPublish::fixture(
        $change === 'fields' ? fn (Form $form) => array_column($form->properties, 'id') : null,
    );
    if ($change === 'role') {
        $fixture['workspace']->users()->updateExistingPivot($fixture['user']->id, ['role' => 'readonly']);
    }
    expect(app(FormUnpublishTool::class)->discoverable($fixture['context']))->toBeFalse()
        ->and(fn () => McpFormPublish::start($fixture, McpFormPublish::arguments($fixture)))
        ->toThrow(McpOAuthException::class)
        ->and(McpOperation::count())->toBe(0)
        ->and($fixture['form']->fresh()->visibility)->toBe('draft');
})->with(['fields', 'role']);
