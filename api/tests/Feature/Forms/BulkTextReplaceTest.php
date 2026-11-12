<?php

declare(strict_types=1);

/*
| Formy — find & replace across a workspace's forms.
|
| The feature exists for organisations that keep hundreds of forms carrying the
| same sentence. The risk it carries is exactly proportional to its usefulness,
| so the endpoints are built around a preview: nothing is written until the user
| has seen the matches and asked a second time.
|
| These tests cover the seam between HTTP and the queue — scoping, ownership,
| validation and the status record — plus the job's own promises about version
| history and partial failure. `FormTextReplacerTest` covers what counts as a
| match.
*/

use App\Jobs\Form\BulkReplaceFormTextJob;
use App\Models\Forms\FormVersion;
use App\Models\User;
use App\Service\Forms\BulkFormJobStatus;
use App\Service\Forms\FormTextReplacer;
use App\Service\Forms\FormDefinitionOperations;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\Queue;
use Laravel\Sanctum\Sanctum;

beforeEach(function () {
    config([
        'formy.actor_provider' => 'local',
        'formy.local_actor.email' => 'local@formy.test',
    ]);
});

function bulkReplaceActor(): User
{
    $email = config('formy.local_actor.email', 'local@formy.test');
    $user = User::firstWhere('email', $email) ?? User::factory()->create(['email' => $email]);
    Sanctum::actingAs($user);

    return $user;
}

// --- Preview -------------------------------------------------------------

it('previews matches across a whole workspace without writing anything', function () {
    $user = bulkReplaceActor();
    $workspace = $this->createUserWorkspace($user);
    $hit = $this->createForm($user, $workspace, ['title' => 'טופס המוסד לביטוח לאומי']);
    $miss = $this->createForm($user, $workspace, ['title' => 'טופס אחר']);

    $response = $this->postJson(route('open.forms.bulk-replace.preview', $workspace->id), [
        'search' => 'המוסד לביטוח לאומי',
        'scope' => 'workspace',
    ])->assertSuccessful();

    expect($response->json('total_forms'))->toBe(2)
        ->and($response->json('matched_forms'))->toBe(1)
        ->and($response->json('total_matches'))->toBe(1)
        ->and($response->json('sample.0.id'))->toBe($hit->id)
        ->and($response->json('sample.0.snippets.0.match'))->toBe('המוסד לביטוח לאומי')
        ->and($response->json('sample_truncated'))->toBeFalse()
        ->and($hit->fresh()->title)->toBe('טופס המוסד לביטוח לאומי')
        ->and($miss->fresh()->title)->toBe('טופס אחר');
});

it('narrows a preview to the selected forms', function () {
    $user = bulkReplaceActor();
    $workspace = $this->createUserWorkspace($user);
    $selected = $this->createForm($user, $workspace, ['title' => 'א המוסד לביטוח לאומי']);
    $this->createForm($user, $workspace, ['title' => 'ב המוסד לביטוח לאומי']);

    $response = $this->postJson(route('open.forms.bulk-replace.preview', $workspace->id), [
        'search' => 'המוסד לביטוח לאומי',
        'scope' => 'selected',
        'ids' => [$selected->id],
    ])->assertSuccessful();

    expect($response->json('total_forms'))->toBe(1)
        ->and($response->json('matched_forms'))->toBe(1);
});

it('never reads another workspace, even when its ids are passed', function () {
    $user = bulkReplaceActor();
    $workspace = $this->createUserWorkspace($user);
    $mine = $this->createForm($user, $workspace, ['title' => 'המוסד לביטוח לאומי']);

    $otherUser = $this->createUser();
    $otherWorkspace = $this->createUserWorkspace($otherUser);
    $theirs = $this->createForm($otherUser, $otherWorkspace, ['title' => 'המוסד לביטוח לאומי']);

    $response = $this->postJson(route('open.forms.bulk-replace.preview', $workspace->id), [
        'search' => 'המוסד לביטוח לאומי',
        'scope' => 'selected',
        'ids' => [$mine->id, $theirs->id],
    ])->assertSuccessful();

    expect($response->json('matched_forms'))->toBe(1)
        ->and($response->json('sample.0.id'))->toBe($mine->id);
});

it('refuses a preview of a workspace the caller does not own', function () {
    $user = bulkReplaceActor();
    $this->createUserWorkspace($user);
    $otherWorkspace = $this->createUserWorkspace($this->createUser());

    $this->postJson(route('open.forms.bulk-replace.preview', $otherWorkspace->id), [
        'search' => 'x',
        'scope' => 'workspace',
    ])->assertForbidden();
});

it('requires a search term and a known scope', function () {
    $user = bulkReplaceActor();
    $workspace = $this->createUserWorkspace($user);

    $this->postJson(route('open.forms.bulk-replace.preview', $workspace->id), [
        'scope' => 'workspace',
    ])->assertStatus(422)->assertJsonValidationErrors('search');

    $this->postJson(route('open.forms.bulk-replace.preview', $workspace->id), [
        'search' => 'x',
        'scope' => 'everything',
    ])->assertStatus(422)->assertJsonValidationErrors('scope');

    $this->postJson(route('open.forms.bulk-replace.preview', $workspace->id), [
        'search' => 'x',
        'scope' => 'selected',
    ])->assertStatus(422)->assertJsonValidationErrors('ids');
});

