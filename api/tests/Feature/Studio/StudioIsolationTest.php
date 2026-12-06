<?php

use App\Models\Studio\StudioChatMessage;
use App\Models\Studio\StudioCheck;
use App\Models\Studio\StudioConversation;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioGeneratedForm;
use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunItem;
use App\Models\Studio\StudioTemplate;
use App\Service\Studio\StudioChecks;
use App\Service\Studio\StudioQuery;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\StudioFakes;

/*
 * One workspace's studio never reaches another's: every document, version,
 * run, item, template, generated form, saved question, conversation, turn
 * and export of another workspace is a 404 through this one - also for a
 * person who is a member of both - and its routes are closed to anyone who
 * is not its member.
 */
beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    StudioFakes::engine(['inspect' => fn (Request $request) => StudioFakes::inspect(['text' => 'טופס בקשה. המוסד לביטוח לאומי.'])]);

    // Theirs: a workspace with one of everything.
    [$this->owner, $this->theirs] = StudioFakes::actingMember();
    $this->document = StudioDocument::findOrFail($this->post(route('studio.documents.store', $this->theirs), [
        'files' => [UploadedFile::fake()->createWithContent('a.pdf', DocumentFixtures::pdf(1))],
    ], ['Accept' => 'application/json'])->json('accepted.0.document.id'));
    $this->run = StudioRun::query()->create([
        'workspace_id' => $this->theirs->id, 'instruction' => 'שנו את המוסד לביטוח לאומי', 'status' => StudioRun::STATUS_COMPLETED, 'created_by' => $this->owner->id,
    ]);
    $this->item = StudioRunItem::query()->create([
        'run_id' => $this->run->id, 'document_id' => $this->document->id, 'is_preview' => false,
        'base_version_id' => $this->document->current_version_id, 'status' => StudioRunItem::STATUS_GREEN,
    ]);
    $this->template = StudioTemplate::query()->create(['workspace_id' => $this->theirs->id, 'name' => 'שלהם', 'settings' => [], 'kind' => StudioTemplate::KIND_QUICK]);
    $this->generated = StudioGeneratedForm::query()->create(['workspace_id' => $this->theirs->id, 'status' => StudioGeneratedForm::STATUS_READY, 'created_by' => $this->owner->id]);
    $query = StudioChecks::queryFor('old_logo', []);
    $this->check = StudioCheck::query()->create([
        'workspace_id' => $this->theirs->id, 'kind' => 'old_logo', 'params' => [], 'query' => $query,
        'signature' => StudioQuery::signature($query), 'label_he' => 'שלהם', 'is_default' => false, 'position' => 1,
    ]);
    $this->conversation = StudioConversation::query()->create(['workspace_id' => $this->theirs->id, 'user_id' => $this->owner->id]);
    $this->turn = $this->conversation->messages()->create([
        'workspace_id' => $this->theirs->id, 'user_id' => $this->owner->id, 'role' => StudioChatMessage::ROLE_ASSISTANT, 'status' => StudioChatMessage::STATUS_DONE, 'text' => 'x',
    ]);
    $this->export = $this->postJson(route('studio.exports.store', $this->theirs), ['document_ids' => [$this->document->id]])->assertStatus(202)->json('export.id');

    $this->theirIds = fn (): array => [
        ['get', 'studio.documents.show', ['document' => $this->document->id]],
        ['delete', 'studio.documents.destroy', ['document' => $this->document->id]],
        ['post', 'studio.documents.rollback', ['document' => $this->document->id], ['version_id' => $this->document->current_version_id]],
        ['post', 'studio.documents.reinspect', ['document' => $this->document->id]],
        ['get', 'studio.documents.download', ['document' => $this->document->id, 'version' => $this->document->current_version_id]],
        ['get', 'studio.documents.pages', ['document' => $this->document->id, 'version' => $this->document->current_version_id]],
        ['get', 'studio.runs.show', ['run' => $this->run->id]],
        ['patch', 'studio.runs.plan', ['run' => $this->run->id], ['rules' => []]],
        ['get', 'studio.runs.occurrences', ['run' => $this->run->id]],
        ['get', 'studio.runs.progress', ['run' => $this->run->id]],
        ['get', 'studio.runs.items', ['run' => $this->run->id]],
        ['post', 'studio.runs.start', ['run' => $this->run->id]],
        ['post', 'studio.runs.cancel', ['run' => $this->run->id]],
        ['post', 'studio.runs.retry-failed', ['run' => $this->run->id]],
        ['post', 'studio.runs.approve-green', ['run' => $this->run->id]],
        ['post', 'studio.runs.rollback', ['run' => $this->run->id]],
        ['post', 'studio.runs.items.approve', ['run' => $this->run->id, 'item' => $this->item->id]],
        ['post', 'studio.runs.items.reject', ['run' => $this->run->id, 'item' => $this->item->id]],
        ['get', 'studio.exports.show', ['export' => $this->export]],
        ['delete', 'studio.checks.destroy', ['check' => $this->check->id]],
        ['get', 'studio.chat.show', ['conversation' => $this->conversation->id]],
        ['get', 'studio.chat.turns.show', ['turn' => $this->turn->id]],
        ['post', 'studio.chat.turns.cancel', ['turn' => $this->turn->id]],
        ['get', 'studio.templates.show', ['template' => $this->template->id]],
        ['patch', 'studio.templates.update', ['template' => $this->template->id], ['name_he' => 'שלי']],
        ['delete', 'studio.templates.destroy', ['template' => $this->template->id]],
        ['post', 'studio.templates.duplicate', ['template' => $this->template->id]],
        ['post', 'studio.templates.test', ['template' => $this->template->id]],
        ['get', 'studio.generated.show', ['generated' => $this->generated->id]],
        ['post', 'studio.generated.save', ['generated' => $this->generated->id]],
        ['post', 'studio.generated.render', ['generated' => $this->generated->id]],
    ];
    $this->call = fn (array $route, $workspace) => $this->json(strtoupper($route[0]), route($route[1], ['workspace' => $workspace] + $route[2]), $route[3] ?? []);
    // Another studio workspace, for this person or that.
    $this->workspaceOf = function (\App\Models\User $user): \App\Models\Workspace {
        $workspace = \App\Models\Workspace::create(['name' => 'אחרת', 'icon' => '🧪']);
        $user->workspaces()->attach($workspace->id, ['role' => 'admin']);
        StudioFakes::grant($workspace);

        return $workspace;
    };
});

