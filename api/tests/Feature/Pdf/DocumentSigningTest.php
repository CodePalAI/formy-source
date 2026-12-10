<?php

use App\Events\Forms\FormSubmitted;
use App\Http\Requests\UpdateFormRequest;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Jobs\Form\DeletePendingSubmissionFile;
use App\Models\Forms\Form;
use App\Models\Forms\FormDocumentSource;
use App\Models\Forms\FormSubmissionFileDeletion;
use App\Models\Forms\FormVersion;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Services\Pdf\FormDocumentTemplate;
use App\Services\Pdf\PdfDriver;
use App\Services\Pdf\SignedPdfArtifact;
use App\Services\Pdf\SubmissionPdfRenderer;
use App\Services\Signature\SignatureEvidenceIntegrity;
use App\Services\Signing\SigningFlowService;
use App\Services\Signing\SigningArchiveBuilder;
use App\Service\Storage\WorkspaceStorageService;
use App\Service\Storage\FileUploadPathService;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

beforeEach(function () {
    config([
        'pdf.enabled' => true,
        'pdf.driver' => 'browsershot',
        'pdf.disk' => 'local',
        'pdf.document_service_url' => 'https://internal.test/__pdf/document',
        'pdf.html_render_url' => 'https://internal.test/__pdf/render',
    ]);
    Storage::fake('local');
    Mail::fake();
    // Completed rounds would render signed copies through the real document
    // pipeline; these tests cover the source PDF, not the delivered copies.
    \Illuminate\Support\Facades\Queue::fake([\App\Jobs\Signing\DeliverSignedCopiesJob::class]);
    Event::fake([FormSubmitted::class]);
    $this->inspectionStatus = 200;
    Http::fake([
        'https://internal.test/__pdf/document/inspect' => fn () => Http::response([
            'pages' => [['width' => 595.28, 'height' => 841.89]],
        ], $this->inspectionStatus),
    ]);

    $this->owner = $this->actingAsProUser();
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'presentation_style' => 'classic',
        'properties' => [
            ['id' => 'name', 'type' => 'text', 'name' => 'Name'],
            ['id' => 'signature', 'type' => 'signature', 'name' => 'Signature'],
        ],
    ]);
    $this->sourceBytes = "%PDF-1.4\nsynthetic source fixture\n%%EOF";
    $this->signature = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=';
});

function uploadSigningDocument(?string $bytes = null): array
{
    $form = test()->form->fresh();
    $response = test()->post(route('open.forms.document-template.store', $form), [
        'source_pdf' => UploadedFile::fake()->createWithContent('agreement.pdf', $bytes ?? test()->sourceBytes),
        'revision_hash' => $form->document_template ? FormDocumentTemplate::definitionHash($form) : null,
    ], ['Accept' => 'application/json']);

    return $response->assertSuccessful()->json('document_template');
}

function signingDocumentZone(array $overrides = []): array
{
    return array_replace([
        'id' => (string) Str::uuid(), 'field_id' => 'name', 'page' => 1,
        'x' => 0.1, 'y' => 0.2, 'width' => 0.4, 'height' => 0.06, 'font_size' => 12,
    ], $overrides);
}

it('stores a private original PDF and exposes only a signed source reference', function () {
    $descriptor = uploadSigningDocument();
    $stored = $this->form->fresh()->document_template;

    expect($descriptor['sha256'])->toBe(hash('sha256', $this->sourceBytes))
        ->and($descriptor['pages'])->toBe([['width' => 595.28, 'height' => 841.89]])
        ->and($descriptor)->not->toHaveKey('disk')
        ->and($descriptor)->not->toHaveKey('path')
        ->and($descriptor['revision_hash'])->toBe(FormDocumentTemplate::definitionHash($this->form->fresh()))
        ->and($this->workspace->fresh()->storage_used_bytes)->toBe(strlen($this->sourceBytes));
    Storage::disk('local')->assertExists(FormDocumentTemplate::path($this->form->id, $stored['source_id']));

    $this->actingAsGuest();
    $this->get($descriptor['source_url'])->assertOk()
        ->assertHeader('Content-Type', 'application/pdf')
        ->assertHeader('Cache-Control', 'max-age=0, no-store, private')
        ->assertContent($this->sourceBytes);
    $this->get(route('open.forms.document-template.source', [$this->form, $stored['source_id']]))
        ->assertForbidden();
});

