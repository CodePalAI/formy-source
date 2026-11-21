<?php

use App\Events\Forms\FormSaved;
use App\Models\Forms\FormVersion;
use App\Models\Mcp\McpOperation;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\FormLogicValueResolver;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthorityPhases;
use App\Service\Mcp\Auth\McpExecutionBinding;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\JsonValue;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\McpAuthoring;
use Tests\Helpers\McpOperations;
use Tests\Helpers\McpOAuth;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    $this->withExceptionHandling();
    McpAuthoring::configure();
});

it('preserves the exact witness-absent proposal wire shape and semantic hash', function () {
    $wire = '{"schema_version":1,"targets":[{"type":"form","id":42,"workspace_id":7,"revision":3}],"fields":[{"form_id":42,"field_ids":["amount"]}],"row_ids":[],"recipient_ids":[],"destination":null,"cost":null,"quota":{"form_fields_delta":0},"changes":{"empty_object":{},"empty_list":[],"number":1.0,"integer":1,"enabled":true,"text":"1","nullable":null},"effects":[]}';
    $canonical = '{"changes":{"empty_list":[],"empty_object":{},"enabled":true,"integer":1,"nullable":null,"number":1.0,"text":"1"},"cost":null,"destination":null,"effects":[],"fields":[{"field_ids":["amount"],"form_id":42}],"quota":{"form_fields_delta":0},"recipient_ids":[],"row_ids":[],"schema_version":1,"targets":[{"id":42,"revision":3,"type":"form","workspace_id":7}]}';
    $proposal = SemanticProposal::fromValue(json_decode($wire, false, 32, JSON_THROW_ON_ERROR));
    $roundtrip = SemanticProposal::fromValue($proposal->value());

    expect(json_encode($proposal->value(), JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION))->toBe($wire)
        ->and(JsonValue::canonical($proposal->value()))->toBe($canonical)
        ->and(app(OperationPayloads::class)->digest($proposal->value(), 16384))->toBe(hash('sha256', $canonical))
        ->and(JsonValue::canonical($roundtrip->value()))->toBe($canonical)
        ->and(property_exists($proposal->value(), 'entitlement_witness'))->toBeFalse();
});

it('records the original formula dependency closure without treating post-write derivation as the same authorization', function () {
    $fixture = McpAuthoring::fixture(fields: [
        ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
        ['id' => 'tax', 'type' => 'number', 'name' => 'Tax'],
        ['id' => 'fee', 'type' => 'number', 'name' => 'Fee'],
        ['id' => 'total', 'type' => 'computed', 'name' => 'Total', 'formula' => '{amount} + {tax}'],
    ]);
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['field_id' => 'total', 'formula' => '{amount} + {fee}'],
    ]]);
    $grants = app(McpGrantAuthorizer::class);
    $binding = app(McpExecutionBinding::class);
    $authorize = fn () => app(McpAuthorityPhases::class)->run(
        $fixture['context'],
        'forms.calculations.draft',
        get_object_vars($arguments),
        McpAuthorityPhase::Admission,
        fn ($context) => $grants->authorize($context, 'forms.calculations.draft', get_object_vars($arguments)),
    );
    $before = $authorize();
    $started = McpAuthoring::start($fixture, 'forms.calculations.draft', $arguments);
    $after = $authorize();

    expect($before->targets[0]->fieldIds)->toBe(['amount', 'fee', 'tax', 'total'])
        ->and($after->targets[0]->fieldIds)->toBe(['amount', 'fee', 'total'])
        ->and($binding->authorizationHash($after))->not->toBe($binding->authorizationHash($before))
        ->and(McpOperations::operation($started)->executionGrant->targets_hash)->toBe($binding->authorizationHash($before))
        ->and($fixture['form']->fresh()->properties[3]['formula'])->toBe('{amount} + {fee}')
        ->and(McpAuthoring::result($fixture, $started)->data->changed_field_ids)->toBe(['total']);
    Http::assertNothingSent();
});

