<?php

use App\Jobs\Form\DeletePendingSubmissionFile;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionFile;
use App\Models\Forms\FormSubmissionFileDeletion;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Plans\EntitlementException;
use App\Service\Storage\FileUploadPathService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

beforeEach(function () {
    config(['filesystems.default' => 'local', 'pdf.disk' => 'workspace-cleanup-pdfs']);
    Storage::fake('local');
    Storage::fake('workspace-cleanup-pdfs');
    Queue::fake([DeletePendingSubmissionFile::class]);
    Mail::fake();
    Http::preventStrayRequests();
});

function workspaceCleanupForm(User $user, Workspace $workspace): Form
{
    return createForm($user, $workspace, [
        'properties' => [['id' => 'upload', 'name' => 'Upload', 'type' => 'files']],
        'pdf_settings' => ['enabled' => false],
        'visibility' => 'public',
        'enable_partial_submissions' => true,
    ]);
}

function workspaceCleanupSubmission(Form $form, bool $partial = false): FormSubmission
{
    $uuid = (string) Str::uuid();
    Storage::put(FileUploadPathService::getTmpFileUploadPath($uuid), 'workspace upload');
    StoreFormSubmissionJob::dispatchSync($form, ['upload' => ['document_'.$uuid.'.txt'], 'is_partial' => $partial]);

    return $form->submissions()->latest('id')->firstOrFail();
}

function workspaceCleanupPath(FormSubmission $submission): string
{
    return FileUploadPathService::getFileUploadPath($submission->form_id, $submission->data['upload'][0]);
}

it('permanently removes active and trashed workspace forms while preserving another workspace', function () {
    $user = $this->actingAsProUser();
    $workspace = createUserWorkspace($user);
    $retained = createUserWorkspace($user);
    $active = workspaceCleanupForm($user, $workspace);
    $trashed = workspaceCleanupForm($user, $workspace);
    $unrelated = workspaceCleanupForm($user, $retained);
    $completed = workspaceCleanupSubmission($active);
    $partial = workspaceCleanupSubmission($active, partial: true);
    $trashSubmission = workspaceCleanupSubmission($trashed);
    $retainedSubmission = workspaceCleanupSubmission($unrelated);
    $retainedBytes = $retained->fresh()->storage_used_bytes;
    $paths = [
        workspaceCleanupPath($completed),
        workspaceCleanupPath($partial),
        workspaceCleanupPath($trashSubmission),
    ];
    $trashed->delete();

    $this->deleteJson(route('open.workspaces.delete', $workspace))
        ->assertSuccessful()
        ->assertJsonPath('workspace_id', $workspace->id);

    expect(Workspace::find($workspace->id))->toBeNull()
        ->and(Form::withTrashed()->where('workspace_id', $workspace->id)->count())->toBe(0)
        ->and(FormSubmission::whereIn('form_id', [$active->id, $trashed->id])->count())->toBe(0)
        ->and(FormSubmissionFile::where('workspace_id', $workspace->id)->count())->toBe(0)
        ->and(FormSubmissionFileDeletion::where('kind', 'file')->pluck('path')->all())->toEqualCanonicalizing($paths)
        ->and(FormSubmissionFileDeletion::where('kind', 'file')->pluck('workspace_id')->unique()->all())->toBe([$workspace->id]);
    Queue::assertPushed(DeletePendingSubmissionFile::class, 6);
    Storage::assertExists($paths);

    FormSubmissionFileDeletion::all()->each(function (FormSubmissionFileDeletion $deletion) {
        (new DeletePendingSubmissionFile($deletion->id))->handle();
    });

    Storage::assertMissing($paths);
    Storage::assertExists(workspaceCleanupPath($retainedSubmission));
    expect(FormSubmissionFileDeletion::count())->toBe(0)
        ->and(Form::find($unrelated->id))->not->toBeNull()
        ->and(FormSubmission::find($retainedSubmission->id))->not->toBeNull()
        ->and(FormSubmissionFile::where('workspace_id', $retained->id)->count())->toBe(1)
        ->and($retained->fresh()->storage_used_bytes)->toBe($retainedBytes);
});

