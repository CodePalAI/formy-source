<?php

use App\Exports\FormSubmissionExport;
use App\Http\Resources\FormSubmissionResource;
use App\Integrations\Handlers\AbstractIntegrationHandler;
use App\Models\Forms\Form;
use App\Models\Workspace;
use App\Service\Forms\FormSubmissionFormatter;

/**
 * Phase 1 — Submission seams audit.
 *
 * Computed values must propagate verbatim from `submissionData` into:
 *   1. `FormSubmissionFormatter::getCleanKeyValue()`  (CSV/email/legacy paths)
 *   2. `FormSubmissionFormatter::getFieldsWithValue()` (email + webhook)
 *   3. `AbstractIntegrationHandler::formatWebhookData()` (every integration)
 *   4. `FormSubmissionExport`                           (CSV/Excel column)
 *   5. `FormSubmissionResource`                        (API resource)
 *
 * The backend is authoritative; these tests pin that contract so a future
 * refactor cannot silently drop computed columns from any consumer.
 */

function makeFormWithComputedField(): Form
{
    $form = new Form();
    $form->id = 0;
    $form->title = 'Quote';
    $form->slug = 'quote';
    $form->properties = [
        ['id' => 'subtotal', 'name' => 'Subtotal', 'type' => 'number'],
        ['id' => 'tax', 'name' => 'Tax', 'type' => 'number'],
        ['id' => 'total', 'name' => 'Total', 'type' => 'computed', 'formula' => '{subtotal} + {tax}'],
    ];
    $form->removed_properties = [];
    $form->is_pro = false;
    $form->editable_submissions = false;
    $form->setRelation('workspace', new Workspace(['settings' => []]));
    return $form;
}

it('emits computed values through getFieldsWithValue', function () {
    $form = makeFormWithComputedField();
    $data = ['subtotal' => 17, 'tax' => 3, 'total' => 20.0];

    $fields = (new FormSubmissionFormatter($form, $data))
        ->showHiddenFields()
        ->getFieldsWithValue();

    $totalField = collect($fields)->firstWhere('id', 'total');
    expect($totalField)->not->toBeNull()
        ->and($totalField['value'])->toBe(20.0)
        ->and($totalField['type'])->toBe('computed');
});

it('purifies rich text returned by getFieldsWithValue', function () {
    $form = makeFormWithComputedField();
    $form->properties = [
        ['id' => 'rich', 'name' => 'Rich', 'type' => 'rich_text'],
    ];

    $fields = (new FormSubmissionFormatter($form, [
        'rich' => '<p onclick="alert(1)"><script>alert(1)</script><strong>Safe</strong></p>',
    ]))->getFieldsWithValue();

    expect($fields[0]['value'])->not->toContain('<script')
        ->not->toContain('onclick')
        ->toContain('<strong>Safe</strong>')
        ->and($fields[0]['value_is_html'])->toBeTrue();
});

it('emits computed values through getCleanKeyValue', function () {
    $form = makeFormWithComputedField();
    $data = ['subtotal' => 17, 'tax' => 3, 'total' => 20.0];

    $clean = (new FormSubmissionFormatter($form, $data))
        ->showHiddenFields()
        ->getCleanKeyValue();

    $totalKey = collect(array_keys($clean))->first(fn ($k) => str_starts_with($k, 'Total '));
    expect($totalKey)->not->toBeNull()
        ->and($clean[$totalKey])->toBe(20.0);
});

it('includes computed values in webhook payload', function () {
    $form = makeFormWithComputedField();
    $data = ['subtotal' => 17, 'tax' => 3, 'total' => 20.0];

    $payload = AbstractIntegrationHandler::formatWebhookData($form, $data);

    expect($payload['data'])->toHaveKey('total')
        ->and($payload['data']['total']['value'])->toBe(20.0)
        ->and($payload['data']['total']['type'])->toBe('computed')
        ->and($payload['submission'])->toHaveKey('Total')
        ->and($payload['submission']['Total'])->toBe(20.0);
});

