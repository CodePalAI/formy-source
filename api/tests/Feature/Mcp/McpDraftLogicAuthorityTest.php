<?php

use App\Events\Forms\FormSaved;
use App\Models\Forms\Form;
use App\Models\Forms\FormVersion;
use App\Models\Mcp\McpApproval;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpOutboxEffect;
use App\Models\User;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthorityPhases;
use App\Service\Mcp\Auth\McpConsentService;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Authoring\AuthoringProjector;
use App\Service\Mcp\Authoring\DraftAuthoringDomain;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\JsonValue;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\Helpers\McpAuthoring;
use Tests\Helpers\McpDraftLogic;
use Tests\Helpers\McpDraftLogicVectors;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpOperations;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    $this->withExceptionHandling();
    McpAuthoring::configure();
});

it('previews typed logic without writes events queues network storage or respondent reads', function () {
    $fixture = McpAuthoring::fixture();
    $arguments = McpDraftLogic::arguments($fixture);
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    $queries = [];
    DB::listen(function (QueryExecuted $query) use (&$queries): void {
        if (preg_match('/^\s*(insert|update|delete|replace|create|alter|drop|truncate)\b/i', $query->sql)
            || str_contains($query->sql, 'form_submissions')) {
            $queries[] = $query->sql;
        }
    });
    Event::fake([FormSaved::class]);
    Queue::fake();
    Storage::shouldReceive('disk')->never();
    $preview = app(McpAuthorityPhases::class)->run(
        $fixture['context'],
        'forms.logic.draft',
        get_object_vars($arguments),
        McpAuthorityPhase::Admission,
        function ($context) use ($arguments) {
            $domain = app(DraftAuthoringDomain::class);
            $domain->lock($context, $arguments);
            $plan = $domain->plan($context, 'forms.logic.draft', $arguments);

            return app(AuthoringProjector::class)->preview('forms.logic.draft', $plan);
        },
    );
    expect($preview->changes[0]->kind)->toBe('logic_changed')
        ->and($preview->effect)->toBe('not_executed')
        ->and($queries)->toBe([])
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe(0);
    Event::assertNotDispatched(FormSaved::class);
    Queue::assertNothingPushed();
    Http::assertNothingSent();
});

it('allows a precisely granted ordinary display-hidden definition without treating it as secret data', function () {
    $fixture = McpAuthoring::fixture(['name', 'source'], [
        ['id' => 'source', 'type' => 'text', 'name' => 'Internal display field', 'hidden' => true],
        ['id' => 'name', 'type' => 'text', 'name' => 'Target', 'hidden' => true],
        ['id' => 'unrelated', 'type' => 'text', 'name' => 'Not granted'],
    ]);
    $arguments = McpDraftLogic::arguments($fixture, McpDraftLogic::rule(
        ['kind' => 'text', 'field_id' => 'source', 'operator' => 'equals', 'value' => 'Show it'],
        [['kind' => 'show-block']],
    ));
    $started = McpAuthoring::start($fixture, 'forms.logic.draft', $arguments);
    $proposal = app(StoredOperation::class)->proposal(McpOperations::operation($started));
    expect($started->receipt->state)->toBe('succeeded')
        ->and($proposal->changes->preview->referenced_field_ids)->toBe(['name', 'source'])
        ->and($fixture['form']->fresh()->properties[0]['hidden'])->toBeTrue()
        ->and($fixture['form']->fresh()->properties[1]['hidden'])->toBeTrue()
        ->and($fixture['form']->fresh()->properties[1]['logic']['actions'])->toBe(['show-block']);
});

it('ANDs original incoming and downstream dependencies before accepting a rule', function (string $missing) {
    $old = [
        'conditions' => [
            'identifier' => 'old_source',
            'value' => ['property_meta' => ['id' => 'old_source', 'type' => 'number'], 'operator' => 'greater_than', 'value' => 1],
        ],
        'actions' => ['hide-block'],
    ];
    $all = ['name', 'old_source', 'new_source', 'old_total', 'new_total'];
    $fixture = McpAuthoring::fixture(array_values(array_diff($all, [$missing])), [
        ['id' => 'name', 'type' => 'text', 'name' => 'Target', 'logic' => $old],
        ['id' => 'old_source', 'type' => 'number', 'name' => 'Old source'],
        ['id' => 'new_source', 'type' => 'number', 'name' => 'New source'],
        ['id' => 'old_total', 'type' => 'computed', 'name' => 'Old total', 'formula' => '{old_source} * 2'],
        ['id' => 'new_total', 'type' => 'computed', 'name' => 'New total', 'formula' => '{new_source} * 2'],
    ]);
    $before = $fixture['form']->fresh()->getAttributes();
    $arguments = McpDraftLogic::arguments($fixture, McpDraftLogic::rule([
        'kind' => 'number', 'field_id' => 'new_source', 'operator' => 'greater_than', 'value' => 2,
    ]));
    expect(fn () => McpAuthoring::start($fixture, 'forms.logic.draft', $arguments))->toThrow(McpOAuthException::class)
        ->and(McpOperation::count())->toBe(0)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before);
})->with(['old_source', 'new_source', 'old_total', 'new_total']);

