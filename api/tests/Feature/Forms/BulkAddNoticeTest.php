<?php

declare(strict_types=1);

/*
| Formy — add one standing notice to a workspace's forms.
|
| The half of a bulk edit that find & replace cannot do. Replace rewrites a
| sentence that is already there; this adds one that is not, which is what
| "put 'contact us on WhatsApp' on all 600 forms" actually asks for.
|
| These tests cover the seam between HTTP and the queue — scoping, ownership,
| validation and the status record — plus the job's promises about version
| history, repeat runs and partial failure. `FormNoticeAppenderTest` covers what
| the block itself looks like.
*/

use App\Jobs\Form\BulkAddFormNoticeJob;
use App\Models\Forms\FormVersion;
use App\Models\User;
use App\Service\Forms\BulkFormJobStatus;
use App\Service\Forms\FormNoticeAppender;
use App\Service\Forms\FormDefinitionOperations;
use Illuminate\Support\Facades\Queue;
use Laravel\Sanctum\Sanctum;

beforeEach(function () {
    config([
        'formy.actor_provider' => 'local',
        'formy.local_actor.email' => 'local@formy.test',
    ]);
});

function noticeActor(): User
{
    $email = config('formy.local_actor.email', 'local@formy.test');
    $user = User::firstWhere('email', $email) ?? User::factory()->create(['email' => $email]);
    Sanctum::actingAs($user);

    return $user;
}

/**
 * Run the job the way a worker would: against a record the controller already
 * wrote. `BulkFormJobStatus` merges into that record rather than creating one,
 * so a job run without it reports into nothing.
 */
function runNoticeJob(array $arguments): void
{
    [$workspace, $jobId, $userId] = $arguments;
    $ids = $arguments[5];
    $arguments[5] = $workspace->forms()->when($ids !== null, fn ($query) => $query->whereIn('id', $ids))
        ->pluck('definition_revision', 'id')->all();

    BulkFormJobStatus::queue($jobId, $workspace->id, $userId, BulkFormJobStatus::TYPE_NOTICE, 0);

    (new BulkAddFormNoticeJob(...$arguments))->handle(
        new FormNoticeAppender(),
        app(FormDefinitionOperations::class)
    );
}

const NOTICE = '<p>פנו אלינו ב-WhatsApp</p>';

// --- Preview -------------------------------------------------------------

it('previews which forms would take the notice', function () {
    $user = noticeActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['title' => 'א']);
    $this->createForm($user, $workspace, ['title' => 'ב']);

    $response = $this->postJson(route('open.forms.bulk-notice.preview', $workspace->id), [
        'content' => NOTICE,
        'position' => 'end',
        'scope' => 'workspace',
    ]);

    $response->assertOk()
        ->assertJsonPath('total_forms', 2)
        ->assertJsonPath('will_change', 2)
        ->assertJsonPath('already_present', 0);
});

it('reports a form that already carries the notice as unchanged', function () {
    $user = noticeActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, [
        'title' => 'כבר יש',
        'properties' => [['id' => 'a', 'name' => 'n', 'type' => 'nf-text', 'content' => NOTICE]],
    ]);
    $this->createForm($user, $workspace, ['title' => 'עוד לא']);

    $this->postJson(route('open.forms.bulk-notice.preview', $workspace->id), [
        'content' => NOTICE,
        'position' => 'end',
        'scope' => 'workspace',
    ])
        ->assertOk()
        ->assertJsonPath('will_change', 1)
        ->assertJsonPath('already_present', 1);
});

it('previews only the selected forms when asked', function () {
    $user = noticeActor();
    $workspace = $this->createUserWorkspace($user);
    $chosen = $this->createForm($user, $workspace, ['title' => 'א']);
    $this->createForm($user, $workspace, ['title' => 'ב']);

    $this->postJson(route('open.forms.bulk-notice.preview', $workspace->id), [
        'content' => NOTICE,
        'position' => 'end',
        'scope' => 'selected',
        'ids' => [$chosen->id],
    ])
        ->assertOk()
        ->assertJsonPath('total_forms', 1);
});

it('writes nothing while previewing', function () {
    $user = noticeActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'א']);
    $before = $form->properties;

    $this->postJson(route('open.forms.bulk-notice.preview', $workspace->id), [
        'content' => NOTICE,
        'position' => 'end',
        'scope' => 'workspace',
    ])->assertOk();

    expect($form->fresh()->properties)->toBe($before);
});