it('returns not found for public forms after their workspace is deleted', function () {
    $user = $this->actingAsProUser();
    $workspace = createUserWorkspace($user);
    createUserWorkspace($user);
    $form = workspaceCleanupForm($user, $workspace);
    $this->getJson(route('forms.show', $form->slug))->assertSuccessful();

    $this->deleteJson(route('open.workspaces.delete', $workspace))->assertSuccessful();

    $this->getJson(route('forms.show', $form->slug))->assertNotFound();
});

it('rolls back all workspace cleanup when one form refuses permanent deletion', function () {
    $user = $this->actingAsProUser();
    $workspace = createUserWorkspace($user);
    $first = workspaceCleanupForm($user, $workspace);
    $blocked = workspaceCleanupForm($user, $workspace);
    $paths = [
        workspaceCleanupPath(workspaceCleanupSubmission($first)),
        workspaceCleanupPath(workspaceCleanupSubmission($blocked)),
    ];
    Event::listen(
        'eloquent.deleting: '.Form::class,
        fn (Form $candidate) => $candidate->id === $blocked->id ? false : null
    );

    expect(fn () => $workspace->delete())->toThrow(
        RuntimeException::class,
        "Unable to delete form {$blocked->id}."
    );

    expect(Workspace::find($workspace->id))->not->toBeNull()
        ->and(Form::withTrashed()->where('workspace_id', $workspace->id)->count())->toBe(2)
        ->and(FormSubmission::whereIn('form_id', [$first->id, $blocked->id])->count())->toBe(2)
        ->and(FormSubmissionFile::where('workspace_id', $workspace->id)->count())->toBe(2)
        ->and(FormSubmissionFileDeletion::count())->toBe(0);
    Storage::assertExists($paths);
    Queue::assertNotPushed(DeletePendingSubmissionFile::class);
});

it('rolls back all workspace cleanup when one response refuses deletion', function () {
    $user = $this->actingAsProUser();
    $workspace = createUserWorkspace($user);
    $first = workspaceCleanupForm($user, $workspace);
    $last = workspaceCleanupForm($user, $workspace);
    $firstSubmission = workspaceCleanupSubmission($first);
    $blocked = workspaceCleanupSubmission($last);
    Event::listen(
        'eloquent.deleting: '.FormSubmission::class,
        fn (FormSubmission $candidate) => $candidate->id === $blocked->id ? false : null
    );

    expect(fn () => $workspace->delete())->toThrow(
        RuntimeException::class,
        'Response deletion was cancelled.'
    );

    expect(Workspace::find($workspace->id))->not->toBeNull()
        ->and(Form::withTrashed()->where('workspace_id', $workspace->id)->count())->toBe(2)
        ->and(FormSubmission::whereIn('form_id', [$first->id, $last->id])->count())->toBe(2)
        ->and(FormSubmissionFile::where('workspace_id', $workspace->id)->count())->toBe(2)
        ->and(FormSubmissionFileDeletion::count())->toBe(0);
    Storage::assertExists([workspaceCleanupPath($firstSubmission), workspaceCleanupPath($blocked)]);
    Queue::assertNotPushed(DeletePendingSubmissionFile::class);
});

it('keeps workspace forms and uploads when the workspace deletion is vetoed', function () {
    $user = $this->actingAsProUser();
    $workspace = createUserWorkspace($user);
    $form = workspaceCleanupForm($user, $workspace);
    $submission = workspaceCleanupSubmission($form);
    Event::listen(
        'eloquent.deleting: '.Workspace::class,
        fn (Workspace $candidate) => $candidate->id === $workspace->id ? false : null
    );

    expect($workspace->delete())->toBeFalse()
        ->and(Workspace::find($workspace->id))->not->toBeNull()
        ->and(Form::find($form->id))->not->toBeNull()
        ->and(FormSubmission::find($submission->id))->not->toBeNull()
        ->and(FormSubmissionFileDeletion::count())->toBe(0);
    Storage::assertExists(workspaceCleanupPath($submission));
    Queue::assertNotPushed(DeletePendingSubmissionFile::class);
});