// --- Dispatch ------------------------------------------------------------

it('queues the write and records the job as pending before a worker exists', function () {
    Queue::fake();

    $user = bulkReplaceActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['title' => 'המוסד לביטוח לאומי']);
    $this->createForm($user, $workspace, ['title' => 'טופס אחר']);

    $reviewed = $this->postJson(route('open.forms.bulk-replace.preview', $workspace->id), [
        'search' => 'המוסד לביטוח לאומי', 'scope' => 'workspace',
    ])->assertOk()->json('expected_revisions');
    $response = $this->postJson(route('open.forms.bulk-replace', $workspace->id), [
        'expected_revisions' => $reviewed,
        'search' => 'המוסד לביטוח לאומי',
        'replace' => 'הביטוח הלאומי',
        'scope' => 'workspace',
    ])->assertSuccessful();

    $jobId = $response->json('job_id');

    expect($jobId)->toBeString()
        ->and($response->json('total'))->toBe(2);

    $record = BulkFormJobStatus::get($jobId);

    expect($record['status'])->toBe(BulkFormJobStatus::STATUS_PENDING)
        ->and($record['type'])->toBe(BulkFormJobStatus::TYPE_REPLACE)
        ->and($record['workspace_id'])->toBe($workspace->id)
        ->and($record['user_id'])->toBe($user->id);

    Queue::assertPushed(BulkReplaceFormTextJob::class, function ($job) use ($workspace, $reviewed) {
        return $job->workspace->id === $workspace->id
            && $job->search === 'המוסד לביטוח לאומי'
            && $job->replacement === 'הביטוח הלאומי'
            && $job->matchCase === true
            && $job->expectedRevisions === $reviewed;
    });
});

it('accepts an empty replacement as a deletion', function () {
    Queue::fake();

    $user = bulkReplaceActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['title' => 'טופס — טיוטה']);

    $reviewed = $this->postJson(route('open.forms.bulk-replace.preview', $workspace->id), [
        'search' => ' — טיוטה', 'scope' => 'workspace',
    ])->assertOk()->json('expected_revisions');
    $this->postJson(route('open.forms.bulk-replace', $workspace->id), [
        'expected_revisions' => $reviewed,
        'search' => ' — טיוטה',
        'replace' => '',
        'scope' => 'workspace',
    ])->assertSuccessful();

    Queue::assertPushed(BulkReplaceFormTextJob::class, fn ($job) => $job->replacement === '');
});

it('still requires the replacement field to be present on apply', function () {
    Queue::fake();

    $user = bulkReplaceActor();
    $workspace = $this->createUserWorkspace($user);

    $this->postJson(route('open.forms.bulk-replace', $workspace->id), [
        'search' => 'x',
        'scope' => 'workspace',
    ])->assertStatus(422)->assertJsonValidationErrors('replace');

    Queue::assertNotPushed(BulkReplaceFormTextJob::class);
});

it('refuses to queue a run against a workspace the caller does not own', function () {
    Queue::fake();

    $user = bulkReplaceActor();
    $this->createUserWorkspace($user);
    $otherWorkspace = $this->createUserWorkspace($this->createUser());

    $this->postJson(route('open.forms.bulk-replace', $otherWorkspace->id), [
        'search' => 'x',
        'replace' => 'y',
        'scope' => 'workspace',
    ])->assertForbidden();

    Queue::assertNotPushed(BulkReplaceFormTextJob::class);
});

// --- Status --------------------------------------------------------------

it('reports job progress to its owner and hides it from everyone else', function () {
    $user = bulkReplaceActor();
    $workspace = $this->createUserWorkspace($user);

    $jobId = BulkFormJobStatus::newJobId();
    BulkFormJobStatus::queue($jobId, $workspace->id, $user->id, BulkFormJobStatus::TYPE_REPLACE, 5);

    $this->getJson(route('open.forms.bulk-replace.status', [$workspace->id, $jobId]))
        ->assertSuccessful()
        ->assertJsonPath('job.status', BulkFormJobStatus::STATUS_PENDING)
        ->assertJsonPath('job.total', 5);

    $this->getJson(route('open.forms.bulk-replace.status', [$workspace->id, BulkFormJobStatus::newJobId()]))
        ->assertNotFound();

    // Same id, different workspace: possession of the uuid is not ownership.
    $otherWorkspace = $this->createUserWorkspace($user);
    $this->getJson(route('open.forms.bulk-replace.status', [$otherWorkspace->id, $jobId]))
        ->assertNotFound();
});

// --- The job itself ------------------------------------------------------