it('never discloses a secret predicate or set-value source even when its identifier is explicitly granted', function (string $use) {
    $fixture = McpAuthoring::fixture(['name', 'source', 'amount'], [
        ['id' => 'name', 'type' => 'text', 'name' => 'Target'],
        ['id' => 'source', 'type' => 'text', 'name' => 'PRIVATE_LOGIC_CANARY', 'secret_input' => true],
        ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
    ]);
    $logic = $use === 'predicate'
        ? McpDraftLogic::rule(['kind' => 'text', 'field_id' => 'source', 'operator' => 'equals', 'value' => 'PRIVATE_VALUE_CANARY'])
        : McpDraftLogic::rule(actions: [['kind' => 'set-value', 'value' => ['kind' => 'field', 'field_id' => 'source']]]);
    McpAuthoring::http($fixture, 'forms.logic.draft', McpDraftLogic::arguments($fixture, $logic))
        ->assertForbidden()->assertDontSee('PRIVATE_LOGIC_CANARY', false)->assertDontSee('PRIVATE_VALUE_CANARY', false);
    expect(McpOperation::count())->toBe(0)
        ->and($fixture['form']->fresh()->properties[0])->not->toHaveKey('logic');
})->with(['predicate', 'set_value']);

it('rejects missing and real foreign-form fields identically rather than looking them up outside the target', function () {
    $fixture = McpAuthoring::fixture();
    $this->createForm($fixture['user'], $fixture['workspace'], [
        'properties' => [['id' => 'foreign_source', 'type' => 'number', 'name' => 'FOREIGN_LOGIC_CANARY']],
    ]);
    $responses = [];
    foreach (['foreign_source', 'missing_source'] as $id) {
        $arguments = McpDraftLogic::arguments($fixture, McpDraftLogic::rule([
            'kind' => 'number', 'field_id' => $id, 'operator' => 'equals', 'value' => 1,
        ]));
        $responses[] = McpAuthoring::http($fixture, 'forms.logic.draft', $arguments)
            ->assertStatus(422)->assertJsonPath('error', 'invalid_input')->assertDontSee('FOREIGN_LOGIC_CANARY', false)->json();
    }
    expect($responses[0])->toBe($responses[1])->and(McpOperation::count())->toBe(0);
});

it('fails an entire multi-target batch when one native target rejects the action', function (bool $reverse) {
    $fixture = McpAuthoring::fixture(fields: [
        ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
        ['id' => 'valid', 'type' => 'text', 'name' => 'Visible'],
        ['id' => 'invalid', 'type' => 'text', 'name' => 'Hidden', 'hidden' => true],
    ]);
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    $targets = $reverse ? ['invalid', 'valid'] : ['valid', 'invalid'];
    $arguments = McpDraftLogic::arguments($fixture, fieldIds: $targets);
    expect(fn () => McpAuthoring::start($fixture, 'forms.logic.draft', $arguments))->toThrow(ContractViolation::class)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe(0)
        ->and(McpApproval::count())->toBe(0);
})->with([false, true]);

it('resolves option IDs against every actual target and refuses a partially valid assignment', function () {
    $fixture = McpAuthoring::fixture(fields: [
        ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
        ['id' => 'first', 'type' => 'select', 'name' => 'First', 'select' => ['options' => [['id' => 'one', 'name' => 'Actual first']]]],
        ['id' => 'second', 'type' => 'select', 'name' => 'Second', 'select' => ['options' => [['id' => 'two', 'name' => 'Actual second']]]],
    ]);
    $before = $fixture['form']->fresh()->getAttributes();
    $arguments = McpDraftLogic::arguments($fixture, McpDraftLogic::rule(actions: [
        ['kind' => 'set-value', 'value' => ['kind' => 'option', 'option_id' => 'one']],
    ]), ['first', 'second']);
    expect(fn () => McpAuthoring::start($fixture, 'forms.logic.draft', $arguments))->toThrow(ContractViolation::class)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(McpOperation::count())->toBe(0);
});

