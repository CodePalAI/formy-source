<?php

declare(strict_types=1);

/*
| Formy — putting a whole bulk run back.
|
| The promise that makes bulk editing usable on an archive somebody depends on:
| run a find & replace across six hundred forms, look at the result, and change
| your mind. Without it "undo" means opening six hundred forms by hand, which is
| not an undo anybody would attempt.
|
| What these tests pin is mostly what undo must *not* do: touch forms the run
| never changed, run twice over later edits, or report a number larger than what
| it actually restored.
*/

use App\Jobs\Form\BulkReplaceFormTextJob;
use App\Jobs\Form\RevertBulkFormChangeJob;
use App\Models\Forms\FormVersion;
use App\Models\User;
use App\Service\Forms\BulkFormJobStatus;
use App\Service\Forms\BulkFormReverter;
use App\Service\Forms\FormTextReplacer;
use App\Service\Forms\FormVersionSnapshotter;
use App\Service\Forms\FormDefinitionOperations;
use Illuminate\Support\Facades\Queue;
use Laravel\Sanctum\Sanctum;

beforeEach(function () {
    config([
        'formy.actor_provider' => 'local',
        'formy.local_actor.email' => 'local@formy.test',
    ]);
});

function undoActor(): User
{
    $email = config('formy.local_actor.email', 'local@formy.test');
    $user = User::firstWhere('email', $email) ?? User::factory()->create(['email' => $email]);
    Sanctum::actingAs($user);

    return $user;
}

/**
 * A user loaded straight from the database.
 *
 * The policy behind `update` reads the user's workspaces, and the instance a
 * test has been holding since before the workspace existed still carries the
 * empty relation it was created with. Both bulk jobs resolve the user by id for
 * exactly this reason, so calling the service directly has to do the same or it
 * tests a stale object rather than the code.
 */
function freshly(User $user): User
{
    return User::findOrFail($user->id);
}

/** Run a real replace so there is a genuine run to reverse. */
function runReplace($workspace, int $userId, string $search, string $replacement, string $jobId): void
{
    BulkFormJobStatus::queue($jobId, $workspace->id, $userId, BulkFormJobStatus::TYPE_REPLACE, 0);

    $expected = $workspace->forms()->pluck('definition_revision', 'id')->all();
    (new BulkReplaceFormTextJob($workspace, $jobId, $userId, $search, $replacement, false, $expected))
        ->handle(new FormTextReplacer(), app(FormDefinitionOperations::class));
}

function reviewedUndoRevisions($workspace, string $batchId, User $user): array
{
    return (array) (new BulkFormReverter())->preview($workspace, $batchId, freshly($user))['expected_revisions'];
}

function runUndoJob($workspace, string $jobId, int $userId, string $batchId): void
{
    BulkFormJobStatus::queue($jobId, $workspace->id, $userId, BulkFormJobStatus::TYPE_UNDO, 0);

    (new RevertBulkFormChangeJob($workspace, $jobId, $userId, $batchId, reviewedUndoRevisions($workspace, $batchId, User::findOrFail($userId))))
        ->handle(new BulkFormReverter());
}

// --- The snapshot carries its run ----------------------------------------

it('marks every version a bulk run creates with that run', function () {
    $user = undoActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['title' => 'המוסד לביטוח לאומי']);
    $this->createForm($user, $workspace, ['title' => 'המוסד לביטוח לאומי — שני']);

    runReplace($workspace, $user->id, 'המוסד לביטוח לאומי', 'הביטוח הלאומי', 'batch-1');

    expect(FormVersion::where('batch_id', 'batch-1')->count())->toBe(2);
});

it('leaves an ordinary single-form edit unmarked', function () {
    $user = undoActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'רגיל']);

    (new FormVersionSnapshotter())->snapshot($form, $user->id);

    expect(FormVersion::where('form_id', $form->id)->first()->batch_id)->toBeNull();
});

it('does not mark a form the run skipped', function () {
    $user = undoActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['title' => 'המוסד לביטוח לאומי']);
    $untouched = $this->createForm($user, $workspace, ['title' => 'משהו אחר לגמרי']);

    runReplace($workspace, $user->id, 'המוסד לביטוח לאומי', 'הביטוח הלאומי', 'batch-1');

    expect(FormVersion::where('form_id', $untouched->id)->count())->toBe(0);
});

// --- Reversing ------------------------------------------------------------

it('puts every form the run changed back the way it was', function () {
    $user = undoActor();
    $workspace = $this->createUserWorkspace($user);
    $a = $this->createForm($user, $workspace, ['title' => 'המוסד לביטוח לאומי']);
    $b = $this->createForm($user, $workspace, ['title' => 'טופס של המוסד לביטוח לאומי']);

    runReplace($workspace, $user->id, 'המוסד לביטוח לאומי', 'הביטוח הלאומי', 'batch-1');
    expect($a->fresh()->title)->toBe('הביטוח הלאומי');

    $result = (new BulkFormReverter())->revert($workspace, 'batch-1', freshly($user), reviewedUndoRevisions($workspace, 'batch-1', $user));

    expect($result['restored'])->toBe(2)
        ->and($a->fresh()->title)->toBe('המוסד לביטוח לאומי')
        ->and($b->fresh()->title)->toBe('טופס של המוסד לביטוח לאומי');
});

