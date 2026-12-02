<?php

use App\Mail\EmailVerificationCodeMail;
use App\Service\Auth\EmailVerificationCodeService;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;

/*
|--------------------------------------------------------------------------
| Verify-by-code, for the publish gate
|--------------------------------------------------------------------------
|
| Publishing requires a verified email. The signed link is still the primary
| path, but it is the wrong shape at the moment of publishing: it asks an
| author who is looking at Formy to leave, find a mail client, and come back.
| A code they retype in place keeps them where they are.
|
| A short numeric code is only safe with the guards below, so each one is
| pinned here: without the attempt counter a 6-digit code is walkable, and
| without the pinned expiry a guesser extends their own window every time they
| guess wrong (recording an attempt rewrites the cache entry, and a cache put
| takes a fresh TTL).
|
*/

beforeEach(function () {
    Mail::fake();
    config()->set('formy.email_verification_code.max_attempts', 3);
    config()->set('formy.email_verification_code.resend_cooldown_seconds', 30);
    config()->set('formy.email_verification_code.ttl_seconds', 900);
});

/** Pull the code out of the mail we just faked. */
function issuedCode(): string
{
    $sent = null;
    Mail::assertSent(EmailVerificationCodeMail::class, function ($mail) use (&$sent) {
        $sent = $mail;

        return true;
    });

    return $sent->code;
}

it('mails a code to the signed-in user and verifies when it comes back', function () {
    $user = $this->createUser(['email_verified_at' => null]);
    $this->actingAsUser($user);

    $this->postJson(route('verification.code.request'))
        ->assertSuccessful()
        ->assertJsonStructure(['expires_in']);

    $this->postJson(route('verification.code.confirm'), ['code' => issuedCode()])
        ->assertSuccessful();

    expect($user->fresh()->email_verified_at)->not->toBeNull();
});

it('never puts the code itself in the cache', function () {    $user = $this->createUser(['email_verified_at' => null]);
    $this->actingAsUser($user);
    $this->postJson(route('verification.code.request'))->assertSuccessful();

    $entry = Cache::get('email_verification_code:' . hash('sha256', $user->email));

    expect($entry)->toBeArray()
        ->and($entry['code_hash'])->not->toBe(issuedCode())
        ->and(json_encode($entry))->not->toContain(issuedCode());
});

it('keys the cache on a hash, so the raw address is never stored', function () {
    $user = $this->createUser(['email_verified_at' => null]);
    $this->actingAsUser($user);
    $this->postJson(route('verification.code.request'))->assertSuccessful();

    expect(Cache::get('email_verification_code:' . $user->email))->toBeNull()
        ->and(Cache::get('email_verification_code:' . hash('sha256', $user->email)))->not->toBeNull();
});

it('rejects a wrong code and counts the attempt', function () {
    $user = $this->createUser(['email_verified_at' => null]);
    $this->actingAsUser($user);
    $this->postJson(route('verification.code.request'))->assertSuccessful();

    $this->postJson(route('verification.code.confirm'), ['code' => '000000'])
        ->assertStatus(422)
        ->assertJsonPath('reason', 'invalid')
        ->assertJsonPath('attempts_left', 2);

    expect($user->fresh()->email_verified_at)->toBeNull();
});

it('destroys the code after too many wrong guesses, so it cannot be walked', function () {
    $user = $this->createUser(['email_verified_at' => null]);
    $this->actingAsUser($user);
    $this->postJson(route('verification.code.request'))->assertSuccessful();
    $code = issuedCode();

    foreach (range(1, 3) as $ignored) {
        $this->postJson(route('verification.code.confirm'), ['code' => '000000'])->assertStatus(422);
    }

    // Even the *right* code is now dead — the entry is gone, not merely locked.
    $this->postJson(route('verification.code.confirm'), ['code' => $code])
        ->assertStatus(422)
        ->assertJsonPath('reason', 'too_many_attempts');

    expect($user->fresh()->email_verified_at)->toBeNull();
});

it('does not let a wrong guess extend the window the code was granted', function () {
    $user = $this->createUser(['email_verified_at' => null]);
    $this->actingAsUser($user);
    $this->postJson(route('verification.code.request'))->assertSuccessful();
    $code = issuedCode();

    // Burn most of the window, then guess wrong — which re-puts the entry.
    $this->travel(14)->minutes();
    $this->postJson(route('verification.code.confirm'), ['code' => '000000'])->assertStatus(422);

    // Past the original 15-minute deadline the code is dead, however many
    // times its cache row was rewritten inside the window.
    $this->travel(2)->minutes();
    $this->postJson(route('verification.code.confirm'), ['code' => $code])
        ->assertStatus(422)
        ->assertJsonPath('reason', 'expired');
});

