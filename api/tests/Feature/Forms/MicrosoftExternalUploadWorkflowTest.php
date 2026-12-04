<?php

use App\Http\Resources\FormResource;
use App\Models\Forms\Form;
use App\Service\Forms\SubmissionRetentionService;
use App\Service\Plans\PlanPolicy;
use App\Service\Storage\FileUploadPathService;
use App\Service\Storage\FilenameUrlEncoder;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

beforeEach(function () {
    Storage::fake();
    Http::preventStrayRequests();
    Mail::fake();
    Notification::fake();
});

function microsoftExternalUploadForm($test, array $fileSettings = []): array
{
    // A mapped active subscription proves entitlement, not a paid transaction.
    $owner = $test->actingAsTierUser('lite');
    $workspace = $test->createUserWorkspace($owner);
    $nameId = (string) Str::uuid();
    $fileId = (string) Str::uuid();
    $draft = $test->makeForm($owner, $workspace, [
        'title' => 'Synthetic external document intake',
        'visibility' => 'public',
        'properties' => [
            ['id' => $nameId, 'name' => 'Reference', 'type' => 'text', 'required' => true],
            array_merge([
                'id' => $fileId,
                'name' => 'Document',
                'type' => 'files',
                'required' => true,
                'allowed_file_types' => 'pdf',
            ], $fileSettings),
        ],
    ]);
    $created = $test->postJson(route('open.forms.store'), (new FormResource($draft))->toArray(request()))
        ->assertSuccessful();
    $form = Form::findOrFail($created->json('form.id'));

    expect(PlanPolicy::tierForWorkspace($workspace->fresh()))->toBe('lite')
        ->and(PlanPolicy::workspaceHasFeature($workspace->fresh(), 'file_upload'))->toBeTrue()
        ->and($workspace->fresh()->max_file_size)->toBe(10_000_000)
        ->and(PlanPolicy::limit('lite', 'workspace_storage_bytes'))->toBe(500_000_000);

    $test->actingAsGuest();
    $test->getJson(route('forms.show', $form->slug))->assertSuccessful();

    return [$owner, $workspace, $form, $nameId, $fileId];
}

function uploadMicrosoftTrialDocument($test, string $name, string $contents): string
{
    $test->assertGuest();
    $upload = $test->post(route('upload-file'), [
        'file' => UploadedFile::fake()->createWithContent($name, $contents),
    ])->assertCreated();

    return pathinfo($name, PATHINFO_FILENAME) . '_' . $upload->json('uuid') . '.' . pathinfo($name, PATHINFO_EXTENSION);
}

it('receives two independent guest documents under a genuinely entitled Lite workspace', function () {
    [$owner, $workspace, $form, $nameId, $fileId] = microsoftExternalUploadForm($this);
    $expectedBytes = 0;
    $storedNames = [];

    foreach (['customer-a', 'customer-b'] as $reference) {
        $contents = "%PDF-1.4\n% Synthetic $reference document\n%%EOF";
        $uploaded = uploadMicrosoftTrialDocument($this, "$reference.pdf", $contents);
        $this->postJson(route('forms.answer', $form->slug), [
            $nameId => $reference,
            $fileId => [$uploaded],
            'expected_form_revision' => $form->definition_revision,
        ])->assertSuccessful();

        $submission = $form->submissions()->latest('id')->firstOrFail();
        $storedName = $submission->data[$fileId][0];
        $storedNames[] = $storedName;
        $expectedBytes += strlen($contents);
        expect($submission->status)->toBe('completed')
            ->and($submission->data[$nameId])->toBe($reference)
            ->and($submission->data[$fileId])->toHaveCount(1)
            ->and(Storage::get(FileUploadPathService::getFileUploadPath($form->id, $storedName)))->toBe($contents)
            ->and($workspace->fresh()->storage_used_bytes)->toBe($expectedBytes);
        $this->assertGuest();
    }

    expect($storedNames[0])->not->toBe($storedNames[1]);
    expect($form->submissions()->count())->toBe(2);
    $this->getJson(route('forms.show', $form->slug))
        ->assertSuccessful()
        ->assertDontSee($storedNames[0])
        ->assertDontSee($storedNames[1]);

    $linkRoute = route('open.forms.submissions.file-link', $form->id) . '?name=' . urlencode($storedNames[0]);
    $this->getJson($linkRoute)->assertUnauthorized();
    $this->actingAsUser();
    $this->getJson($linkRoute)->assertForbidden();
    $this->actingAsGuest();
    $this->actingAsUser($owner);
    $link = $this->getJson($linkRoute)->assertSuccessful()->json('url');

    $this->actingAsGuest();
    // A valid signed URL is bearer access; it is not an always-login download.
    $download = $this->get($link)->assertOk();
    expect($download->streamedContent())->toBe("%PDF-1.4\n% Synthetic customer-a document\n%%EOF");
    $this->getJson(route('open.forms.submissions.file', [
        $form->id, FilenameUrlEncoder::encode($storedNames[0]),
    ]))->assertForbidden();
    $this->travel(2)->days();
    $this->getJson($link)->assertForbidden();
});