it('includes computed values in CSV export rows', function () {
    $form = makeFormWithComputedField();
    $rows = [
        (new FormSubmissionFormatter($form, ['subtotal' => 17, 'tax' => 3, 'total' => 20.0]))
            ->outputStringsOnly()
            ->showHiddenFields()
            ->getCleanKeyValue(),
    ];

    $export = new FormSubmissionExport($rows);
    $headings = $export->headings();
    $values = $export->array();

    expect($headings)->toContain('Total')
        ->and($values[0][array_search('Total', $headings, true)])->toBe(20.0);
});

it('includes computed values in submission resource data', function () {
    $form = makeFormWithComputedField();

    $submission = new \App\Models\Forms\FormSubmission();
    $submission->id = 1;
    $submission->form_id = 0;
    $submission->data = ['subtotal' => 17, 'tax' => 3, 'total' => 20.0];
    $submission->completion_time = 5;
    $submission->setRelation('form', $form);

    $resource = (new FormSubmissionResource($submission))->publiclyAccessed();
    $array = $resource->toArray(request());

    expect($array['data'])->toHaveKey('total')
        ->and((float) $array['data']['total'])->toBe(20.0)
        ->and($array)->not->toHaveKeys(['etag', 'submission_revision', 'form_revision'])
        ->and($submission->public_id)->toBeNull();
});

it('emits zero computed value as canonical 0 in webhook payload', function () {
    // Defensive: make sure a successfully computed 0 is not dropped as
    // "empty" by any downstream consumer.
    $form = makeFormWithComputedField();
    $properties = $form->properties;
    $properties[2]['formula'] = '{subtotal} - {tax}';
    $form->properties = $properties;
    $data = ['subtotal' => 5, 'tax' => 5, 'total' => 0.0];

    $payload = AbstractIntegrationHandler::formatWebhookData($form, $data);

    expect($payload['data'])->toHaveKey('total')
        ->and($payload['data']['total']['value'])->toBe(0.0);
});

/**
 * `display_template` lets an author render "Total: 120 ₪" instead of a bare
 * 120. It was applied on the live form and in the submissions table but not in
 * the CSV/email/PDF paths, because those gated on `isTimeDifferenceField` —
 * so the same submission read differently depending on where you looked at it.
 */
function makeFormWithTemplatedComputedField(): Form
{
    $form = makeFormWithComputedField();
    $properties = $form->properties;
    $properties[2]['mode'] = 'number';
    $properties[2]['display_template'] = 'Total: {value} ₪';
    $form->properties = $properties;

    return $form;
}

it('applies display_template to a number-mode field in getCleanKeyValue', function () {
    $clean = (new FormSubmissionFormatter(makeFormWithTemplatedComputedField(), [
        'subtotal' => 100,
        'tax' => 20,
        'total' => 120.0,
    ]))->showHiddenFields()->getCleanKeyValue();

    $totalKey = collect(array_keys($clean))->first(fn ($k) => str_starts_with($k, 'Total '));
    expect($clean[$totalKey])->toBe('Total: 120 ₪');
});

it('applies display_template to a number-mode field in getFieldsWithValue', function () {
    $fields = (new FormSubmissionFormatter(makeFormWithTemplatedComputedField(), [
        'subtotal' => 100,
        'tax' => 20,
        'total' => 120.0,
    ]))->showHiddenFields()->getFieldsWithValue();

    expect(collect($fields)->firstWhere('id', 'total')['value'])->toBe('Total: 120 ₪');
});

it('leaves a number-mode field without a template as a raw value', function () {
    // Humanizing every computed value would turn a plain number into a string
    // and break the numeric columns that consumers already rely on.
    $fields = (new FormSubmissionFormatter(makeFormWithComputedField(), [
        'subtotal' => 100,
        'tax' => 20,
        'total' => 120.0,
    ]))->showHiddenFields()->getFieldsWithValue();

    expect(collect($fields)->firstWhere('id', 'total')['value'])->toBe(120.0);
});
