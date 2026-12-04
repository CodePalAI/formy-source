<?php

use App\Service\Forms\FormSubmissionFormatter;

/**
 * A `url` field with `file_upload` collects a file, not a link. The answer that
 * reaches storage is a stored file name written by the same `storeFile()` path
 * a `files` field uses, so every consumer that turns a file name into a
 * downloadable link has to recognise it — otherwise the export, the Google
 * Sheets row and the notification email all carry a bare `abc123_invoice.pdf`
 * that nobody can open, and the form owner has no way to tell the file was
 * never delivered.
 */
function uploadUrlForm($test)
{
    $user = $test->actingAsUser();
    $workspace = $test->createUserWorkspace($user);

    return $test->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'invoice',
                'name' => 'Invoice',
                'type' => 'url',
                'file_upload' => true,
            ],
            [
                'id' => 'homepage',
                'name' => 'Homepage',
                'type' => 'url',
            ],
        ],
    ]);
}

it('links an upload collected through a url field in the flat export', function () {
    $form = uploadUrlForm($this);

    $values = (new FormSubmissionFormatter($form, [
        'invoice' => ['abc123_invoice.pdf'],
        'homepage' => 'https://example.test',
    ]))->outputStringsOnly()->getCleanKeyValue();

    expect($values['Invoice (invoice)'])->toContain('/submissions/file/');
    expect($values['Invoice (invoice)'])->not->toBe('abc123_invoice.pdf');
    // A url field that is not collecting files is still just a link.
    expect($values['Homepage (homepage)'])->toBe('https://example.test');
});

it('signs the link for an upload collected through a url field', function () {
    $form = uploadUrlForm($this);

    $values = (new FormSubmissionFormatter($form, [
        'invoice' => ['abc123_invoice.pdf'],
    ]))->outputStringsOnly()->useSignedUrlForFiles()->getCleanKeyValue();

    expect($values['Invoice (invoice)'])->toContain('signature=');
});

it('links an upload collected through a url field in the notification body', function () {
    $form = uploadUrlForm($this);

    $fields = collect((new FormSubmissionFormatter($form, [
        'invoice' => ['abc123_invoice.pdf'],
        'homepage' => 'https://example.test',
    ]))->outputStringsOnly()->getFieldsWithValue())->keyBy('name');

    expect($fields['Invoice']['value'])->toContain('/submissions/file/');
    expect($fields['Invoice']['email_data'][0]['file_name'])->toBe('abc123_invoice.pdf');
    expect($fields['Invoice']['email_data'][0]['signed_url'])->toContain('/submissions/file/');
});

it('does not treat an upload url field as a plain link when links are enabled', function () {
    $form = uploadUrlForm($this);

    $fields = collect((new FormSubmissionFormatter($form, [
        'invoice' => ['abc123_invoice.pdf'],
    ]))->outputStringsOnly()->createLinks()->getFieldsWithValue())->keyBy('name');

    // The plain-url branch runs first in the chain; without a guard it would
    // swallow the file field and render the bare stored name as the href.
    expect($fields['Invoice']['value'])->toContain('/submissions/file/');
    expect($fields['Invoice']['value'])->not->toContain('href="abc123_invoice.pdf"');
});

it('hands the dashboard a signed file link for a url-field upload', function () {
    $form = uploadUrlForm($this);

    $submission = $form->submissions()->create([
        'data' => [
            'invoice' => ['abc123_invoice.pdf'],
            'homepage' => 'https://example.test',
        ],
        'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED,
    ]);

    $payload = (new \App\Http\Resources\FormSubmissionResource($submission))
        ->toArray(request());

    // The cell renderer reads `{ file_url, file_name }`; a bare stored name
    // reached it as an `<a href>` pointing nowhere.
    expect($payload['data']['invoice'][0]['file_name'])->toBe('abc123_invoice.pdf');
    expect($payload['data']['invoice'][0]['file_url'])->toContain('/submissions/file/');
    expect($payload['data']['invoice'][0]['file_url'])->toContain('signature=');
    // A url field that collects links is still delivered verbatim.
    expect($payload['data']['homepage'])->toBe('https://example.test');
});

it('signs the summary values for a url field that collects files', function () {
    $form = uploadUrlForm($this);

    $form->submissions()->create([
        'data' => ['invoice' => ['abc123_invoice.pdf']],
        'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED,
    ]);

    $summary = app(\App\Service\Forms\FormSummaryService::class)->generateSummary($form);
    $invoice = collect($summary['fields'])->firstWhere('id', 'invoice');

    // Listed as bare text, the analytics panel showed a file name nobody could
    // open — beside a `files` field on the same form that linked correctly.
    expect($invoice['summary_type'])->toBe('text_list');
    expect($invoice['carries_uploads'])->toBeTrue();
    expect($invoice['data']['values'][0]['value'])->toContain('/submissions/file/');
    expect($invoice['data']['values'][0]['value'])->toContain('signature=');
});

it('leaves a plain url field unsigned in the summary', function () {
    $form = uploadUrlForm($this);

    $form->submissions()->create([
        'data' => ['homepage' => 'https://example.test'],
        'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED,
    ]);

    $summary = app(\App\Service\Forms\FormSummaryService::class)->generateSummary($form);
    $homepage = collect($summary['fields'])->firstWhere('id', 'homepage');

    expect($homepage['carries_uploads'])->toBeFalse();
    expect($homepage['data']['values'][0]['value'])->toBe('https://example.test');
});