// --- Queueing ------------------------------------------------------------

it('queues the run and hands back a job id to poll', function () {
    Queue::fake();
    $user = noticeActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['title' => 'א']);

    $reviewed = $this->postJson(route('open.forms.bulk-notice.preview', $workspace->id), [
        'content' => NOTICE, 'position' => 'end', 'scope' => 'workspace',
    ])->assertOk()->json('expected_revisions');
    $response = $this->postJson(route('open.forms.bulk-notice', $workspace->id), [
        'expected_revisions' => $reviewed,
        'content' => NOTICE,
        'position' => 'end',
        'scope' => 'workspace',
    ]);

    $response->assertOk()->assertJsonStructure(['job_id', 'total']);

    Queue::assertPushed(BulkAddFormNoticeJob::class);

    // Written before dispatch, so a poll arriving first finds a pending record
    // rather than a 404.
    $record = BulkFormJobStatus::getFor($response->json('job_id'), $workspace->id, $user->id);
    expect($record)->not->toBeNull()
        ->and($record['status'])->toBe(BulkFormJobStatus::STATUS_PENDING);
});

it('refuses a workspace the user does not own', function () {
    $user = noticeActor();
    $this->createUserWorkspace($user);

    $stranger = User::factory()->create();
    $theirs = $this->createUserWorkspace($stranger);

    $this->postJson(route('open.forms.bulk-notice', $theirs->id), [
        'content' => NOTICE,
        'position' => 'end',
        'scope' => 'workspace',
    ])->assertForbidden();
});

// --- Validation ----------------------------------------------------------

it('rejects an empty notice', function () {
    $user = noticeActor();
    $workspace = $this->createUserWorkspace($user);

    $this->postJson(route('open.forms.bulk-notice', $workspace->id), [
        'content' => '',
        'position' => 'end',
        'scope' => 'workspace',
    ])->assertStatus(422)->assertJsonValidationErrors('content');
});

it('rejects a position it does not understand', function () {
    $user = noticeActor();
    $workspace = $this->createUserWorkspace($user);

    $this->postJson(route('open.forms.bulk-notice', $workspace->id), [
        'content' => NOTICE,
        'position' => 'sideways',
        'scope' => 'workspace',
    ])->assertStatus(422)->assertJsonValidationErrors('position');
});

it('rejects a selected scope with no ids', function () {
    $user = noticeActor();
    $workspace = $this->createUserWorkspace($user);

    $this->postJson(route('open.forms.bulk-notice', $workspace->id), [
        'content' => NOTICE,
        'position' => 'end',
        'scope' => 'selected',
    ])->assertStatus(422)->assertJsonValidationErrors('ids');
});

it('rejects a notice longer than the cap', function () {
    $user = noticeActor();
    $workspace = $this->createUserWorkspace($user);

    $this->postJson(route('open.forms.bulk-notice', $workspace->id), [
        'content' => str_repeat('א', FormNoticeAppender::MAX_CONTENT_LENGTH + 1),
        'position' => 'end',
        'scope' => 'workspace',
    ])->assertStatus(422)->assertJsonValidationErrors('content');
});

// --- The job itself ------------------------------------------------------

it('adds the notice to every form in the workspace', function () {
    $user = noticeActor();
    $workspace = $this->createUserWorkspace($user);
    $one = $this->createForm($user, $workspace, ['title' => 'א']);
    $two = $this->createForm($user, $workspace, ['title' => 'ב']);

    $jobId = BulkFormJobStatus::newJobId();
    runNoticeJob([$workspace, $jobId, $user->id, NOTICE, 'end', null]);

    foreach ([$one, $two] as $form) {
        $properties = $form->fresh()->properties;
        $last = end($properties);

        expect($last['type'])->toBe('nf-text')
            ->and($last['content'])->toBe(NOTICE);
    }

    $record = BulkFormJobStatus::getFor($jobId, $workspace->id, $user->id);

    expect($record['status'])->toBe(BulkFormJobStatus::STATUS_COMPLETED)
        ->and($record['updated'])->toBe(2)
        ->and($record['skipped'])->toBe(0);
});

