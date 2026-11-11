<?php

use App\Service\Storage\FileUploadPathService;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

function createFormWithStrandedFile(string $uuid): App\Models\Forms\Form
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
        'data' => ['file_field' => ['photo_' . $uuid . '.png']],
        'status' => App\Models\Forms\FormSubmission::STATUS_COMPLETED,
    ]);

    return $form;
}

it('moves stranded submission files into permanent storage', function () {
    Storage::fake();
    $uuid = (string) Str::uuid();
    $form = createFormWithStrandedFile($uuid);
    Storage::put('tmp/' . $uuid, 'stranded contents');

    $this->artisan('submissions:recover-files')->assertSuccessful();

    $destination = FileUploadPathService::getFileUploadPath($form->id, 'photo_' . $uuid . '.png');
    expect(Storage::get($destination))->toBe('stranded contents');
});

it('leaves files already in permanent storage untouched', function () {
    Storage::fake();
    $uuid = (string) Str::uuid();
    $form = createFormWithStrandedFile($uuid);
    $destination = FileUploadPathService::getFileUploadPath($form->id, 'photo_' . $uuid . '.png');
    Storage::put($destination, 'original contents');
    Storage::put('tmp/' . $uuid, 'stale tmp copy');

    $this->artisan('submissions:recover-files')->assertSuccessful();

    expect(Storage::get($destination))->toBe('original contents');
});

it('reports recoverable files without writing them during a dry run', function () {
    Storage::fake();
    $uuid = (string) Str::uuid();
    $form = createFormWithStrandedFile($uuid);
    Storage::put('tmp/' . $uuid, 'stranded contents');

    $this->artisan('submissions:recover-files', ['--dry-run' => true])->assertSuccessful();

    $destination = FileUploadPathService::getFileUploadPath($form->id, 'photo_' . $uuid . '.png');
    expect(Storage::exists($destination))->toBeFalse();
});

it('recovers a contextual upload only from its original workspace form and field', function () {
    Storage::fake();
    $uuid = (string) Str::uuid();
    $form = createFormWithStrandedFile($uuid);
    $source = FileUploadPathService::getTmpFileUploadPath($uuid, $form, 'file_field');
    Storage::put($source, 'scoped contents');
    $foreignSource = FileUploadPathService::getTmpFileUploadPath($uuid, $form, 'other_field');
    Storage::put($foreignSource, 'foreign field contents');

    $this->artisan('submissions:recover-files')->assertSuccessful();

    $destination = FileUploadPathService::getFileUploadPath($form->id, 'photo_' . $uuid . '.png');
    expect(Storage::get($destination))->toBe('scoped contents')
        ->and(Storage::get($source))->toBe('scoped contents')
        ->and(Storage::get($foreignSource))->toBe('foreign field contents');
});
