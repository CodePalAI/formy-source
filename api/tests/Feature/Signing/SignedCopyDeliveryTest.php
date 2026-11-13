<?php

use App\Jobs\Signing\DeliverSignedCopiesJob;
use App\Mail\Forms\SigningOutcomeMail;
use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Service\Privacy\FormPrivacyPolicy;
use App\Services\Pdf\SubmissionPdfRenderer;
use App\Services\Signing\OutcomeRecipients;
use App\Services\Signing\ParticipantTokenSigner;
use App\Services\Signing\SigningFlowService;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;

/*
|--------------------------------------------------------------------------
| The signed copy at the end of a round
|--------------------------------------------------------------------------
|
| When everyone has signed, every party gets the signed PDF itself: the
| signers and approvers, the owner, and the person who filled the form. It is
| the recorded signed artifact, attached, or a signed link when it is too
| large. Nobody receives a copy that shows answers the form keeps from them.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'pdf.enabled' => true,
        'pdf.disk' => 'local',
    ]);
    Storage::fake('local');
    Mail::fake();

    $this->renders = 0;
    $this->pdfBytes = "%PDF-1.4\n% synthetic signed copy\n%%EOF";
    $renderer = Mockery::mock(SubmissionPdfRenderer::class);
    $renderer->shouldReceive('renderSubmission')->andReturnUsing(function () {
        $this->renders++;

        return $this->pdfBytes;
    });
    app()->instance(SubmissionPdfRenderer::class, $renderer);

    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'signing_flow_enabled' => true,
        'properties' => [
            ['id' => 'tenant_name', 'type' => 'text', 'name' => 'Tenant name'],
            ['id' => 'tenant_email', 'type' => 'email', 'name' => 'Tenant email'],
            ['id' => 'guarantor_email', 'type' => 'email', 'name' => 'Guarantor email'],
            ['id' => 'office_note', 'type' => 'text', 'name' => 'Office note', 'hidden' => true],
        ],
    ]);

    $this->managerStep = FormSigningStep::factory()->forForm($this->form)->atOrder(1)->create([
        'assigned_email' => 'manager@example.com',
        'assigned_name' => 'Dana Manager',
    ]);
    $this->directorStep = FormSigningStep::factory()->forForm($this->form)->atOrder(2)->create([
        'assigned_email' => 'director@example.com',
        'assigned_name' => 'Avi Director',
    ]);
});

/**
 * A response sent around the two-step chain. The person who filled it gave
 * their own address in the first email question.
 */
function signedCopyRound(array $data = []): FormSubmission
{
    $submission = test()->form->submissions()->create([
        'data' => array_replace([
            'tenant_name' => 'Noa Levi',
            'tenant_email' => 'noa@example.com',
        ], $data),
        'status' => FormSubmission::STATUS_COMPLETED,
        'is_signed' => true,
    ]);

    expect(SigningFlowService::make()->initiate($submission, test()->form->fresh()))->not->toBe([]);
    test()->actingAsGuest();

    return $submission->fresh();
}

function signedCopyDecide(FormSubmission $submission, int $order, array $decision = []): TestResponse
{
    $participant = $submission->participants()
        ->where('revision', $submission->revision)
        ->where('routing_order', $order)
        ->firstOrFail();
    $minted = ParticipantTokenSigner::fromConfig()->mint($participant->id, $submission->id, $participant->revision);
    $participant->update(['access_token_hash' => $minted['hash']]);

    return test()->postJson(route('signing.submit', $minted['token']), $decision ?: [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'signature' => 'data:image/png;base64,AAAA',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ]);
}

function signedCopySignAll(FormSubmission $submission): void
{
    signedCopyDecide($submission, 1)->assertOk()->assertJsonPath('flow_completed', false);
    signedCopyDecide($submission, 2)->assertOk()->assertJsonPath('flow_completed', true);
}

