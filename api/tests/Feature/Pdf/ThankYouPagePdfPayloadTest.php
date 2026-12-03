<?php

declare(strict_types=1);

/*
| Formy PDF feature — Phase 2 thank-you payload test.
|
| `ThankYouPagePdfPayload::buildPayload` is consumed by
| `PublicFormController::answer()` to enrich the submission response
| with `pdf_url` / `pdf_expires_in` when the form has opted into the
| respondent-side download button via `pdf_settings.show_on_thank_you`.
| The helper must:
|   - return [] when the master config gate is off,
|   - return [] when per-form settings are off,
|   - return [] when there is no submission ID,
|   - return [] when the submission record cannot be found,
|   - mint a temporary signed URL with `pdf_expires_in` honouring the
|     configured TTL (clamped between 60 and 3600 seconds).
*/

use App\Services\Pdf\ThankYouPagePdfPayload;

beforeEach(function () {
    config([
        'pdf.enabled' => true,
        'pdf.thank_you_url_ttl_seconds' => 600,
    ]);
});

function makeFormForThankYou(?array $pdfSettings, ?int $formId = 8888): \App\Models\Forms\Form
{
    $form = Mockery::mock(\App\Models\Forms\Form::class)->makePartial();
    $form->shouldReceive('getAttribute')->with('id')->andReturn($formId);
    $form->shouldReceive('getAttribute')->with('pdf_settings')->andReturn($pdfSettings);
    $form->id = $formId;
    $form->pdf_settings = $pdfSettings;
    return $form;
}

it('returns empty when the master config gate is off', function () {
    config(['pdf.enabled' => false]);
    $form = makeFormForThankYou(['enabled' => true, 'show_on_thank_you' => true]);

    expect(ThankYouPagePdfPayload::buildPayload($form, 1))->toBe([]);
});

it('returns empty when pdf_settings.enabled is off', function () {
    $form = makeFormForThankYou(['enabled' => false, 'show_on_thank_you' => true]);

    expect(ThankYouPagePdfPayload::buildPayload($form, 1))->toBe([]);
});

it('returns empty when show_on_thank_you is off', function () {
    $form = makeFormForThankYou(['enabled' => true, 'show_on_thank_you' => false]);

    expect(ThankYouPagePdfPayload::buildPayload($form, 1))->toBe([]);
});

it('returns empty when no submission id is supplied', function () {
    $form = makeFormForThankYou(['enabled' => true, 'show_on_thank_you' => true]);

    expect(ThankYouPagePdfPayload::buildPayload($form, null))->toBe([]);
    expect(ThankYouPagePdfPayload::buildPayload($form, 0))->toBe([]);
});

it('returns empty when the submission record is missing', function () {
    $form = makeFormForThankYou(['enabled' => true, 'show_on_thank_you' => true]);

    expect(ThankYouPagePdfPayload::buildPayload($form, 999999999))->toBe([]);
});

it('mints a signed url and exposes pdf_expires_in', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $form->pdf_settings = ['enabled' => true, 'show_on_thank_you' => true];
    $form->save();

    $submission = $form->submissions()->create();

    $payload = ThankYouPagePdfPayload::buildPayload($form, $submission->id);

    expect($payload)->toHaveKeys(['pdf_url', 'pdf_expires_in']);
    expect($payload['pdf_expires_in'])->toBe(600);
    expect($payload['pdf_url'])->toBeString();
    expect($payload['pdf_url'])->toContain('signature=');
    expect($payload['pdf_url'])->toContain('expires=');
});

it('clamps configured TTL into the [60, 3600] window', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $form->pdf_settings = ['enabled' => true, 'show_on_thank_you' => true];
    $form->save();

    $submission = $form->submissions()->create();

    config(['pdf.thank_you_url_ttl_seconds' => 5]);
    expect(ThankYouPagePdfPayload::buildPayload($form, $submission->id)['pdf_expires_in'])->toBe(60);

    config(['pdf.thank_you_url_ttl_seconds' => 999999]);
    expect(ThankYouPagePdfPayload::buildPayload($form, $submission->id)['pdf_expires_in'])->toBe(3600);
});
