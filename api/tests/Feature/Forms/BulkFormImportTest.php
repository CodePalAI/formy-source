<?php

declare(strict_types=1);

/*
| Formy — importing an archive of paper forms.
|
| The feature exists because an organisation arriving with six hundred printable
| forms cannot use a flow built around reviewing one document at a time. The
| single upload is a conversation; this is a migration.
|
| Two things make it a migration rather than a faster conversation, and both are
| held here: each document costs exactly one metered read, not two, and every
| form it produces is a draft — so an import finishes regardless of how many
| forms the workspace's plan lets it publish, and nothing goes live unread.
*/

use App\Http\Requests\AiImportDocumentsRequest;
use App\Jobs\Form\ReadAiFormDocument;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Forms\FormDocumentConverter;
use App\Service\Forms\ImportedFormCreator;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;

function importUpload(string $name = 'form.pdf'): UploadedFile
{
    return UploadedFile::fake()->create($name, 12, 'application/pdf');
}

function importedDocument(array $overrides = []): array
{
    return array_merge([
        'title' => 'בקשה לקצבת ילדים',
        'summary' => 'טופס בקשה',
        'notes' => '',
        'fields' => [
            ['label' => 'שם מלא', 'type' => 'text', 'required' => true, 'options' => [], 'help' => ''],
            ['label' => 'ת"ז', 'type' => 'text', 'required' => true, 'options' => [], 'help' => ''],
        ],
    ], $overrides);
}

// --- Accepting a batch ---------------------------------------------------

it('accepts a batch of documents and reports one read per file', function () {
    Storage::fake();
    Queue::fake();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $response = $this->post(route('open.forms.bulk-import', $workspace->id), [
        'files' => [importUpload('a.pdf'), importUpload('b.pdf')],
    ], ['Accept' => 'application/json']);

    $response->assertOk()
        ->assertJsonCount(2, 'accepted')
        ->assertJsonCount(0, 'rejected')
        ->assertJsonPath('accepted.0.file_name', 'a.pdf');

    Queue::assertPushed(ReadAiFormDocument::class, 2);
});

it('marks each read as part of an import, so a form is built without a second AI call', function () {
    Storage::fake();
    Queue::fake();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $this->post(route('open.forms.bulk-import', $workspace->id), [
        'files' => [importUpload()],
    ], ['Accept' => 'application/json'])->assertOk();

    $completion = AiFormCompletion::latest('id')->first();

    expect($completion->type)->toBe(AiFormCompletion::TYPE_FORM_DOCUMENT)
        ->and($completion->context['import']['workspace_id'])->toBe($workspace->id);
});

it('refuses a workspace the user does not own', function () {
    Storage::fake();
    Queue::fake();
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $stranger = User::factory()->create();
    $theirs = $this->createUserWorkspace($stranger);

    $this->post(route('open.forms.bulk-import', $theirs->id), [
        'files' => [importUpload()],
    ], ['Accept' => 'application/json'])->assertForbidden();
});

// --- Validation ----------------------------------------------------------

it('rejects an empty batch', function () {
    Storage::fake();
    Queue::fake();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $this->post(route('open.forms.bulk-import', $workspace->id), [
        'files' => [],
    ], ['Accept' => 'application/json'])
        ->assertStatus(422)
        ->assertJsonValidationErrors('files');
});

it('caps how many files one request may carry, and says how many', function () {
    Storage::fake();
    Queue::fake();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $files = [];
    for ($i = 0; $i <= AiImportDocumentsRequest::MAX_FILES; $i++) {
        $files[] = importUpload("form-{$i}.pdf");
    }

    $response = $this->post(route('open.forms.bulk-import', $workspace->id), [
        'files' => $files,
    ], ['Accept' => 'application/json']);

    $response->assertStatus(422)->assertJsonValidationErrors('files');

    expect($response->json('errors.files.0'))
        ->toContain((string) AiImportDocumentsRequest::MAX_FILES);
});

it('rejects a file it cannot read, naming the file rather than the batch', function () {
    Storage::fake();
    Queue::fake();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $this->post(route('open.forms.bulk-import', $workspace->id), [
        'files' => [importUpload('a.pdf'), UploadedFile::fake()->create('notes.txt', 4, 'text/plain')],
    ], ['Accept' => 'application/json'])
        ->assertStatus(422)
        ->assertJsonValidationErrors('files.1');
});

// --- Reading the batch back ----------------------------------------------