function signedCopyMailTo(string $email): SigningOutcomeMail
{
    return Mail::queued(SigningOutcomeMail::class, fn (SigningOutcomeMail $mail) => $mail->hasTo($email))->sole();
}

function signedCopyFileName(SigningOutcomeMail $mail): string
{
    return sprintf(
        '%s-%s-%d.pdf',
        $mail->form->slug ?: 'form',
        trans('messages.form_submission.pdf_filename_suffix', [], $mail->locale),
        $mail->submission->id,
    );
}

it('sends every party of a completed round the signed PDF', function () {
    $submission = signedCopyRound();
    signedCopySignAll($submission);

    expect($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED)
        ->and($this->renders)->toBe(1);

    $owner = mb_strtolower($this->owner->email);
    Mail::assertQueued(SigningOutcomeMail::class, 4);
    foreach (['manager@example.com', 'director@example.com', $owner, 'noa@example.com'] as $email) {
        $mail = signedCopyMailTo($email);

        expect($mail->outcome)->toBe('completed')
            ->and($mail->copy)->toBe(SigningOutcomeMail::COPY_ATTACH)
            ->and($mail->forOwner)->toBe($email === $owner);
        $mail->assertHasAttachedData($this->pdfBytes, signedCopyFileName($mail), ['mime' => 'application/pdf']);
    }

    // The respondent reads it in the form's language, and sees who signed.
    $respondent = signedCopyMailTo('noa@example.com');
    expect($respondent->locale)->toBe('he')
        ->and($respondent->render())->toContain('Dana Manager')->toContain('Avi Director');
});

it('announces a completed round without the PDF when it cannot carry one', function (string $reason) {
    Queue::fake([DeliverSignedCopiesJob::class]);
    match ($reason) {
        'the owner turned the copy off' => $this->form->update([
            'signing_flow_settings' => ['send_signed_copy' => false],
        ]),
        'the PDF pipeline is off' => config(['pdf.enabled' => false]),
        'the questionnaire is protected' => $this->form->update([
            'privacy_preset' => FormPrivacyPolicy::PRESET_PROTECTED,
        ]),
    };
    $submission = signedCopyRound();
    signedCopySignAll($submission);

    Queue::assertNotPushed(DeliverSignedCopiesJob::class);
    Mail::assertQueued(SigningOutcomeMail::class, 4);
    Mail::assertNotQueued(
        SigningOutcomeMail::class,
        fn (SigningOutcomeMail $mail) => $mail->copy !== SigningOutcomeMail::COPY_NONE,
    );

    $mail = signedCopyMailTo('manager@example.com');
    expect($mail->render())->toContain(trans('messages.mail.signing_outcome.copy_none', [], $mail->locale))
        ->and($mail->rawAttachments)->toBe([])
        ->and($this->renders)->toBe(0);
})->with([
    'the owner turned the copy off',
    'the PDF pipeline is off',
    'the questionnaire is protected',
]);

it('keeps the PDF from a signer whose step hides an answered question', function () {
    $this->directorStep->update(['hidden_field_ids' => ['office_note']]);
    $submission = signedCopyRound(['office_note' => 'Checked by the office']);
    signedCopySignAll($submission);

    Mail::assertQueued(SigningOutcomeMail::class, 4);
    $director = signedCopyMailTo('director@example.com');
    expect($director->copy)->toBe(SigningOutcomeMail::COPY_NONE)
        ->and($director->render())->not->toContain('Checked by the office')
        ->and($director->rawAttachments)->toBe([]);

    foreach (['manager@example.com', mb_strtolower($this->owner->email), 'noa@example.com'] as $email) {
        expect(signedCopyMailTo($email)->copy)->toBe(SigningOutcomeMail::COPY_ATTACH);
    }
});

it('sends a signer the PDF when the question their step hides was left blank', function () {
    $this->directorStep->update(['hidden_field_ids' => ['office_note']]);
    $submission = signedCopyRound(['office_note' => '']);
    signedCopySignAll($submission);

    expect(signedCopyMailTo('director@example.com')->copy)->toBe(SigningOutcomeMail::COPY_ATTACH);
});

