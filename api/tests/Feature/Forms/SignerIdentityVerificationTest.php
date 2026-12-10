<?php

use App\Mail\Forms\SignerIdentityCodeMail;
use App\Models\Forms\FormSubmission;
use App\Services\Signature\SignerIdentityTokenSigner;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

/**
 * Signer identity verification (email OTP).
 *
 * A form can require signers to verify their email with a one-time code before
 * a signature is accepted. The OTP flow issues a short-lived HMAC token bound
 * to the form + email; the answer endpoint trusts that token (not the client)
 * and the store job records the verified identity into the evidence bundle.
 */

$signerForm = function ($test, array $extra = []) {
    $user = $test->actingAsUser();
    $workspace = $test->createUserWorkspace($user);

    $sigId = 'sig_' . Str::uuid()->toString();
    $form = $test->createForm($user, $workspace, array_merge([
        'properties' => [
            ['id' => $sigId, 'type' => 'signature', 'name' => 'Signature'],
        ],
    ], $extra));

    return [$form, $sigId];
};

it('emails a one-time code and confirms it to mint an identity token', function () use ($signerForm) {
    Mail::fake();
    [$form] = $signerForm($this);
    $email = 'signer@example.com';

    $this->postJson(route('forms.signer-verification.request', $form->slug), ['email' => $email])
        ->assertSuccessful()
        ->assertJsonPath('type', 'success');

    $code = null;
    Mail::assertSent(SignerIdentityCodeMail::class, function ($mail) use (&$code, $email) {
        $code = $mail->code;

        return $mail->hasTo($email);
    });
    expect($code)->toMatch('/^\d{6}$/');

    $token = $this->postJson(route('forms.signer-verification.confirm', $form->slug), [
        'email' => $email,
        'code' => $code,
    ])->assertSuccessful()->json('identity_token');

    expect($token)->toBeString();
    expect(app(SignerIdentityTokenSigner::class)->verifyFor($token, (int) $form->id, $email))
        ->toBe('signer@example.com');
});

it('rejects a wrong code', function () use ($signerForm) {
    Mail::fake();
    [$form] = $signerForm($this);
    $email = 'wrong@example.com';

    $this->postJson(route('forms.signer-verification.request', $form->slug), ['email' => $email])
        ->assertSuccessful();

    $this->postJson(route('forms.signer-verification.confirm', $form->slug), [
        'email' => $email,
        'code' => '000000',
    ])->assertStatus(422)->assertJsonPath('reason', 'invalid_code');
});

it('applies a resend cooldown for the same email', function () use ($signerForm) {
    Mail::fake();
    [$form] = $signerForm($this);
    $email = 'cooldown@example.com';

    $this->postJson(route('forms.signer-verification.request', $form->slug), ['email' => $email])
        ->assertSuccessful();
    $this->postJson(route('forms.signer-verification.request', $form->slug), ['email' => $email])
        ->assertStatus(429)->assertJsonPath('reason', 'cooldown');
});

it('blocks a signed submission when verification is required and no token is provided', function () use ($signerForm) {
    Mail::fake();
    [$form, $sigId] = $signerForm($this, ['require_signer_identity_verification' => true]);

    $this->postJson(route('forms.answer', $form->slug), [
        $sigId => \Tests\Helpers\SignatureFixtures::png(), 'expected_form_revision' => $form->definition_revision,
    ])->assertStatus(422)->assertJsonPath('reason', 'signer_identity_required');

    expect(FormSubmission::where('form_id', $form->id)->count())->toBe(0);
});

it('accepts a signed submission with a valid identity token and records the identity', function () use ($signerForm) {
    Mail::fake();
    [$form, $sigId] = $signerForm($this, ['require_signer_identity_verification' => true]);
    $email = 'verified@example.com';
    $token = app(SignerIdentityTokenSigner::class)->sign((int) $form->id, $email);

    $this->postJson(route('forms.answer', $form->slug), [
        $sigId => \Tests\Helpers\SignatureFixtures::png(),
        'signature_identity' => ['email' => $email, 'token' => $token],
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $submission = FormSubmission::where('form_id', $form->id)->latest('id')->first();
    $identity = $submission->meta['signature_evidence']['identity'] ?? null;

    expect($identity)->toBeArray();
    expect($identity['email'])->toBe('verified@example.com');
    expect($identity['method'])->toBe('email_otp');
    expect($identity['verified_at'])->not->toBeNull();
});

it('does not require verification for forms that have not opted in', function () use ($signerForm) {
    Mail::fake();
    [$form, $sigId] = $signerForm($this, ['require_signer_identity_verification' => false]);

    $this->postJson(route('forms.answer', $form->slug), [
        $sigId => \Tests\Helpers\SignatureFixtures::png(), 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $submission = FormSubmission::where('form_id', $form->id)->latest('id')->first();
    expect($submission->is_signed)->toBeTrue();
    expect($submission->meta['signature_evidence']['identity'] ?? null)->toBeNull();
});
