<?php

use App\Service\Forms\RepeaterSchema;
use App\Service\Forms\RepeaterSnapshot;
use Illuminate\Support\Facades\Queue;

function computedInvoiceProperties(): array
{
    return [
        ['id' => 'invoice_date', 'name' => 'תאריך החשבונית', 'type' => 'date', 'with_time' => true],
        ['id' => 'month', 'name' => 'חודש', 'type' => 'computed', 'mode' => 'date_part', 'date_part' => 'month', 'date_field' => 'invoice_date', 'formula' => 'MONTH({invoice_date})'],
        ['id' => 'invoice_total', 'name' => 'סכום החשבונית', 'type' => 'number'],
        ['id' => 'invoice_report', 'name' => 'סכום לדוח', 'type' => 'computed', 'hidden' => true, 'formula' => '-{invoice_total}'],
        [
            'id' => 'lines', 'name' => 'סעיפים תקציביים', 'type' => 'repeater',
            'total_field' => 'amount', 'total_must_equal' => 'invoice_total',
            'repeater' => ['fields' => [
                ['id' => 'category', 'name' => 'סעיף', 'type' => 'select', 'select' => ['options' => [['name' => 'א'], ['name' => 'ב']]]],
                ['id' => 'amount', 'name' => 'סכום', 'type' => 'number', 'required' => true],
                ['id' => 'report', 'name' => 'סכום לדוח', 'type' => 'computed', 'formula' => '-{amount}', 'hidden' => true, 'required' => true],
                ['id' => 'row_month', 'name' => 'חודש הפריט', 'type' => 'computed', 'formula' => 'MONTH({invoice_date})', 'hidden' => true],
            ]],
        ],
    ];
}

function invoiceAnswers(array $overrides = []): array
{
    return array_replace([
        'invoice_date' => '2026-03-01T00:01:00+03:00',
        'invoice_total' => 300,
        'month' => 999,
        'lines' => [
            ['category' => 'א', 'amount' => 100, 'report' => 999, 'row_month' => 999],
            ['category' => 'ב', 'amount' => 200, 'report' => 999, 'row_month' => 999],
            ['category' => null, 'amount' => null, 'report' => 999, 'row_month' => 999],
        ],
    ], $overrides);
}

beforeEach(function () {
    config(['formy.computed_fields' => true, 'formy.repeatable_groups.enabled' => true]);
    Queue::fake();
    $user = $this->createUserOnTier('pro');
    $this->actingAsUser($user);
    $workspace = $this->createUserWorkspace($user);
    $this->invoiceForm = $this->createForm($user, $workspace, [
        'properties' => computedInvoiceProperties(),
        'editable_submissions' => true,
    ]);
});

it('saves and reloads real nested computations alongside legacy select catalogs', function () {
    $form = $this->invoiceForm;
    $this->putJson(route('open.forms.update', $form), array_replace(formDefinitionWriteData($form), ['properties' => computedInvoiceProperties()]))
        ->assertSuccessful();
    $group = collect($form->fresh()->properties)->firstWhere('id', 'lines');
    expect($group['repeater']['fields'][0]['select']['options'][0])->toMatchArray(['id' => 'א', 'name' => 'א'])
        ->and($group['repeater']['fields'][2])->toMatchArray(['type' => 'computed', 'formula' => '-{amount}', 'hidden' => true]);
});

it('normalizes overnight settings against the actual sibling date types', function () {
    $form = $this->invoiceForm;
    $properties = computedInvoiceProperties();
    $properties[4]['repeater']['fields'] = [
        ['id' => 'start', 'name' => 'כניסה', 'type' => 'date', 'time_only' => true],
        ['id' => 'end', 'name' => 'יציאה', 'type' => 'date', 'time_only' => true],
        ['id' => 'duration', 'name' => 'משך', 'type' => 'computed', 'mode' => 'time_difference', 'formula' => '{end} - {start}', 'from_field' => 'start', 'to_field' => 'end', 'negative_behavior' => 'overnight'],
    ];
    $properties[4]['total_field'] = null;
    $properties[4]['total_must_equal'] = null;
    $this->putJson(route('open.forms.update', $form), array_replace(formDefinitionWriteData($form), ['properties' => $properties]))->assertSuccessful();
    expect($form->fresh()->properties[4]['repeater']['fields'][2]['negative_behavior'])->toBe('overnight');
    $properties[4]['repeater']['fields'][1]['time_only'] = false;
    $this->putJson(route('open.forms.update', $form), array_replace(formDefinitionWriteData($form->fresh()), ['properties' => $properties]))->assertSuccessful();
    expect($form->fresh()->properties[4]['repeater']['fields'][2]['negative_behavior'])->toBe('text');
});