it('always sends the owner the PDF, even when they also sign a step that hides an answer', function () {
    $this->directorStep->update([
        'assigned_email' => $this->owner->email,
        'hidden_field_ids' => ['office_note'],
    ]);
    $submission = signedCopyRound(['office_note' => 'Checked by the office']);
    signedCopySignAll($submission);

    Mail::assertQueued(SigningOutcomeMail::class, 3);
    $owner = signedCopyMailTo(mb_strtolower($this->owner->email));
    expect($owner->copy)->toBe(SigningOutcomeMail::COPY_ATTACH)
        ->and($owner->forOwner)->toBeTrue();
});

it('leaves the respondent out when the owner says so or no address is known', function (array $settings, array $data) {
    $this->form->update(['signing_flow_settings' => $settings]);
    $submission = signedCopyRound($data);
    signedCopySignAll($submission);

    Mail::assertQueued(SigningOutcomeMail::class, 3);
    Mail::assertNotQueued(SigningOutcomeMail::class, fn (SigningOutcomeMail $mail) => $mail->hasTo('noa@example.com'));
})->with([
    'the owner turned the respondent email off' => [['respondent_outcome_email' => false], []],
    'the round is hidden from the respondent' => [['notify_respondent' => false], []],
    'no answer holds an address' => [[], ['tenant_email' => '']],
]);

it('finds the respondent in a fixed order of trust', function (array $meta, array $data, array $settings, ?string $expected) {
    $form = (new Form())->forceFill([
        'properties' => [
            ['id' => 'tenant_name', 'type' => 'text', 'name' => 'Tenant name'],
            ['id' => 'tenant_email', 'type' => 'email', 'name' => 'Tenant email'],
            ['id' => 'guarantor_email', 'type' => 'email', 'name' => 'Guarantor email'],
        ],
        'signing_flow_settings' => $settings,
    ]);
    $submission = (new FormSubmission())->forceFill(['data' => $data, 'meta' => $meta]);

    expect(OutcomeRecipients::respondentEmail($submission, $form))->toBe($expected);
})->with([
    'the address the response was sent to comes first' => [
        [
            'signing_addressing' => ['recipient_email' => 'sent@example.com'],
            'signature_evidence' => ['identity' => ['email' => 'verified@example.com']],
        ],
        ['tenant_email' => 'tenant@example.com', 'guarantor_email' => 'guarantor@example.com'],
        ['respondent_email_field_id' => 'guarantor_email'],
        'sent@example.com',
    ],
    'then the question the owner chose' => [
        ['signature_evidence' => ['identity' => ['email' => 'verified@example.com']]],
        ['tenant_email' => 'tenant@example.com', 'guarantor_email' => 'guarantor@example.com'],
        ['respondent_email_field_id' => 'guarantor_email'],
        'guarantor@example.com',
    ],
    'then the address verified with a code' => [
        ['signature_evidence' => ['identity' => ['email' => 'verified@example.com']]],
        ['tenant_email' => 'tenant@example.com'],
        ['respondent_email_field_id' => 'guarantor_email'],
        'verified@example.com',
    ],
    'a blank chosen question does not fall through to another email question' => [
        [],
        ['tenant_email' => 'tenant@example.com', 'guarantor_email' => ''],
        ['respondent_email_field_id' => 'guarantor_email'],
        null,
    ],
    'automatic: the verified address before the first email question' => [
        ['signature_evidence' => ['identity' => ['email' => 'verified@example.com']]],
        ['tenant_email' => 'tenant@example.com'],
        [],
        'verified@example.com',
    ],
    'automatic: the first email question holding a valid address' => [
        [],
        ['tenant_email' => 'not an address', 'guarantor_email' => 'guarantor@example.com'],
        [],
        'guarantor@example.com',
    ],
    'a chosen question that is no longer an email question is automatic' => [
        [],
        ['tenant_name' => 'name@example.com', 'tenant_email' => 'tenant@example.com'],
        ['respondent_email_field_id' => 'tenant_name'],
        'tenant@example.com',
    ],
    'an invalid sent-to address is passed over' => [
        ['signing_addressing' => ['recipient_email' => 'not an address']],
        ['tenant_email' => 'tenant@example.com'],
        [],
        'tenant@example.com',
    ],
    'nobody when the owner turned the respondent email off' => [
        ['signing_addressing' => ['recipient_email' => 'sent@example.com']],
        ['tenant_email' => 'tenant@example.com'],
        ['respondent_outcome_email' => false],
        null,
    ],
    'nobody when the round is hidden from the respondent' => [
        ['signing_addressing' => ['recipient_email' => 'sent@example.com']],
        ['tenant_email' => 'tenant@example.com'],
        ['notify_respondent' => false],
        null,
    ],
]);

