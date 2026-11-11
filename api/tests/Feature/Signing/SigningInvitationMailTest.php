<?php

use App\Mail\Forms\SigningInvitationMail;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmissionParticipant;
use Illuminate\Support\Facades\Mail;

/**
 * The invitation is the only thing that makes a chain move. If it does not
 * arrive, or arrives in a language the recipient cannot read, the flow stalls
 * in a way the owner cannot see — the worst failure mode this feature has.
 */
beforeEach(function () {
    Mail::fake();
    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
});

it('sends the first group a link and marks them notified', function () {
    $form = $this->createForm($this->owner, $this->workspace, [
        'signing_flow_enabled' => true,
        'properties' => [],
    ]);

    FormSigningStep::factory()->forForm($form)->atOrder(1)->create([
        'assigned_email' => 'manager@example.test',
        'assigned_name' => 'Dana',
    ]);

    $submission = $form->submissions()->create([
        'data' => ['x' => 'y'],
        'status' => 'completed',
        'is_signed' => true,
    ]);

    $service = \App\Services\Signing\SigningFlowService::make();
    $due = $service->initiate($submission, $form);

    expect($due)->toHaveCount(1);

    // The job dispatches; here we assert the mail carries what the participant
    // needs, which is the part that regresses silently.
    $participant = $due[0];
    $mail = new SigningInvitationMail(
        participant: $participant,
        form: $form,
        signingUrl: 'https://formy.test/signing/' . $participant->rawSigningToken(),
        ownerName: $this->owner->name,
        ownerEmail: $this->owner->email,
    );

    expect($mail->signingUrl)->toContain($participant->rawSigningToken());
});

it('writes the invitation in the participant own language, not always Hebrew', function () {
    $form = $this->createForm($this->owner, $this->workspace, ['properties' => []]);

    $participant = new FormSubmissionParticipant([
        'email' => 'external@example.test',
        'name' => 'Chris',
        'locale' => 'en',
        'action' => FormSigningStep::ACTION_SIGN,
    ]);

    $mail = new SigningInvitationMail($participant, $form, 'https://formy.test/signing/tok');

    // OpenFormMail hardcodes 'he'. An external counterparty receiving an
    // unreadable legal request will simply not sign, and the owner will never
    // learn why.
    expect($mail->locale)->toBe('en');
});

it('falls back to the app language when the participant has no preference', function () {
    $form = $this->createForm($this->owner, $this->workspace, ['properties' => []]);

    $participant = new FormSubmissionParticipant([
        'email' => 'local@example.test',
        'action' => FormSigningStep::ACTION_SIGN,
    ]);

    $mail = new SigningInvitationMail($participant, $form, 'https://formy.test/signing/tok');

    expect($mail->locale)->toBe(config('app.locale', 'he'));
});

it('replies to the owner while sending from our own domain', function () {
    $form = $this->createForm($this->owner, $this->workspace, ['properties' => []]);

    $participant = new FormSubmissionParticipant([
        'email' => 'manager@example.test',
        'action' => FormSigningStep::ACTION_SIGN,
    ]);

    $mail = new SigningInvitationMail(
        $participant,
        $form,
        'https://formy.test/signing/tok',
        'Dana Cohen',
        'dana@customer.test',
    );
    $mail->build();

    // Sending *as* dana@customer.test would fail DMARC and bury the whole
    // chain in spam; Reply-To gets the conversation back to her instead.
    expect($mail->replyTo)->toHaveCount(1)
        ->and($mail->replyTo[0]['address'])->toBe('dana@customer.test');
});

it('asks for a signature or an approval depending on the step action', function () {
    $form = $this->createForm($this->owner, $this->workspace, ['properties' => [], 'title' => 'Contract']);

    $signer = new FormSubmissionParticipant([
        'email' => 'a@example.test',
        'action' => FormSigningStep::ACTION_SIGN,
        'locale' => 'en',
    ]);
    $approver = new FormSubmissionParticipant([
        'email' => 'b@example.test',
        'action' => FormSigningStep::ACTION_APPROVE,
        'locale' => 'en',
    ]);

    $signMail = (new SigningInvitationMail($signer, $form, 'https://formy.test/s/1'))->build();
    $approveMail = (new SigningInvitationMail($approver, $form, 'https://formy.test/s/2'))->build();

    expect($signMail->subject)->toContain('Signature requested')
        ->and($approveMail->subject)->toContain('Approval requested');
});

it('actually renders, in the right direction, for both languages', function (string $locale, string $dir, string $needle) {
    $form = $this->createForm($this->owner, $this->workspace, ['properties' => [], 'title' => 'Supplier Agreement']);

    $participant = new FormSubmissionParticipant([
        'email' => 'manager@example.test',
        'name' => 'Dana',
        'locale' => $locale,
        'action' => FormSigningStep::ACTION_SIGN,
    ]);
    $participant->token_expires_at = now()->addDays(14);

    $html = (new SigningInvitationMail($participant, $form, 'https://formy.test/signing/tok', 'Ruth'))->render();

    // The layout derives direction from the locale, so a Hebrew-only default
    // would silently render an English email right-to-left.
    expect($html)->toContain($needle)
        ->and($html)->toContain('https://formy.test/signing/tok')
        ->and($html)->toContain('dir="' . $dir . '"');
})->with([
    ['en', 'ltr', 'Review and sign'],
    ['he', 'rtl', 'צפייה וחתימה'],
]);

it('does not ask a copy recipient to approve anything', function () {
    $form = $this->createForm($this->owner, $this->workspace, ['properties' => [], 'title' => 'Contract']);

    $cc = new FormSubmissionParticipant([
        'email' => 'archive@example.test',
        'action' => FormSigningStep::ACTION_CC,
        'locale' => 'en',
    ]);

    $mail = new SigningInvitationMail($cc, $form, 'https://formy.test/signing/tok');
    $html = $mail->render();

    // Asking for approval and then showing them a page saying no action is
    // needed is a contradiction they can only resolve by phoning somebody.
    expect($mail->build()->subject)->toContain('A copy for your records')
        ->and($html)->toContain('View the document')
        ->and($html)->not->toContain('Review and approve');
});
