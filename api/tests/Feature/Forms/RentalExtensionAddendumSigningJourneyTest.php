<?php

use App\Mail\Forms\SigningInvitationMail;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Service\Plans\PlanPolicy;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Tests\Support\RepoTemplates;

// The public rental-extension addendum template, used exactly as shipped: the only
// owner action is adding the tenant step the template copy tells them to add.
beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'pdf.enabled' => false,
        'queue.default' => 'sync',
    ]);
    Mail::fake();
    Storage::fake('local');
    Http::preventStrayRequests();

    $this->addendumOwner = $this->actingAsUser();
    $this->addendumWorkspace = $this->createUserWorkspace($this->addendumOwner);
    $this->addendumTemplate = RepoTemplates::record('rental-extension-addendum-form-template');
    expect($this->addendumTemplate)->not->toBeNull();

    $this->addendumForm = $this->createForm($this->addendumOwner, $this->addendumWorkspace, [
        ...$this->addendumTemplate['structure'],
        'visibility' => 'public',
    ]);
});

function addTenantSigningStep($test): void
{
    $test->putJson(route('open.forms.signing-steps.update', $test->addendumForm->id), [
        'expected_revision' => $test->addendumForm->definition_revision,
        'signing_flow_enabled' => true,
        'steps' => [[
            'routing_order' => 1,
            'label' => 'שוכר',
            'action' => FormSigningStep::ACTION_SIGN,
            'assignment_mode' => FormSigningStep::ASSIGNMENT_FROM_FIELD,
            'assigned_field_id' => 'rental-extension-tenant-email',
            'assigned_locale' => 'he',
            'delivery_channel' => 'email',
            'require_identity_verification' => false,
        ]],
    ])->assertOk();
    $test->addendumForm->refresh();
}

function addendumLandlordAnswers(string $tenantEmail): array
{
    $signature = UploadedFile::fake()->image('landlord-signature.png', 3, 3);

    return [
        'rental-extension-landlord-name' => 'Synthetic Landlord',
        'rental-extension-landlord-id' => '123456782',
        'rental-extension-tenant-name' => 'Synthetic Tenant',
        'rental-extension-tenant-id' => '987654324',
        'rental-extension-tenant-email' => $tenantEmail,
        'rental-extension-property-address' => 'Synthetic street 1, Example City',
        'rental-extension-original-date' => '2025-10-01',
        'rental-extension-current-end' => '2026-09-30',
        'rental-extension-start' => '2026-10-01',
        'rental-extension-end' => '2027-09-30',
        'rental-extension-monthly-rent' => 5200,
        'rental-extension-payment-day' => 'ה-1 בכל חודש',
        'rental-extension-rent-update' => 'דמי השכירות לא יעודכנו',
        'rental-extension-securities' => 'כל הבטוחות מהחוזה המקורי ממשיכות לחול',
        'rental-extension-closing-terms' => true,
        'rental-extension-sign-date' => '2026-09-15',
        'rental-extension-landlord-signature' => 'data:image/png;base64,'.base64_encode(file_get_contents($signature->getRealPath())),
        'signature_consent' => [
            'accepted' => true,
            'disclosure_version' => 'he-v1',
            'disclosure_hash' => hash('sha256', 'synthetic landlord disclosure'),
        ],
    ];
}

it('rejects an addendum without the landlord signature', function () {
    addTenantSigningStep($this);
    $this->actingAsGuest();
    $answers = addendumLandlordAnswers('tenant@example.test');
    unset($answers['rental-extension-landlord-signature']);

    $this->postJson(route('forms.answer', $this->addendumForm->slug), $answers + ['expected_form_revision' => $this->addendumForm->definition_revision])
        ->assertUnprocessable()
        ->assertJsonValidationErrors('rental-extension-landlord-signature');
    Mail::assertNotQueued(SigningInvitationMail::class);
});

it('lets the tenant sign the shipped template from a personal link after the landlord', function () {
    addTenantSigningStep($this);
    $this->actingAsGuest();

    $this->postJson(route('forms.answer', $this->addendumForm->slug), addendumLandlordAnswers('tenant@example.test') + ['expected_form_revision' => $this->addendumForm->definition_revision])
        ->assertSuccessful();
    $submission = $this->addendumForm->submissions()->sole();
    $participant = $submission->participants()->sole();
    $mail = Mail::queued(SigningInvitationMail::class)->first();
    expect($mail)->not->toBeNull();
    $token = basename(parse_url($mail->signingUrl, PHP_URL_PATH));

    expect($submission->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
        ->and($participant->email)->toBe('tenant@example.test')
        ->and($participant->action)->toBe(FormSigningStep::ACTION_SIGN)
        ->and($participant->signature)->toBeNull();

    // The tenant reviews the filled details, and the clause keeping the original
    // contract in force, before signing. Static nf-text blocks are not on this page.
    $document = $this->getJson(route('signing.show', $token))
        ->assertOk()->assertJsonPath('state', 'actionable')
        ->assertJsonPath('document.answers.rental-extension-end', '2027-09-30')
        ->json('document.fields');
    $closing = collect($document)->firstWhere('id', 'rental-extension-closing-terms');
    expect($closing)->not->toBeNull()
        ->and($closing['label'])->toContain('כל יתר סעיפי החוזה המקורי, על נספחיו, נשארים בתוקף');
    expect(collect($document)->pluck('id'))->not->toContain('rental-extension-terms');

    $this->postJson(route('signing.submit', $token), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'signature' => 'typed:Synthetic Tenant',
        'consent' => [
            'accepted' => true,
            'disclosure_version' => 'he-v1',
            'disclosure_hash' => hash('sha256', 'synthetic tenant disclosure'),
        ],
    ])->assertOk()->assertJsonPath('flow_completed', true);

    expect($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED)
        ->and($participant->fresh()->signature)->toBe('typed:Synthetic Tenant')
        // One addendum is one signed document, however many people sign it.
        ->and(PlanPolicy::signedSubmissionsUsed($this->addendumWorkspace))->toBe(1);
});

it('collects only the landlord signature when no tenant step was added', function () {
    $this->actingAsGuest();

    $this->postJson(route('forms.answer', $this->addendumForm->slug), addendumLandlordAnswers('tenant@example.test') + ['expected_form_revision' => $this->addendumForm->definition_revision])
        ->assertSuccessful();

    expect($this->addendumForm->submissions()->sole()->participants()->count())->toBe(0);
    Mail::assertNotQueued(SigningInvitationMail::class);
});