it('leaves forms from a different run alone', function () {
    $user = undoActor();
    $workspace = $this->createUserWorkspace($user);
    $first = $this->createForm($user, $workspace, ['title' => 'אלף']);
    $second = $this->createForm($user, $workspace, ['title' => 'בית']);

    runReplace($workspace, $user->id, 'אלף', 'ALEF', 'batch-1');
    runReplace($workspace, $user->id, 'בית', 'BET', 'batch-2');

    (new BulkFormReverter())->revert($workspace, 'batch-1', freshly($user), reviewedUndoRevisions($workspace, 'batch-1', $user));

    expect($first->fresh()->title)->toBe('אלף')
        ->and($second->fresh()->title)->toBe('BET');
});

it('cannot be applied twice over later edits', function () {
    $user = undoActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'המוסד לביטוח לאומי']);

    runReplace($workspace, $user->id, 'המוסד לביטוח לאומי', 'הביטוח הלאומי', 'batch-1');

    $reverter = new BulkFormReverter();
    $reverter->revert($workspace, 'batch-1', freshly($user), reviewedUndoRevisions($workspace, 'batch-1', $user));

    // The author then deliberately renames the form.
    $form->refresh()->update(['title' => 'שם חדש לגמרי']);

    $second = $reverter->revert($workspace, 'batch-1', freshly($user), reviewedUndoRevisions($workspace, 'batch-1', $user));

    expect($second['restored'])->toBe(0)
        ->and($form->fresh()->title)->toBe('שם חדש לגמרי');
});

it('reports forms whose earlier version is no longer kept', function () {
    $user = undoActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'המוסד לביטוח לאומי']);

    runReplace($workspace, $user->id, 'המוסד לביטוח לאומי', 'הביטוח הלאומי', 'batch-1');

    // Retention is twenty versions per form; a busy form pushes the run's own
    // snapshot out of history, and undo has to say so rather than claim it
    // restored something it could not.
    $snapshotter = new FormVersionSnapshotter();
    for ($i = 0; $i < FormVersionSnapshotter::KEEP_VERSIONS; $i++) {
        $snapshotter->snapshot($form->fresh(), $user->id);
    }

    expect(FormVersion::where('batch_id', 'batch-1')->count())->toBe(0);

    $result = (new BulkFormReverter())->revert($workspace, 'batch-1', freshly($user), reviewedUndoRevisions($workspace, 'batch-1', $user));

    expect($result['restored'])->toBe(0);
});

it('survives a form deleted after the run', function () {
    $user = undoActor();
    $workspace = $this->createUserWorkspace($user);
    $kept = $this->createForm($user, $workspace, ['title' => 'המוסד לביטוח לאומי']);
    $doomed = $this->createForm($user, $workspace, ['title' => 'המוסד לביטוח לאומי — נמחק']);

    runReplace($workspace, $user->id, 'המוסד לביטוח לאומי', 'הביטוח הלאומי', 'batch-1');

    $reviewed = reviewedUndoRevisions($workspace, 'batch-1', $user);
    $doomed->refresh()->forceDelete();

    $result = (new BulkFormReverter())->revert($workspace, 'batch-1', freshly($user), $reviewed);

    expect($result['restored'])->toBe(1)
        ->and($result['missing'])->toBe(1)
        ->and($kept->fresh()->title)->toBe('המוסד לביטוח לאומי');
});

it('restores the form body, not only its title', function () {
    $user = undoActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'title' => 'טופס',
        'properties' => [[
            'id' => 'a',
            'name' => 'המוסד לביטוח לאומי',
            'type' => 'text',
        ]],
    ]);

    runReplace($workspace, $user->id, 'המוסד לביטוח לאומי', 'הביטוח הלאומי', 'batch-1');
    expect($form->fresh()->properties[0]['name'])->toBe('הביטוח הלאומי');

    (new BulkFormReverter())->revert($workspace, 'batch-1', freshly($user), reviewedUndoRevisions($workspace, 'batch-1', $user));

    expect($form->fresh()->properties[0]['name'])->toBe('המוסד לביטוח לאומי');
});

// --- Counting -------------------------------------------------------------

it('counts what is still reversible without reversing it', function () {
    $user = undoActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'המוסד לביטוח לאומי']);

    runReplace($workspace, $user->id, 'המוסד לביטוח לאומי', 'הביטוח הלאומי', 'batch-1');

    $reverter = new BulkFormReverter();

    expect($reverter->pending($workspace, 'batch-1'))->toBe(1)
        ->and($form->fresh()->title)->toBe('הביטוח הלאומי');
});

// --- HTTP -----------------------------------------------------------------