it('expires a code once its window closes', function () {
    $user = $this->createUser(['email_verified_at' => null]);
    $this->actingAsUser($user);
    $this->postJson(route('verification.code.request'))->assertSuccessful();
    $code = issuedCode();

    $this->travel(16)->minutes();

    $this->postJson(route('verification.code.confirm'), ['code' => $code])
        ->assertStatus(422)
        ->assertJsonPath('reason', 'expired');
});

it('is single use', function () {
    $user = $this->createUser(['email_verified_at' => null]);
    $this->actingAsUser($user);
    $this->postJson(route('verification.code.request'))->assertSuccessful();
    $code = issuedCode();

    $this->postJson(route('verification.code.confirm'), ['code' => $code])->assertSuccessful();

    // Verified now, so the second call short-circuits rather than re-verifying.
    $this->postJson(route('verification.code.confirm'), ['code' => $code])->assertSuccessful();

    expect(Cache::get('email_verification_code:' . hash('sha256', $user->email)))->toBeNull();
});

it('refuses to bomb an inbox with back-to-back code requests', function () {
    $user = $this->createUser(['email_verified_at' => null]);
    $this->actingAsUser($user);

    $this->postJson(route('verification.code.request'))->assertSuccessful();
    $this->postJson(route('verification.code.request'))
        ->assertStatus(429)
        ->assertJsonPath('reason', 'cooldown');

    Mail::assertSent(EmailVerificationCodeMail::class, 1);
});

it('issues a fresh code once the cooldown passes', function () {
    $user = $this->createUser(['email_verified_at' => null]);
    $this->actingAsUser($user);

    $this->postJson(route('verification.code.request'))->assertSuccessful();
    $this->travel(31)->seconds();
    $this->postJson(route('verification.code.request'))->assertSuccessful();

    Mail::assertSent(EmailVerificationCodeMail::class, 2);
});

it('takes no email address, so it cannot be aimed at another inbox', function () {
    $victim = $this->createUser(['email_verified_at' => null, 'email' => 'victim@example.com']);
    $attacker = $this->createUser(['email_verified_at' => null]);
    $this->actingAsUser($attacker);

    $this->postJson(route('verification.code.request'), ['email' => $victim->email])
        ->assertSuccessful();

    // The address came off the session, not the payload.
    Mail::assertSent(EmailVerificationCodeMail::class, fn ($mail) => $mail->hasTo($attacker->email));
    Mail::assertNotSent(EmailVerificationCodeMail::class, fn ($mail) => $mail->hasTo($victim->email));
});

it('requires authentication', function () {
    $this->postJson(route('verification.code.request'))->assertUnauthorized();
    $this->postJson(route('verification.code.confirm'), ['code' => '123456'])->assertUnauthorized();
});

it('says so plainly when the address is already verified', function () {
    $user = $this->createUser();
    $user->markEmailAsVerified();
    $this->actingAsUser($user);

    $this->postJson(route('verification.code.request'))->assertSuccessful();

    Mail::assertNotSent(EmailVerificationCodeMail::class);
});

it('still verifies through the link while a code is outstanding', function () {
    // The two paths are interchangeable on purpose: a user who ignores the
    // code and clicks the link half an hour later must simply be verified.
    $user = $this->createUser(['email_verified_at' => null]);
    $this->actingAsUser($user);
    $this->postJson(route('verification.code.request'))->assertSuccessful();

    app(\App\Service\Auth\EmailVerificationService::class)->verify($user, $user->email);

    expect($user->fresh()->email_verified_at)->not->toBeNull();
});

it('does not let a fresh code clear the cumulative lockout', function () {
    // The per-code counter resets on re-issue, which is right — but if that
    // were the only ceiling, "request a code, burn five guesses, repeat" would
    // be unbounded. The cumulative counter is what makes it finite.
    config()->set('formy.email_verification_code.max_attempts', 2);
    config()->set('formy.email_verification_code.max_failures', 3);
    config()->set('formy.email_verification_code.resend_cooldown_seconds', 0);

    $user = $this->createUser(['email_verified_at' => null]);
    $this->actingAsUser($user);

    // Two codes, two wrong guesses each: four failures against a ceiling of 3.
    foreach (range(1, 2) as $round) {
        $this->postJson(route('verification.code.request'))->assertSuccessful();
        $this->postJson(route('verification.code.confirm'), ['code' => '000000'])->assertStatus(422);
        $this->postJson(route('verification.code.confirm'), ['code' => '000000'])->assertStatus(422);
    }

    // A brand-new code is issued, and is still refused: the identity is locked.
    $this->postJson(route('verification.code.request'))->assertSuccessful();
    $this->postJson(route('verification.code.confirm'), ['code' => issuedCode()])
        ->assertStatus(422)
        ->assertJsonPath('reason', 'too_many_attempts');

    expect($user->fresh()->email_verified_at)->toBeNull();
});