it('roots source links at the public app URL when the API is reached on an internal host', function () {
    config(['app.url' => 'https://forms.example.test']);
    uploadSigningDocument();
    $slug = $this->form->fresh()->slug;

    $this->actingAsGuest();
    $url = $this->getJson('http://api.internal.test/forms/'.$slug)
        ->assertOk()->json('document_template.source_url');

    expect($url)->toStartWith('https://forms.example.test/');
    $this->get($url)->assertOk()->assertContent($this->sourceBytes);
});

it('refuses expired links and changed source bytes', function () {
    $descriptor = uploadSigningDocument();
    $stored = $this->form->fresh()->document_template;
    Storage::disk('local')->put(FormDocumentTemplate::path($this->form->id, $stored['source_id']), '%PDF-changed');
    $this->get($descriptor['source_url'])->assertStatus(409);
    $this->travel(16)->minutes();
    $this->get($descriptor['source_url'])->assertForbidden();
});

it('rejects unsupported PDFs before storing anything', function () {
    $this->inspectionStatus = 422;
    $this->post(route('open.forms.document-template.store', $this->form), [
        'source_pdf' => UploadedFile::fake()->createWithContent('encrypted.pdf', $this->sourceBytes),
    ], ['Accept' => 'application/json'])->assertUnprocessable()->assertJsonValidationErrors('source_pdf');
    expect($this->form->fresh()->document_template)->toBeNull()
        ->and(Storage::disk('local')->allFiles())->toBe([])
        ->and($this->workspace->fresh()->storage_used_bytes)->toBe(0);
});

it('does not accept an unavailable inspector as a successful upload', function () {
    $this->inspectionStatus = 503;
    $this->post(route('open.forms.document-template.store', $this->form), [
        'source_pdf' => UploadedFile::fake()->createWithContent('agreement.pdf', $this->sourceBytes),
    ], ['Accept' => 'application/json'])->assertStatus(502);
    expect($this->form->fresh()->document_template)->toBeNull();
});

it('requires write access and a real PDF pipeline', function () {
    $this->actingAsGuest();
    $this->actingAsUser();
    $this->post(route('open.forms.document-template.store', $this->form), [
        'source_pdf' => UploadedFile::fake()->createWithContent('agreement.pdf', $this->sourceBytes),
    ], ['Accept' => 'application/json'])->assertForbidden();
    Http::assertNothingSent();

    $this->actingAsGuest();
    $this->actingAsUser($this->owner);
    config(['pdf.enabled' => false]);
    $this->post(route('open.forms.document-template.store', $this->form), [
        'source_pdf' => UploadedFile::fake()->createWithContent('agreement.pdf', $this->sourceBytes),
    ], ['Accept' => 'application/json'])->assertStatus(503);
});

it('validates page bounds field ownership and unique placement IDs', function (array $override, string $key) {
    $descriptor = uploadSigningDocument();
    $this->putJson(route('open.forms.document-template.update', $this->form), [
        'revision_hash' => $descriptor['revision_hash'],
        'zones' => [signingDocumentZone($override)],
    ])->assertUnprocessable()->assertJsonValidationErrors($key);
})->with([
    'unknown field' => [['field_id' => 'elsewhere'], 'zones.0.field_id'],
    'unknown page' => [['page' => 2], 'zones.0.page'],
    'outside right' => [['x' => 0.9], 'zones.0'],
    'outside bottom' => [['y' => 0.99], 'zones.0'],
    'empty area' => [['width' => 0], 'zones.0.width'],
]);

it('prevents concurrent edits from overwriting a source or placement change', function () {
    $descriptor = uploadSigningDocument();
    $updated = $this->putJson(route('open.forms.document-template.update', $this->form), [
        'revision_hash' => $descriptor['revision_hash'], 'zones' => [signingDocumentZone()],
    ])->assertSuccessful()->json('document_template');
    expect($updated['revision_hash'])->not->toBe($descriptor['revision_hash']);

    $this->putJson(route('open.forms.document-template.update', $this->form), [
        'revision_hash' => $descriptor['revision_hash'], 'zones' => [],
    ])->assertUnprocessable();
    $this->deleteJson(route('open.forms.document-template.destroy', $this->form), [
        'revision_hash' => $descriptor['revision_hash'],
    ])->assertUnprocessable();
    expect($this->form->fresh()->document_template['zones'])->toHaveCount(1);
});

