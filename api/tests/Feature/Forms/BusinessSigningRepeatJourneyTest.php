<?php

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Plans\PlanPolicy;
use App\Services\Pdf\SubmissionPdfRenderer;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Tests\Support\RepoTemplates;

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'pdf.enabled' => true,
        'pdf.driver' => 'null',
        'pdf.disk' => 'local',
        'queue.default' => 'sync',
    ]);
    Mail::fake();
    Storage::fake('local');
    Http::preventStrayRequests();

    $this->businessOwner = $this->actingAsUser();
    $this->businessWorkspace = $this->createUserWorkspace($this->businessOwner);
    $template = RepoTemplates::record('work-completion-confirmation-form-template');
    expect($template)->not->toBeNull();
    $this->businessForm = $this->createForm($this->businessOwner, $this->businessWorkspace, [
        ...$template['structure'],
        'visibility' => 'public',
        'language' => 'he',
        'pdf_settings' => ['enabled' => false, 'include_signature_certificate' => false],
    ]);
});

function businessCustomerAnswers(string $name, string $work, int $signatureSize): array
{
    $signature = UploadedFile::fake()->image('synthetic-signature.png', $signatureSize, $signatureSize);

    return [
        'work-completion-provider-name' => 'Synthetic Service Business',
        'work-completion-client-name' => $name,
        'work-completion-date' => now()->format('Y-m-d'),
        'work-completion-work-description' => $work,
        'work-completion-satisfaction' => 'כן, עם הערות',
        'work-completion-notes' => 'Synthetic note for '.$name,
        'work-completion-signature' => 'data:image/png;base64,'.base64_encode(file_get_contents($signature->getRealPath())),
        'signature_consent' => [
            'accepted' => true,
            'disclosure_version' => 'he-v1',
            'disclosure_hash' => hash('sha256', 'synthetic disclosure'),
        ],
        'signature_audit_trail' => [
            ['type' => 'form_opened', 'at' => now()->toIso8601String()],
            ['type' => 'consent_accepted', 'at' => now()->toIso8601String()],
            ['type' => 'signature_drawn', 'at' => now()->toIso8601String()],
            ['type' => 'submission_confirmed', 'at' => now()->toIso8601String()],
        ],
    ];
}

it('requires the customer signature before a Free confirmation consumes a document', function () {
    $this->actingAsGuest();
    expect(PlanPolicy::tierForWorkspace($this->businessWorkspace))->toBe('free')
        ->and(PlanPolicy::signedSubmissionsAllowance($this->businessWorkspace))->toBe(5);

    $this->getJson(route('forms.show', $this->businessForm->slug))->assertOk();
    $answers = businessCustomerAnswers('Customer A', 'First synthetic job', 3);
    unset($answers['work-completion-signature']);

    $this->postJson(route('forms.answer', $this->businessForm->slug), $answers + ['expected_form_revision' => $this->businessForm->definition_revision])
        ->assertUnprocessable()
        ->assertJsonValidationErrors('work-completion-signature');

    expect($this->businessForm->submissions()->count())->toBe(0)
        ->and(PlanPolicy::signedSubmissionsUsed($this->businessWorkspace))->toBe(0);
});

it('keeps two guest customer completions and their PDF download inputs independent', function () {
    $this->actingAsGuest();
    $answersA = businessCustomerAnswers('Customer A', 'First synthetic job', 3);
    $answersB = businessCustomerAnswers('Customer B', 'Second synthetic job', 5);

    $this->postJson(route('forms.answer', $this->businessForm->slug), $answersA + ['expected_form_revision' => $this->businessForm->definition_revision])->assertSuccessful();
    $first = $this->businessForm->submissions()->sole();
    expect($first->is_signed)->toBeTrue()
        ->and($first->status)->toBe(FormSubmission::STATUS_COMPLETED)
        ->and(PlanPolicy::signedSubmissionsUsed($this->businessWorkspace))->toBe(1);

    $publicForm = $this->getJson(route('forms.show', $this->businessForm->slug))->assertOk()->getContent();
    expect($publicForm)->not->toContain('Customer A', 'First synthetic job', $answersA['work-completion-signature']);

    $this->postJson(route('forms.answer', $this->businessForm->slug), $answersB + ['expected_form_revision' => $this->businessForm->definition_revision])->assertSuccessful();
    $second = $this->businessForm->submissions()->whereKeyNot($first->id)->sole();
    expect($second->is_signed)->toBeTrue()
        ->and($second->status)->toBe(FormSubmission::STATUS_COMPLETED)
        ->and($second->public_id)->not->toBe($first->public_id)
        ->and($second->data['work-completion-client-name'])->toBe('Customer B')
        ->and(json_encode($second->data))->not->toContain('Customer A', 'First synthetic job')
        ->and($second->meta['signature_evidence']['document_hash'])->not->toBe($first->meta['signature_evidence']['document_hash'])
        ->and(PlanPolicy::signedSubmissionsUsed($this->businessWorkspace))->toBe(2);

    foreach ([$first, $second] as $submission) {
        $this->postJson(route('signature.verify'), ['reference' => $submission->public_id])
            ->assertSuccessful()
            ->assertJsonPath('verification.valid', true)
            ->assertJsonPath('verification.consent.present', true);
    }

    // This asserts download routing/data isolation, not real PDF rendering.
    // The assigned-browser journey must exercise the actual PDF engine.
    $renderer = Mockery::mock(SubmissionPdfRenderer::class);
    foreach ([$first, $second] as $submission) {
        $renderer->shouldReceive('renderSubmission')->once()
            ->withArgs(fn (Form $form, FormSubmission $actual) => $form->is($this->businessForm) && $actual->is($submission))
            ->andReturn("%PDF-1.4\nsynthetic-download-".$submission->public_id."\n%%EOF");
    }
    app()->instance(SubmissionPdfRenderer::class, $renderer);

    $this->actingAsUser($this->businessOwner);
    $urls = [];
    foreach ([$first, $second] as $submission) {
        $url = $this->getJson(route('open.forms.submissions.pdf-link', [
            'form' => $this->businessForm->id,
            'submission_id' => $submission->id,
        ]))->assertOk()->json('url');
        $urls[] = $url;
        $this->get($url)->assertOk()
            ->assertHeader('Content-Type', 'application/pdf')
            ->assertStreamedContent("%PDF-1.4\nsynthetic-download-".$submission->public_id."\n%%EOF");
    }
    expect($urls[0])->not->toBe($urls[1])
        ->and($first->fresh()->pdf_path)->not->toBe($second->fresh()->pdf_path)
        ->and($this->businessForm->fresh()->pdf_settings['include_signature_certificate'] ?? false)->toBeFalse();
});