it('touches only the selected forms', function () {
    $user = noticeActor();
    $workspace = $this->createUserWorkspace($user);
    $chosen = $this->createForm($user, $workspace, ['title' => 'א']);
    $other = $this->createForm($user, $workspace, ['title' => 'ב']);
    $before = $other->properties;

    runNoticeJob([$workspace, BulkFormJobStatus::newJobId(), $user->id, NOTICE, 'end', [$chosen->id]]);

    expect($other->fresh()->properties)->toBe($before);
    expect($chosen->fresh()->properties)->toHaveCount(count($chosen->properties) + 1);
});

it('snapshots a form before changing it, so the notice can be undone', function () {
    $user = noticeActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'א']);
    $before = $form->properties;

    runNoticeJob([$workspace, BulkFormJobStatus::newJobId(), $user->id, NOTICE, 'end', null]);

    $version = FormVersion::where('form_id', $form->id)->latest('id')->first();

    // The snapshot must be the state being restored *to*, not the one the job
    // just produced.
    expect($version)->not->toBeNull()
        ->and($version->snapshot['properties'])->toBe($before);
});

it('does not spend a version slot on a form that already carries the notice', function () {
    $user = noticeActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'title' => 'כבר יש',
        'properties' => [['id' => 'a', 'name' => 'n', 'type' => 'nf-text', 'content' => NOTICE]],
    ]);

    runNoticeJob([$workspace, BulkFormJobStatus::newJobId(), $user->id, NOTICE, 'end', null]);

    expect(FormVersion::where('form_id', $form->id)->count())->toBe(0);
});

it('is safe to run twice', function () {
    $user = noticeActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'א']);
    $originalCount = count($form->properties);

    runNoticeJob([$workspace, BulkFormJobStatus::newJobId(), $user->id, NOTICE, 'end', null]);

    $second = BulkFormJobStatus::newJobId();
    runNoticeJob([$workspace, $second, $user->id, NOTICE, 'end', null]);

    expect($form->fresh()->properties)->toHaveCount($originalCount + 1);

    $record = BulkFormJobStatus::getFor($second, $workspace->id, $user->id);

    expect($record['updated'])->toBe(0)
        ->and($record['skipped'])->toBe(1);
});

it('adds the notice at the start when asked', function () {
    $user = noticeActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'א']);

    runNoticeJob([$workspace, BulkFormJobStatus::newJobId(), $user->id, NOTICE, 'start', null]);

    expect($form->fresh()->properties[0]['type'])->toBe('nf-text');
});

it('reports progress as it goes', function () {
    $user = noticeActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['title' => 'א']);

    $jobId = BulkFormJobStatus::newJobId();
    runNoticeJob([$workspace, $jobId, $user->id, NOTICE, 'end', null]);

    $record = BulkFormJobStatus::getFor($jobId, $workspace->id, $user->id);

    expect($record['processed'])->toBe(1)
        ->and($record['total'])->toBe(1);
});

it('records a failure against the job rather than losing it', function () {
    $user = noticeActor();
    $workspace = $this->createUserWorkspace($user);
    $jobId = BulkFormJobStatus::newJobId();

    BulkFormJobStatus::queue($jobId, $workspace->id, $user->id, BulkFormJobStatus::TYPE_NOTICE, 1);

    (new BulkAddFormNoticeJob($workspace, $jobId, $user->id, NOTICE, 'end', []))
        ->failed(new RuntimeException('worker died'));

    $record = BulkFormJobStatus::getFor($jobId, $workspace->id, $user->id);

    expect($record['status'])->toBe(BulkFormJobStatus::STATUS_FAILED)
        ->and($record['error_message'])->not->toBeEmpty();
});

// --- Status --------------------------------------------------------------

it('does not hand one user another user\'s job', function () {
    $user = noticeActor();
    $workspace = $this->createUserWorkspace($user);

    $jobId = BulkFormJobStatus::newJobId();
    BulkFormJobStatus::queue($jobId, $workspace->id, $user->id + 999, BulkFormJobStatus::TYPE_NOTICE, 1);

    $this->getJson(route('open.forms.bulk-notice.status', [$workspace->id, $jobId]))
        ->assertNotFound();
});

it('answers a poll for an unknown job with a 404', function () {
    $user = noticeActor();
    $workspace = $this->createUserWorkspace($user);

    $this->getJson(route('open.forms.bulk-notice.status', [$workspace->id, 'no-such-job']))
        ->assertNotFound();
});
