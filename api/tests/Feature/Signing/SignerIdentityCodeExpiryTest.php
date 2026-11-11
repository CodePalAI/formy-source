<?php

use App\Services\Signature\SignerIdentityVerifier;
use App\Services\Signature\SignerVerificationException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;

/*
|--------------------------------------------------------------------------
| A one-time code expires when it was told to
|--------------------------------------------------------------------------
|
| The code lives in the cache, and every write to it after issue — the attempt
| counter on a wrong guess, the delivered channel once the provider answers —
| has to `put` the whole entry back. A cache `put` takes a *fresh* lifetime, so
| each of those writes quietly handed the code a brand-new window: a code with
| a ten-minute policy was still being accepted eighteen minutes after it was
| sent, and four wrong guesses could keep one alive for the best part of an
| hour.
|
| These documents are signed and legally meaningful, so the window a code was
| granted is the window it gets. The deadline is carried inside the value and
| honoured on read, which is the only thing a cache TTL cannot be talked out
| of.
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

/** The issued code, recovered from its digest so the test can present the real one. */
function issuedSignerCode(int $formId, string $email): string
{
    $entry = Cache::get('signer_otp:' . $formId . ':' . hash('sha256', $email));
    $secret = (string) config('signature.identity_signing_secret');

    for ($i = 0; $i < 1000000; $i++) {
        $candidate = str_pad((string) $i, 6, '0', STR_PAD_LEFT);
        if (hash_equals($entry['code_hash'], hash_hmac('sha256', $candidate, $secret))) {
            return $candidate;
        }
    }

    throw new RuntimeException('Could not recover the issued code.');
}

it('does not extend the window when a wrong code is entered', function () {
    $email = 'signer@example.com';
    $verifier = app(SignerIdentityVerifier::class);

    $this->travelTo(now()->startOfHour());
    $verifier->requestCode($this->form, $email);
    $code = issuedSignerCode($this->form->id, $email);

    // A wrong guess inside the window: it costs an attempt, and must not buy
    // any more time.
    $this->travel(9)->minutes();
    expect(fn () => $verifier->confirmCode($this->form, $email, '000000'))
        ->toThrow(SignerVerificationException::class);

    // Past the ten minutes the code was granted at issue.
    $this->travel(9)->minutes();
    expect(fn () => $verifier->confirmCode($this->form, $email, $code))
        ->toThrow(SignerVerificationException::class);
});

it('still accepts the code inside its original window, after a wrong guess', function () {
    $email = 'signer@example.com';
    $verifier = app(SignerIdentityVerifier::class);

    $this->travelTo(now()->startOfHour());
    $verifier->requestCode($this->form, $email);
    $code = issuedSignerCode($this->form->id, $email);

    $this->travel(2)->minutes();
    expect(fn () => $verifier->confirmCode($this->form, $email, '000000'))
        ->toThrow(SignerVerificationException::class);

    // Five minutes in, well inside ten: tightening the deadline must not have
    // cut the window short for the person actually using it.
    $this->travel(3)->minutes();
    $result = $verifier->confirmCode($this->form, $email, $code);

    expect($result['email'])->toBe($email);
    expect($result['token'])->not->toBeEmpty();
});

it('honours the deadline over a renewed cache lifetime', function () {
    $email = 'signer@example.com';
    $verifier = app(SignerIdentityVerifier::class);

    $this->travelTo(now()->startOfHour());
    $verifier->requestCode($this->form, $email);
    $code = issuedSignerCode($this->form->id, $email);

    // Exactly the situation the cache cannot defend against: something rewrites
    // the entry with a generous lifetime. The deadline inside the value is what
    // has to win.
    $key = 'signer_otp:' . $this->form->id . ':' . hash('sha256', $email);
    Cache::put($key, Cache::get($key), now()->addHours(3));

    $this->travel(30)->minutes();

    expect(fn () => $verifier->confirmCode($this->form, $email, $code))
        ->toThrow(SignerVerificationException::class);
});

it('accepts a code issued before the deadline was recorded', function () {
    $email = 'legacy@example.com';
    $verifier = app(SignerIdentityVerifier::class);

    $verifier->requestCode($this->form, $email);
    $code = issuedSignerCode($this->form->id, $email);

    // A code already in flight when this shipped has no `expires_at`. Expiring
    // those on sight would break every signer mid-verification at deploy.
    $key = 'signer_otp:' . $this->form->id . ':' . hash('sha256', $email);
    $entry = Cache::get($key);
    unset($entry['expires_at']);
    Cache::put($key, $entry, now()->addSeconds(600));

    $result = $verifier->confirmCode($this->form, $email, $code);

    expect($result['email'])->toBe($email);
});