it('discards file-deletion intents if an outer workspace transaction is rolled back', function () {
    $user = $this->actingAsProUser();
    $workspace = createUserWorkspace($user);
    $form = workspaceCleanupForm($user, $workspace);
    $submission = workspaceCleanupSubmission($form);

    $deleteThenAbort = function () use ($workspace) {
        DB::transaction(function () use ($workspace) {
            $workspace->delete();
            expect(FormSubmissionFileDeletion::count())->toBe(2);
            throw new RuntimeException('Abort workspace deletion');
        });
    };
    if (TestCase::atAuthorityGenerationOne()) {
        // Generation 1 refuses the entitlement write inside an outer
        // transaction it cannot prove, before anything is deleted.
        expect($deleteThenAbort)->toThrow(EntitlementException::class, 'Incompatible native entitlement lock prefix.');
    } else {
        expect($deleteThenAbort)->toThrow(RuntimeException::class, 'Abort workspace deletion');
    }

    expect(Workspace::find($workspace->id))->not->toBeNull()
        ->and(Form::find($form->id))->not->toBeNull()
        ->and(FormSubmission::find($submission->id))->not->toBeNull()
        ->and(FormSubmissionFileDeletion::count())->toBe(0);
    Storage::assertExists(workspaceCleanupPath($submission));
    Queue::assertNotPushed(DeletePendingSubmissionFile::class);
});

it('removes every form across the workspace cleanup batch boundary', function () {
    $user = $this->actingAsProUser();
    $workspace = createUserWorkspace($user);
    $ids = [];
    for ($index = 0; $index < 105; $index++) {
        $form = workspaceCleanupForm($user, $workspace);
        $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
        $ids[] = $form->id;
        if ($index % 2 === 0) {
            $form->delete();
        }
    }

    $workspace->delete();

    expect(Workspace::find($workspace->id))->toBeNull()
        ->and(Form::withTrashed()->where('workspace_id', $workspace->id)->count())->toBe(0)
        ->and(FormSubmission::whereIn('form_id', $ids)->count())->toBe(0);
});

it('also cleans sole-member workspaces during account deletion without deleting shared forms', function () {
    $user = $this->actingAsProUser();
    $private = createUserWorkspace($user);
    $shared = createUserWorkspace($user);
    $other = User::factory()->create();
    $shared->users()->attach($other->id, ['role' => 'admin']);
    $privateForm = workspaceCleanupForm($user, $private);
    $sharedForm = workspaceCleanupForm($other, $shared);
    $privateSubmission = workspaceCleanupSubmission($privateForm);
    $sharedSubmission = workspaceCleanupSubmission($sharedForm);

    $user->unsetRelation('workspaces')->delete();

    expect(Workspace::find($private->id))->toBeNull()
        ->and(Form::withTrashed()->find($privateForm->id))->toBeNull()
        ->and(FormSubmission::find($privateSubmission->id))->toBeNull()
        ->and(FormSubmissionFileDeletion::where('kind', 'file')->pluck('path')->all())->toBe([workspaceCleanupPath($privateSubmission)])
        ->and(Workspace::find($shared->id))->not->toBeNull()
        ->and(Form::find($sharedForm->id))->not->toBeNull()
        ->and(FormSubmission::find($sharedSubmission->id))->not->toBeNull();
    Storage::assertExists(workspaceCleanupPath($sharedSubmission));
    Queue::assertPushed(DeletePendingSubmissionFile::class, 2);
});
