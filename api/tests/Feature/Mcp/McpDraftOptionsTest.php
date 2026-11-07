<?php

use App\Events\Forms\FormSaved;
use App\Models\Forms\FormVersion;
use App\Models\Mcp\McpOperation;
use App\Service\Forms\FormDraftChangeService;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthorityPhases;
use App\Service\Mcp\Authoring\AuthoringProjector;
use App\Service\Mcp\Authoring\DraftAuthoringArguments;
use App\Service\Mcp\Authoring\DraftAuthoringDomain;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\ViolationCode;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\McpAuthoring;
use Tests\Helpers\McpDraftOptions;
use Tests\Helpers\McpOperations;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    $this->withExceptionHandling();
    McpAuthoring::configure();
});

it('replaces the complete native option list without retaining removed array indexes or inventing ids', function (array $options) {
    $original = McpDraftOptions::options(3);
    $fixture = McpAuthoring::fixture(['choice'], [McpDraftOptions::field(options: $original)]);
    $arguments = McpDraftOptions::arguments($fixture, $options);
    $history = FormVersion::count();
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    $proposal = app(StoredOperation::class)->proposal(McpOperations::operation($started));

    expect($started->receipt->state)->toBe('succeeded')
        ->and($fixture['form']->fresh()->properties[0])->toBe(McpDraftOptions::field(options: $options))
        ->and($proposal->changes->batch->operations)->toHaveCount(1)
        ->and($proposal->changes->batch->operations[0]->action)->toBe('update')
        ->and($proposal->changes->preview->changes[0]->facts[0]->name)->toBe('options')
        ->and($proposal->changes->preview->changes[0]->facts[0]->before->values)->toEqual(array_map(fn ($option) => (object) $option, $original))
        ->and($proposal->changes->preview->changes[0]->facts[0]->after->values)->toEqual(array_map(fn ($option) => (object) $option, $options))
        ->and(McpAuthoring::result($fixture, $started)->data->generated_ids)->toBe([])
        ->and($fixture['form']->fresh()->definition_revision)->toBe($arguments->expected_revision + 1)
        ->and(FormVersion::count())->toBe($history + 1);
})->with([
    'add' => [[...McpDraftOptions::options(3), ['id' => 'new_option', 'name' => 'New choice']]],
    'remove' => [[['id' => 'option_1', 'name' => 'Option 1']]],
    'reorder' => [array_reverse(McpDraftOptions::options(3))],
    'rename' => [[['id' => 'option_1', 'name' => 'Renamed'], ...array_slice(McpDraftOptions::options(3), 1)]],
    'combined' => [[['id' => 'option_3', 'name' => 'Third renamed'], ['id' => 'new_option', 'name' => 'New choice']]],
]);

it('updates an earlier same-batch added select through one native add then ordinary update', function () {
    $fixture = McpAuthoring::fixture();
    $options = [['id' => 'replacement', 'name' => 'Replacement']];
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'add', 'field' => [
            'id' => 'choice', 'type' => 'select', 'name' => 'Choice', 'options' => McpDraftOptions::options(),
        ], 'before_field_id' => null],
        McpDraftOptions::update($options),
    ]]);
    $history = FormVersion::count();
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    $proposal = app(StoredOperation::class)->proposal(McpOperations::operation($started));

    expect($fixture['form']->fresh()->properties[3])->toBe(McpDraftOptions::field(options: $options))
        ->and(array_column($proposal->changes->batch->operations, 'action'))->toBe(['add', 'update'])
        ->and(McpAuthoring::result($fixture, $started)->data->generated_ids)->toBe([])
        ->and(McpAuthoring::result($fixture, $started)->data->changed_field_ids)->toBe(['choice'])
        ->and(FormVersion::count())->toBe($history + 1);
});

it('persists the exact one and hundred option boundaries through native validation', function (int $count) {
    $fixture = McpAuthoring::fixture(['choice'], [McpDraftOptions::field()]);
    $options = McpDraftOptions::options($count);
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', McpDraftOptions::arguments($fixture, $options));

    expect($fixture['form']->fresh()->properties[0]['select']['options'])->toBe($options)
        ->and(McpAuthoring::result($fixture, $started)->data->generated_ids)->toBe([]);
})->with([1, 100]);