it('retains the actual logic-clear receipt after its own dependency and risk requirements change', function (string $action) {
    $routing = $action === 'skip-to-page';
    $target = $routing ? 'routing' : 'name';
    $fixture = McpAuthoring::fixture(fields: [
        ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
        ['id' => $target, 'type' => $routing ? 'nf-page-break' : 'text', 'name' => 'Target', 'logic' => [
            'conditions' => ['operatorIdentifier' => 'and', 'children' => [[
                'identifier' => 'amount',
                'value' => ['property_meta' => ['id' => 'amount', 'type' => 'number'], 'operator' => 'greater_than', 'value' => 10],
            ]]],
            'actions' => [$action],
            ...($routing ? ['skipTo' => 'next_page'] : []),
        ]],
        ...($routing ? [['id' => 'next_page', 'type' => 'nf-page-break', 'name' => 'Next page']] : []),
    ]);
    $arguments = McpAuthoring::arguments($fixture, ['field_ids' => [$target]]);
    $grants = app(McpGrantAuthorizer::class);
    $binding = app(McpExecutionBinding::class);
    $authorize = fn () => app(McpAuthorityPhases::class)->run(
        $fixture['context'],
        'forms.logic.draft',
        get_object_vars($arguments),
        McpAuthorityPhase::Admission,
        fn ($context) => $grants->authorize($context, 'forms.logic.draft', get_object_vars($arguments)),
    );
    $before = $authorize();
    $started = McpAuthoring::start($fixture, 'forms.logic.draft', $arguments);
    if ($routing) {
        expect($started->receipt->state)->toBe('awaiting_approval');
        $bound = McpOperations::bind($fixture, $started);
        McpOperations::approve($fixture, $started, $bound)->assertOk()->assertJsonPath('state', 'succeeded');
    }
    $after = $authorize();

    expect($before->targets[0]->fieldIds)->toBe($routing ? ['amount', 'next_page', 'routing'] : ['amount', 'name'])
        ->and($before->requiresApproval)->toBe($routing)
        ->and($after->targets[0]->fieldIds)->toBe([$target])
        ->and($after->requiresApproval)->toBeFalse()
        ->and($binding->authorizationHash($after))->not->toBe($binding->authorizationHash($before))
        ->and(McpOperations::operation($started)->executionGrant->targets_hash)->toBe($binding->authorizationHash($before))
        ->and($fixture['form']->fresh()->properties[1])->not->toHaveKey('logic')
        ->and(McpAuthoring::result($fixture, $started)->data->changed_field_ids)->toBe([$target]);
    Http::assertNothingSent();
})->with(['show-block', 'skip-to-page']);

it('clears newly supported canonical set-value logic only after exact fresh approval', function () {
    $definition = ['source' => 'literal', 'value' => 'Conditional name'];
    $fixture = McpAuthoring::fixture(fields: [
        ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
        ['id' => 'name', 'type' => 'text', 'name' => 'Name', 'logic' => [
            'conditions' => ['operatorIdentifier' => 'and', 'children' => [[
                'identifier' => 'amount',
                'value' => ['property_meta' => ['id' => 'amount', 'type' => 'number'], 'operator' => 'greater_than', 'value' => 10],
            ]]],
            'actions' => ['set-value'],
            'setValue' => $definition,
        ]],
    ]);
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    $arguments = McpAuthoring::arguments($fixture, ['field_ids' => ['name']]);
    $started = McpAuthoring::start($fixture, 'forms.logic.draft', $arguments);
    expect(FormLogicValueResolver::definitionFor($fixture['form']->properties[1]))->toBe($definition)
        ->and($started->receipt->state)->toBe('awaiting_approval')
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe(1);
    $bound = McpOperations::bind($fixture, $started);
    expect($bound['preview']['changes'][0]['facts'][0]['before']['values'])
        ->toContain('Set value source: literal', 'Set value value (text): "Conditional name"');
    McpOperations::approve($fixture, $started, $bound)->assertOk()->assertJsonPath('state', 'succeeded');
    expect($fixture['form']->fresh()->properties[1])->not->toHaveKey('logic')
        ->and(FormVersion::count())->toBe($history + 1)
        ->and(McpAuthoring::result($fixture, $started)->data->changed_field_ids)->toBe(['name']);
    Http::assertNothingSent();
});