it('keeps the PDF from the respondent when it prints a hidden answer', function (string $note, string $copy) {
    $this->form->update([
        'pdf_settings' => ['include_signature_certificate' => false, 'include_hidden_fields' => true],
    ]);
    $submission = signedCopyRound(['office_note' => $note]);
    signedCopySignAll($submission);

    Mail::assertQueued(SigningOutcomeMail::class, 4);
    expect(signedCopyMailTo('noa@example.com')->copy)->toBe($copy)
        ->and(signedCopyMailTo('manager@example.com')->copy)->toBe(SigningOutcomeMail::COPY_ATTACH)
        ->and(signedCopyMailTo(mb_strtolower($this->owner->email))->copy)->toBe(SigningOutcomeMail::COPY_ATTACH);
})->with([
    'a hidden question holds an answer' => ['Checked by the office', SigningOutcomeMail::COPY_NONE],
    'the hidden question is blank' => ['', SigningOutcomeMail::COPY_ATTACH],
]);

it('sends one email to a respondent who is also a signer', function (bool $printsHiddenAnswer, string $copy) {
    if ($printsHiddenAnswer) {
        $this->form->update([
            'pdf_settings' => ['include_signature_certificate' => false, 'include_hidden_fields' => true],
        ]);
    }
    $this->directorStep->update(['assigned_email' => 'NOA@example.com']);
    $submission = signedCopyRound(['office_note' => $printsHiddenAnswer ? 'Checked by the office' : '']);
    signedCopySignAll($submission);

    Mail::assertQueued(SigningOutcomeMail::class, 3);
    expect(Mail::queued(SigningOutcomeMail::class, fn (SigningOutcomeMail $mail) => $mail->hasTo('noa@example.com')))
        ->toHaveCount(1)
        // Two roles share one address: the copy goes only if neither forbids it.
        ->and(signedCopyMailTo('noa@example.com')->copy)->toBe($copy);
})->with([
    'both roles may see the PDF' => [false, SigningOutcomeMail::COPY_ATTACH],
    'the respondent role may not' => [true, SigningOutcomeMail::COPY_NONE],
]);

it('tells the respondent a round stopped without passing on what the decliner wrote', function () {
    $submission = signedCopyRound();
    signedCopyDecide($submission, 1)->assertOk();
    signedCopyDecide($submission, 2, [
        'decision' => FormSubmissionParticipant::DECISION_DECLINED,
        'comment' => 'Wrong counterparty',
    ])->assertOk();

    Mail::assertQueued(SigningOutcomeMail::class, 4);

    $respondent = signedCopyMailTo('noa@example.com');
    expect($respondent->outcome)->toBe('declined')
        ->and($respondent->reason)->toBeNull()
        ->and($respondent->declinedBy)->toBe('Avi Director')
        ->and($respondent->copy)->toBe(SigningOutcomeMail::COPY_NONE)
        ->and($respondent->render())->not->toContain('Wrong counterparty');

    $manager = signedCopyMailTo('manager@example.com');
    expect($manager->outcome)->toBe('declined')
        ->and($manager->reason)->toBe('Wrong counterparty')
        ->and($manager->render())->toContain('Wrong counterparty');

    $owner = signedCopyMailTo(mb_strtolower($this->owner->email));
    expect($owner->reason)->toBe('Wrong counterparty')
        ->and($owner->forOwner)->toBeTrue()
        ->and($this->renders)->toBe(0);
});

