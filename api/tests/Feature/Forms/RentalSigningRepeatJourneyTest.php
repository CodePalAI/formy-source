<?php

use App\Mail\Forms\SigningInvitationMail;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Service\Plans\PlanPolicy;
use App\Services\Pdf\PdfDriver;
use App\Services\Pdf\SubmissionPdfRenderer;
use Illuminate\Http\Client\Request as HttpRequest;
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
        'pdf.html_render_url' => 'https://rental-render.example.test/__pdf/render',
        'pdf.signing_secret' => 'synthetic-rental-render-secret',
        'queue.default' => 'sync',
    ]);
    Mail::fake();
    Storage::fake('local');
    Http::preventStrayRequests();

    $this->rentalOwner = $this->actingAsUser();
    $this->rentalWorkspace = $this->createUserWorkspace($this->rentalOwner);
    $template = RepoTemplates::record('rental-agreement-form-template');
    expect($template)->not->toBeNull();

    // Configure a private copy for a landlord who genuinely signs first.
    // The public template and unsigned-manager workflows are not changed.
    $properties = collect($template['structure']['properties'])
        ->reject(fn (array $field) => in_array($field['id'], [
            'rental-agreement-tenant-signature',
            'rental-agreement-attachments',
        ], true))
        ->map(function (array $field) {
            if ($field['id'] === 'rental-agreement-landlord-signature') {
                $field['required'] = true;
            }

            return $field;
        })
        ->concat([
            ['id' => 'rental-tenant-email', 'type' => 'email', 'name' => 'Tenant email', 'required' => true],
            ['id' => 'rental-tenancy-reference', 'type' => 'text', 'name' => 'Tenancy reference', 'required' => true],
        ])
        ->values()->all();

    $this->rentalForm = $this->createForm($this->rentalOwner, $this->rentalWorkspace, [
        ...$template['structure'],
        'properties' => $properties,
        'visibility' => 'public',
        'language' => 'he',
        'pdf_settings' => ['enabled' => false, 'include_signature_certificate' => false],
    ]);

    $this->putJson(route('open.forms.signing-steps.update', $this->rentalForm->id), [
        'expected_revision' => $this->rentalForm->definition_revision,
        'signing_flow_enabled' => true,
        'steps' => [[
            'routing_order' => 1,
            'label' => 'Tenant',
            'action' => FormSigningStep::ACTION_SIGN,
            'assignment_mode' => FormSigningStep::ASSIGNMENT_FROM_FIELD,
            'assigned_field_id' => 'rental-tenant-email',
            'assigned_locale' => 'he',
            'delivery_channel' => 'email',
            'require_identity_verification' => false,
        ]],
    ])->assertOk()->assertJsonPath('max_steps', 3);
    $this->rentalForm->refresh();
    $this->actingAsGuest();
});

function rentalLandlordAnswers(string $reference, string $tenantEmail, int $signatureSize): array
{
    $signature = UploadedFile::fake()->image('landlord-signature.png', $signatureSize, $signatureSize);

    return [
        'rental-agreement-landlord-name' => 'Synthetic Landlord',
        'rental-agreement-landlord-id' => '123456789',
        'rental-agreement-tenant-name' => 'Tenant '.$reference,
        'rental-agreement-tenant-id' => '987654321',
        'rental-agreement-property-address' => 'Synthetic property '.$reference,
        'rental-agreement-property-type' => 'דירה',
        'rental-agreement-purpose' => 'מגורים',
        'rental-agreement-start-date' => '2026-10-01',
        'rental-agreement-end-date' => '2027-09-30',
        'rental-agreement-rent-amount' => 4000,
        'rental-agreement-special-terms' => 'Synthetic agreed terms '.$reference,
        'rental-agreement-landlord-signature' => 'data:image/png;base64,'.base64_encode(file_get_contents($signature->getRealPath())),
        'rental-tenant-email' => $tenantEmail,
        'rental-tenancy-reference' => $reference,
        'signature_consent' => [
            'accepted' => true,
            'disclosure_version' => 'he-v1',
            'disclosure_hash' => hash('sha256', 'synthetic landlord disclosure'),
        ],
        'signature_audit_trail' => [
            ['type' => 'form_opened', 'at' => now()->toIso8601String()],
            ['type' => 'consent_accepted', 'at' => now()->toIso8601String()],
            ['type' => 'signature_drawn', 'at' => now()->toIso8601String()],
            ['type' => 'submission_confirmed', 'at' => now()->toIso8601String()],
        ],
    ];
}