it('preserves Unicode and string zero option identities and labels without coercion or trimming', function () {
    $fixture = McpAuthoring::fixture(['choice'], [McpDraftOptions::field()]);
    $options = [
        ['id' => '0', 'name' => '0'],
        ['id' => str_repeat('a', 100), 'name' => str_repeat("\u{05d0}", 200)],
        ['id' => 'emoji', 'name' => str_repeat("\u{1f642}", 200)],
        ['id' => 'spaced', 'name' => '  Retain spacing  '],
        ['id' => 'same_a', 'name' => 'Same native label'],
        ['id' => 'same_b', 'name' => 'Same native label'],
    ];
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', McpDraftOptions::arguments($fixture, $options));

    expect($fixture['form']->fresh()->properties[0]['select']['options'])->toBe($options)
        ->and(McpAuthoring::result($fixture, $started)->state)->toBe('saved');
});

it('keeps omitted options and an identical list as native no-ops without revisions events or jobs', function () {
    $fixture = McpAuthoring::fixture(['choice'], [McpDraftOptions::field()]);
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    Event::fake([FormSaved::class]);
    Queue::fake();
    foreach ([
        McpDraftOptions::arguments($fixture, McpDraftOptions::options()),
        McpAuthoring::arguments($fixture, ['changes' => [['kind' => 'update', 'field_id' => 'choice', 'patch' => ['name' => 'Choice']]]]),
    ] as $arguments) {
        $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
        expect(McpAuthoring::result($fixture, $started)->state)->toBe('unchanged')
            ->and(McpAuthoring::result($fixture, $started)->data->changed_field_ids)->toBe([])
            ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
            ->and(FormVersion::count())->toBe($history);
    }
    Event::assertNotDispatched(FormSaved::class);
    Queue::assertNothingPushed();
    Http::assertNothingSent();
});

it('replays the frozen receipt and distinguishes list order and label changes under one idempotency key', function () {
    $fixture = McpAuthoring::fixture(['choice'], [McpDraftOptions::field()]);
    $options = array_reverse(McpDraftOptions::options(3));
    $arguments = McpDraftOptions::arguments($fixture, $options);
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    $result = JsonValue::canonical(McpAuthoring::result($fixture, $started));
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    expect(McpAuthoring::start($fixture, 'forms.fields.draft', $arguments)->receipt->operation_id)->toBe($started->receipt->operation_id);
    foreach ([array_reverse($options), [['id' => 'option_3', 'name' => 'Different'], ...array_slice($options, 1)]] as $changed) {
        $conflict = McpDraftOptions::arguments($fixture, $changed);
        $conflict->idempotency_key = $arguments->idempotency_key;
        expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $conflict))
            ->toThrow(OperationException::class, OperationFailure::IdempotencyConflict->message());
    }
    expect(JsonValue::canonical(McpAuthoring::result($fixture, $started)))->toBe($result)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history);
});

it('previews the exact option replacement without writes events jobs storage network or respondent reads', function () {
    $fixture = McpAuthoring::fixture(['choice'], [McpDraftOptions::field()]);
    $options = [['id' => 'new_option', 'name' => 'Exact preview']];
    $arguments = McpDraftOptions::arguments($fixture, $options);
    $before = $fixture['form']->fresh()->getAttributes();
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
        'forms.fields.draft',
        get_object_vars($arguments),
        McpAuthorityPhase::Admission,
        function ($context) use ($arguments) {
            $domain = app(DraftAuthoringDomain::class);
            $domain->lock($context, $arguments);

            return app(AuthoringProjector::class)->preview(
                'forms.fields.draft',
                $domain->plan($context, 'forms.fields.draft', $arguments),
            );
        },
    );
    expect($preview->changes[0]->facts[0]->after->values)->toEqual([(object) $options[0]])
        ->and($preview->effect)->toBe('not_executed')
        ->and($queries)->toBe([])
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(McpOperation::count())->toBe(0);
    Event::assertNotDispatched(FormSaved::class);
    Queue::assertNothingPushed();
    Http::assertNothingSent();
});

