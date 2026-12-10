<?php

use App\Services\Signature\SignerIdentityVerifier;
use App\Services\Signature\SignerVerificationException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;
use Tests\Helpers\SignerCodes;

/*
|--------------------------------------------------------------------------
| A signer's code cannot be guessed by asking for fresh ones
|--------------------------------------------------------------------------
|
| A correct code mints an identity token, and the signature evidence then
| records the address as proven by a one-time code. Each code allows five
| tries, but every new code used to start from zero: an attacker who knew a
| signer's address could guess five times, wait out the 30-second cooldown,
| ask for another code and go again, around the clock. Parallel guesses also
| all read the same attempt count before any of them wrote it back.
|
| Now wrong codes are counted per holder across codes, and after ten in an
| hour no code is issued or accepted; the per-code count is claimed atomically
| before the comparison.
*/

beforeEach(function () {
    Mail::fake();
    config([
        'signature.otp.ttl_seconds' => 600,
        'signature.otp.resend_cooldown_seconds' => 0,
        'signature.otp.max_attempts' => 5,
    ]);

    $this->owner = $this->createProUser();
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'properties' => [['id' => 'email_field', 'type' => 'email', 'name' => 'Recipient']],
    ]);
});

/** A six-digit code that is certainly not the one just issued. */
function wrongSignerCode(int $formId, string $email): string
{
    $entry = Cache::get('signer_otp:' . $formId . ':' . hash('sha256', $email));
    $secret = (string) config('signature.identity_signing_secret');

    foreach (['000000', '111111', '222222'] as $candidate) {
        if (! hash_equals($entry['code_hash'], hash_hmac('sha256', $candidate, $secret))) {
            return $candidate;
        }
    }

    throw new RuntimeException('No wrong code found.');
}

function signerReason(callable $call): ?string
{
    try {
        $call();
    } catch (SignerVerificationException $e) {
        return $e->reason;
    }

    return null;
}

it('stops issuing and accepting codes after ten wrong ones, however many codes were asked for', function () {
    $email = 'victim@example.com';
    $verifier = app(SignerIdentityVerifier::class);

    // Two rounds of five wrong guesses, each on a fresh code.
    for ($round = 0; $round < 2; $round++) {
        $verifier->requestCode($this->form, $email);
        for ($i = 0; $i < 5; $i++) {
            expect(signerReason(fn () => $verifier->confirmCode($this->form, $email, wrongSignerCode($this->form->id, $email))))
                ->toBe(SignerVerificationException::REASON_INVALID_CODE);
        }
    }

    // A third code is refused outright.
    expect(signerReason(fn () => $verifier->requestCode($this->form, $email)))
        ->toBe(SignerVerificationException::REASON_TOO_MANY_ATTEMPTS);

    // And the lock lifts once the window has passed.
    $this->travel(SignerIdentityVerifier::FAILURE_WINDOW_SECONDS + 1)->seconds();
    expect(signerReason(fn () => $verifier->requestCode($this->form, $email)))->toBeNull();
});

it('refuses even the right code once the holder is locked', function () {
    $email = 'victim@example.com';
    $verifier = app(SignerIdentityVerifier::class);

    $verifier->requestCode($this->form, $email);
    $code = SignerCodes::issued($this->form->id, $email);
    Cache::put('signer_otp_failures:' . $this->form->id . ':' . hash('sha256', $email), SignerIdentityVerifier::MAX_FAILURES, 3600);

    expect(signerReason(fn () => $verifier->confirmCode($this->form, $email, $code)))
        ->toBe(SignerVerificationException::REASON_TOO_MANY_ATTEMPTS);
});

it('counts attempts claimed by concurrent guesses even when none wrote the entry back', function () {
    $email = 'victim@example.com';
    $verifier = app(SignerIdentityVerifier::class);

    $verifier->requestCode($this->form, $email);
    $code = SignerCodes::issued($this->form->id, $email);

    // Five guesses in flight have claimed their attempts; the entry itself
    // still reads zero, as it did for every one of them.
    Cache::put('signer_otp_attempts:' . $this->form->id . ':' . hash('sha256', $email), 5, 600);

    expect(signerReason(fn () => $verifier->confirmCode($this->form, $email, $code)))
        ->toBe(SignerVerificationException::REASON_TOO_MANY_ATTEMPTS);
});

it('still verifies a signer who gets the code right after a few slips', function () {
    $email = 'signer@example.com';
    $verifier = app(SignerIdentityVerifier::class);

    $verifier->requestCode($this->form, $email);
    for ($i = 0; $i < 4; $i++) {
        signerReason(fn () => $verifier->confirmCode($this->form, $email, wrongSignerCode($this->form->id, $email)));
    }

    $result = $verifier->confirmCode($this->form, $email, SignerCodes::issued($this->form->id, $email));
    expect($result['email'])->toBe($email)
        ->and($result['token'])->not->toBe('');

    // Single use, as before.
    expect(Cache::get('signer_otp_attempts:' . $this->form->id . ':' . hash('sha256', $email)))->toBeNull();
});
