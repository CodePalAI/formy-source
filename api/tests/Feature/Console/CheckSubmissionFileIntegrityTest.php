<?php

use App\Mail\SubmissionFileIntegrityAlert;
use App\Models\Forms\FormSubmission;
use App\Service\Storage\FileUploadPathService;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

function createFormReferencing(string $name): App\Models\Forms\Form
{
    $user = test()->actingAsProUser();
    $workspace = test()->createUserWorkspace($user);
    $form = test()->createForm($user, $workspace, [
        'properties' => [[
            'id' => 'file_field',
            'name' => 'Upload',
            'type' => 'files',
            'required' => false,
        ]],
    ]);

    $form->submissions()->create([
        'data' => ['file_field' => [$name]],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    return $form;
}

/**
 * A `url` field with `file_upload` is stored through the same `storeFile()`
 * path as a `files` field, so its answers name objects on disk in exactly the
 * same way. Walking only `files` and `signature` meant a silent storage write
 * failure on one of these was the one thing this command could never report.
 */
function createUrlUploadFormReferencing(string $name): App\Models\Forms\Form
{
    $user = test()->actingAsProUser();
    $workspace = test()->createUserWorkspace($user);
    $form = test()->createForm($user, $workspace, [
        'properties' => [[
            'id' => 'attachment_field',
            'name' => 'Attachment',
            'type' => 'url',
            'file_upload' => true,
            'required' => false,
        ]],
    ]);

    $form->submissions()->create([
        'data' => ['attachment_field' => [$name]],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    return $form;
}

it('passes when every referenced file is in permanent storage', function () {
    Storage::fake();
    Mail::fake();
    config(['opnform.admin_emails' => ['ops@example.com']]);

    $name = 'photo_' . Str::uuid() . '.png';
    $form = createFormReferencing($name);
    Storage::put(FileUploadPathService::getFileUploadPath($form->id, $name), 'contents');

    $this->artisan('submissions:check-files')
        ->expectsOutputToContain('all present in permanent storage')
        ->assertSuccessful();

    Mail::assertNothingSent();
});

it('fails and alerts the admins when a referenced file is missing', function () {
    Storage::fake();
    Mail::fake();
    config(['opnform.admin_emails' => ['ops@example.com']]);

    $name = 'photo_' . Str::uuid() . '.png';
    createFormReferencing($name);

    $this->artisan('submissions:check-files')->assertFailed();

    Mail::assertSent(SubmissionFileIntegrityAlert::class, function ($mail) {
        return $mail->hasTo('ops@example.com')
            && count($mail->problems) === 1
            && $mail->problems[0]['state'] === 'missing';
    });
});

it('flags a file still sitting in temporary storage as recoverable', function () {
    Storage::fake();
    Mail::fake();
    config(['opnform.admin_emails' => ['ops@example.com']]);

    $uuid = (string) Str::uuid();
    createFormReferencing('photo_' . $uuid . '.png');
    Storage::put('tmp/' . $uuid, 'contents');

    $this->artisan('submissions:check-files')->assertFailed();

    Mail::assertSent(SubmissionFileIntegrityAlert::class, function ($mail) {
        return $mail->problems[0]['state'] === 'recoverable';
    });
});

it('reports a missing file behind a url field that accepts uploads', function () {
    Storage::fake();
    Mail::fake();
    config(['opnform.admin_emails' => ['ops@example.com']]);

    $name = 'invoice_' . Str::uuid() . '.pdf';
    createUrlUploadFormReferencing($name);

    $this->artisan('submissions:check-files')->assertFailed();

    Mail::assertSent(SubmissionFileIntegrityAlert::class, function ($mail) use ($name) {
        return count($mail->problems) === 1
            && $mail->problems[0]['name'] === $name
            && $mail->problems[0]['state'] === 'missing';
    });
});

it('passes when a url-field upload is in permanent storage', function () {
    Storage::fake();
    Mail::fake();
    config(['opnform.admin_emails' => ['ops@example.com']]);

    $name = 'invoice_' . Str::uuid() . '.pdf';
    $form = createUrlUploadFormReferencing($name);
    Storage::put(FileUploadPathService::getFileUploadPath($form->id, $name), 'contents');

    $this->artisan('submissions:check-files')
        ->expectsOutputToContain('all present in permanent storage')
        ->assertSuccessful();

    Mail::assertNothingSent();
});

it('does not email when alerting is disabled', function () {
    Storage::fake();
    Mail::fake();
    config(['opnform.admin_emails' => ['ops@example.com']]);

    createFormReferencing('photo_' . Str::uuid() . '.png');

    $this->artisan('submissions:check-files', ['--no-alert' => true])->assertFailed();

    Mail::assertNothingSent();
});

it('renders the alert mail without errors', function () {
    $problems = [[
        'form_id' => 7,
        'submission_id' => 42,
        'name' => 'photo_' . Str::uuid() . '.png',
        'state' => 'recoverable',
        'source' => 'tmp/abc',
    ]];

    $rendered = (new SubmissionFileIntegrityAlert('1 of 3 file(s) missing', $problems, 3))->render();

    expect($rendered)->toContain('submission 42')
        ->and($rendered)->toContain('submissions:recover-files');
});
