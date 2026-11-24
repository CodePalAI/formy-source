<?php

use App\Jobs\Form\ReadAiFormDocument;
use App\Models\AdminAuditLog;
use App\Models\Forms\AI\AiFormCompletion;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\StudioFakes;

/**
 * "אפשר להפוך את טופס 972 לטופס מקוון?" — yes: a library form is read the way
 * "ייבוא מסמכים" reads an upload, metered the same, and built as a draft.
 */
beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    StudioFakes::engine();
    [$this->user, $this->workspace] = StudioFakes::actingMember();
    $this->id = $this->post(route('studio.documents.store', $this->workspace), [
        'files' => [UploadedFile::fake()->createWithContent('972.pdf', DocumentFixtures::pdf(1))],
    ], ['Accept' => 'application/json'])->json('accepted.0.document.id');
});

it('imports a library form as a draft online form, one metered read, followed by the bulk import status', function () {
    Queue::fake([ReadAiFormDocument::class]);
    config(['audit.categories.workspace' => true]);

    $response = $this->postJson(route('studio.documents.import-form', [$this->workspace, $this->id]))
        ->assertStatus(202)
        ->assertJsonPath('file_name', '972.pdf');
    $completion = AiFormCompletion::find($response->json('completion_id'));

    expect($completion->type)->toBe(AiFormCompletion::TYPE_FORM_DOCUMENT)
        ->and($completion->context['import']['workspace_id'])->toBe($this->workspace->id)
        ->and($completion->context['mime_type'])->toBe('application/pdf')
        ->and($completion->context['studio_document_id'])->toBe($this->id)
        ->and(Storage::exists($completion->context['file_path']))->toBeTrue()
        ->and(AdminAuditLog::query()->where('action', 'studio.document.imported_as_form')->first()?->meta)
        ->toMatchArray(['document_id' => $this->id, 'completion_id' => $completion->id]);
    Queue::assertPushed(ReadAiFormDocument::class, 1);

    $this->postJson(route('open.forms.bulk-import.status', $this->workspace->id), ['ids' => [$completion->id]])
        ->assertOk()
        ->assertJsonPath('documents.0.completion_id', $completion->id)
        ->assertJsonPath('documents.0.file_name', '972.pdf');
});

it('imports only a form of this workspace, behind the studio gate', function () {
    Queue::fake([ReadAiFormDocument::class]);
    $other = $this->createUserWorkspace($this->user);
    StudioFakes::grant($other);

    $this->postJson(route('studio.documents.import-form', [$other, $this->id]))->assertNotFound();
    Queue::assertNothingPushed();
});

it('refuses once, as the app refuses a spent AI allowance everywhere, and keeps no copy of the file', function () {
    Queue::fake([ReadAiFormDocument::class]);
    $allowance = (int) \App\Service\Plans\PlanPolicy::aiGenerationsAllowance($this->user);
    for ($used = 0; $used < $allowance; $used++) {
        \App\Service\Plans\PlanPolicy::assertCanGenerateAi($this->user);
    }
    expect($allowance)->toBeGreaterThan(0);

    $response = $this->postJson(route('studio.documents.import-form', [$this->workspace, $this->id]))
        ->assertStatus(403)
        ->assertJsonPath('type', 'plan_limit')
        ->assertJsonPath('code', 'ai_generations');

    expect($response->json('message'))->not->toBe('')
        ->and(Storage::allFiles('tmp'))->toBe([])
        ->and(AiFormCompletion::query()->count())->toBe(0);
    Queue::assertNothingPushed();
});

it('is refused to a non-member and to a read-only member, as creating a form is', function () {
    Queue::fake([ReadAiFormDocument::class]);

    $outsider = $this->createUser();
    $this->actingAs($outsider);
    $this->postJson(route('studio.documents.import-form', [$this->workspace, $this->id]))->assertForbidden();

    $readonly = $this->createUser();
    $this->workspace->users()->attach($readonly, ['role' => 'readonly']);
    $this->actingAs($readonly);
    $this->postJson(route('studio.documents.import-form', [$this->workspace, $this->id]))->assertForbidden();

    Queue::assertNothingPushed();
    expect(AiFormCompletion::query()->count())->toBe(0);
});