it('returns detached historical authoring metadata after a later ordinary edit without replaying native work', function (string $variant) {
    $fixture = McpAuthoring::fixture();
    [$operation, $changes] = match ($variant) {
        'removed_field' => ['forms.fields.draft', ['changes' => [['kind' => 'remove', 'field_id' => 'name']]]],
        'no_op' => ['forms.fields.draft', ['changes' => [['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Name']]]]],
        'whole_form' => ['forms.settings.draft', ['changes' => [['setting' => 'set_experience.submit_button_text', 'value' => 'Send now']]]],
    };
    $arguments = McpAuthoring::arguments($fixture, $changes);
    $started = McpAuthoring::start($fixture, $operation, $arguments);
    $recorded = McpAuthoring::result($fixture, $started);
    $recordedBytes = JsonValue::canonical($recorded);
    $definitions = app(FormDefinitionOperations::class);
    $current = $fixture['form']->fresh();
    $data = $definitions->editableData($current);
    if ($variant === 'whole_form') {
        $data['properties'][] = ['id' => 'later', 'type' => 'text', 'name' => 'Added later'];
    } else {
        $data['properties'][0]['name'] = 'Later ordinary label';
    }
    $native = $definitions->replace($fixture['user'], $current, $current->definition_revision, $data);
    expect($native['status'])->toBe('updated')
        ->and($native['definition_revision'])->toBe($recorded->data->revision + 1);

    $beforeRead = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    $writes = 0;
    DB::listen(function (QueryExecuted $query) use (&$writes): void {
        if (preg_match('/^\s*(insert|update|delete|replace|create|alter|drop|truncate)\b/i', $query->sql)) {
            $writes++;
        }
    });
    Event::fake([FormSaved::class]);
    Queue::fake();
    $historical = McpAuthoring::result($fixture, $started);

    expect(JsonValue::canonical($historical))->toBe($recordedBytes)
        ->and($historical)->not->toBe($recorded)
        ->and($historical->data->etag)->toBe('"form-'.$fixture['form']->id.'-v'.$recorded->data->revision.'"')
        ->and($historical->data->etag)->not->toBe($native['etag'])
        ->and($fixture['form']->fresh()->getAttributes())->toBe($beforeRead)
        ->and(FormVersion::count())->toBe($history)
        ->and($writes)->toBe(0);
    Event::assertNotDispatched(FormSaved::class);
    Queue::assertNothingPushed();
    Http::assertNothingSent();
})->with(['removed_field', 'no_op', 'whole_form']);

it('rejects a validly shaped retained result that contradicts the exact frozen change set', function (string $variant) {
    $fixture = McpAuthoring::fixture();
    $operation = $variant === 'omitted_setting' ? 'forms.settings.draft' : 'forms.fields.draft';
    $changes = $variant === 'omitted_setting'
        ? [
            ['setting' => 'set_branding.color', 'value' => '#123abc'],
            ['setting' => 'set_experience.submit_button_text', 'value' => 'Send now'],
        ]
        : [
            ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Full name']],
            ['kind' => 'update', 'field_id' => 'amount', 'patch' => ['name' => 'Invoice amount']],
        ];
    $arguments = McpAuthoring::arguments($fixture, ['changes' => $changes]);
    $started = McpAuthoring::start($fixture, $operation, $arguments);
    $result = McpAuthoring::result($fixture, $started);
    if ($variant === 'omitted_setting') {
        $result->data->changed_settings = array_slice($result->data->changed_settings, 0, 1);
    } elseif ($variant === 'omitted_field') {
        $result->data->changed_field_ids = array_slice($result->data->changed_field_ids, 0, 1);
    } elseif ($variant === 'reordered_fields') {
        $result->data->changed_field_ids = array_reverse($result->data->changed_field_ids);
    } else {
        $result->state = 'unchanged';
        $result->data->status = 'no_op';
        $result->data->revision = $result->data->previous_revision;
        $result->data->etag = '"form-'.$result->data->form_id.'-v'.$result->data->revision.'"';
        $result->data->changed_field_ids = [];
    }
    DB::table('mcp_operations')->where('id', $started->receipt->operation_id)->update([
        'result_ciphertext' => app(OperationPayloads::class)->seal($result, app(OperationLimits::class)->get('result_bytes')),
    ]);
    $current = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();

    expect(fn () => McpAuthoring::result($fixture, $started))->toThrow(ContractViolation::class, ErrorCode::InvalidOutput->message())
        ->and($fixture['form']->fresh()->getAttributes())->toBe($current)
        ->and(FormVersion::count())->toBe($history);
    Http::assertNothingSent();
})->with(['omitted_setting', 'omitted_field', 'reordered_fields', 'forged_no_op']);