it('freezes incoming consequential logic and requires genuine fresh browser verification', function (string $kind) {
    $fixture = McpAuthoring::fixture(fields: [
        ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
        ['id' => 'name', 'type' => $kind === 'routing' ? 'nf-page-break' : 'text', 'name' => 'Target'],
        ['id' => 'page', 'type' => 'nf-page-break', 'name' => 'Next page'],
    ]);
    $logic = match ($kind) {
        'routing' => McpDraftLogic::rule(actions: [['kind' => 'skip-to-page', 'field_id' => 'page']]),
        'set_value' => McpDraftLogic::rule(actions: [['kind' => 'set-value', 'value' => ['kind' => 'text', 'value' => 'Approved literal']]]),
        'active_content' => McpDraftLogic::rule(['kind' => 'text', 'field_id' => 'name', 'operator' => 'equals', 'value' => 'https://example.test/review']),
    };
    $arguments = McpDraftLogic::arguments($fixture, $logic);
    $before = $fixture['form']->fresh()->getAttributes();
    $started = McpAuthoring::start($fixture, 'forms.logic.draft', $arguments);
    expect($started->receipt->state)->toBe('awaiting_approval')
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before);
    $bound = McpOperations::bind($fixture, $started);
    McpOAuth::browser($fixture['browser'], 'POST', '/mcp/approvals/'.$started->approval->approval_id.'/decision', [
        'decision' => 'approve', 'decision_token' => $bound['decision_token'],
    ])->assertForbidden()->assertJsonPath('error', 'reauthentication_required');
    expect($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(McpOperations::operation($started)->approval->consumed_at)->toBeNull();
    McpOperations::approve($fixture, $started, $bound)->assertOk()->assertJsonPath('state', 'succeeded');
    expect($fixture['form']->fresh()->definition_revision)->toBe($arguments->expected_revision + 1)
        ->and($fixture['form']->fresh()->properties[1]['logic']['actions'])->toBe(array_column($logic['actions'], 'kind'));
    McpOperations::approve($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'approval_consumed');
    Http::assertNothingSent();
})->with(['routing', 'set_value', 'active_content']);

it('inspects old consequential semantics and replaces rather than merges stale action payloads', function (string $kind) {
    $old = [
        'conditions' => [
            'identifier' => 'amount',
            'value' => ['property_meta' => ['id' => 'amount', 'type' => 'number'], 'operator' => 'greater_than', 'value' => 1],
        ],
        'actions' => [$kind === 'routing' ? 'skip-to-page' : 'set-value'],
        ...($kind === 'routing' ? ['skipTo' => 'page'] : ['setValue' => ['source' => 'literal', 'value' => 'Old value']]),
    ];
    $fixture = McpAuthoring::fixture(fields: [
        ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
        ['id' => 'name', 'type' => $kind === 'routing' ? 'nf-page-break' : 'text', 'name' => 'Target', 'logic' => $old],
        ['id' => 'page', 'type' => 'nf-page-break', 'name' => 'Page'],
    ]);
    $started = McpAuthoring::start($fixture, 'forms.logic.draft', McpDraftLogic::arguments($fixture));
    expect($started->receipt->state)->toBe('awaiting_approval')
        ->and($fixture['form']->fresh()->properties[1]['logic'])->toBe($old);
    McpOperations::approve($fixture, $started)->assertOk();
    $logic = $fixture['form']->fresh()->properties[1]['logic'];
    expect($logic['actions'])->toBe(['hide-block'])->and($logic)->not->toHaveKeys(['skipTo', 'setValue', 'value']);
})->with(['routing', 'set_value']);

it('classifies active native option labels and old literals rather than only caller summaries', function (string $kind) {
    $fields = [
        ['id' => 'name', 'type' => 'text', 'name' => 'Target'],
        ['id' => 'source', 'type' => 'text', 'name' => 'Source'],
        ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
        ['id' => 'choice', 'type' => 'select', 'name' => 'Choice', 'select' => ['options' => [['id' => 'one', 'name' => 'https://example.test/option']]]],
    ];
    if ($kind === 'old_literal') {
        $fields[0]['logic'] = [
            'conditions' => ['identifier' => 'source', 'value' => [
                'property_meta' => ['id' => 'source', 'type' => 'text'], 'operator' => 'equals', 'value' => '<b>Old active text</b>',
            ]],
            'actions' => ['hide-block'],
        ];
    }
    $fixture = McpAuthoring::fixture(fields: $fields);
    $logic = $kind === 'old_literal' ? McpDraftLogic::rule() : McpDraftLogic::rule([
        'kind' => 'option', 'field_id' => 'choice', 'operator' => 'equals', 'option_id' => 'one',
    ]);
    $started = McpAuthoring::start($fixture, 'forms.logic.draft', McpDraftLogic::arguments($fixture, $logic));
    expect($started->receipt->state)->toBe('awaiting_approval');
    McpOperations::approve($fixture, $started)->assertOk()->assertJsonPath('state', 'succeeded');
})->with(['old_literal', 'derived_option']);