it('normalizes valid numeric placement inputs for the browser and PDF renderer', function () {
    $descriptor = uploadSigningDocument();
    $this->putJson(route('open.forms.document-template.update', $this->form), [
        'revision_hash' => $descriptor['revision_hash'],
        'zones' => [signingDocumentZone(['page' => '1', 'x' => '0.1', 'font_size' => '12'])],
    ])->assertSuccessful()
        ->assertJsonPath('document_template.zones.0.page', 1)
        ->assertJsonPath('document_template.zones.0.x', 0.1)
        ->assertJsonPath('document_template.zones.0.font_size', 12);
});

it('preserves previous source files when a template is replaced or detached', function () {
    $first = uploadSigningDocument();
    $second = uploadSigningDocument("%PDF-1.4\nreplacement fixture\n%%EOF");
    expect($second['source_id'])->not->toBe($first['source_id']);
    $this->deleteJson(route('open.forms.document-template.destroy', $this->form), [
        'revision_hash' => $second['revision_hash'],
    ])->assertSuccessful()->assertJsonPath('document_template', null);
    $this->get($first['source_url'])->assertOk()->assertContent($this->sourceBytes);
    $this->get($second['source_url'])->assertOk();
    expect($this->form->fresh()->document_template)->toBeNull();
});

it('does not allow later edits to silently drop mapped answers', function () {
    $descriptor = uploadSigningDocument();
    $this->putJson(route('open.forms.document-template.update', $this->form), [
        'revision_hash' => $descriptor['revision_hash'], 'zones' => [signingDocumentZone()],
    ])->assertSuccessful();

    expect(fn () => $this->form->fresh()->update(['properties' => []]))
        ->toThrow(ValidationException::class);
    expect(fn () => $this->form->fresh()->update(['presentation_style' => 'focused']))
        ->toThrow(ValidationException::class);
    foreach (['hidden', 'web_only'] as $flag) {
        $properties = $this->form->fresh()->properties;
        $properties[0][$flag] = true;
        expect(fn () => $this->form->fresh()->update(['properties' => $properties]))
            ->toThrow(ValidationException::class);
    }
});

it('rejects placements for fields excluded from PDFs', function (string $flag) {
    $properties = $this->form->properties;
    $properties[0][$flag] = true;
    $this->form->update(['properties' => $properties]);
    $descriptor = uploadSigningDocument();

    $this->putJson(route('open.forms.document-template.update', $this->form), [
        'revision_hash' => $descriptor['revision_hash'],
        'zones' => [signingDocumentZone()],
    ])->assertUnprocessable()->assertJsonValidationErrors('zones.0.field_id');
    expect($this->form->fresh()->document_template['zones'])->toBe([]);
})->with(['hidden', 'web_only']);

it('checks ordinary form updates against document mappings changed after route binding', function () {
    uploadSigningDocument();
    $form = $this->form->fresh();
    $template = $form->document_template;
    $template['zones'] = [signingDocumentZone()];
    $payload = array_merge($form->toArray(), [
        'properties' => [$form->properties[1]],
        'expected_revision' => $form->definition_revision,
    ]);

    $this->app->resolving(UpdateFormRequest::class, function (UpdateFormRequest $request) use ($form, $template) {
        expect($request->route('form')->document_template['zones'])->toBe([]);
        DB::table('forms')->where('id', $form->id)->update([
            'document_template' => json_encode($template, JSON_THROW_ON_ERROR),
        ]);
    });

    $this->putJson(route('open.forms.update', $form), $payload)
        ->assertUnprocessable()->assertJsonValidationErrors('properties');

    expect($form->fresh()->properties)->toHaveCount(2)
        ->and($form->fresh()->document_template['zones'])->toBe($template['zones']);
});