it('counts attempts outside the code entry, so the entry is never rewritten', function () {
    // The expiry is carried in the code entry. Counting attempts inside it
    // meant every wrong guess re-`put` the row and took a fresh cache TTL —
    // the exact mechanism that would let a guesser extend their own window.
    // Keeping the counter in its own key removes the hazard by construction.
    $user = $this->createUser(['email_verified_at' => null]);
    $this->actingAsUser($user);
    $this->postJson(route('verification.code.request'))->assertSuccessful();

    $key = 'email_verification_code:' . hash('sha256', $user->email);
    $before = Cache::get($key);

    $this->postJson(route('verification.code.confirm'), ['code' => '000000'])->assertStatus(422);

    expect(Cache::get($key))->toEqual($before)
        ->and(Cache::get('email_verification_code_attempts:' . hash('sha256', $user->email)))->toBe(1);
});

it('records a code verification as a publish-gate success, and a wrong code as nothing', function () {
    $user = $this->createUser(['email_verified_at' => null]);
    $this->actingAsUser($user);
    $this->postJson(route('verification.code.request'))->assertSuccessful();

    $this->postJson(route('verification.code.confirm'), ['code' => '000000'])->assertStatus(422);
    expect(\App\Models\EmailVerificationEvent::query()->where('user_id', $user->id)->count())->toBe(0);

    $this->postJson(route('verification.code.confirm'), ['code' => issuedCode()])->assertSuccessful();

    $events = \App\Models\EmailVerificationEvent::query()->where('user_id', $user->id)->get();
    expect($events)->toHaveCount(1)
        ->and($events[0]->event_type)->toBe(\App\Models\EmailVerificationEvent::VERIFICATION_SUCCEEDED)
        ->and($events[0]->source)->toBe(\App\Service\Auth\EmailVerificationSender::SOURCE_PUBLISH_GATE)
        ->and($events[0]->metadata)->toBe(['method' => 'code']);

    // Already verified: answered, but not recorded a second time.
    $this->postJson(route('verification.code.confirm'), ['code' => '123456'])->assertSuccessful();
    expect(\App\Models\EmailVerificationEvent::query()->where('user_id', $user->id)->count())->toBe(1);
});

it('keeps the code a verification email already carries when the gate opens with keep_live', function () {
    $user = $this->createUser(['email_verified_at' => null]);
    $this->actingAsUser($user);

    $mailed = app(EmailVerificationCodeService::class)->issueMailCode($user);

    $this->postJson(route('verification.code.request'), ['keep_live' => true])
        ->assertSuccessful()
        ->assertJsonPath('reused', true);

    // Nothing new was mailed, and the emailed code still works.
    Mail::assertNotSent(EmailVerificationCodeMail::class);
    $this->postJson(route('verification.code.confirm'), ['code' => $mailed])
        ->assertSuccessful();

    expect($user->fresh()->email_verified_at)->not->toBeNull();
});

it('mails a fresh code with keep_live when no code is live', function () {
    $user = $this->createUser(['email_verified_at' => null]);
    $this->actingAsUser($user);

    $this->postJson(route('verification.code.request'), ['keep_live' => true])
        ->assertSuccessful()
        ->assertJsonMissingPath('reused');

    Mail::assertSent(EmailVerificationCodeMail::class);
});

it('replaces a live code when asked for a new one without keep_live', function () {
    $user = $this->createUser(['email_verified_at' => null]);
    $this->actingAsUser($user);

    $mailed = app(EmailVerificationCodeService::class)->issueMailCode($user);

    $this->postJson(route('verification.code.request'))->assertSuccessful();
    $fresh = issuedCode();

    if ($fresh !== $mailed) {
        $this->postJson(route('verification.code.confirm'), ['code' => $mailed])->assertStatus(422);
    }
    $this->postJson(route('verification.code.confirm'), ['code' => $fresh])->assertSuccessful();
});
