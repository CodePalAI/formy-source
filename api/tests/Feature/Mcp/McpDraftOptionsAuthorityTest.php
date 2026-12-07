<?php

use App\Events\Forms\FormSaved;
use App\Models\Forms\Form;
use App\Models\Forms\FormVersion;
use App\Models\Mcp\McpApproval;
use App\Models\Mcp\McpOperation;
use App\Models\User;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Mcp\Auth\McpConsentService;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Schemas\ContractViolation;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\McpAuthoring;
use Tests\Helpers\McpDraftOptions;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpOperations;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    $this->withExceptionHandling();
    McpAuthoring::configure();
});

it('rejects invalid option shapes and duplicate identities before native or ledger effects', function (mixed $options) {
    $fixture = McpAuthoring::fixture(['choice'], [McpDraftOptions::field()]);
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [McpDraftOptions::update($options)]]);
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))->toThrow(ContractViolation::class)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe(0);
})->with([
    'null' => [null],
    'empty' => [[]],
    'object' => [new stdClass()],
    'over_count' => [McpDraftOptions::options(101)],
    'duplicate_id' => [[['id' => 'same', 'name' => 'One'], ['id' => 'same', 'name' => 'Two']]],
    'unknown_option_key' => [[['id' => 'one', 'name' => 'One', 'score' => 2]]],
]);

it('rejects whitespace-only labels using the native option validator without silently trimming or accepting them', function () {
    $fixture = McpAuthoring::fixture(['choice'], [McpDraftOptions::field()]);
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', McpDraftOptions::arguments($fixture, [
        ['id' => 'one', 'name' => " \t\n "],
    ])))->toThrow(OperationException::class, OperationFailure::InvalidInput->message())
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe(0);
});

it('binds option updates to the real nonsecret editable select variant instead of caller assertions', function (array $field, string $exception) {
    $fixture = McpAuthoring::fixture(['choice'], [$field]);
    $before = $fixture['form']->fresh()->getAttributes();
    $arguments = McpDraftOptions::arguments($fixture, McpDraftOptions::options(3));
    expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))->toThrow($exception)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(McpOperation::count())->toBe(0);
})->with([
    'text' => [['id' => 'choice', 'type' => 'text', 'name' => 'Not a select'], ContractViolation::class],
    'secret' => [McpDraftOptions::field() + ['secret_input' => true], McpOAuthException::class],
    'upload' => [['id' => 'choice', 'type' => 'url', 'name' => 'Upload', 'file_upload' => true], ContractViolation::class],
    'locked' => [McpDraftOptions::field() + ['ai_locked' => true], ContractViolation::class],
    'unknown' => [McpDraftOptions::field() + ['future_semantics' => true], OperationException::class],
    'unreviewed_option' => [McpDraftOptions::field(options: [['id' => 'one', 'name' => 'One', 'score' => 3]]), OperationException::class],
    'multi_select' => [['id' => 'choice', 'type' => 'multi_select', 'name' => 'Multi', 'multi_select' => ['options' => McpDraftOptions::options()]], OperationException::class],
]);

it('does not look up an option target from a different form or invent a missing definition', function (bool $foreignForm) {
    $fixture = McpAuthoring::fixture(['choice', 'foreign_choice'], [McpDraftOptions::field()]);
    $foreign = $this->createForm($fixture['user'], $fixture['workspace'], [
        'properties' => [McpDraftOptions::field('foreign_choice')], 'visibility' => 'draft',
    ]);
    $arguments = McpDraftOptions::arguments($fixture, McpDraftOptions::options(3), 'foreign_choice');
    if ($foreignForm) {
        $arguments->form_id = $foreign->id;
    }
    $before = [$fixture['form']->fresh()->getAttributes(), $foreign->fresh()->getAttributes()];
    expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))
        ->toThrow(OperationException::class, ($foreignForm ? OperationFailure::NotFound : OperationFailure::InvalidInput)->message())
        ->and([$fixture['form']->fresh()->getAttributes(), $foreign->fresh()->getAttributes()])->toBe($before)
        ->and(McpOperation::count())->toBe(0);
})->with([false, true]);

it('rejects options for an earlier added nonselect and a forward reference without saving the earlier batch', function (bool $forward) {
    $fixture = McpAuthoring::fixture();
    $add = [
        'kind' => 'add', 'field' => ['id' => 'added', 'type' => 'text', 'name' => 'Text'],
        'before_field_id' => null,
    ];
    $update = McpDraftOptions::update(McpDraftOptions::options(), 'added');
    $arguments = McpAuthoring::arguments($fixture, ['changes' => $forward ? [$update, $add] : [$add, $update]]);
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))->toThrow(ContractViolation::class)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe(0);
})->with([false, true]);