it('requires the reviewed document version and signing consent on public submissions', function () {
    $descriptor = uploadSigningDocument();
    $this->actingAsGuest();
    $payload = ['name' => 'Dana', 'signature' => $this->signature, 'expected_form_revision' => $this->form->fresh()->definition_revision];
    $this->postJson(route('forms.answer', $this->form->slug), $payload)
        ->assertUnprocessable()->assertJsonValidationErrors('document_template_hash');
    $payload['document_template_hash'] = $descriptor['revision_hash'];
    $this->postJson(route('forms.answer', $this->form->slug), $payload)
        ->assertUnprocessable()->assertJsonValidationErrors('signature_consent');
    $payload['signature_consent'] = ['accepted' => true, 'disclosure_version' => 'he-v1'];
    $this->postJson(route('forms.answer', $this->form->slug), $payload)->assertSuccessful();

    $submission = $this->form->submissions()->firstOrFail();
    expect($submission->meta['signature_evidence']['form_snapshot']['document_template']['sha256'])
        ->toBe($descriptor['sha256'])
        ->and(SignatureEvidenceIntegrity::verify($submission, $submission->meta['signature_evidence']))->toBe('verified')
        ->and($submission->data)->not->toHaveKey('document_template_hash');
});

it('validates actual signature image bytes instead of trusting a data URL MIME label', function () {
    $descriptor = uploadSigningDocument();
    $this->actingAsGuest();
    $this->postJson(route('forms.answer', $this->form->slug), [
        'expected_form_revision' => $this->form->fresh()->definition_revision,
        'signature' => 'data:image/png;base64,'.base64_encode($this->sourceBytes),
        'document_template_hash' => $descriptor['revision_hash'],
        'signature_consent' => ['accepted' => true],
    ])->assertUnprocessable()->assertJsonValidationErrors('signature');
    expect($this->form->submissions()->count())->toBe(0);
});

it('keeps field-scoped uploaded signature images instead of losing them during submission processing', function () {
    $descriptor = uploadSigningDocument();
    $id = (string) Str::uuid();
    $path = FileUploadPathService::getTmpFileUploadPath($id, $this->form, 'signature');
    Storage::put($path, base64_decode(explode(',', $this->signature)[1]));
    $this->actingAsGuest();
    $this->postJson(route('forms.answer', $this->form->slug), [
        'expected_form_revision' => $this->form->fresh()->definition_revision,
        'signature' => 'signature_'.$id.'.png',
        'document_template_hash' => $descriptor['revision_hash'],
        'signature_consent' => ['accepted' => true],
    ])->assertSuccessful();
    $submission = $this->form->submissions()->firstOrFail();
    expect($submission->is_signed)->toBeTrue()
        ->and($submission->data['signature'])->toBe('signature_'.$id.'.png');
    Storage::assertExists(FileUploadPathService::getFileUploadPath($this->form->id, $submission->data['signature']));
});

it('restores server-owned PDF metadata from history but ignores metadata forged through ordinary updates', function () {
    $original = uploadSigningDocument();
    $this->putJson(route('open.forms.update', $this->form), array_merge($this->form->fresh()->toArray(), [
        'title' => 'Updated title', 'document_template' => ['source_form_id' => 9999],
        'expected_revision' => $this->form->fresh()->definition_revision,
    ]))->assertSuccessful();
    expect($this->form->fresh()->document_template['source_id'])->toBe($original['source_id']);
    $version = FormVersion::where('form_id', $this->form->id)->latest('id')->firstOrFail();
    uploadSigningDocument("%PDF-1.4\nchanged terms\n%%EOF");
    $this->postJson(route('open.workspaces.form.versions.restore', [$this->workspace, $this->form, $version]), [
        'expected_revision' => $this->form->fresh()->definition_revision,
    ])
        ->assertSuccessful()->assertJsonPath('form.document_template.source_id', $original['source_id']);
});

it('never attaches a newly uploaded source to old signed snapshots that lack document metadata', function () {
    $job = new StoreFormSubmissionJob($this->form, ['signature' => $this->signature]);
    $job->handle();
    $submission = FormSubmission::findOrFail($job->getSubmissionId());
    $meta = $submission->meta;
    unset($meta['signature_evidence']['form_snapshot']['document_template']);
    $meta['signature_evidence'] = SignatureEvidenceIntegrity::seal($submission, $meta['signature_evidence']);
    $submission->forceFill(['meta' => $meta])->save();
    uploadSigningDocument();
    $renderer = Mockery::mock(SubmissionPdfRenderer::class);
    $renderer->shouldReceive('renderSubmission')->once()
        ->withArgs(fn (Form $form) => $form->document_template === null)
        ->andReturn('%PDF-1.4 historical form output');
    app(SignedPdfArtifact::class)->ensure($this->form->fresh(), $submission, $renderer);
});

