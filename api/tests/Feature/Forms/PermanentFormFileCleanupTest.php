<?php

use App\Jobs\Form\DeletePendingSubmissionFile;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionFile;
use App\Models\Forms\FormSubmissionFileDeletion;
use App\Models\User;
use App\Service\Storage\FileUploadPathService;
use App\Services\Pdf\SubmissionPdfPathResolver;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

beforeEach(function () {
    config(['filesystems.default' => 'local', 'pdf.disk' => 'file-cleanup-pdfs']);
    Storage::fake('local');
    Storage::fake('file-cleanup-pdfs');
    Queue::fake([DeletePendingSubmissionFile::class]);
});

function permanentFileCleanupForm($test): Form
{
    $user = $test->actingAsProUser();

    return $test->createForm($user, $test->createUserWorkspace($user), [
        'properties' => [['id' => 'upload', 'name' => 'Upload', 'type' => 'files']],
        'pdf_settings' => ['enabled' => false],
        'enable_partial_submissions' => true,
    ]);
}

function permanentFileCleanupSubmission(Form $form, bool $partial = false): FormSubmission
{
    $uuid = (string) Str::uuid();
    Storage::put(FileUploadPathService::getTmpFileUploadPath($uuid), 'upload fixture');
    StoreFormSubmissionJob::dispatchSync($form, ['upload' => ['document_'.$uuid.'.txt'], 'is_partial' => $partial]);

    return $form->submissions()->latest('id')->firstOrFail();
}

function permanentFileCleanupPath(FormSubmission $submission): string
{
    return FileUploadPathService::getFileUploadPath($submission->form_id, $submission->data['upload'][0]);
}

function finishPermanentFileDeletions(): void
{
    FormSubmissionFileDeletion::all()->each(function (FormSubmissionFileDeletion $deletion) {
        (new DeletePendingSubmissionFile($deletion->id))->handle();
    });
}

it('stages uploads from completed and partial responses before a form is permanently deleted', function () {
    $form = permanentFileCleanupForm($this);
    $completed = permanentFileCleanupSubmission($form);
    $partial = permanentFileCleanupSubmission($form, partial: true);
    $paths = [permanentFileCleanupPath($completed), permanentFileCleanupPath($partial)];
    $workspace = $form->workspace;
    $bytes = $workspace->fresh()->storage_used_bytes;
    $form->delete();

    $this->deleteJson(route('open.forms.force-delete', ['slug' => $form->slug]), [
        'expected_revision' => $form->definition_revision,
    ])
        ->assertNoContent();

    expect(Form::withTrashed()->find($form->id))->toBeNull()
        ->and(FormSubmission::where('form_id', $form->id)->count())->toBe(0)
        ->and(FormSubmissionFile::whereIn('form_submission_id', [$completed->id, $partial->id])->count())->toBe(0)
        ->and(FormSubmissionFileDeletion::where('kind', 'file')->pluck('path')->all())->toEqualCanonicalizing($paths)
        ->and(FormSubmissionFileDeletion::where('kind', 'file')->pluck('workspace_id')->unique()->all())->toBe([$workspace->id])
        ->and($workspace->fresh()->storage_used_bytes)->toBe($bytes);
    Queue::assertPushed(DeletePendingSubmissionFile::class, 4);
    Storage::assertExists($paths);

    finishPermanentFileDeletions();

    Storage::assertMissing($paths);
    expect(FormSubmissionFileDeletion::count())->toBe(0)
        ->and($workspace->fresh()->storage_used_bytes)->toBe(0);
});

it('keeps uploads and responses when a form is trashed and restored', function () {
    $form = permanentFileCleanupForm($this);
    $submission = permanentFileCleanupSubmission($form);
    $path = permanentFileCleanupPath($submission);

    $form->delete();
    Storage::assertExists($path);
    expect($form->submissions()->count())->toBe(1)
        ->and(FormSubmissionFileDeletion::count())->toBe(0);

    $form->restore();
    Storage::assertExists($path);
    expect($form->fresh()->trashed())->toBeFalse()
        ->and($form->submissions()->count())->toBe(1)
        ->and(FormSubmissionFileDeletion::count())->toBe(0);
    Queue::assertNotPushed(DeletePendingSubmissionFile::class);
});

