<?php

use App\Events\Forms\FormSaved;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\FormAutoIncrementSequence;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;

uses(\Tests\TestCase::class);

function autoNumberedField(string $id, array $extra = []): array
{
    return [
        'id' => $id,
        'type' => 'text',
        'name' => 'Receipt number',
        'hidden' => true,
        'required' => false,
        'generates_auto_increment_id' => true,
        ...$extra,
    ];
}

it('allocates monotonically increasing ids atomically per form', function () {
    $user = $this->createProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    expect(FormAutoIncrementSequence::allocateNext($form))->toBe(1)
        ->and(FormAutoIncrementSequence::allocateNext($form->fresh()))->toBe(2)
        ->and(FormAutoIncrementSequence::allocateNext($form->fresh()))->toBe(3)
        ->and($form->fresh()->auto_increment_sequence)->toBe(3);
});

it('uses independent sequences per form', function () {
    $user = $this->createProUser();
    $workspace = $this->createUserWorkspace($user);
    $formA = $this->createForm($user, $workspace);
    $formB = $this->createForm($user, $workspace);

    expect(FormAutoIncrementSequence::allocateNext($formA))->toBe(1)
        ->and(FormAutoIncrementSequence::allocateNext($formB))->toBe(1)
        ->and(FormAutoIncrementSequence::allocateNext($formA->fresh()))->toBe(2);
});

it('does not dispatch form saved events when allocating an id', function () {
    $user = $this->createProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['properties' => [autoNumberedField('receipt', ['auto_increment_prefix' => 'R'])]]);

    Event::fake([FormSaved::class]);

    expect(FormAutoIncrementSequence::allocateNext($form))->toBe(1);

    Event::assertNotDispatched(FormSaved::class);
});

it('backfills completed submissions without overwriting an existing sequence', function () {
    $user = $this->createProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $form->submissions()->createMany([
        ['data' => [], 'status' => FormSubmission::STATUS_COMPLETED],
        ['data' => [], 'status' => FormSubmission::STATUS_COMPLETED],
        ['data' => [], 'status' => FormSubmission::STATUS_PARTIAL],
    ]);

    $migration = require database_path('migrations/2026_05_28_000000_add_auto_increment_sequence_to_forms_table.php');
    $migration->up();

    expect($form->fresh()->auto_increment_sequence)->toBe(2);

    \Illuminate\Support\Facades\DB::table('forms')
        ->where('id', $form->id)
        ->update(['auto_increment_sequence' => 9]);

    $migration->up();

    expect($form->fresh()->auto_increment_sequence)->toBe(9);
});

it('assigns the same generated id to multiple auto-increment fields in one submission', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $fieldA = 'ticket_a';
    $fieldB = 'ticket_b';
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => $fieldA,
                'type' => 'text',
                'name' => 'Ticket A',
                'hidden' => true,
                'required' => false,
                'generates_auto_increment_id' => true,
            ],
            [
                'id' => $fieldB,
                'type' => 'text',
                'name' => 'Ticket B',
                'hidden' => true,
                'required' => false,
                'generates_auto_increment_id' => true,
            ],
        ],
    ]);

    expect($form->hasFeature('generated_ids'))->toBeTrue();
    $this->postJson(route('forms.answer', $form->slug), [
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $submission = $form->submissions()->first();
    expect($submission->data[$fieldA])->toBe('1')
        ->and($submission->data[$fieldB])->toBe('1');

    $this->postJson(route('forms.answer', $form->slug), [
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $secondSubmission = $form->submissions()->orderByDesc('id')->first();
    expect($secondSubmission->data[$fieldA])->toBe('2')
        ->and($secondSubmission->data[$fieldB])->toBe('2');
});

it('writes the shared number in each field\'s own prefix and padding', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            autoNumberedField('receipt', ['auto_increment_prefix' => '2027-', 'auto_increment_min_digits' => 4]),
            autoNumberedField('reference', ['name' => 'Reference', 'auto_increment_prefix' => 'R-']),
        ],
    ]);
    DB::table('forms')->where('id', $form->id)->update(['auto_increment_sequence' => 43]);

    $this->postJson(route('forms.answer', $form->slug), [
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $submission = $form->submissions()->first();
    expect($submission->data['receipt'])->toBe('2027-0044')
        ->and($submission->data['reference'])->toBe('R-44')
        ->and($form->fresh()->auto_increment_sequence)->toBe(44);
});