it('queues an undo and hands back a job to watch', function () {
    Queue::fake();

    $user = undoActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['title' => 'המוסד לביטוח לאומי']);

    runReplace($workspace, $user->id, 'המוסד לביטוח לאומי', 'הביטוח הלאומי', 'batch-1');

    $reviewed = $this->postJson(route('open.forms.bulk-undo.preview', $workspace->id), ['batch_id' => 'batch-1'])
        ->assertOk()->json('expected_revisions');
    $response = $this->postJson(route('open.forms.bulk-undo', $workspace->id), ['batch_id' => 'batch-1', 'expected_revisions' => $reviewed]);

    $response->assertOk()->assertJsonPath('total', 1);
    expect($response->json('job_id'))->not->toBeEmpty();

    Queue::assertPushed(RevertBulkFormChangeJob::class);
});

it('reports how much of a run can still be put back', function () {
    $user = undoActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['title' => 'המוסד לביטוח לאומי']);
    $this->createForm($user, $workspace, ['title' => 'עוד המוסד לביטוח לאומי']);

    runReplace($workspace, $user->id, 'המוסד לביטוח לאומי', 'הביטוח הלאומי', 'batch-1');

    $this->postJson(route('open.forms.bulk-undo.preview', $workspace->id), ['batch_id' => 'batch-1'])
        ->assertOk()
        ->assertJsonPath('forms', 2);
});

it('refuses an undo with nothing left to restore', function () {
    Queue::fake();

    $user = undoActor();
    $workspace = $this->createUserWorkspace($user);

    $this->postJson(route('open.forms.bulk-undo', $workspace->id), ['batch_id' => 'never-happened', 'expected_revisions' => []])
        ->assertStatus(404);

    Queue::assertNotPushed(RevertBulkFormChangeJob::class);
});

it('requires a batch to undo', function () {
    $user = undoActor();
    $workspace = $this->createUserWorkspace($user);

    $this->postJson(route('open.forms.bulk-undo', $workspace->id), [])
        ->assertStatus(422);
});

it('will not undo a run in a workspace the user does not own', function () {
    $user = undoActor();
    $this->createUserWorkspace($user);

    $stranger = User::factory()->create();
    $theirs = $this->createUserWorkspace($stranger);
    $form = $this->createForm($stranger, $theirs, ['title' => 'המוסד לביטוח לאומי']);

    runReplace($theirs, $stranger->id, 'המוסד לביטוח לאומי', 'הביטוח הלאומי', 'batch-1');

    $this->postJson(route('open.forms.bulk-undo', $theirs->id), ['batch_id' => 'batch-1'])
        ->assertStatus(403);

    expect($form->fresh()->title)->toBe('הביטוח הלאומי');
});

it('will not restore a form through a batch id from another workspace', function () {
    $user = undoActor();
    $mine = $this->createUserWorkspace($user);

    $stranger = User::factory()->create();
    $theirs = $this->createUserWorkspace($stranger);
    $theirForm = $this->createForm($stranger, $theirs, ['title' => 'המוסד לביטוח לאומי']);

    // Same batch id, deliberately: the reverter must scope by workspace and not
    // by the marker alone.
    runReplace($theirs, $stranger->id, 'המוסד לביטוח לאומי', 'הביטוח הלאומי', 'shared-batch');

    $result = (new BulkFormReverter())->revert($mine, 'shared-batch', freshly($user), []);

    expect($result['restored'])->toBe(0)
        ->and($theirForm->fresh()->title)->toBe('הביטוח הלאומי');
});

// --- The job --------------------------------------------------------------

it('records the outcome on the job it was given', function () {
    $user = undoActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['title' => 'המוסד לביטוח לאומי']);

    runReplace($workspace, $user->id, 'המוסד לביטוח לאומי', 'הביטוח הלאומי', 'batch-1');
    runUndoJob($workspace, 'undo-1', $user->id, 'batch-1');

    $record = BulkFormJobStatus::getFor('undo-1', $workspace->id, $user->id);

    expect($record['status'])->toBe(BulkFormJobStatus::STATUS_COMPLETED)
        ->and($record['restored'])->toBe(1)
        ->and($record['progress'])->toBe(100);
});

it('undoes an added notice as readily as a replacement', function () {
    $user = undoActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'טופס']);

    $before = count($form->properties ?? []);

    BulkFormJobStatus::queue('notice-1', $workspace->id, $user->id, BulkFormJobStatus::TYPE_NOTICE, 0);
    (new \App\Jobs\Form\BulkAddFormNoticeJob($workspace, 'notice-1', $user->id, '<p>פנו אלינו ב-WhatsApp</p>', 'end', [$form->id => $form->definition_revision]))
        ->handle(new \App\Service\Forms\FormNoticeAppender(), app(FormDefinitionOperations::class));

    expect(count($form->fresh()->properties))->toBe($before + 1);

    (new BulkFormReverter())->revert($workspace, 'notice-1', freshly($user), reviewedUndoRevisions($workspace, 'notice-1', $user));

    expect(count($form->fresh()->properties))->toBe($before);
});