it('does not attach a later PDF when an unchanged historical signed response starts routing', function (bool $authenticated) {
    $job = new StoreFormSubmissionJob($this->form, ['name' => 'Dana', 'signature' => $this->signature]);
    $job->handle();
    $submission = FormSubmission::findOrFail($job->getSubmissionId());
    $meta = $submission->meta;
    if ($authenticated) {
        unset($meta['signature_evidence']['form_snapshot']['document_template']);
        $meta['signature_evidence'] = SignatureEvidenceIntegrity::seal($submission, $meta['signature_evidence']);
    } else {
        unset(
            $meta['signature_evidence']['integrity'],
            $meta['signature_evidence']['version'],
            $meta['signature_evidence']['form_snapshot'],
        );
    }
    $submission->forceFill(['meta' => $meta])->save();
    $evidence = $meta['signature_evidence'];
    $answers = $submission->data;

    $descriptor = uploadSigningDocument();
    $this->putJson(route('open.forms.document-template.update', $this->form), [
        'revision_hash' => $descriptor['revision_hash'],
        'zones' => [signingDocumentZone(['field_id' => 'signature'])],
    ])->assertSuccessful();
    $this->form->refresh()->update(['signing_flow_enabled' => true]);
    FormSigningStep::factory()->forForm($this->form)->atOrder(1)->create(['action' => 'approve']);

    $this->putJson(route('open.forms.submissions.update', [
        'form' => $this->form->id, 'submission_id' => $submission->id,
    ]), array_merge($answers, [
        'expected_form_revision' => $this->form->fresh()->definition_revision,
        'expected_submission_revision' => $submission->fresh()->submission_revision,
    ]))->assertSuccessful();

    $submission->refresh();
    $record = $submission->meta['signing_form_snapshots']['0'];
    expect($submission->data)->toBe($answers)
        ->and($submission->meta['signature_evidence'])->toBe($evidence)
        ->and(SignatureEvidenceIntegrity::verify($submission, $evidence))->toBe($authenticated ? 'verified' : 'unavailable')
        ->and(SignatureEvidenceIntegrity::verifyFormSnapshot($submission, $record))->toBeTrue()
        ->and($record['form']['document_template'])->toBeNull();

    $participant = $submission->participants()->firstOrFail();
    $token = SigningFlowService::make()->issueTokenFor($participant);
    $this->actingAsGuest();
    $this->getJson(route('signing.show', $token))->assertOk()
        ->assertJsonPath('document.document_template', null);

    $renderer = Mockery::mock(SubmissionPdfRenderer::class);
    $renderer->shouldReceive('renderSubmission')->once()
        ->withArgs(fn (Form $form) => $form->document_template === null)
        ->andReturn('%PDF-1.4 historical routed output');
    app(SignedPdfArtifact::class)->ensure($this->form->fresh(), $submission, $renderer);
})->with(['authenticated snapshot without PDF metadata' => true, 'legacy evidence without a snapshot' => false]);

it('rejects an earlier browser definition after the owner changes field wording', function () {
    $descriptor = uploadSigningDocument();
    $properties = $this->form->properties;
    $properties[0]['name'] = 'Different agreement detail';
    $this->form->refresh()->update(['properties' => $properties]);
    $this->actingAsGuest();
    $this->postJson(route('forms.answer', $this->form->slug), [
        'name' => 'Dana', 'document_template_hash' => $descriptor['revision_hash'],
        'expected_form_revision' => $this->form->fresh()->definition_revision,
    ])->assertUnprocessable()->assertJsonValidationErrors('document_template_hash');
    expect($this->form->submissions()->count())->toBe(0);
});

it('does not turn derived public choice suggestions into a different signing revision', function () {
    $this->form->refresh()->update(['properties' => [[
        'id' => 'department', 'type' => 'select', 'name' => 'Department',
        'allow_other' => true, 'suggest_past_answers' => true,
        'select' => ['options' => [['id' => 'original', 'name' => 'Original']]],
    ]]]);
    for ($index = 0; $index < 3; $index++) {
        $this->form->submissions()->create(['data' => ['department' => 'Repeated answer'], 'status' => 'completed']);
    }
    $descriptor = uploadSigningDocument();
    $this->actingAsGuest();
    $public = $this->getJson(route('forms.show', $this->form->slug))->assertSuccessful()->json();
    expect($public['properties'][0]['select']['options'])->toHaveCount(2)
        ->and($public['document_template']['revision_hash'])->toBe($descriptor['revision_hash']);
    $this->postJson(route('forms.answer', $this->form->slug), [
        'department' => 'Repeated answer', 'document_template_hash' => $public['document_template']['revision_hash'],
        'expected_form_revision' => $this->form->fresh()->definition_revision,
    ])->assertSuccessful();
});

