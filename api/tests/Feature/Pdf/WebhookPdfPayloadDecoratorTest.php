<?php

declare(strict_types=1);

/*
| Formy PDF feature — Phase 2 webhook payload decorator test.
|
| The decorator appends `pdf_url` / `pdf_base64` to the upstream
| `formatWebhookData()` array when the form has opted into webhook
| delivery via `pdf_settings.include_in_webhooks`. The decorator must:
|   - return the original payload unchanged when the master config gate
|     is off, when per-form settings are off, or when no submission
|     artifact exists,
|   - append a temporary signed `pdf_url` for `'url'` mode,
|   - append both `pdf_url` and `pdf_base64` for `'url+base64'` mode,
|   - never throw — any failure must be logged-only so canonical
|     webhook delivery still reaches the consumer.
*/

use App\Services\Pdf\WebhookPdfPayloadDecorator;
use Illuminate\Support\Facades\Storage;

beforeEach(function () {
    config([
        'pdf.enabled' => true,
        'pdf.disk' => 'local',
        'pdf.download_url_ttl_seconds' => 120,
    ]);
    Storage::fake('local');
});

function makeFormForWebhookDecorator(?array $pdfSettings, ?int $formId = 7777): \App\Models\Forms\Form
{
    $form = Mockery::mock(\App\Models\Forms\Form::class)->makePartial();
    $form->shouldReceive('getAttribute')->with('id')->andReturn($formId);
    $form->shouldReceive('getAttribute')->with('pdf_settings')->andReturn($pdfSettings);
    $form->id = $formId;
    $form->pdf_settings = $pdfSettings;
    return $form;
}

it('returns payload untouched when the master config gate is off', function () {
    config(['pdf.enabled' => false]);
    $form = makeFormForWebhookDecorator([
        'enabled' => true,
        'include_in_webhooks' => 'url',
    ]);

    $data = ['form_id' => 7777, 'submission_id' => 1];
    $out = WebhookPdfPayloadDecorator::decorate($data, $form);

    expect($out)->toBe($data);
});

it('returns payload untouched when pdf_settings.enabled is off', function () {
    $form = makeFormForWebhookDecorator([
        'enabled' => false,
        'include_in_webhooks' => 'url+base64',
    ]);

    $data = ['form_id' => 7777, 'submission_id' => 1];
    $out = WebhookPdfPayloadDecorator::decorate($data, $form);

    expect($out)->toBe($data);
});

it('returns payload untouched when include_in_webhooks is null', function () {
    $form = makeFormForWebhookDecorator([
        'enabled' => true,
        'include_in_webhooks' => null,
    ]);

    $data = ['form_id' => 7777, 'submission_id' => 1];
    $out = WebhookPdfPayloadDecorator::decorate($data, $form);

    expect($out)->toBe($data);
});

it('returns payload untouched when there is no submission_id', function () {
    $form = makeFormForWebhookDecorator([
        'enabled' => true,
        'include_in_webhooks' => 'url',
    ]);

    $data = ['form_id' => 7777];
    $out = WebhookPdfPayloadDecorator::decorate($data, $form);

    expect($out)->toBe($data);
});

it('returns payload untouched when the submission record is missing', function () {
    $form = makeFormForWebhookDecorator([
        'enabled' => true,
        'include_in_webhooks' => 'url',
    ]);

    $data = ['form_id' => 7777, 'submission_id' => 999999999];
    $out = WebhookPdfPayloadDecorator::decorate($data, $form);

    expect($out)->toBe($data);
});

it('appends pdf_url for url mode when an artifact exists', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $form->pdf_settings = ['enabled' => true, 'include_in_webhooks' => 'url'];
    $form->save();

    $submission = $form->submissions()->create();
    $pdfPath = 'pdfs/forms/' . $form->id . '/' . uniqid() . '.pdf';
    $submission->forceFill(['pdf_path' => $pdfPath])->save();
    Storage::disk('local')->put($pdfPath, 'fake-pdf-bytes');

    $data = [
        'form_id' => $form->id,
        'submission_id' => $submission->id,
    ];
    $out = WebhookPdfPayloadDecorator::decorate($data, $form);

    expect($out)->toHaveKey('pdf_url');
    expect($out['pdf_url'])->toBeString();
    expect($out['pdf_url'])->toContain('signature=');
    expect($out['pdf_url'])->toContain('expires=');
    expect($out)->not->toHaveKey('pdf_base64');
});

it('appends both pdf_url and pdf_base64 for url+base64 mode', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $form->pdf_settings = ['enabled' => true, 'include_in_webhooks' => 'url+base64'];
    $form->save();

    $submission = $form->submissions()->create();
    $pdfPath = 'pdfs/forms/' . $form->id . '/' . uniqid() . '.pdf';
    $submission->forceFill(['pdf_path' => $pdfPath])->save();
    Storage::disk('local')->put($pdfPath, 'fake-pdf-bytes');

    $data = [
        'form_id' => $form->id,
        'submission_id' => $submission->id,
    ];
    $out = WebhookPdfPayloadDecorator::decorate($data, $form);

    expect($out)->toHaveKey('pdf_url');
    expect($out)->toHaveKey('pdf_base64');
    expect(base64_decode($out['pdf_base64']))->toBe('fake-pdf-bytes');
});