it('reports the state of a batch in one request', function () {
    Storage::fake();
    Queue::fake();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $ids = collect($this->post(route('open.forms.bulk-import', $workspace->id), [
        'files' => [importUpload('a.pdf'), importUpload('b.pdf')],
    ], ['Accept' => 'application/json'])->json('accepted'))->pluck('completion_id')->all();

    $this->postJson(route('open.forms.bulk-import.status', $workspace->id), ['ids' => $ids])
        ->assertOk()
        ->assertJsonCount(2, 'documents')
        ->assertJsonPath('documents.0.file_name', 'a.pdf');
});

it('does not report another user\'s import', function () {
    Storage::fake();
    Queue::fake();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $stranger = User::factory()->create();
    $theirs = AiFormCompletion::create([
        'type' => AiFormCompletion::TYPE_FORM_DOCUMENT,
        'form_prompt' => 'secret.pdf',
        'user_id' => $stranger->id,
        'ip' => '127.0.0.1',
    ]);

    $this->postJson(route('open.forms.bulk-import.status', $workspace->id), ['ids' => [$theirs->id]])
        ->assertOk()
        ->assertJsonCount(0, 'documents');
});

it('hands back the form once a document has been imported', function () {
    Storage::fake();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, ['title' => 'בקשה לקצבת ילדים']);

    $completion = AiFormCompletion::create([
        'type' => AiFormCompletion::TYPE_FORM_DOCUMENT,
        'form_prompt' => 'a.pdf',
        'user_id' => $user->id,
        'ip' => '127.0.0.1',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'result' => json_encode([
            'document' => importedDocument(),
            'imported_form' => ['id' => $form->id, 'slug' => $form->slug, 'title' => $form->title],
        ], JSON_UNESCAPED_UNICODE),
    ]);

    $this->postJson(route('open.forms.bulk-import.status', $workspace->id), ['ids' => [$completion->id]])
        ->assertOk()
        ->assertJsonPath('documents.0.form.id', $form->id)
        ->assertJsonPath('documents.0.form.title', 'בקשה לקצבת ילדים');
});

// A read can succeed and leave no form — the transcription was paid for and is
// worth keeping. The batch has to be able to say so rather than claim success.
it('reports a document that was read but produced no form', function () {
    Storage::fake();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $completion = AiFormCompletion::create([
        'type' => AiFormCompletion::TYPE_FORM_DOCUMENT,
        'form_prompt' => 'a.pdf',
        'user_id' => $user->id,
        'ip' => '127.0.0.1',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'result' => json_encode(['document' => importedDocument()], JSON_UNESCAPED_UNICODE),
    ]);

    $this->postJson(route('open.forms.bulk-import.status', $workspace->id), ['ids' => [$completion->id]])
        ->assertOk()
        ->assertJsonPath('documents.0.status', AiFormCompletion::STATUS_COMPLETED)
        ->assertJsonPath('documents.0.form', null);
});

// --- The form an import produces -----------------------------------------

it('creates the imported form as a draft', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $form = (new ImportedFormCreator(new FormDocumentConverter()))
        ->create($workspace, $user, importedDocument(), 'a.pdf');

    // Drafts are exempt from the plan's active-form cap. Without this, an
    // import of six hundred forms fails partway through on every plan but the
    // largest — and publishes an unreviewed archive on that one.
    expect($form->visibility)->toBe('draft');
});

it('builds the form from the document, in the workspace it was imported into', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $form = (new ImportedFormCreator(new FormDocumentConverter()))
        ->create($workspace, $user, importedDocument(), 'a.pdf');

    expect($form->title)->toBe('בקשה לקצבת ילדים')
        ->and($form->workspace_id)->toBe($workspace->id)
        ->and($form->creator_id)->toBe($user->id)
        ->and(array_column($form->properties, 'name'))->toBe(['שם מלא', 'ת"ז']);
});

it('names the form after the file when the document did not name itself', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $form = (new ImportedFormCreator(new FormDocumentConverter()))
        ->create($workspace, $user, importedDocument(['title' => '']), 'בקשה-1234.pdf');

    expect($form->title)->toBe('בקשה-1234');
});

it('is a real form that can be found in the workspace afterwards', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $form = (new ImportedFormCreator(new FormDocumentConverter()))
        ->create($workspace, $user, importedDocument(), 'a.pdf');

    expect(Form::where('workspace_id', $workspace->id)->pluck('id'))->toContain($form->id);
});