it('does not expose source links before password access or after a public form closes', function () {
    uploadSigningDocument();
    $this->form->refresh()->update(['password' => 'private-document']);
    $this->actingAsGuest();
    app()->instance(\App\Service\Auth\CurrentActor::class, new \App\Service\Auth\CurrentActor());
    $protected = $this->getJson(route('forms.show', $this->form->slug))->assertSuccessful()->json();
    expect($protected)->not->toHaveKey('document_template');
    $this->form->refresh()->update(['password' => null, 'visibility' => 'closed']);
    $this->getJson(route('forms.show', $this->form->slug))->assertSuccessful()
        ->assertJsonPath('document_template', null);
});

it('copies source bytes rather than leaving duplicated forms dependent on their source form', function () {
    uploadSigningDocument();
    $copyId = $this->postJson(route('open.forms.duplicate', $this->form), [
        'expected_revision' => $this->form->fresh()->definition_revision,
    ])->assertSuccessful()->json('new_form.id');
    $copy = Form::findOrFail($copyId);
    expect($copy->document_template['source_form_id'])->toBe($copy->id)
        ->and($copy->document_template['source_id'])->not->toBe($this->form->fresh()->document_template['source_id'])
        ->and(FormDocumentTemplate::readSource($copy->document_template))->toBe($this->sourceBytes);
});

it('retains replaced PDFs in quota accounting and deletes them only when the form is permanently removed', function () {
    uploadSigningDocument();
    uploadSigningDocument();
    expect(WorkspaceStorageService::recalculate($this->workspace))->toBe(2 * strlen($this->sourceBytes));
    $this->form->refresh()->delete();
    expect(FormDocumentSource::where('form_id', $this->form->id)->count())->toBe(2)
        ->and(Storage::disk('local')->allFiles())->toHaveCount(2);
    $this->form->forceDelete();
    foreach (FormSubmissionFileDeletion::all() as $deletion) {
        (new DeletePendingSubmissionFile($deletion->id))->handle();
    }
    expect(Storage::disk('local')->allFiles())->toBe([])
        ->and(FormDocumentSource::count())->toBe(0)
        ->and($this->workspace->fresh()->storage_used_bytes)->toBe(0);
});

it('stages failed source writes for cleanup without crediting uncommitted storage usage', function () {
    expect(fn () => DB::transaction(function () {
        FormDocumentTemplate::store(
            $this->form,
            $this->sourceBytes,
            'agreement.pdf',
            [['width' => 595.28, 'height' => 841.89]],
        );
        throw new RuntimeException('Simulated database failure');
    }))->toThrow(RuntimeException::class, 'Simulated database failure');
    foreach (FormSubmissionFileDeletion::all() as $deletion) {
        expect($deletion->workspace_id)->toBeNull();
        (new DeletePendingSubmissionFile($deletion->id))->handle();
    }
    expect(FormDocumentSource::count())->toBe(0)
        ->and(Storage::disk('local')->allFiles())->toBe([])
        ->and($this->workspace->fresh()->storage_used_bytes)->toBe(0);
});

it('moves retained source storage charges with the form and keeps history restores in the current workspace', function () {
    $original = uploadSigningDocument();
    $legacyVersion = $this->form->versions()->create([
        'snapshot' => $this->form->fresh()->only([...$this->form->getFillable(), 'document_template']),
    ]);
    $destination = $this->createUserWorkspace($this->owner);
    $this->postJson(route('open.forms.workspace.update', [$this->form, $destination]), [
        'expected_revision' => $this->form->fresh()->definition_revision,
    ])->assertSuccessful();
    expect($this->workspace->fresh()->storage_used_bytes)->toBe(0)
        ->and($destination->fresh()->storage_used_bytes)->toBe(strlen($this->sourceBytes));
    $this->postJson(route('open.workspaces.form.versions.restore', [$destination, $this->form, $legacyVersion]), [
        'expected_revision' => $this->form->fresh()->definition_revision,
    ])
        ->assertSuccessful()->assertJsonPath('form.workspace_id', $destination->id)
        ->assertJsonPath('form.document_template.source_id', $original['source_id']);
    expect($destination->fresh()->storage_used_bytes)->toBe(strlen($this->sourceBytes));
});