it('rejects wrong types and files beyond the actual Lite byte limit without saving a submission', function () {
    [, $workspace, $form, $nameId, $fileId] = microsoftExternalUploadForm($this);

    $wrongType = uploadMicrosoftTrialDocument($this, 'notes.txt', 'Synthetic text, not a PDF.');
    $this->postJson(route('forms.answer', $form->slug), [
        $nameId => 'wrong-type', $fileId => [$wrongType], 'expected_form_revision' => $form->definition_revision,
    ])->assertUnprocessable()->assertJsonValidationErrors("$fileId.0");

    $this->post(route('upload-file'), [
        'file' => UploadedFile::fake()->createWithContent('large.pdf', '%PDF-1.4' . str_repeat('x', 10_000_001)),
    ])->assertUnprocessable()->assertJsonValidationErrors('file');

    expect($form->submissions()->count())->toBe(0)
        ->and($workspace->fresh()->storage_used_bytes)->toBe(0);
});

it('enforces a smaller authored file limit and the workspace storage boundary', function () {
    [, $workspace, $form, $nameId, $fileId] = microsoftExternalUploadForm($this, ['max_file_size' => 1]);
    $file = uploadMicrosoftTrialDocument($this, 'over-field-limit.pdf', '%PDF-1.4' . str_repeat('x', 1_000_001));
    $this->postJson(route('forms.answer', $form->slug), [
        $nameId => 'field-limit', $fileId => [$file], 'expected_form_revision' => $form->definition_revision,
    ])->assertUnprocessable()->assertJsonValidationErrors("$fileId.0");

    $workspace->forceFill(['storage_used_bytes' => 499_999_990])->saveQuietly();
    $file = uploadMicrosoftTrialDocument($this, 'valid.pdf', "%PDF-1.4\n% Synthetic file\n%%EOF");
    $this->postJson(route('forms.answer', $form->slug), [
        $nameId => 'storage-limit', $fileId => [$file], 'expected_form_revision' => $form->definition_revision,
    ])->assertForbidden()->assertJsonPath('code', 'workspace_storage');

    expect($form->submissions()->count())->toBe(0)
        ->and($workspace->fresh()->storage_used_bytes)->toBe(499_999_990);
});

it('keeps an upload by default and deletes bytes only when an eligible retention purge actually runs', function () {
    [, $workspace, $form, $nameId, $fileId] = microsoftExternalUploadForm($this);
    $contents = "%PDF-1.4\n% Synthetic retention document\n%%EOF";
    $file = uploadMicrosoftTrialDocument($this, 'retention.pdf', $contents);
    $this->postJson(route('forms.answer', $form->slug), [
        $nameId => 'retention', $fileId => [$file], 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();
    $submission = $form->submissions()->firstOrFail();
    $path = FileUploadPathService::getFileUploadPath($form->id, $submission->data[$fileId][0]);
    $submission->forceFill(['updated_at' => now()->subDays(10)])->saveQuietly();
    $retention = app(SubmissionRetentionService::class);

    expect($retention->purge($form))->toBe(0)
        ->and(Storage::exists($path))->toBeTrue();
    $form->forceFill(['submission_retention_value' => 1, 'submission_retention_unit' => 'day'])->saveQuietly();
    expect($retention->purge($form->fresh()))->toBe(1)
        ->and(Storage::exists($path))->toBeFalse()
        ->and($workspace->fresh()->storage_used_bytes)->toBe(0)
        ->and($form->submissions()->count())->toBe(0);
});