it('steps past every number a response already holds after the counter moves back', function () {
    $user = $this->createProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [autoNumberedField('receipt', ['auto_increment_prefix' => '2027-', 'auto_increment_min_digits' => 4])],
    ]);
    foreach (['2027-0001', '2027-0002', '2027-0005', '2027-044', '2026-0003'] as $value) {
        $form->submissions()->create(['data' => ['receipt' => $value], 'status' => FormSubmission::STATUS_COMPLETED]);
    }

    // 2027-044 was written with other padding and 2026-0003 with another
    // prefix, so neither blocks a number in this series.
    expect(FormAutoIncrementSequence::allocateNext($form->fresh()))->toBe(3)
        ->and(FormAutoIncrementSequence::allocateNext($form->fresh()))->toBe(4)
        ->and(FormAutoIncrementSequence::allocateNext($form->fresh()))->toBe(6)
        ->and($form->fresh()->auto_increment_state['free_from'])->toBe(6);
});

it('reads the stored responses once per set of formats, not on every number', function () {
    $user = $this->createProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [autoNumberedField('receipt', ['auto_increment_prefix' => 'R'])],
    ]);
    $form->submissions()->create(['data' => ['receipt' => 'R1'], 'status' => FormSubmission::STATUS_COMPLETED]);
    $responseReads = function (callable $allocate): int {
        DB::flushQueryLog();
        DB::enableQueryLog();
        $allocate();
        $reads = collect(DB::getQueryLog())
            ->filter(fn (array $query) => str_contains($query['query'], 'form_submissions'))
            ->count();
        DB::disableQueryLog();

        return $reads;
    };

    expect($responseReads(fn () => expect(FormAutoIncrementSequence::allocateNext($form->fresh()))->toBe(2)))->toBe(1)
        ->and($responseReads(fn () => expect(FormAutoIncrementSequence::allocateNext($form->fresh()))->toBe(3)))->toBe(0)
        ->and($responseReads(fn () => expect(FormAutoIncrementSequence::allocateNext($form->fresh()))->toBe(4)))->toBe(0);

    // A new prefix is a new set of formats: read once more, then not again.
    $form->update(['properties' => [autoNumberedField('receipt', ['auto_increment_prefix' => 'S'])]]);
    $form->submissions()->create(['data' => ['receipt' => 'S5'], 'status' => FormSubmission::STATUS_COMPLETED]);

    expect($responseReads(fn () => expect(FormAutoIncrementSequence::allocateNext($form->fresh()))->toBe(6)))->toBe(1)
        ->and($responseReads(fn () => expect(FormAutoIncrementSequence::allocateNext($form->fresh()))->toBe(7)))->toBe(0);
});

it('re-reads the responses after numbering is switched off and on again', function () {
    $user = $this->createProUser();
    $workspace = $this->createUserWorkspace($user);
    $numbered = autoNumberedField('receipt', ['auto_increment_prefix' => 'R', 'auto_increment_min_digits' => 4]);
    $form = $this->createForm($user, $workspace, ['properties' => [$numbered]]);

    expect(FormAutoIncrementSequence::allocateNext($form->fresh()))->toBe(1)
        ->and($form->fresh()->auto_increment_state)->not->toBeNull();

    // While numbering is off the field is plain text, and anything can be typed into it.
    $form->fresh()->update(['properties' => [array_merge($numbered, ['generates_auto_increment_id' => false])]]);
    expect($form->fresh()->auto_increment_state)->toBeNull();
    $form->submissions()->create(['data' => ['receipt' => 'R0002'], 'status' => FormSubmission::STATUS_COMPLETED]);

    $form->fresh()->update(['properties' => [$numbered]]);

    expect(FormAutoIncrementSequence::allocateNext($form->fresh()))->toBe(3);
});

it('keeps the guard when a save leaves the numbering formats as they were', function () {
    $user = $this->createProUser();
    $workspace = $this->createUserWorkspace($user);
    $numbered = autoNumberedField('receipt', ['auto_increment_prefix' => 'R']);
    $form = $this->createForm($user, $workspace, ['properties' => [$numbered]]);
    FormAutoIncrementSequence::allocateNext($form->fresh());
    $state = $form->fresh()->auto_increment_state;

    $form->fresh()->update(['title' => 'Renamed', 'properties' => [array_merge($numbered, ['name' => 'Receipt no.'])]]);

    expect($form->fresh()->auto_increment_state)->toBe($state);
});

it('never carries a prefilled running number into a response', function () {
    $user = $this->createProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['properties' => [
        autoNumberedField('receipt', ['auto_increment_prefix' => 'R']),
        ['id' => 'payer', 'type' => 'text', 'name' => 'Payer'],
    ]]);

    // Bulk send and the signing API create responses from these values directly.
    expect(\App\Service\Forms\FormPrefillSanitizer::clean($form, ['receipt' => 'R100', 'payer' => 'Dana']))
        ->toBe(['payer' => 'Dana']);
});