function runBulkReplace($workspace, User $user, string $search, string $replace, ?array $ids = null, bool $matchCase = true): array
{
    $jobId = BulkFormJobStatus::newJobId();
    BulkFormJobStatus::queue($jobId, $workspace->id, $user->id, BulkFormJobStatus::TYPE_REPLACE, 0);

    $expected = $workspace->forms()->when($ids !== null, fn ($query) => $query->whereIn('id', $ids))
        ->pluck('definition_revision', 'id')->all();
    (new BulkReplaceFormTextJob($workspace, $jobId, $user->id, $search, $replace, $matchCase, $expected))
        ->handle(new FormTextReplacer(), app(FormDefinitionOperations::class));

    return BulkFormJobStatus::get($jobId);
}

it('rewrites every matching form and reports what it did', function () {
    $user = bulkReplaceActor();
    $workspace = $this->createUserWorkspace($user);
    $a = $this->createForm($user, $workspace, ['title' => 'א המוסד לביטוח לאומי']);
    $b = $this->createForm($user, $workspace, [
        'title' => 'ב המוסד לביטוח לאומי',
        'submit_button_text' => 'שליחה אל המוסד לביטוח לאומי',
    ]);
    $untouched = $this->createForm($user, $workspace, ['title' => 'ג ללא התאמה']);

    $record = runBulkReplace($workspace, $user, 'המוסד לביטוח לאומי', 'הביטוח הלאומי');

    expect($record['status'])->toBe(BulkFormJobStatus::STATUS_COMPLETED)
        ->and($record['progress'])->toBe(100)
        ->and($record['updated'])->toBe(2)
        ->and($record['replacements'])->toBe(3)
        ->and($record['skipped'])->toBe(1)
        ->and($record['failed'])->toBe([])
        ->and($a->fresh()->title)->toBe('א הביטוח הלאומי')
        ->and($b->fresh()->title)->toBe('ב הביטוח הלאומי')
        ->and($b->fresh()->submit_button_text)->toBe('שליחה אל הביטוח הלאומי')
        ->and($untouched->fresh()->title)->toBe('ג ללא התאמה');
});

it('snapshots the state before the change, so the run is undoable', function () {
    $user = bulkReplaceActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'המוסד לביטוח לאומי']);

    $before = FormVersion::where('form_id', $form->id)->count();

    runBulkReplace($workspace, $user, 'המוסד לביטוח לאומי', 'הביטוח הלאומי');

    $versions = FormVersion::where('form_id', $form->id)->orderByDesc('id')->get();

    expect($versions)->toHaveCount($before + 1)
        ->and($versions->first()->snapshot['title'])->toBe('המוסד לביטוח לאומי')
        ->and($form->fresh()->title)->toBe('הביטוח הלאומי');
});

it('does not burn a version slot on a form it did not change', function () {
    $user = bulkReplaceActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'ללא התאמה']);

    $before = FormVersion::where('form_id', $form->id)->count();

    runBulkReplace($workspace, $user, 'המוסד לביטוח לאומי', 'הביטוח הלאומי');

    expect(FormVersion::where('form_id', $form->id)->count())->toBe($before);
});

it('leaves forms outside the selection alone', function () {
    $user = bulkReplaceActor();
    $workspace = $this->createUserWorkspace($user);
    $chosen = $this->createForm($user, $workspace, ['title' => 'המוסד לביטוח לאומי א']);
    $other = $this->createForm($user, $workspace, ['title' => 'המוסד לביטוח לאומי ב']);

    $record = runBulkReplace($workspace, $user, 'המוסד לביטוח לאומי', 'הביטוח הלאומי', [$chosen->id]);

    expect($record['updated'])->toBe(1)
        ->and($chosen->fresh()->title)->toBe('הביטוח הלאומי א')
        ->and($other->fresh()->title)->toBe('המוסד לביטוח לאומי ב');
});

it('records a failure record instead of aborting the whole run', function () {
    $user = bulkReplaceActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['title' => 'המוסד לביטוח לאומי']);

    // A user who is not a member of the workspace: every form fails the
    // per-form policy check, and the run still completes with a report.
    $outsider = $this->createUser();

    $record = runBulkReplace($workspace, $outsider, 'המוסד לביטוח לאומי', 'הביטוח הלאומי');

    expect($record['status'])->toBe(BulkFormJobStatus::STATUS_COMPLETED)
        ->and($record['updated'])->toBe(0)
        ->and($record['failed'])->toHaveCount(1)
        ->and($record['failed'][0]['reason'])->toBe('forbidden');
});

it('marks the record failed when the run cannot start at all', function () {
    $user = bulkReplaceActor();
    $workspace = $this->createUserWorkspace($user);

    $jobId = BulkFormJobStatus::newJobId();
    BulkFormJobStatus::queue($jobId, $workspace->id, $user->id, BulkFormJobStatus::TYPE_REPLACE, 0);

    $job = new BulkReplaceFormTextJob($workspace, $jobId, 99_999_999, 'a', 'b', true, []);

    expect(fn () => $job->handle(new FormTextReplacer(), app(FormDefinitionOperations::class)))
        ->toThrow(ModelNotFoundException::class);

    expect(BulkFormJobStatus::get($jobId)['status'])->toBe(BulkFormJobStatus::STATUS_FAILED);
});