it('rejects a mixed valid and natively invalid option batch atomically in either order', function (bool $reverse) {
    $fixture = McpAuthoring::fixture(['choice', 'second'], [McpDraftOptions::field(), McpDraftOptions::field('second')]);
    $changes = [
        McpDraftOptions::update([['id' => 'valid', 'name' => 'Valid']]),
        McpDraftOptions::update([['id' => 'blank', 'name' => '  ']], 'second'),
    ];
    $arguments = McpAuthoring::arguments($fixture, ['changes' => $reverse ? array_reverse($changes) : $changes]);
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    Event::fake([FormSaved::class]);
    Queue::fake();
    expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))
        ->toThrow(OperationException::class, OperationFailure::InvalidInput->message())
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe(0);
    Event::assertNotDispatched(FormSaved::class);
    Queue::assertNothingPushed();
})->with([false, true]);

it('ANDs original incoming and transitive dependent option references before exposing a proposal', function (?string $missing) {
    $all = ['choice', 'old_source', 'new_source', 'old_total', 'new_total', 'dependent'];
    $fixture = McpAuthoring::fixture($missing === null ? $all : array_values(array_diff($all, [$missing])), [
        McpDraftOptions::field(options: [['id' => 'one', 'name' => '{old_source}']]),
        ['id' => 'old_source', 'type' => 'number', 'name' => 'Old source'],
        ['id' => 'new_source', 'type' => 'number', 'name' => 'New source'],
        ['id' => 'old_total', 'type' => 'computed', 'name' => 'Old total', 'formula' => '{old_source} * 2'],
        ['id' => 'new_total', 'type' => 'computed', 'name' => 'New total', 'formula' => '{new_source} * 2'],
        ['id' => 'dependent', 'type' => 'text', 'name' => 'Dependent', 'logic' => [
            'conditions' => ['operatorIdentifier' => 'and', 'children' => [[
                'identifier' => 'choice',
                'value' => ['property_meta' => ['id' => 'choice', 'type' => 'select'], 'operator' => 'equals', 'value' => '{old_source}'],
            ]]],
            'actions' => ['hide-block'],
        ]],
        ['id' => 'unrelated', 'type' => 'text', 'name' => 'Not granted'],
    ]);
    $arguments = McpDraftOptions::arguments($fixture, [['id' => 'one', 'name' => '{new_source}']]);
    $before = $fixture['form']->fresh()->properties;
    if ($missing !== null) {
        expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))->toThrow(McpOAuthException::class)
            ->and($fixture['form']->fresh()->properties)->toBe($before)
            ->and(McpOperation::count())->toBe(0);

        return;
    }
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    $proposal = app(StoredOperation::class)->proposal(McpOperations::operation($started));
    sort($all, SORT_STRING);
    expect($proposal->changes->preview->referenced_field_ids)->toBe($all)
        ->and(array_slice($fixture['form']->fresh()->properties, 1))->toBe(array_slice($before, 1))
        ->and(McpAuthoring::result($fixture, $started)->state)->toBe('saved');
})->with([null, 'old_source', 'new_source', 'old_total', 'new_total', 'dependent']);

it('keeps display-hidden authoring allowed while denying secret references in option labels', function (bool $secret) {
    $fixture = McpAuthoring::fixture(['choice', 'source'], [
        McpDraftOptions::field() + ['hidden' => true],
        ['id' => 'source', 'type' => 'text', 'name' => 'Source', 'hidden' => true, 'secret_input' => $secret],
    ]);
    $arguments = McpDraftOptions::arguments($fixture, [['id' => 'one', 'name' => '{source}']]);
    if ($secret) {
        expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))->toThrow(McpOAuthException::class)
            ->and(McpOperation::count())->toBe(0);
    } else {
        $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
        expect($started->receipt->state)->toBe('succeeded')
            ->and($fixture['form']->fresh()->properties[0]['hidden'])->toBeTrue();
    }
})->with([false, true]);

