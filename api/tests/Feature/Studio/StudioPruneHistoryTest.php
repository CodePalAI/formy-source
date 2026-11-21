<?php

use App\Models\AdminAuditLog;
use App\Models\Studio\StudioChatMessage;
use App\Models\Studio\StudioConversation;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunItem;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\StudioFakes;

/**
 * Before a demo the history lists show only what should be shown: rehearsal
 * runs and their conversations are hidden, never deleted, and nothing a
 * document went through is touched.
 */
beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    StudioFakes::engine();
    [$this->user, $this->workspace] = StudioFakes::actingMember();

    $this->document = StudioDocument::find($this->post(route('studio.documents.store', $this->workspace), [
        'files' => [UploadedFile::fake()->createWithContent('a.pdf', DocumentFixtures::pdf(1))],
    ], ['Accept' => 'application/json'])->json('accepted.0.document.id'));

    $run = function (string $instruction, string $status, bool $applied = false, ?string $at = null) {
        $run = StudioRun::query()->create(['workspace_id' => $this->workspace->id, 'instruction' => $instruction, 'status' => $status, 'created_by' => $this->user->id]);
        $run->forceFill(['created_at' => $at ?? now()->subDay()])->save();
        if ($applied) {
            StudioRunItem::query()->create(['run_id' => $run->id, 'document_id' => $this->document->id, 'status' => 'approved', 'grade' => 'green',
                'base_version_id' => $this->document->current_version_id, 'result_version_id' => $this->document->current_version_id]);
        }
        $conversation = StudioConversation::query()->create(['workspace_id' => $this->workspace->id, 'user_id' => $this->user->id, 'title_he' => $instruction]);
        $conversation->forceFill(['created_at' => $at ?? now()->subDay()])->save();
        StudioChatMessage::query()->create(['conversation_id' => $conversation->id, 'workspace_id' => $this->workspace->id, 'user_id' => $this->user->id,
            'role' => StudioChatMessage::ROLE_ASSISTANT, 'kind' => 'change', 'status' => 'done', 'text' => $instruction, 'run_id' => $run->id]);

        return $run;
    };

    $this->planned = $run('rehearsal: plan only', StudioRun::STATUS_PLANNED);
    $this->applied = $run('rehearsal: applied', StudioRun::STATUS_COMPLETED, true);
    $this->kept = $run('the full-library run', StudioRun::STATUS_COMPLETED, true);
    $this->running = $run('still working', StudioRun::STATUS_RUNNING);
    $this->today = $run('the live demo', StudioRun::STATUS_PLANNED, false, now()->addMinute()->toDateTimeString());
});

function visibleRuns(): array
{
    return collect(test()->getJson(route('studio.runs.index', test()->workspace))->assertOk()->json('data'))->pluck('instruction')->all();
}

function visibleConversations(): array
{
    return collect(test()->getJson(route('studio.chat.index', test()->workspace))->assertOk()->json('data'))->pluck('title_he')->all();
}

it('says what it would hide and hides nothing on a dry run', function () {
    $this->artisan('studio:prune-history', ['workspace' => $this->workspace->id, '--keep' => [substr($this->kept->id, -12)], '--dry-run' => true])
        ->expectsOutputToContain('Would hide 1 run(s) and 1 conversation(s); 1 run(s) that changed documents stay')
        ->assertSuccessful();

    expect(visibleRuns())->toHaveCount(5);
});

it('hides rehearsals before a time, keeps what it is told to and what still works, and touches no document', function () {
    config(['audit.categories.workspace' => true]);
    $versions = $this->document->versions()->count();
    $pinned = $this->postJson(route('studio.checks.store', $this->workspace), ['kind' => 'phrase_present', 'params' => ['phrase' => 'דואר רשום', 'morphology' => 'he_prefixes'], 'label_he' => 'דואר רשום'])->assertCreated()->json('check.id');
    $checks = collect($this->getJson(route('studio.checks.index', $this->workspace))->json('checks'))->pluck('id')->all();

    $this->artisan('studio:prune-history', ['workspace' => $this->workspace->id, '--keep' => [$this->kept->id]])->assertSuccessful();

    expect(visibleRuns())->toEqualCanonicalizing(['rehearsal: applied', 'the full-library run', 'still working', 'the live demo'])
        ->and(visibleConversations())->toEqualCanonicalizing(['rehearsal: applied', 'the full-library run', 'still working', 'the live demo'])
        ->and(AdminAuditLog::query()->where('action', 'studio.history.hidden')->first()?->meta)->toMatchArray(['run_count' => 1, 'conversation_count' => 1]);

    // A run that changed documents goes only when asked; its versions stay, and it still opens by id.
    $this->artisan('studio:prune-history', ['workspace' => $this->workspace->id, '--keep' => [$this->kept->id], '--include-applied' => true])->assertSuccessful();

    expect(visibleRuns())->toEqualCanonicalizing(['the full-library run', 'still working', 'the live demo'])
        ->and($this->document->versions()->count())->toBe($versions)
        ->and(StudioRunItem::query()->where('run_id', $this->applied->id)->exists())->toBeTrue();
    $this->getJson(route('studio.runs.show', [$this->workspace, $this->applied->id]))->assertOk();

    // Checks, the hand-pinned one among them, are not history.
    expect($pinned)->not->toBeNull()
        ->and(collect($this->getJson(route('studio.checks.index', $this->workspace))->json('checks'))->pluck('id')->all())->toBe($checks);

    $this->artisan('studio:prune-history', ['workspace' => $this->workspace->id, '--restore' => true])->assertSuccessful();
    expect(visibleRuns())->toHaveCount(5);
});

it('refuses a run id it cannot tell apart', function () {
    $this->artisan('studio:prune-history', ['workspace' => $this->workspace->id, '--keep' => ['zzzz']])
        ->expectsOutputToContain('matches 0 runs')
        ->assertFailed();
});