it('retains scalar request identity even when the native JSON codec canonicalizes an integral float', function () {
    $fixture = McpAuthoring::fixture();
    $arguments = McpDraftLogic::arguments($fixture, McpDraftLogic::rule([
        'kind' => 'number', 'field_id' => 'amount', 'operator' => 'equals', 'value' => 1.0,
    ]));
    $started = McpAuthoring::start($fixture, 'forms.logic.draft', $arguments);
    $proposal = app(StoredOperation::class)->proposal(McpOperations::operation($started));
    expect($proposal->changes->arguments->logic->conditions->value)->toBe(1.0)
        ->and($fixture['form']->fresh()->properties[0]['logic']['conditions']['children'][0]['value']['value'])->toBe(1)
        ->and($proposal->changes->preview->changes[0]->facts[0]->after->values)->toContain('  Comparison (integer): 1');
    $arguments->logic->conditions->value = 1;
    expect(fn () => McpAuthoring::start($fixture, 'forms.logic.draft', $arguments))
        ->toThrow(OperationException::class, OperationFailure::IdempotencyConflict->message());
});

it('binds the original CAS and refuses later native edits without silently rebuilding approval', function () {
    $fixture = McpAuthoring::fixture();
    $arguments = McpDraftLogic::arguments($fixture, McpDraftLogic::rule(actions: [
        ['kind' => 'set-value', 'value' => ['kind' => 'text', 'value' => 'Reviewed']],
    ]));
    $started = McpAuthoring::start($fixture, 'forms.logic.draft', $arguments);
    $bound = McpOperations::bind($fixture, $started);
    $hash = McpOperations::operation($started)->proposal_hash;
    $definitions = app(FormDefinitionOperations::class);
    $data = $definitions->editableData($fixture['form']);
    $data['title'] = 'Later native title';
    $definitions->replace($fixture['user'], $fixture['form'], $arguments->expected_revision, $data);
    $before = $fixture['form']->fresh()->getAttributes();
    McpOperations::approve($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
    $record = McpOperations::operation($started);
    expect($record->state)->toBe('stale')->and($record->proposal_hash)->toBe($hash)
        ->and($record->approval->consumed_at)->toBeNull()
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before);
});

it('fences pending and retained assignment under current role consent and field authority', function (string $change, bool $committed) {
    $fixture = McpAuthoring::fixture(['name', 'source', 'amount', 'total'], [
        ['id' => 'name', 'type' => 'text', 'name' => 'Target'],
        ['id' => 'source', 'type' => 'text', 'name' => 'Source'],
        ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
        ['id' => 'total', 'type' => 'computed', 'name' => 'Total', 'formula' => '{amount} * 2'],
    ]);
    $arguments = McpDraftLogic::arguments($fixture, McpDraftLogic::rule(actions: [
        ['kind' => 'set-value', 'value' => ['kind' => 'field', 'field_id' => 'source']],
    ]));
    $started = McpAuthoring::start($fixture, 'forms.logic.draft', $arguments);
    $bound = McpOperations::bind($fixture, $started);
    if ($committed) {
        McpOperations::approve($fixture, $started, $bound)->assertOk();
    }
    $before = $fixture['form']->fresh()->getAttributes();
    if ($change === 'role') {
        $fixture['workspace']->users()->updateExistingPivot($fixture['user']->id, ['role' => User::ROLE_READONLY]);
    } elseif ($change === 'revoke') {
        app(McpRevocationService::class)->connection($fixture['context']->identifiers()['connection_id']);
    } else {
        app(McpConsentService::class)->reduce($fixture['user'], $fixture['context']->identifiers()['connection_id'], 1, [
            'account_grants' => [], 'workspaces' => [[
                'workspace_id' => $fixture['workspace']->id,
                'grants' => ['forms.drafts.write', 'forms.metadata.read', 'operations.read', 'operations.cancel'],
                'forms' => [['form_id' => $fixture['form']->id, 'field_ids' => ['name', 'amount', 'total']]],
            ]],
        ]);
    }
    if ($committed) {
        expect(fn () => McpAuthoring::result($fixture, $started))->toThrow(McpOAuthException::class)
            ->and(fn () => McpAuthoring::start($fixture, 'forms.logic.draft', $arguments))->toThrow(McpOAuthException::class);
    } else {
        McpOperations::approve($fixture, $started, $bound)->assertForbidden()->assertJsonPath('error', 'revoked');
        expect(McpOperations::operation($started)->state)->toBe('revoked')
            ->and(McpOperations::operation($started)->approval->consumed_at)->toBeNull()
            ->and(McpOperations::operation($started)->committed_at)->toBeNull();
    }
    expect($fixture['form']->fresh()->getAttributes())->toBe($before);
})->with(['role', 'consent_fields', 'revoke'])->with([false, true]);