it('requires fresh exact browser approval for incoming or replaced active option labels', function (bool $existing) {
    $active = [['id' => 'one', 'name' => 'Read https://example.test/terms']];
    $plain = [['id' => 'one', 'name' => 'Plain label']];
    $fixture = McpAuthoring::fixture(['choice'], [McpDraftOptions::field(options: $existing ? $active : $plain)]);
    $arguments = McpDraftOptions::arguments($fixture, $existing ? $plain : $active);
    $before = $fixture['form']->fresh()->getAttributes();
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    expect($started->receipt->state)->toBe('awaiting_approval')
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before);
    $bound = McpOperations::bind($fixture, $started);
    $fact = $bound['preview']['changes'][0]['facts'][0];
    expect($fact['before']['values'])->toBe($existing ? $active : $plain)
        ->and($fact['after']['values'])->toBe($existing ? $plain : $active);
    McpOAuth::browser($fixture['browser'], 'POST', '/mcp/approvals/'.$started->approval->approval_id.'/decision', [
        'decision' => 'approve', 'decision_token' => $bound['decision_token'],
    ])->assertForbidden()->assertJsonPath('error', 'reauthentication_required');
    McpOperations::approve($fixture, $started, $bound)->assertOk()->assertJsonPath('state', 'succeeded');
    expect($fixture['form']->fresh()->properties[0]['select']['options'])->toBe($existing ? $plain : $active);
    McpOperations::approve($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'approval_consumed');
    Http::assertNothingSent();
})->with([false, true]);

it('keeps consequential native logic in the exact option dependency closure behind fresh approval', function (string $variant) {
    $condition = [
        'conditions' => ['operatorIdentifier' => 'and', 'children' => [[
            'identifier' => 'choice',
            'value' => ['property_meta' => ['id' => 'choice', 'type' => 'select'], 'operator' => 'equals', 'value' => 'Option 1'],
        ]]],
    ];
    if ($variant === 'selected_set_value') {
        $condition['conditions']['children'][0] = [
            'identifier' => 'amount',
            'value' => ['property_meta' => ['id' => 'amount', 'type' => 'number'], 'operator' => 'greater_than', 'value' => 10],
        ];
        $fields = [
            McpDraftOptions::field() + ['logic' => $condition + [
                'actions' => ['set-value'], 'setValue' => ['source' => 'literal', 'value' => 'Option 1'],
            ]],
            ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
        ];
    } elseif ($variant === 'downstream_set_value') {
        $fields = [
            McpDraftOptions::field(),
            ['id' => 'dependent', 'type' => 'text', 'name' => 'Dependent', 'logic' => $condition + [
                'actions' => ['set-value'], 'setValue' => ['source' => 'literal', 'value' => 'Fixed'],
            ]],
        ];
    } else {
        $fields = [
            McpDraftOptions::field(),
            ['id' => 'routing', 'type' => 'nf-page-break', 'name' => 'Routing', 'logic' => $condition + [
                'actions' => ['skip-to-page'], 'skipTo' => 'destination',
            ]],
            ['id' => 'destination', 'type' => 'nf-page-break', 'name' => 'Destination'],
        ];
    }
    $fixture = McpAuthoring::fixture(array_column($fields, 'id'), $fields);
    $before = $fixture['form']->fresh()->properties;
    $options = McpDraftOptions::options(3);
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', McpDraftOptions::arguments($fixture, $options));
    expect($started->receipt->state)->toBe('awaiting_approval')
        ->and($fixture['form']->fresh()->properties)->toBe($before);
    $bound = McpOperations::bind($fixture, $started);
    McpOperations::approve($fixture, $started, $bound)->assertOk()->assertJsonPath('state', 'succeeded');
    $before[0]['select']['options'] = $options;
    expect($fixture['form']->fresh()->properties)->toBe($before);
})->with(['selected_set_value', 'downstream_set_value', 'downstream_route']);

it('does not borrow consequential logic from unrelated ungranted fields for a plain option update', function () {
    $fixture = McpAuthoring::fixture(['choice'], [
        McpDraftOptions::field(),
        ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
        ['id' => 'unrelated', 'type' => 'text', 'name' => 'Unrelated', 'logic' => [
            'conditions' => ['operatorIdentifier' => 'and', 'children' => [[
                'identifier' => 'amount',
                'value' => ['property_meta' => ['id' => 'amount', 'type' => 'number'], 'operator' => 'greater_than', 'value' => 10],
            ]]],
            'actions' => ['set-value'], 'setValue' => ['source' => 'literal', 'value' => 'Fixed'],
        ]],
    ]);
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', McpDraftOptions::arguments($fixture, McpDraftOptions::options(3)));
    $proposal = app(StoredOperation::class)->proposal(McpOperations::operation($started));
    expect($started->receipt->state)->toBe('succeeded')
        ->and($proposal->changes->preview->referenced_field_ids)->toBe(['choice']);
});