function rentalInvitationToken(FormSubmission $submission): string
{
    $mail = Mail::queued(SigningInvitationMail::class)->first(
        fn (SigningInvitationMail $mail) => $mail->participant->form_submission_id === $submission->id
    );
    expect($mail)->not->toBeNull();

    return basename(parse_url($mail->signingUrl, PHP_URL_PATH));
}

function rentalTenantDecision(string $name): array
{
    return [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'signature' => 'typed:'.$name,
        'consent' => [
            'accepted' => true,
            'disclosure_version' => 'he-v1',
            'disclosure_hash' => hash('sha256', 'synthetic tenant disclosure'),
        ],
    ];
}

it('requires the actual original signature only in the configured landlord copy', function () {
    $answers = rentalLandlordAnswers('LEASE-A', 'tenant-a@example.test', 3);
    unset($answers['rental-agreement-landlord-signature']);

    $this->postJson(route('forms.answer', $this->rentalForm->slug), $answers + ['expected_form_revision' => $this->rentalForm->definition_revision])
        ->assertUnprocessable()
        ->assertJsonValidationErrors('rental-agreement-landlord-signature');

    expect($this->rentalForm->submissions()->count())->toBe(0)
        ->and(PlanPolicy::signedSubmissionsUsed($this->rentalWorkspace))->toBe(0);
    Mail::assertNotQueued(SigningInvitationMail::class);
});