it('stores authoritative negative item values and the entered-calendar month while compacting blank rows', function () {
    $form = $this->invoiceForm;
    $this->postJson(route('forms.answer', $form->slug), invoiceAnswers() + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();
    $submission = $form->submissions()->firstOrFail();
    expect((float) $submission->data['month'])->toBe(3.0)
        ->and($submission->data['lines'])->toHaveCount(2)
        ->and(array_map(fn ($entry) => (float) $entry['report'], $submission->data['lines']))->toBe([-100.0, -200.0])
        ->and(array_map(fn ($entry) => (float) $entry['row_month'], $submission->data['lines']))->toBe([3.0, 3.0])
        ->and($submission->meta['computed']['values'])->toHaveKey('lines')
        ->and($submission->meta[RepeaterSnapshot::META_KEY]['groups']['lines']['fields'][2])->toMatchArray(['type' => 'computed', 'hidden' => true]);
});

it('never persists transient row identities when the storage job is called without a form request', function () {
    $job = new \App\Jobs\Form\StoreFormSubmissionJob($this->invoiceForm, invoiceAnswers([
        'lines' => [
            ['amount' => 100, 'report' => 999, RepeaterSchema::ENTRY_INDEX_KEY => 0],
            ['amount' => 200, 'report' => 999, RepeaterSchema::ENTRY_INDEX_KEY => 1],
        ],
    ]));
    $job->handle();
    $submission = $this->invoiceForm->submissions()->findOrFail($job->submissionId);

    expect(array_column($submission->data['lines'], 'report'))->toBe([-100, -200])
        ->and(array_column($submission->data['lines'], RepeaterSchema::ENTRY_INDEX_KEY))->toBe([])
        ->and(array_column($submission->meta['computed']['values']['lines'], RepeaterSchema::ENTRY_INDEX_KEY))->toBe([])
        ->and(array_column($job->getProcessedData()['lines'], RepeaterSchema::ENTRY_INDEX_KEY))->toBe([]);
});

it('validates against computed totals rather than supplied reporting values', function () {
    $properties = computedInvoiceProperties();
    $properties[4]['total_field'] = 'report';
    $properties[4]['total_must_equal'] = 'invoice_report';
    $this->invoiceForm->update(['properties' => $properties]);
    $this->postJson(route('forms.answer', $this->invoiceForm->slug), invoiceAnswers([
        'lines' => [['amount' => 1, 'report' => -300]],
        'invoice_report' => -1,
    ]) + ['expected_form_revision' => $this->invoiceForm->definition_revision])->assertUnprocessable()->assertJsonValidationErrors('lines');
    expect($this->invoiceForm->submissions()->count())->toBe(0);
});

it('returns the exact cell path for editable child validation failures', function () {
    $this->postJson(route('forms.answer', $this->invoiceForm->slug), invoiceAnswers([
        'lines' => [['category' => 'א', 'amount' => 'not-a-number']],
    ]) + ['expected_form_revision' => $this->invoiceForm->definition_revision])->assertUnprocessable()->assertJsonValidationErrors('lines.0.amount');
});

it('applies the shared payment-card prohibition inside item lists including autosaved drafts', function (string $type, bool $partial, bool $hidden) {
    $groupId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    $this->invoiceForm->update([
        'enable_partial_submissions' => true,
        'properties' => [[
            'id' => $groupId, 'name' => 'פריטים', 'type' => 'repeater',
            'repeater' => ['fields' => [
                ['id' => 'answer', 'name' => 'פרט', 'type' => $type, 'hidden' => $hidden, 'prefill' => $hidden ? '4242424242424242' : null],
                ['id' => 'note', 'name' => 'הערה', 'type' => 'text'],
            ]],
        ]],
    ]);

    $this->postJson(route('forms.answer', $this->invoiceForm->slug), [
        $groupId => [['answer' => $hidden ? null : '4242424242424242', 'note' => 'פריט ראשון']],
        'is_partial' => $partial,
        'expected_form_revision' => $this->invoiceForm->definition_revision,
    ])->assertUnprocessable()->assertJsonValidationErrors($groupId . '.0.answer');

    expect($this->invoiceForm->submissions()->count())->toBe(0);
})->with(['text', 'number'])->with([false, true])->with([false, true]);

it('updates saved child computations and clears month results when their date is cleared', function () {
    $form = $this->invoiceForm;
    $this->postJson(route('forms.answer', $form->slug), invoiceAnswers() + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();
    $submission = $form->submissions()->firstOrFail();
    $snapshot = $submission->meta[RepeaterSnapshot::META_KEY];
    $this->putJson(route('open.forms.submissions.update', ['form' => $form, 'submission_id' => $submission->id]), invoiceAnswers([
        'invoice_date' => null, 'month' => 3, 'invoice_total' => 75,
        'lines' => [['category' => 'ב', 'amount' => 75, 'report' => -300, 'row_month' => 3]],
    ]) + ['expected_form_revision' => $form->definition_revision, 'expected_submission_revision' => $submission->submission_revision])->assertSuccessful();
    $submission->refresh();
    expect($form->submissions()->count())->toBe(1)
        ->and($submission->data['month'])->toBeNull()
        ->and($submission->data['lines'][0]['row_month'])->toBeNull()
        ->and((float) $submission->data['lines'][0]['report'])->toBe(-75.0)
        ->and($submission->meta[RepeaterSnapshot::META_KEY])->toBe($snapshot);
});

it('recomputes public editable responses without creating another submission', function () {
    $form = $this->invoiceForm;
    $response = $this->postJson(route('forms.answer', $form->slug), invoiceAnswers() + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();
    $this->actingAsGuest();
    $this->postJson(route('forms.answer', $form->slug), invoiceAnswers([
        'submission_id' => $response->json('submission_id'),
        'expected_submission_revision' => $response->json('submission_revision'),
        'invoice_date' => '2026-12-31T23:59:59-08:00', 'invoice_total' => 10,
        'lines' => [['amount' => 10, 'report' => 500]],
    ]) + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();
    $submission = $form->submissions()->firstOrFail();
    expect($form->submissions()->count())->toBe(1)
        ->and((float) $submission->data['month'])->toBe(12.0)
        ->and((float) $submission->data['lines'][0]['report'])->toBe(-10.0);
});

it('does not trust cyclic or removed dependencies from stale saved payloads', function () {
    $properties = computedInvoiceProperties();
    $properties[4]['repeater']['fields'][2]['formula'] = '{row_month}';
    $properties[4]['repeater']['fields'][3]['formula'] = '{report}';
    $this->invoiceForm->update(['properties' => $properties]);
    $this->postJson(route('forms.answer', $this->invoiceForm->slug), invoiceAnswers() + ['expected_form_revision' => $this->invoiceForm->definition_revision])->assertSuccessful();
    $entry = $this->invoiceForm->submissions()->firstOrFail()->data['lines'][0];
    expect($entry['report'])->toBeNull()->and($entry['row_month'])->toBeNull();

    $properties[4]['repeater']['fields'][2]['formula'] = '-{deleted_amount}';
    $this->invoiceForm->update(['properties' => $properties]);
    $this->postJson(route('forms.answer', $this->invoiceForm->slug), invoiceAnswers(['deleted_amount' => 123]) + ['expected_form_revision' => $this->invoiceForm->definition_revision])->assertSuccessful();
    expect($this->invoiceForm->submissions()->latest('id')->firstOrFail()->data['lines'][0]['report'])->toBeNull();
});

it('refuses unavailable calculated totals rather than calling them balanced', function () {
    $properties = computedInvoiceProperties();
    $properties[4]['repeater']['fields'][2]['formula'] = '-{removed}';
    $properties[4]['total_field'] = 'report';
    $properties[4]['total_must_equal'] = 'invoice_report';
    $this->invoiceForm->update(['properties' => $properties]);
    $this->postJson(route('forms.answer', $this->invoiceForm->slug), invoiceAnswers() + ['expected_form_revision' => $this->invoiceForm->definition_revision])
        ->assertUnprocessable()->assertJsonValidationErrors('lines.0.report');
});

it('preserves trusted archived values when editing after deleting or reordering rows', function () {
    $form = $this->invoiceForm;
    $this->postJson(route('forms.answer', $form->slug), invoiceAnswers() + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();
    $submission = $form->submissions()->firstOrFail();
    $properties = computedInvoiceProperties();
    $properties[4]['repeater']['fields'] = array_values(array_filter($properties[4]['repeater']['fields'], fn ($field) => $field['id'] !== 'report'));
    $this->putJson(route('open.forms.update', $form), array_replace(formDefinitionWriteData($form), ['properties' => $properties]))->assertSuccessful();
    $form->refresh();
    $this->putJson(route('open.forms.submissions.update', ['form' => $form, 'submission_id' => $submission->id]), invoiceAnswers([
        'invoice_total' => 75,
        'lines' => [
            ['category' => 'ב', 'amount' => 50, 'report' => 999999, RepeaterSchema::ENTRY_INDEX_KEY => 1],
            ['category' => 'א', 'amount' => 25],
        ],
    ]) + ['expected_form_revision' => $form->definition_revision, 'expected_submission_revision' => $submission->submission_revision])->assertSuccessful();
    $entries = $submission->refresh()->data['lines'];
    expect((float) $entries[0]['report'])->toBe(-200.0)
        ->and($entries[0])->not->toHaveKey(RepeaterSchema::ENTRY_INDEX_KEY)
        ->and($entries[1])->not->toHaveKey('report');

    $this->postJson(route('forms.answer', $form->slug), invoiceAnswers([
        'invoice_total' => 1,
        'lines' => [['amount' => 1, 'report' => 999, RepeaterSchema::ENTRY_INDEX_KEY => 1]],
    ]) + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();
    expect($form->submissions()->latest('id')->firstOrFail()->data['lines'][0])->not->toHaveKey('report');
});

it('can clear the last optional item after its calculated reporting field is archived', function (string $editMode) {
    $form = $this->invoiceForm;
    $properties = computedInvoiceProperties();
    $properties[4]['required'] = false;
    $properties[4]['total_field'] = null;
    $properties[4]['total_must_equal'] = null;
    $form->update(['properties' => $properties]);
    $response = $this->postJson(route('forms.answer', $form->slug), invoiceAnswers([
        'lines' => [['amount' => 100]],
    ]) + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();
    $submission = $form->submissions()->firstOrFail();
    expect((float) $submission->data['lines'][0]['report'])->toBe(-100.0);

    $properties[4]['repeater']['fields'] = array_values(array_filter(
        $properties[4]['repeater']['fields'],
        fn ($field) => $field['id'] !== 'report',
    ));
    $this->putJson(route('open.forms.update', $form), array_replace(formDefinitionWriteData($form), ['properties' => $properties]))->assertSuccessful();
    $form->refresh();
    expect($form->properties[4]['repeater']['removed_fields'][0])->toMatchArray(['id' => 'report', 'type' => 'computed', 'hidden' => true]);
    $answers = invoiceAnswers([
        'lines' => [['amount' => null, 'report' => -100, RepeaterSchema::ENTRY_INDEX_KEY => 0]],
    ]);
    if ($editMode === 'public') {
        $this->actingAsGuest();
        $this->postJson(route('forms.answer', $form->slug), [
            ...$answers, 'submission_id' => $response->json('submission_id'),
            'expected_submission_revision' => $response->json('submission_revision'),
            'expected_form_revision' => $form->definition_revision,
        ])->assertSuccessful();
    } else {
        $this->putJson(route('open.forms.submissions.update', [
            'form' => $form, 'submission_id' => $submission->id,
        ]), $answers + ['expected_form_revision' => $form->definition_revision, 'expected_submission_revision' => $submission->submission_revision])->assertSuccessful();
    }
    expect($form->submissions()->count())->toBe(1)
        ->and($submission->refresh()->data['lines'])->toBe([]);
})->with(['owner', 'public']);

it('compacts cleared archived-calculation rows before enforcing a reduced entry cap', function () {
    $form = $this->invoiceForm;
    $this->postJson(route('forms.answer', $form->slug), invoiceAnswers() + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();
    $submission = $form->submissions()->firstOrFail();
    $properties = computedInvoiceProperties();
    $properties[4]['max_entries'] = 1;
    $properties[4]['total_field'] = null;
    $properties[4]['total_must_equal'] = null;
    $properties[4]['repeater']['fields'] = array_values(array_filter(
        $properties[4]['repeater']['fields'],
        fn ($field) => $field['id'] !== 'report',
    ));
    $this->putJson(route('open.forms.update', $form), array_replace(formDefinitionWriteData($form), ['properties' => $properties]))->assertSuccessful();
    $form->refresh();
    $this->putJson(route('open.forms.submissions.update', [
        'form' => $form, 'submission_id' => $submission->id,
    ]), invoiceAnswers([
        'lines' => [
            ['amount' => null, RepeaterSchema::ENTRY_INDEX_KEY => 0],
            ['amount' => null, RepeaterSchema::ENTRY_INDEX_KEY => 1],
        ],
    ]) + ['expected_form_revision' => $form->definition_revision, 'expected_submission_revision' => $submission->submission_revision])->assertSuccessful();
    expect($submission->refresh()->data['lines'])->toBe([]);
});

it('preserves archived actual inputs and historical calculations when current inputs are cleared', function () {
    $form = $this->invoiceForm;
    $this->postJson(route('forms.answer', $form->slug), invoiceAnswers() + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();
    $submission = $form->submissions()->firstOrFail();
    $properties = computedInvoiceProperties();
    $properties[4]['total_field'] = null;
    $properties[4]['total_must_equal'] = null;
    $properties[4]['repeater']['fields'][1]['required'] = false;
    $properties[4]['repeater']['fields'] = array_values(array_filter(
        $properties[4]['repeater']['fields'],
        fn ($field) => !in_array($field['id'], ['category', 'report'], true),
    ));
    $this->putJson(route('open.forms.update', $form), array_replace(formDefinitionWriteData($form), ['properties' => $properties]))->assertSuccessful();
    $form->refresh();
    $this->putJson(route('open.forms.submissions.update', [
        'form' => $form, 'submission_id' => $submission->id,
    ]), invoiceAnswers([
        'lines' => [['amount' => null, RepeaterSchema::ENTRY_INDEX_KEY => 0]],
    ]) + ['expected_form_revision' => $form->definition_revision, 'expected_submission_revision' => $submission->submission_revision])->assertSuccessful();
    $entries = $submission->refresh()->data['lines'];
    expect($entries)->toHaveCount(1)
        ->and($entries[0]['category'])->toBe('א')
        ->and((float) $entries[0]['report'])->toBe(-100.0)
        ->and($entries[0])->not->toHaveKey(RepeaterSchema::ENTRY_INDEX_KEY);
});

it('preserves a removed item list and its history while editing remaining answers', function (string $editMode) {
    $form = $this->invoiceForm;
    $response = $this->postJson(route('forms.answer', $form->slug), invoiceAnswers([
        'lines' => [['amount' => 0], ['amount' => 300]],
    ]) + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();
    $submission = $form->submissions()->sole();
    $originalEntries = $submission->data['lines'];
    $originalSnapshot = $submission->meta[RepeaterSnapshot::META_KEY];
    $properties = array_values(array_filter($form->properties, fn ($field) => $field['id'] !== 'lines'));
    $this->putJson(route('open.forms.update', $form), array_replace(formDefinitionWriteData($form), ['properties' => $properties]))->assertSuccessful();
    $form->refresh();
    expect(collect($form->removed_properties)->pluck('id')->all())->toContain('lines');
    $answers = invoiceAnswers(['invoice_total' => 400, 'lines' => [['amount' => 999, 'report' => 999]]]);

    if ($editMode === 'public') {
        $this->actingAsGuest();
        $this->postJson(route('forms.answer', $form->slug), [
            ...$answers, 'submission_id' => $response->json('submission_id'),
            'expected_submission_revision' => $response->json('submission_revision'),
            'expected_form_revision' => $form->definition_revision,
        ])->assertSuccessful();
    } else {
        $this->putJson(route('open.forms.submissions.update', [
            'form' => $form, 'submission_id' => $submission->id,
        ]), $answers + ['expected_form_revision' => $form->definition_revision, 'expected_submission_revision' => $submission->submission_revision])->assertSuccessful();
    }

    expect($submission->refresh()->data['invoice_total'])->toBe(400)
        ->and($submission->data['lines'])->toBe($originalEntries)
        ->and($submission->meta[RepeaterSnapshot::META_KEY])->toBe($originalSnapshot);

    $this->postJson(route('forms.answer', $form->slug), $answers + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();
    $newSubmission = $form->submissions()->latest('id')->firstOrFail();
    expect($form->submissions()->count())->toBe(2)
        ->and($newSubmission->data)->not->toHaveKey('lines')
        ->and($newSubmission->meta ?? [])->not->toHaveKey(RepeaterSnapshot::META_KEY);
})->with(['owner', 'public']);

it('still rejects unknown empty cells in an otherwise cleared row', function () {
    $this->postJson(route('forms.answer', $this->invoiceForm->slug), invoiceAnswers([
        'lines' => [['amount' => null, 'unknown' => null, RepeaterSchema::ENTRY_INDEX_KEY => 0]],
    ]) + ['expected_form_revision' => $this->invoiceForm->definition_revision])->assertUnprocessable()->assertJsonValidationErrors('lines');
    expect($this->invoiceForm->submissions()->count())->toBe(0);
});

it('rejects unknown cells even when a client supplies an archived row identity', function () {
    $this->postJson(route('forms.answer', $this->invoiceForm->slug), invoiceAnswers([
        'lines' => [['amount' => 300, 'unknown' => 4, RepeaterSchema::ENTRY_INDEX_KEY => 0]],
    ]) + ['expected_form_revision' => $this->invoiceForm->definition_revision])->assertUnprocessable()->assertJsonValidationErrors('lines');
});

it('stores no calculated answer for malformed operand placement at either scope', function () {
    $properties = computedInvoiceProperties();
    $properties[3]['formula'] = '{invoice_total}(2)+';
    $properties[4]['repeater']['fields'][2]['formula'] = '{amount}(2)+';
    $this->invoiceForm->update(['properties' => $properties]);

    $this->postJson(route('forms.answer', $this->invoiceForm->slug), invoiceAnswers() + ['expected_form_revision' => $this->invoiceForm->definition_revision])->assertSuccessful();

    $submission = $this->invoiceForm->submissions()->sole();
    expect($submission->data['invoice_report'])->toBeNull()
        ->and(array_column($submission->data['lines'], 'report'))->toBe([null, null])
        ->and($submission->data['month'])->toBe(3);
});

it('enforces the total repeated-cell budget across independently valid groups', function () {
    $groups = array_map(fn ($id) => [
        'id' => $id, 'type' => 'repeater', 'name' => $id, 'max_entries' => 100,
        'repeater' => ['fields' => array_map(fn ($i) => ['id' => 'field' . $i, 'name' => 'שדה ' . $i, 'type' => 'number'], range(1, 6))],
    ], ['first', 'second']);
    $this->invoiceForm->update(['properties' => $groups]);
    $this->postJson(route('forms.answer', $this->invoiceForm->slug), [
        'first' => array_fill(0, 100, ['field1' => 1]),
        'second' => array_fill(0, 100, ['field1' => 1]),
        'expected_form_revision' => $this->invoiceForm->definition_revision,
    ])->assertUnprocessable()->assertJsonValidationErrors('second');
    expect($this->invoiceForm->submissions()->count())->toBe(0);
});

it('compacts blank entries before the global computation and submission cell budgets', function (bool $partial) {
    $groups = array_map(fn ($id) => [
        'id' => $id, 'type' => 'repeater', 'name' => 'פריטים', 'max_entries' => 100,
        'repeater' => ['fields' => [
            ...array_map(fn ($i) => ['id' => 'field' . $i, 'name' => 'שדה ' . $i, 'type' => 'number'], range(1, 9)),
            ['id' => 'report', 'name' => 'סכום לדוח', 'type' => 'computed', 'formula' => '-{field1}', 'hidden' => true],
        ]],
    ], ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb']);
    $this->invoiceForm->update(['properties' => $groups, 'enable_partial_submissions' => true]);
    $filled = array_fill(0, 50, ['field1' => 5]);
    $filled[0]['field1'] = 0;
    $blank = array_fill(0, 50, ['field1' => null, 'report' => 999, RepeaterSchema::ENTRY_INDEX_KEY => 0]);
    $answers = array_fill_keys(array_column($groups, 'id'), [...$filled, ...$blank]);

    $this->postJson(route('forms.answer', $this->invoiceForm->slug), [
        ...$answers, 'is_partial' => $partial, 'expected_form_revision' => $this->invoiceForm->definition_revision,
    ])->assertSuccessful();

    $submission = $this->invoiceForm->submissions()->sole();
    foreach ($groups as $group) {
        expect($submission->data[$group['id']])->toHaveCount(50)
            ->and($submission->data[$group['id']][0]['report'])->toBe(0)
            ->and($submission->data[$group['id']][1]['report'])->toBe(-5);
    }
})->with([false, true]);