it('rolls back both native assignment steps on real save veto and leaves fresh approval unconsumed', function (string $event, bool $gated) {
    $fixture = McpAuthoring::fixture();
    $logic = $gated ? McpDraftLogic::rule(actions: [['kind' => 'set-value', 'value' => ['kind' => 'text', 'value' => 'Reviewed']]]) : McpDraftLogic::rule();
    $arguments = McpDraftLogic::arguments($fixture, $logic);
    $started = $gated ? McpAuthoring::start($fixture, 'forms.logic.draft', $arguments) : null;
    $bound = $gated ? McpOperations::bind($fixture, $started) : null;
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    $veto = true;
    $attempts = 0;
    Event::listen('eloquent.'.$event.': '.Form::class, function (Form $form) use ($fixture, &$attempts, &$veto): ?bool {
        if ($form->id === $fixture['form']->id) {
            $attempts++;

            return $veto ? false : null;
        }

        return null;
    });
    Queue::fake();
    $run = fn () => $gated ? McpOperations::approve($fixture, $started, $bound) : McpAuthoring::http($fixture, 'forms.logic.draft', $arguments);
    $response = $run()->assertStatus(500)->assertJsonPath('error', 'server_error');
    expect(Str::isUuid($response->json('error_reference')))->toBeTrue()
        ->and($attempts)->toBe(1)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe($gated ? 1 : 0)
        ->and(McpExecutionGrant::count())->toBe(0)->and(McpOutboxEffect::count())->toBe(0);
    if ($gated) {
        expect(McpOperations::operation($started)->approval->consumed_at)->toBeNull();
    }
    Queue::assertNothingPushed();
    $veto = false;
    $run()->assertOk();
    expect($attempts)->toBe(2)
        ->and($fixture['form']->fresh()->definition_revision)->toBe($arguments->expected_revision + 1)
        ->and(FormVersion::count())->toBe($history + 1);
})->with(['saving', 'updating'])->with([false, true]);

it('rejects post-validation native mutation instead of claiming a mismatched saved preview', function () {
    $fixture = McpAuthoring::fixture();
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    Event::listen('eloquent.saving: '.Form::class, function (Form $form) use ($fixture): void {
        if ($form->id === $fixture['form']->id) {
            $properties = $form->properties;
            $properties[0]['logic']['conditions']['children'][0]['value']['operator'] = 'less_than';
            $form->properties = $properties;
        }
    });
    Queue::fake();
    McpAuthoring::http($fixture, 'forms.logic.draft', McpDraftLogic::arguments($fixture))
        ->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
    expect($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe(0);
    Queue::assertNothingPushed();
});

it('accepts the exact logic-byte boundary and fails one-over before any native or ledger effect', function () {
    $fixture = McpAuthoring::fixture(fields: [
        ['id' => 'source', 'type' => 'text', 'name' => 'Source'],
        ['id' => 'name', 'type' => 'text', 'name' => 'Target'],
    ]);
    $arguments = McpDraftLogic::arguments($fixture, McpDraftLogicVectors::bytes(8192));
    expect(strlen(JsonValue::canonical($arguments->logic)))->toBe(8192);
    $started = McpAuthoring::start($fixture, 'forms.logic.draft', $arguments);
    expect($started->receipt->state)->toBe('succeeded');
    $fixture['form']->refresh();
    $before = $fixture['form']->getAttributes();
    $history = FormVersion::count();
    $over = McpDraftLogic::arguments($fixture, McpDraftLogicVectors::bytes(8193));
    expect(fn () => McpAuthoring::start($fixture, 'forms.logic.draft', $over))->toThrow(ContractViolation::class)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe(1);
});
