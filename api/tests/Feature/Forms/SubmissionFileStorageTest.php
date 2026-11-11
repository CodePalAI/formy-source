<?php

use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\Forms\FormSubmission;
use App\Service\Storage\FileUploadPathService;
use App\Service\Storage\FilenameUrlEncoder;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;

function createFileUploadForm(): App\Models\Forms\Form
{
    $user = test()->actingAsProUser();
    $workspace = test()->createUserWorkspace($user);

    return test()->createForm($user, $workspace, [
        'properties' => [[
            'id' => 'file_field',
            'name' => 'Upload',
            'type' => 'files',
            'required' => false,
        ]],
    ]);
}

it('stores an uploaded file in permanent storage and records its name', function () {
    Storage::fake();
    $form = createFileUploadForm();

    $uuid = (string) Str::uuid();
    Storage::put('tmp/' . $uuid, 'file contents');

    StoreFormSubmissionJob::dispatchSync($form, ['file_field' => ['photo_' . $uuid . '.png']]);

    $submission = $form->submissions()->firstOrFail();
    $storedName = $submission->data['file_field'][0];

    expect(Storage::exists(FileUploadPathService::getFileUploadPath($form->id, $storedName)))->toBeTrue()
        ->and(Storage::exists('tmp/' . $uuid))->toBeFalse();
});

it('does not record a file name when the move to permanent storage fails', function () {
    $disk = Storage::fake();
    $failingDisk = Mockery::mock($disk)->makePartial();
    $failingDisk->shouldReceive('move')->andReturn(false);
    Storage::set(config('filesystems.default'), $failingDisk);

    $form = createFileUploadForm();

    $uuid = (string) Str::uuid();
    Storage::put('tmp/' . $uuid, 'file contents');

    StoreFormSubmissionJob::dispatchSync($form, ['file_field' => ['photo_' . $uuid . '.png']]);

    $submission = $form->submissions()->firstOrFail();

    // A recorded name would point the submission at storage that does not exist, which is
    // what made downloads return an error body instead of the file.
    expect($submission->data['file_field'] ?? [])->toBeEmpty()
        ->and(Storage::exists('tmp/' . $uuid))->toBeTrue();
});

it('does not ask s3 for object acls when copying, so moves work on acl-disabled buckets', function () {
    // Flysystem otherwise issues a GetObjectAcl per copy/move; buckets with S3 Object
    // Ownership set to BucketOwnerEnforced have no object ACL and the call fails.
    expect(config('filesystems.disks.s3.retain_visibility'))->toBeFalse();
});

it('keeps an existing signature when an edited submission resubmits its signed URL', function () {
    // `FormSubmissionResource` maps `signature` fields through the very same signed-URL
    // branch as `files`, so an edited submission hands the signature back as a URL too.
    // `storeSignature()` has its own dispatch that has to recognise that URL, otherwise
    // the signature is silently dropped and the submission loses its legal evidence.
    Storage::fake();
    $user = test()->actingAsProUser();
    $workspace = test()->createUserWorkspace($user);
    $form = test()->createForm($user, $workspace, [
        'properties' => [[
            'id' => 'signature_field',
            'name' => 'חתימת הלקוח',
            'type' => 'signature',
            'required' => false,
        ]],
    ]);

    $storedName = 'sign_' . Str::uuid() . '.png';
    Storage::put(FileUploadPathService::getFileUploadPath($form->id, $storedName), 'png bytes');

    $submission = $form->submissions()->create([
        'data' => ['signature_field' => $storedName],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    $signedUrl = URL::signedRoute(
        'open.forms.submissions.file',
        [$form->id, FilenameUrlEncoder::encode($storedName)]
    );

    $job = StoreFormSubmissionJob::forOwner(
        $user,
        $submission,
        $form->definition_revision,
        $submission->submission_revision,
        ['signature_field' => $signedUrl],
    );
    $job->handle();

    expect($submission->fresh()->data['signature_field'])->toBe($storedName)
        ->and(Storage::exists(FileUploadPathService::getFileUploadPath($form->id, $storedName)))->toBeTrue();
});

it('keeps an existing upload when an edited submission resubmits its signed URL', function () {
    // The dashboard and the public edit form hand `FileInput` the signed URL from
    // `FormSubmissionResource`, and its `files` watcher writes that URL straight back
    // into the submitted value. Re-saving without touching the file must not drop it.
    Storage::fake();
    $form = createFileUploadForm();

    $storedName = 'receipt_' . Str::uuid() . '.png';
    Storage::put(FileUploadPathService::getFileUploadPath($form->id, $storedName), 'file contents');

    $submission = $form->submissions()->create([
        'data' => ['file_field' => [$storedName]],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    $signedUrl = URL::signedRoute(
        'open.forms.submissions.file',
        [$form->id, FilenameUrlEncoder::encode($storedName)]
    );

    $job = StoreFormSubmissionJob::forOwner(
        $form->creator,
        $submission,
        $form->definition_revision,
        $submission->submission_revision,
        ['file_field' => [$signedUrl]],
    );
    $job->handle();

    expect($submission->fresh()->data['file_field'])->toBe([$storedName])
        ->and(Storage::exists(FileUploadPathService::getFileUploadPath($form->id, $storedName)))->toBeTrue();
});