it('answers 404 through another workspace for every one of a workspace\'s ids, and changes nothing', function () {
    $me = $this->createUser();
    $mine = ($this->workspaceOf)($me);
    $this->actingAs($me);

    foreach (($this->theirIds)() as $route) {
        expect(($this->call)($route, $mine)->status())->toBe(404, $route[1]);
    }
    // Their ids in a body: a run, a list export, a question about them, a pin of their turn.
    $this->postJson(route('studio.runs.store', $mine), ['instruction' => 'שנו את המוסד', 'document_ids' => [$this->document->id]])->assertStatus(422);
    $this->postJson(route('studio.exports.list', $mine), ['document_ids' => [$this->document->id]])->assertStatus(422);
    $this->postJson(route('studio.exports.list', $mine), ['turn_id' => $this->turn->id])->assertNotFound();
    $this->postJson(route('studio.checks.store', $mine), ['message_id' => $this->turn->id])->assertStatus(422);
    expect(StudioCheck::query()->where('workspace_id', $mine->id)->count())->toBe(0);

    expect(StudioDocument::find($this->document->id))->not->toBeNull()
        ->and($this->item->fresh()->status)->toBe(StudioRunItem::STATUS_GREEN)
        ->and(StudioTemplate::find($this->template->id)->name)->toBe('שלהם')
        ->and(StudioCheck::find($this->check->id))->not->toBeNull()
        ->and($this->run->fresh()->status)->toBe(StudioRun::STATUS_COMPLETED);
});

it('answers 404 through one workspace for the other\'s ids to a member of both', function () {
    $mine = ($this->workspaceOf)($this->owner);
    expect($this->owner->workspaces()->pluck('workspaces.id')->all())->toContain($this->theirs->id, $mine->id);

    foreach (($this->theirIds)() as $route) {
        expect(($this->call)($route, $mine)->status())->toBe(404, $route[1]);
    }
});

it('closes a workspace\'s studio to anyone who is not its member', function () {
    $me = $this->createUser();
    ($this->workspaceOf)($me);
    $this->actingAs($me);

    foreach (($this->theirIds)() as $route) {
        expect(($this->call)($route, $this->theirs)->status())->toBe(403, $route[1]);
    }
});
