<?php

use App\Mail\Forms\SignerIdentityCodeMail;
use App\Models\Forms\FormSubmission;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

/**
 * End-to-end signing ceremony through the real HTTP endpoints:
 * verify identity (email OTP) -> submit a signed answer carrying the full
 * evidence (consent + audit trail + identity) -> independently re-verify the
 * signed document. This is the whole defensibility contract in one pass.
 */
it('runs the full verify-identity -> sign -> verify ceremony', function () {
    Mail::fake();

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $sigId = 'sig_' . Str::uuid()->toString();
    $nameId = 'name_' . Str::uuid()->toString();
    $form = $this->createForm($user, $workspace, [
        'require_signer_identity_verification' => true,
        'properties' => [
            ['id' => $nameId, 'type' => 'text', 'name' => 'Name'],
            ['id' => $sigId, 'type' => 'signature', 'name' => 'Signature'],
        ],
    ]);

    $email = 'signer@example.com';

    // 1. Request a one-time code -> emailed to the signer.
    $this->postJson(route('forms.signer-verification.request', $form->slug), ['email' => $email])
        ->assertSuccessful();

    $code = null;
    Mail::assertSent(SignerIdentityCodeMail::class, function ($mail) use (&$code, $email) {
        $code = $mail->code;

        return $mail->hasTo($email);
    });

    // 2. Confirm the code -> short-lived identity token.
    $token = $this->postJson(route('forms.signer-verification.confirm', $form->slug), [
        'email' => $email,
        'code' => $code,
    ])->assertSuccessful()->json('identity_token');

    // 3. Submit the signed answer carrying the full evidence package.
    $this->postJson(route('forms.answer', $form->slug), [
        $nameId => 'Jane Doe',
        $sigId => \Tests\Helpers\SignatureFixtures::png(),
        'signature_identity' => ['email' => $email, 'token' => $token],
        'signature_consent' => ['accepted' => true, 'disclosure_version' => 'he-v1', 'disclosure_hash' => str_repeat('a', 64)],
        'signature_audit_trail' => [
            ['type' => 'form_opened', 'at' => '2026-06-17T08:00:00Z'],
            ['type' => 'disclosure_shown', 'at' => '2026-06-17T08:00:03Z'],
            ['type' => 'consent_accepted', 'at' => '2026-06-17T08:00:06Z'],
            ['type' => 'identity_verified', 'at' => '2026-06-17T08:00:10Z'],
            ['type' => 'signature_drawn', 'at' => '2026-06-17T08:00:20Z'],
            ['type' => 'submission_confirmed', 'at' => '2026-06-17T08:00:25Z'],
        ],
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $submission = FormSubmission::where('form_id', $form->id)->latest('id')->firstOrFail();
    $evidence = $submission->meta['signature_evidence'];

    expect($submission->is_signed)->toBeTrue();
    expect($evidence['document_hash'])->toMatch('/^[0-9a-f]{64}$/');
    expect($evidence['identity']['email'])->toBe('signer@example.com');
    expect($evidence['consent']['accepted'])->toBeTrue();
    expect($evidence['audit_trail']['event_count'])->toBe(6);

    // 4. Independently re-verify the signed document by its reference.
    $this->postJson(route('signature.verify'), ['reference' => $submission->public_id])
        ->assertSuccessful()
        ->assertJsonPath('verification.valid', true)
        ->assertJsonPath('verification.checks.document_integrity', 'verified')
        ->assertJsonPath('verification.checks.audit_trail', 'verified')
        ->assertJsonPath('verification.consent.present', true)
        ->assertJsonPath('verification.identity.present', true)
        ->assertJsonPath('verification.seal.status', 'unsealed');
});