it('numbers a new response itself, whatever value was sent for the field', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [autoNumberedField('receipt', ['auto_increment_prefix' => 'R-', 'auto_increment_min_digits' => 3])],
    ]);

    foreach (['7', 'R-001'] as $sent) {
        $this->postJson(route('forms.answer', $form->slug), [
            'receipt' => $sent,
            'expected_form_revision' => $form->definition_revision,
        ])->assertSuccessful();
    }

    expect($form->submissions()->orderBy('id')->pluck('data')->pluck('receipt')->all())
        ->toBe(['R-001', 'R-002']);
});

it('does not allocate auto-increment ids for partial submissions until completion', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $nameField = '384172a5-7815-43f1-b865-bb6300a77c48';
    $autoIncrementField = 'f68c5823-588f-43a4-93dd-66553e4b6feb';
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true,
        'properties' => [
            [
                'id' => $nameField,
                'type' => 'text',
                'name' => 'Name',
                'required' => false,
            ],
            [
                'id' => $autoIncrementField,
                'type' => 'text',
                'name' => 'Ticket ID',
                'hidden' => true,
                'required' => false,
                'generates_auto_increment_id' => true,
            ],
        ],
    ]);

    expect($form->enable_partial_submissions)->toBeTrue()
        ->and($form->hasFeature('partial_submissions'))->toBeTrue()
        ->and($form->hasFeature('generated_ids'))->toBeTrue();
    $partialResponse = $this->postJson(route('forms.answer', $form->slug), [
        $nameField => 'Draft',
        'is_partial' => true,
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $submission = $form->submissions()->first();
    expect($submission->status)->toBe(FormSubmission::STATUS_PARTIAL)
        ->and($submission->data)->not->toHaveKey($autoIncrementField)
        ->and($form->fresh()->auto_increment_sequence)->toBe(0);
    expect(Str::isUuid($partialResponse->json('submission_hash')))->toBeTrue()
        ->and($partialResponse->json('submission_revision'))->toBe($submission->submission_revision);

    $this->postJson(route('forms.answer', $form->slug), [
        $nameField => 'Completed',
        'submission_hash' => $partialResponse->json('submission_hash'),
        'expected_form_revision' => $form->definition_revision,
        'expected_submission_revision' => $partialResponse->json('submission_revision'),
    ])->assertSuccessful();

    $submission->refresh();
    expect($submission->status)->toBe(FormSubmission::STATUS_COMPLETED)
        ->and($submission->data[$autoIncrementField])->toBe('1')
        ->and($form->fresh()->auto_increment_sequence)->toBe(1);
});

it('preserves existing auto-increment ids when editing completed submissions', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $nameField = 'dc4b72dc-3812-4ed8-aaba-9ef95b6b6cde';
    $autoIncrementField = 'c30a87b8-bc32-4215-9ec0-5d8f5f823e04';
    $form = $this->createForm($user, $workspace, [
        'editable_submissions' => true,
        'properties' => [
            [
                'id' => $nameField,
                'type' => 'text',
                'name' => 'Name',
                'required' => false,
            ],
            [
                'id' => $autoIncrementField,
                'type' => 'text',
                'name' => 'Ticket ID',
                'hidden' => true,
                'required' => false,
                'generates_auto_increment_id' => true,
            ],
        ],
    ]);

    expect($form->editable_submissions)->toBeTrue()
        ->and($form->hasFeature('editable_submissions'))->toBeTrue()
        ->and($form->hasFeature('generated_ids'))->toBeTrue();
    $response = $this->postJson(route('forms.answer', $form->slug), [
        $nameField => 'Original',
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $submission = $form->submissions()->first();
    expect($submission->data[$autoIncrementField])->toBe('1');
    expect(Str::isUuid($response->json('submission_id')))->toBeTrue()
        ->and($response->json('submission_revision'))->toBe($submission->submission_revision);

    // Sending another number with the edit does not renumber the response.
    $this->postJson(route('forms.answer', $form->slug), [
        $nameField => 'Edited',
        $autoIncrementField => '99',
        'submission_id' => $response->json('submission_id'),
        'expected_form_revision' => $form->definition_revision,
        'expected_submission_revision' => $response->json('submission_revision'),
    ])->assertSuccessful();

    $submission->refresh();
    expect($submission->data[$nameField])->toBe('Edited')
        ->and($submission->data[$autoIncrementField])->toBe('1')
        ->and($form->fresh()->auto_increment_sequence)->toBe(1);
});