it('does not treat the landlords signature as the tenants signature or consent', function () {
    $this->postJson(route('forms.answer', $this->rentalForm->slug), rentalLandlordAnswers('LEASE-A', 'tenant-a@example.test', 3) + ['expected_form_revision' => $this->rentalForm->definition_revision])
        ->assertSuccessful();
    $submission = $this->rentalForm->submissions()->sole();
    $participant = $submission->participants()->sole();
    $token = rentalInvitationToken($submission);

    expect($submission->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
        ->and($participant->email)->toBe('tenant-a@example.test')
        ->and($participant->action)->toBe(FormSigningStep::ACTION_SIGN)
        ->and($participant->signature)->toBeNull()
        ->and($participant->meta['consent'] ?? null)->toBeNull();
    $this->getJson(route('signing.show', $token))
        ->assertOk()->assertJsonPath('state', 'actionable')
        ->assertJsonPath('document.answers.rental-tenancy-reference', 'LEASE-A');

    $decision = rentalTenantDecision('Tenant A');
    $this->postJson(route('signing.submit', $token), array_diff_key($decision, ['signature' => true]))
        ->assertUnprocessable();
    $this->postJson(route('signing.submit', $token), array_diff_key($decision, ['consent' => true]))
        ->assertUnprocessable();
    expect($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS);

    $this->postJson(route('signing.submit', $token), $decision)
        ->assertOk()->assertJsonPath('flow_completed', true);
    expect($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED)
        ->and($participant->fresh()->signature)->toBe('typed:Tenant A')
        ->and($participant->fresh()->meta['consent']['accepted'])->toBeTrue()
        ->and(PlanPolicy::signedSubmissionsUsed($this->rentalWorkspace))->toBe(1);
});

it('keeps two tenancy recipients records and opted-in PDF payloads separate', function () {
    $records = [];
    foreach (['A', 'B'] as $index => $suffix) {
        $reference = 'LEASE-'.$suffix;
        $email = 'tenant-'.strtolower($suffix).'@example.test';
        $answers = rentalLandlordAnswers($reference, $email, 3 + $index);

        $publicForm = $this->getJson(route('forms.show', $this->rentalForm->slug))->assertOk()->getContent();
        expect($publicForm)->not->toContain('LEASE-A', 'tenant-a@example.test');

        $this->postJson(route('forms.answer', $this->rentalForm->slug), $answers + ['expected_form_revision' => $this->rentalForm->definition_revision])->assertSuccessful();
        $submission = $this->rentalForm->submissions()->where('data->rental-tenancy-reference', $reference)->sole();
        $participant = $submission->participants()->sole();
        $token = rentalInvitationToken($submission);

        expect($participant->email)->toBe($email)
            ->and($participant->signature)->toBeNull()
            ->and($participant->meta['consent'] ?? null)->toBeNull();
        $view = $this->getJson(route('signing.show', $token))->assertOk();
        $view->assertJsonPath('document.answers.rental-tenancy-reference', $reference);
        if ($suffix === 'B') {
            expect($view->getContent())->not->toContain('LEASE-A', 'tenant-a@example.test', 'typed:Tenant A');
        }
        $this->postJson(route('signing.submit', $token), rentalTenantDecision('Tenant '.$suffix))
            ->assertOk()->assertJsonPath('flow_completed', true);
        $records[] = $submission->fresh();
    }

    expect($records[0]->public_id)->not->toBe($records[1]->public_id)
        ->and($records[0]->meta['signature_evidence']['document_hash'])->not->toBe($records[1]->meta['signature_evidence']['document_hash'])
        ->and($records[0]->data['rental-agreement-landlord-signature'])->not->toBe($records[1]->data['rental-agreement-landlord-signature'])
        ->and(PlanPolicy::signedSubmissionsAllowance($this->rentalWorkspace))->toBe(5)
        ->and(PlanPolicy::signedSubmissionsUsed($this->rentalWorkspace))->toBe(2);

    $this->actingAsUser($this->rentalOwner);
    $rows = $this->getJson(route('open.forms.submissions.index', $this->rentalForm->id))
        ->assertOk()->json('data');
    foreach ($records as $record) {
        $row = collect($rows)->firstWhere('id', $record->id);
        expect($row['data']['rental-tenancy-reference'])->toBe($record->data['rental-tenancy-reference'])
            ->and($row['data']['rental-agreement-property-address'])->toBe($record->data['rental-agreement-property-address'])
            ->and($row['signing']['status'])->toBe(FormSubmission::ROUTING_COMPLETED);
    }

    // Transport/payload coverage only: real Hebrew PDFs and PostgreSQL
    // jsonb search remain separate release gates in the operator runbook.
    $payloads = [];
    Http::fake(function (HttpRequest $request) use (&$payloads) {
        expect($request->url())->toBe('https://rental-render.example.test/__pdf/render');
        $payloads[] = $request->data();

        return Http::response('<!doctype html><html><body>synthetic render</body></html>', 200);
    });
    $driver = Mockery::mock(PdfDriver::class);
    $driver->shouldReceive('producesRealPdfs')->andReturnFalse();
    $driver->shouldReceive('htmlToPdf')->times(3)->andReturn('%PDF-synthetic-not-a-real-document');
    app()->instance(PdfDriver::class, $driver);
    $renderer = app(SubmissionPdfRenderer::class);
    config(['app.locale' => 'he']);

    $renderer->renderSubmission($this->rentalForm->fresh(), $records[0]->fresh());
    expect($payloads[0]['signature_evidence'])->toBeNull();

    $this->rentalForm->update(['pdf_settings' => ['enabled' => false, 'include_signature_certificate' => true]]);
    foreach ($records as $index => $record) {
        $renderer->renderSubmission($this->rentalForm->fresh(), $record->fresh());
        $payload = $payloads[$index + 1];
        expect($payload['is_rtl'])->toBeTrue()
            ->and($payload['submission']['data']['rental-tenancy-reference'])->toBe($record->data['rental-tenancy-reference'])
            ->and($payload['signature_evidence']['participants'])->toHaveCount(1)
            ->and($payload['signature_evidence']['participants'][0]['email'])->toBe($record->participants()->sole()->email)
            ->and($payload['signature_evidence']['participants'][0]['signature'])->toBe('typed:Tenant '.($index === 0 ? 'A' : 'B'));
    }
    expect(json_encode($payloads[2]))->not->toContain('LEASE-A', 'tenant-a@example.test', 'typed:Tenant A');
});