it('rejects a current definition older than the recorded write without lowering or replaying the receipt', function () {
    $fixture = McpAuthoring::fixture();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Full name']],
    ]]);
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    $recorded = McpAuthoring::result($fixture, $started);
    DB::table('forms')->where('id', $fixture['form']->id)->update(['definition_revision' => $arguments->expected_revision]);
    $history = FormVersion::count();

    expect($recorded->data->revision)->toBeGreaterThan($fixture['form']->fresh()->definition_revision)
        ->and(fn () => McpAuthoring::result($fixture, $started))
        ->toThrow(OperationException::class, OperationFailure::StaleProposal->message())
        ->and($fixture['form']->fresh()->definition_revision)->toBe($arguments->expected_revision)
        ->and(FormVersion::count())->toBe($history);
    Http::assertNothingSent();
});

it('still checks an original dependency made secret after the saved formula no longer uses it', function () {
    $fixture = McpAuthoring::fixture(['amount', 'tax', 'total'], [
        ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
        ['id' => 'tax', 'type' => 'number', 'name' => 'Tax'],
        ['id' => 'total', 'type' => 'computed', 'name' => 'Total', 'formula' => '{amount} + {tax}'],
    ]);
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [['field_id' => 'total', 'formula' => '{amount} * 2']]]);
    $started = McpAuthoring::start($fixture, 'forms.calculations.draft', $arguments);
    $recorded = McpAuthoring::result($fixture, $started);
    $definitions = app(FormDefinitionOperations::class);
    $current = $fixture['form']->fresh();
    $data = $definitions->editableData($current);
    $data['properties'][1]['secret_input'] = true;
    $native = $definitions->replace($fixture['user'], $current, $current->definition_revision, $data);
    expect($native['status'])->toBe('updated')
        ->and($fixture['form']->fresh()->properties[1]['secret_input'])->toBeTrue()
        ->and(fn () => McpAuthoring::result($fixture, $started))->toThrow(McpOAuthException::class, 'access_denied')
        ->and(fn () => McpAuthoring::start($fixture, 'forms.calculations.draft', $arguments))->toThrow(McpOAuthException::class, 'access_denied')
        ->and($fixture['form']->fresh()->properties[2]['formula'])->toBe('{amount} * 2')
        ->and($fixture['form']->fresh()->definition_revision)->toBe($recorded->data->revision + 1);
});

it('does not expand a frozen receipt to newly added downstream fields or renew its authority on token rotation', function () {
    $fixture = McpAuthoring::fixture(['amount', 'total']);
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [['field_id' => 'total', 'formula' => '{amount} * 3']]]);
    $started = McpAuthoring::start($fixture, 'forms.calculations.draft', $arguments);
    $recorded = JsonValue::canonical($started->result);
    $operation = McpOperations::operation($started);
    $deadline = $operation->expires_at->getTimestamp();
    $definitions = app(FormDefinitionOperations::class);
    $current = $fixture['form']->fresh();
    $data = $definitions->editableData($current);
    $data['properties'][] = ['id' => 'later', 'type' => 'computed', 'name' => 'Later dependency', 'formula' => '{total} * 2'];
    $definitions->replace($fixture['user'], $current, $current->definition_revision, $data);
    $tokens = McpOAuth::refresh($fixture['client'], $fixture['tokens']['refresh_token'])->assertOk()->json();
    $fixture['context'] = McpOAuth::context($tokens['access_token']);
    $replayed = McpAuthoring::start($fixture, 'forms.calculations.draft', $arguments);
    expect(JsonValue::canonical($replayed->result))->toBe($recorded)
        ->and(JsonValue::canonical(McpAuthoring::result($fixture, $started)))->toBe($recorded)
        ->and($operation->fresh()->expires_at->getTimestamp())->toBe($deadline)
        ->and($operation->fresh()->executionGrant->expires_at->getTimestamp())->toBe($deadline)
        ->and($replayed->result->data->changed_field_ids)->toBe(['total']);

    $tokens = McpOAuth::refresh($fixture['client'], $tokens['refresh_token'], [
        'scope' => 'mcp:use forms.metadata.read operations.read',
    ])->assertOk()->json();
    $fixture['context'] = McpOAuth::context($tokens['access_token']);
    McpOAuth::resource($tokens['access_token'])->assertOk();
    expect(fn () => McpAuthoring::result($fixture, $started))->toThrow(McpOAuthException::class)
        ->and(fn () => McpAuthoring::start($fixture, 'forms.calculations.draft', $arguments))->toThrow(McpOAuthException::class)
        ->and($fixture['form']->fresh()->properties[2]['formula'])->toBe('{amount} * 3');
});