it('fences pending and retained option replacement with current role consent and revocation authority', function (string $change, bool $committed) {
    $fixture = McpAuthoring::fixture(['choice', 'source'], [
        McpDraftOptions::field(),
        ['id' => 'source', 'type' => 'text', 'name' => 'Source'],
    ]);
    $arguments = McpDraftOptions::arguments($fixture, [['id' => 'one', 'name' => '<span mention-field-id="source">Reviewed</span>']]);
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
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
                'forms' => [['form_id' => $fixture['form']->id, 'field_ids' => ['choice']]],
            ]],
        ]);
    }
    if ($committed) {
        expect(fn () => McpAuthoring::result($fixture, $started))->toThrow(McpOAuthException::class)
            ->and(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))->toThrow(McpOAuthException::class);
    } else {
        McpOperations::approve($fixture, $started, $bound)->assertForbidden()->assertJsonPath('error', 'revoked');
        expect(McpOperations::operation($started)->state)->toBe('revoked')
            ->and(McpOperations::operation($started)->approval->consumed_at)->toBeNull();
    }
    expect($fixture['form']->fresh()->getAttributes())->toBe($before);
})->with(['role', 'consent_fields', 'revoke'])->with([false, true]);

it('rejects the original stale CAS for direct and approved option updates instead of recapturing a newer base', function (bool $gated) {
    $fixture = McpAuthoring::fixture(['choice'], [McpDraftOptions::field()]);
    $options = [['id' => 'one', 'name' => $gated ? 'https://example.test/reviewed' : 'New label']];
    $arguments = McpDraftOptions::arguments($fixture, $options);
    $started = $gated ? McpAuthoring::start($fixture, 'forms.fields.draft', $arguments) : null;
    $bound = $gated ? McpOperations::bind($fixture, $started) : null;
    $definitions = app(FormDefinitionOperations::class);
    $data = $definitions->editableData($fixture['form']);
    $data['title'] = 'Later native title';
    $definitions->replace($fixture['user'], $fixture['form'], $arguments->expected_revision, $data);
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    if ($gated) {
        McpOperations::approve($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
        expect(McpOperations::operation($started)->approval->consumed_at)->toBeNull();
    } else {
        expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))
            ->toThrow(OperationException::class, OperationFailure::StaleProposal->message());
    }
    expect($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe($gated ? 1 : 0);
})->with([false, true]);

it('rolls back real option persistence on a save veto and leaves a pending approval unconsumed', function (bool $gated) {
    $fixture = McpAuthoring::fixture(['choice'], [McpDraftOptions::field()]);
    $arguments = McpDraftOptions::arguments($fixture, [['id' => 'one', 'name' => $gated ? 'https://example.test/reviewed' : 'New']]);
    $started = $gated ? McpAuthoring::start($fixture, 'forms.fields.draft', $arguments) : null;
    $bound = $gated ? McpOperations::bind($fixture, $started) : null;
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    $veto = true;
    Event::listen('eloquent.saving: '.Form::class, function (Form $form) use ($fixture, &$veto): ?bool {
        return $form->id === $fixture['form']->id && $veto ? false : null;
    });
    $run = fn () => $gated
        ? McpOperations::approve($fixture, $started, $bound)
        : McpAuthoring::http($fixture, 'forms.fields.draft', $arguments);
    $run()->assertStatus(500)->assertJsonPath('error', 'server_error');
    expect($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe($gated ? 1 : 0)
        ->and(McpApproval::count())->toBe($gated ? 1 : 0);
    if ($gated) {
        expect(McpOperations::operation($started)->approval->consumed_at)->toBeNull();
    }
    $veto = false;
    $run()->assertOk();
    expect($fixture['form']->fresh()->properties[0]['select']['options'][0]['name'])->toBe($gated ? 'https://example.test/reviewed' : 'New')
        ->and(FormVersion::count())->toBe($history + 1);
})->with([false, true]);

it('refuses a mismatched native saved option list rather than consuming an inexact preview', function () {
    $fixture = McpAuthoring::fixture(['choice'], [McpDraftOptions::field()]);
    $arguments = McpDraftOptions::arguments($fixture, [['id' => 'one', 'name' => 'Reviewed']]);
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    Event::listen('eloquent.saving: '.Form::class, function (Form $form) use ($fixture): void {
        if ($form->id === $fixture['form']->id) {
            $properties = $form->properties;
            $properties[0]['select']['options'][0]['name'] = 'Unreviewed native mutation';
            $form->properties = $properties;
        }
    });
    Queue::fake();
    McpAuthoring::http($fixture, 'forms.fields.draft', $arguments)->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
    expect($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe(0);
    Queue::assertNothingPushed();
});