it('does not bypass destination storage quotas by moving a form with original PDFs', function () {
    uploadSigningDocument();
    $destination = $this->createUserWorkspace($this->owner);
    $tier = \App\Service\Plans\PlanPolicy::tierForWorkspace($destination);
    config()->set('plans.tiers.'.$tier.'.limits.workspace_storage_bytes', 1000);
    $limit = \App\Service\Plans\PlanPolicy::workspaceLimit($destination, 'workspace_storage_bytes');
    expect($limit)->not->toBeNull();
    $destination->forceFill(['storage_used_bytes' => $limit])->saveQuietly();
    $this->postJson(route('open.forms.workspace.update', [$this->form, $destination]), [
        'expected_revision' => $this->form->fresh()->definition_revision,
    ])->assertForbidden();
    expect($this->form->fresh()->workspace_id)->toBe($this->workspace->id)
        ->and($this->workspace->fresh()->storage_used_bytes)->toBe(strlen($this->sourceBytes))
        ->and($destination->fresh()->storage_used_bytes)->toBe($limit);
});

it('uses the signing-time source in future exports after the live template changes', function () {
    $original = uploadSigningDocument();
    $job = new StoreFormSubmissionJob($this->form->fresh(), [
        'name' => 'Dana', 'signature' => \Tests\Helpers\SignatureFixtures::png(),
        'signature_consent' => ['accepted' => true],
    ]);
    $job->handle();
    $submission = FormSubmission::findOrFail($job->getSubmissionId());
    uploadSigningDocument("%PDF-1.4\nnew terms\n%%EOF");

    $renderer = Mockery::mock(SubmissionPdfRenderer::class);
    $renderer->shouldReceive('renderSubmission')->once()
        ->withArgs(fn (Form $form) => $form->document_template['sha256'] === $original['sha256'])
        ->andReturn('%PDF-1.4 preserved signing-time output');
    $artifact = app(SignedPdfArtifact::class)->ensure($this->form->fresh(), $submission, $renderer);
    expect($artifact['pdf_sha256'])->toBe(hash('sha256', '%PDF-1.4 preserved signing-time output'));

    $archive = (new SigningArchiveBuilder($renderer))->documents($this->form->fresh(), $submission);
    $source = collect($archive)->firstWhere('evidence.artifact_kind', 'original_pdf');
    expect($source['evidence']['pdf_sha256'])->toBe($original['sha256'])
        ->and(Storage::disk($source['disk'])->get($source['path']))->toBe($this->sourceBytes);
});

it('shows routed signers the frozen PDF and checks their source version before approval', function () {
    $original = uploadSigningDocument();
    $this->form->refresh()->update(['signing_flow_enabled' => true]);
    FormSigningStep::factory()->forForm($this->form)->atOrder(1)->create(['action' => 'approve']);
    $submission = $this->form->submissions()->create([
        'data' => ['name' => 'Dana'], 'status' => FormSubmission::STATUS_COMPLETED,
    ]);
    $participant = SigningFlowService::make()->initiate($submission, $this->form->fresh())[0];
    $token = SigningFlowService::make()->issueTokenFor($participant);
    uploadSigningDocument("%PDF-1.4\nnew source\n%%EOF");
    $this->actingAsGuest();

    $document = $this->getJson(route('signing.show', $token))->assertOk()->json('document.document_template');
    expect($document['sha256'])->toBe($original['sha256']);
    $this->postJson(route('signing.submit', $token), ['decision' => 'approved'])
        ->assertUnprocessable()->assertJsonValidationErrors('document_template_hash');
    $this->postJson(route('signing.submit', $token), [
        'decision' => 'approved', 'document_template_hash' => $document['revision_hash'],
    ])->assertSuccessful();
});