it('links to the signed PDF when it is too large to attach', function () {
    config(['pdf.email_attachment_max_bytes' => 10]);
    $submission = signedCopyRound();
    signedCopySignAll($submission);

    $mail = signedCopyMailTo('manager@example.com');
    $html = $mail->render();

    expect($mail->copy)->toBe(SigningOutcomeMail::COPY_ATTACH)
        ->and($mail->rawAttachments)->toBe([])
        ->and($html)->toContain('/submissions/'.$submission->id.'/pdf')
        ->and($html)->toContain('signature=')
        ->and($html)->toContain(trans('messages.mail.signing_outcome.copy_link', [], $mail->locale));
});

it('sends a download link when the signed PDF could not be produced', function () {
    Queue::fake([DeliverSignedCopiesJob::class]);
    $submission = signedCopyRound();
    signedCopySignAll($submission);

    Mail::assertNotQueued(SigningOutcomeMail::class);
    Queue::pushed(DeliverSignedCopiesJob::class)->sole()
        ->failed(new RuntimeException('Chromium did not start'));

    Mail::assertQueued(SigningOutcomeMail::class, 4);
    Mail::assertNotQueued(
        SigningOutcomeMail::class,
        fn (SigningOutcomeMail $mail) => $mail->copy !== SigningOutcomeMail::COPY_LINK,
    );

    $mail = signedCopyMailTo('noa@example.com');
    expect($mail->render())->toContain('/submissions/'.$submission->id.'/pdf')
        ->and($mail->rawAttachments)->toBe([])
        // The link renders the PDF when it is opened, not when it is sent.
        ->and($this->renders)->toBe(0);
});

it('announces a completed round once however often its delivery runs', function () {
    Queue::fake([DeliverSignedCopiesJob::class]);
    $submission = signedCopyRound();
    signedCopySignAll($submission);

    Queue::assertPushed(DeliverSignedCopiesJob::class, 1);
    $job = Queue::pushed(DeliverSignedCopiesJob::class)->sole();
    expect($job->submissionId)->toBe($submission->id)
        ->and($job->revision)->toBe((int) $submission->fresh()->revision)
        ->and($job->tries)->toBe(3)
        ->and($job->backoff())->toBe([30, 120]);

    $job->handle(app(SubmissionPdfRenderer::class));
    $job->handle(app(SubmissionPdfRenderer::class));
    (new DeliverSignedCopiesJob($submission->id, (int) $submission->fresh()->revision))
        ->handle(app(SubmissionPdfRenderer::class));
    $job->failed(new RuntimeException('A late failure report'));

    Mail::assertQueued(SigningOutcomeMail::class, 4);
    Mail::assertNotQueued(
        SigningOutcomeMail::class,
        fn (SigningOutcomeMail $mail) => $mail->copy !== SigningOutcomeMail::COPY_ATTACH,
    );
    expect($this->renders)->toBe(1);
});

it('stays quiet when the round has moved on before its delivery runs', function () {
    Queue::fake([DeliverSignedCopiesJob::class]);
    $submission = signedCopyRound();
    signedCopySignAll($submission);

    $job = Queue::pushed(DeliverSignedCopiesJob::class)->sole();
    $submission->refresh()->forceFill(['routing_status' => FormSubmission::ROUTING_CANCELLED])->save();

    $job->handle(app(SubmissionPdfRenderer::class));
    $job->failed(new RuntimeException('Chromium did not start'));

    Mail::assertNotQueued(SigningOutcomeMail::class);
    expect($this->renders)->toBe(0);
});