it('also cleans uploads when an active form is force-deleted directly', function () {
    $form = permanentFileCleanupForm($this);
    $submission = permanentFileCleanupSubmission($form);
    $path = permanentFileCleanupPath($submission);

    expect($form->forceDelete())->toBeTrue()
        ->and(FormSubmissionFileDeletion::where('kind', 'file')->pluck('path')->all())->toBe([$path]);
    Queue::assertPushed(DeletePendingSubmissionFile::class, 2);

    finishPermanentFileDeletions();
    Storage::assertMissing($path);
});

it('includes legacy answers, removed fields, superseded uploads, signatures, and PDFs on their own disk', function () {
    $form = permanentFileCleanupForm($this);
    $form->forceFill([
        'properties' => [
            ['id' => 'upload', 'name' => 'Upload', 'type' => 'files'],
            ['id' => 'url_upload', 'name' => 'Document', 'type' => 'url', 'file_upload' => true],
            ['id' => 'signature', 'name' => 'Signature', 'type' => 'signature'],
        ],
        'removed_properties' => [['id' => 'removed', 'name' => 'Old upload', 'type' => 'files']],
    ])->save();
    $submission = $form->submissions()->create([
        'data' => [
            'upload' => ['legacy.txt'],
            'url_upload' => ['url-upload.txt'],
            'signature' => 'signature.png',
            'removed' => ['removed.txt'],
        ],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
    $storedPdf = 'legacy-pdfs/'.$submission->id.'.pdf';
    $submission->forceFill(['pdf_path' => $storedPdf])->saveQuietly();
    $canonicalPdf = SubmissionPdfPathResolver::pathFor($form, $submission);
    $uploadPaths = collect(['legacy.txt', 'url-upload.txt', 'signature.png', 'removed.txt', 'superseded.txt'])
        ->map(fn ($name) => FileUploadPathService::getFileUploadPath($form->id, $name));
    foreach ($uploadPaths as $path) {
        Storage::put($path, 'legacy fixture');
    }
    Storage::disk('file-cleanup-pdfs')->put($storedPdf, 'pdf fixture');
    FormSubmissionFile::create([
        'form_submission_id' => $submission->id,
        'path' => $uploadPaths->last(),
        'path_hash' => hash('sha256', $uploadPaths->last()),
        'workspace_id' => $form->workspace_id,
        'disk' => 'local',
    ]);
    $form->delete();

    $form->forceDelete();

    $expected = $uploadPaths->map(fn ($path) => 'local|'.$path)
        ->concat(collect([$storedPdf, $canonicalPdf])->unique()->map(fn ($path) => 'file-cleanup-pdfs|'.$path))
        ->all();
    expect(FormSubmissionFileDeletion::where('kind', 'file')->get()->map(fn ($row) => $row->disk.'|'.$row->path)->all())
        ->toEqualCanonicalizing($expected);
    expect(FormSubmissionFileDeletion::where('kind', 'file')->pluck('workspace_id')->unique()->all())->toBe([$form->workspace_id]);

    finishPermanentFileDeletions();

    Storage::assertMissing($uploadPaths->all());
    Storage::disk('file-cleanup-pdfs')->assertMissing($storedPdf);
    expect(FormSubmissionFileDeletion::count())->toBe(0);
});

it('rolls back file-deletion intents with a rolled-back permanent form deletion', function () {
    $form = permanentFileCleanupForm($this);
    $submission = permanentFileCleanupSubmission($form);
    $path = permanentFileCleanupPath($submission);
    $form->delete();

    expect(function () use ($form) {
        DB::transaction(function () use ($form) {
            $form->forceDelete();
            expect(FormSubmissionFileDeletion::count())->toBe(2);
            throw new RuntimeException('Abort the form deletion');
        });
    })->toThrow(RuntimeException::class, 'Abort the form deletion');

    expect(Form::withTrashed()->find($form->id))->not->toBeNull()
        ->and(FormSubmission::find($submission->id))->not->toBeNull()
        ->and(FormSubmissionFileDeletion::count())->toBe(0);
    Storage::assertExists($path);
    Queue::assertNotPushed(DeletePendingSubmissionFile::class);
});

it('does not queue file deletion when a model listener vetoes the form deletion', function () {
    $form = permanentFileCleanupForm($this);
    $submission = permanentFileCleanupSubmission($form);
    $path = permanentFileCleanupPath($submission);
    Event::listen('eloquent.deleting: '.Form::class, fn (Form $candidate) => $candidate->id === $form->id ? false : null);

    expect($form->forceDelete())->toBeFalse()
        ->and(Form::find($form->id))->not->toBeNull()
        ->and(FormSubmissionFileDeletion::count())->toBe(0);
    Storage::assertExists($path);
    Queue::assertNotPushed(DeletePendingSubmissionFile::class);
});

it('rolls back the whole form deletion when a response cannot be deleted', function () {
    $form = permanentFileCleanupForm($this);
    $first = permanentFileCleanupSubmission($form);
    $blocked = permanentFileCleanupSubmission($form);
    $paths = [permanentFileCleanupPath($first), permanentFileCleanupPath($blocked)];
    $form->delete();
    Event::listen(
        'eloquent.deleting: '.FormSubmission::class,
        fn (FormSubmission $candidate) => $candidate->id === $blocked->id ? false : null
    );

    expect(fn () => $form->forceDelete())->toThrow(
        RuntimeException::class,
        'Response deletion was cancelled.'
    );

    expect(Form::withTrashed()->find($form->id))->not->toBeNull()
        ->and(FormSubmission::where('form_id', $form->id)->count())->toBe(2)
        ->and(FormSubmissionFile::whereIn('form_submission_id', [$first->id, $blocked->id])->count())->toBe(2)
        ->and(FormSubmissionFileDeletion::count())->toBe(0);
    Storage::assertExists($paths);
    Queue::assertNotPushed(DeletePendingSubmissionFile::class);
});

it('deletes every response when cleanup crosses its iteration batch boundary', function () {
    $form = permanentFileCleanupForm($this);
    for ($index = 0; $index < 205; $index++) {
        $form->submissions()->create([
            'data' => [],
            'status' => FormSubmission::STATUS_COMPLETED,
        ]);
    }
    $form->delete();

    $form->forceDelete();

    expect(Form::withTrashed()->find($form->id))->toBeNull()
        ->and(FormSubmission::where('form_id', $form->id)->count())->toBe(0);
});

it('cleans only eligible forms and their files during bulk permanent deletion', function (bool $all) {
    $first = permanentFileCleanupForm($this);
    $user = User::findOrFail($first->creator_id);
    $workspace = $first->workspace;
    $formData = ['properties' => $first->properties, 'pdf_settings' => ['enabled' => false]];
    $second = $this->createForm($user, $workspace, $formData);
    $active = $this->createForm($user, $workspace, $formData);
    $other = $this->createUserOnTier('pro');
    $foreign = $this->createForm($other, $this->createUserWorkspace($other), $formData);
    $deletePaths = [
        permanentFileCleanupPath(permanentFileCleanupSubmission($first)),
        permanentFileCleanupPath(permanentFileCleanupSubmission($second)),
    ];
    $keepPaths = [
        permanentFileCleanupPath(permanentFileCleanupSubmission($active)),
        permanentFileCleanupPath(permanentFileCleanupSubmission($foreign)),
    ];
    $first->delete();
    $second->delete();
    $foreign->delete();

    $this->postJson(
        route('open.workspaces.forms.trashed.force-delete-bulk', ['workspace' => $workspace->id]),
        [
            'slugs' => $all ? 'all' : [$first->slug, $second->slug, $foreign->slug],
            'expected_revisions' => [
                $first->id => $first->definition_revision,
                $second->id => $second->definition_revision,
            ],
        ],
    )->assertSuccessful()->assertJsonPath('deleted', 2);

    expect(FormSubmissionFileDeletion::where('kind', 'file')->pluck('path')->all())->toEqualCanonicalizing($deletePaths)
        ->and(Form::find($active->id))->not->toBeNull()
        ->and(Form::withTrashed()->find($foreign->id))->not->toBeNull();
    Queue::assertPushed(DeletePendingSubmissionFile::class, 4);

    finishPermanentFileDeletions();

    Storage::assertMissing($deletePaths);
    Storage::assertExists($keepPaths);
})->with(['explicit slugs' => false, 'all trash' => true]);