it('includes unanswered mapped fields from the frozen form without changing signed answers', function () {
    $properties = [
        ...$this->form->properties,
        ['id' => 'company', 'type' => 'text', 'name' => 'Optional company', 'required' => false],
        ['id' => 'notes', 'type' => 'text', 'name' => 'Unmapped notes', 'required' => false],
    ];
    $this->form->refresh()->update(['properties' => $properties, 'signing_flow_enabled' => true]);
    FormSigningStep::factory()->forForm($this->form)->atOrder(1)->create(['action' => 'approve']);
    $descriptor = uploadSigningDocument();
    $mapped = $this->putJson(route('open.forms.document-template.update', $this->form), [
        'revision_hash' => $descriptor['revision_hash'],
        'zones' => [
            signingDocumentZone(),
            signingDocumentZone(['field_id' => 'signature', 'y' => 0.4]),
            signingDocumentZone(['field_id' => 'company', 'y' => 0.6]),
        ],
    ])->assertSuccessful()->json('document_template');

    $this->actingAsGuest();
    $this->postJson(route('forms.answer', $this->form->slug), [
        'name' => 'Dana', 'signature' => $this->signature, 'company' => '', 'notes' => '',
        'document_template_hash' => $mapped['revision_hash'],
        'expected_form_revision' => $this->form->fresh()->definition_revision,
        'signature_consent' => ['accepted' => true, 'disclosure_version' => 'pdf-v1'],
    ])->assertSuccessful();
    $submission = $this->form->submissions()->firstOrFail();
    $answers = $submission->data;
    expect($answers)->not->toHaveKey('company')->not->toHaveKey('notes');
    $participant = $submission->participants()->firstOrFail();
    $token = SigningFlowService::make()->issueTokenFor($participant);

    $properties[2]['name'] = 'Changed after signing';
    $this->form->refresh()->update(['properties' => $properties]);
    $document = $this->getJson(route('signing.show', $token))->assertOk()
        ->assertJsonCount(3, 'document.fields')
        ->assertJsonPath('document.fields.2', [
            'id' => 'company', 'label' => 'Optional company', 'type' => 'text', 'value' => null,
        ])->json('document');
    expect($document['answers'])->not->toHaveKey('company')->not->toHaveKey('notes')
        ->and($document['document_template']['revision_hash'])->toBe($mapped['revision_hash']);

    $this->postJson(route('signing.submit', $token), [
        'decision' => 'approved',
        'document_template_hash' => $document['document_template']['revision_hash'],
    ])->assertSuccessful();
    $submission->refresh();
    expect($submission->data)->toBe($answers)
        ->and($participant->fresh()->snapshot)->toBe($answers)
        ->and($participant->fresh()->content_hash)->toBe(FormSubmission::computeDocumentHash($answers))
        ->and(SignatureEvidenceIntegrity::verify($submission, $submission->meta['signature_evidence']))->toBe('verified');
});

it('composes the original pages with the rendered overlay rather than exporting a replacement form', function () {
    uploadSigningDocument();
    Http::fake([
        'https://internal.test/__pdf/render' => Http::response('<!doctype html><html data-pdf-document-overlay>overlay</html>'),
        'https://internal.test/__pdf/document/compose' => Http::response('%PDF-1.4 original plus answers'),
    ]);
    $driver = Mockery::mock(PdfDriver::class);
    $driver->shouldReceive('producesRealPdfs')->andReturnTrue();
    $driver->shouldReceive('htmlToPdf')->once()->andReturn('%PDF-1.4 overlay');
    app()->instance(PdfDriver::class, $driver);

    expect(app(SubmissionPdfRenderer::class)->renderForm($this->form->fresh()))
        ->toBe('%PDF-1.4 original plus answers');
    Http::assertSent(fn ($request) => $request->url() === 'https://internal.test/__pdf/document/compose'
        && $request['source_pdf'] === base64_encode($this->sourceBytes)
        && $request['overlay_pdf'] === base64_encode('%PDF-1.4 overlay')
        && $request['submission_id'] === null);
});

it('refuses a successful HTML error page instead of placing it over the original document', function () {
    uploadSigningDocument();
    Http::fake([
        'https://internal.test/__pdf/render' => Http::response('<!doctype html><html><title>Error</title></html>'),
    ]);
    $driver = Mockery::mock(PdfDriver::class);
    $driver->shouldReceive('producesRealPdfs')->andReturnTrue();
    $driver->shouldNotReceive('htmlToPdf');
    app()->instance(PdfDriver::class, $driver);
    expect(fn () => app(SubmissionPdfRenderer::class)->renderForm($this->form->fresh()))
        ->toThrow(RuntimeException::class, 'did not return an original-document overlay');
});