it('leaves original field attributes logic calculations archived fields answers and prior snapshots unchanged', function () {
    $logic = [
        'conditions' => ['operatorIdentifier' => 'and', 'children' => [[
            'identifier' => 'amount',
            'value' => ['property_meta' => ['id' => 'amount', 'type' => 'number'], 'operator' => 'greater_than', 'value' => 10],
        ]]],
        'actions' => ['hide-block'],
    ];
    $fixture = McpAuthoring::fixture(['choice', 'amount', 'total'], [
        McpDraftOptions::field(options: McpDraftOptions::options(3)) + ['logic' => $logic, 'help' => 'Preserved'],
        ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
        ['id' => 'total', 'type' => 'computed', 'name' => 'Total', 'formula' => '{amount} * 2'],
        ['id' => 'archived', 'type' => 'text', 'name' => 'Historical field'],
    ]);
    $submission = $fixture['form']->submissions()->create([
        'data' => ['choice' => 'Option 2', 'amount' => 15, 'archived' => 'Historical answer'],
        'status' => 'completed',
    ])->refresh();
    app(FormDraftChangeService::class)->apply($fixture['user'], $fixture['form'], $fixture['form']->definition_revision, [
        'operations' => [['action' => 'delete', 'id' => 'archived']],
    ]);
    $fixture['form']->refresh();
    $before = $fixture['form']->properties;
    $removed = $fixture['form']->getRawOriginal('removed_properties');
    $answer = $submission->getAttributes();
    $versions = FormVersion::orderBy('id')->get()->map(fn (FormVersion $version) => $version->getAttributes())->all();
    $options = [['id' => 'option_1', 'name' => 'New first label']];
    $arguments = McpDraftOptions::arguments($fixture, $options);
    McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    $expected = $before;
    $expected[0]['select']['options'] = $options;
    $newHistory = FormVersion::orderBy('id')->get();
    expect($fixture['form']->fresh()->properties)->toBe($expected)
        ->and($fixture['form']->fresh()->properties[0])->not->toHaveKey('required')
        ->and($fixture['form']->fresh()->getRawOriginal('removed_properties'))->toBe($removed)
        ->and($submission->fresh()->getAttributes())->toBe($answer)
        ->and($newHistory->take(count($versions))->map(fn (FormVersion $version) => $version->getAttributes())->all())->toBe($versions)
        ->and($newHistory->last()->snapshot['properties'])->toBe($before)
        ->and($newHistory->last()->definition_revision)->toBe($arguments->expected_revision);
});

it('does not rewrite a now incompatible native set-value rule to make an option rename or removal save', function (bool $rename) {
    $fixture = McpAuthoring::fixture(['choice', 'amount'], [
        McpDraftOptions::field() + ['logic' => [
            'conditions' => ['operatorIdentifier' => 'and', 'children' => [[
                'identifier' => 'amount',
                'value' => ['property_meta' => ['id' => 'amount', 'type' => 'number'], 'operator' => 'greater_than', 'value' => 10],
            ]]],
            'actions' => ['set-value'], 'setValue' => ['source' => 'literal', 'value' => 'Option 2'],
        ]],
        ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
    ]);
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    $options = $rename ? [
        ['id' => 'option_1', 'name' => 'Option 1'], ['id' => 'option_2', 'name' => 'Renamed'],
    ] : [['id' => 'option_1', 'name' => 'Option 1']];

    expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', McpDraftOptions::arguments($fixture, $options)))
        ->toThrow(OperationException::class, OperationFailure::InvalidInput->message())
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe(0);
})->with([false, true]);

it('rejects valid option inputs that cannot fit the complete existing preview or proposal budget', function (bool $largeProposal) {
    $original = $replacement = McpDraftOptions::options(100);
    foreach ($original as &$option) {
        $option['name'] = str_repeat($largeProposal ? "\u{05d0}" : "\u{1f642}", 200);
    }
    unset($option);
    if ($largeProposal) {
        foreach ($replacement as &$option) {
            $option['name'] = str_repeat("\u{05d1}", 200);
        }
        unset($option);
    }
    $fixture = McpAuthoring::fixture(['choice'], [McpDraftOptions::field(options: $original)]);
    $arguments = McpDraftOptions::arguments($fixture, $replacement);
    expect(app(DraftAuthoringArguments::class)->validate('forms.fields.draft', $arguments))->toEqual($arguments);
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    Event::fake([FormSaved::class]);
    Queue::fake();
    if ($largeProposal) {
        try {
            McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
            $this->fail('The exact proposal must fit its existing immutable budget.');
        } catch (ContractViolation $exception) {
            expect($exception->errorCode)->toBe(ErrorCode::InvalidInput)
                ->and($exception->issues)->toHaveCount(1)
                ->and($exception->issues[0]->code)->toBe(ViolationCode::Limit);
        }
    } else {
        expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))
            ->toThrow(OperationException::class, OperationFailure::InternalFailure->message());
    }
    expect($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe(0);
    Event::assertNotDispatched(FormSaved::class);
    Queue::assertNothingPushed();
    Http::assertNothingSent();
})->with([false, true]);
