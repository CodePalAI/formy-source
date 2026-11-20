<?php

use App\Mail\Forms\SignerIdentityCodeMail;
use App\Models\Forms\FormSigningStep;
use App\Services\Signature\SignerIdentityVerifier;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;

/*
|--------------------------------------------------------------------------
| Delivering the signer's one-time code over SMS / WhatsApp
|--------------------------------------------------------------------------
|
| 2SIGN sells OTP verification on its ₪158 tier; we give it away on every tier.
| What we did not have until now is the thing that makes it usable in Israel:
| the code arriving where the signer already is. An emailed code to somebody
| who was invited over WhatsApp is a chain that stalls.
|
| The rules this file pins down:
|
|  1. **The number is never taken from the request.** It comes off the
|     participant row the owner built. Otherwise "verify your identity"
|     becomes "send the proof to a handset I control".
|  2. **Email is the floor, never a dead end.** Every failure — no plan
|     entitlement, unparseable number, provider unavailable — falls back to
|     mail. A signer must never be left with no code at all.
|  3. **The evidence names the channel that actually carried the code**, not
|     the one that was asked for.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'messaging.driver' => 'twilio',
        'messaging.twilio.account_sid' => 'ACtest',
        'messaging.twilio.auth_token' => 'test-token',
        'messaging.twilio.sms_from' => '+15551111111',
        'messaging.twilio.whatsapp_from' => '+15551111111',
        'messaging.twilio.whatsapp_otp_template_sid' => 'HXtest',
    ]);

    Mail::fake();
    Http::fake(['https://api.twilio.com/*' => Http::response(['sid' => 'SMtest'], 201)]);

    $this->owner = $this->createProUser();
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'properties' => [
            ['id' => 'email_field', 'type' => 'email', 'name' => 'Recipient'],
        ],
    ]);
});

function otpCacheEntry(int $formId, string $email): ?array
{
    return Cache::get('signer_otp:' . $formId . ':' . hash('sha256', $email));
}

it('retains email OTP when a driver name is misconfigured instead of simulating phone delivery', function () {
    config(['messaging.driver' => 'invalid_driver']);

    $result = app(SignerIdentityVerifier::class)->requestCode(
        $this->form,
        'signer@example.com',
        FormSigningStep::CHANNEL_SMS,
        '+972522345678',
    );

    expect($result['channel'])->toBe(SignerIdentityVerifier::DELIVERY_EMAIL);
    Mail::assertSent(SignerIdentityCodeMail::class);
    Http::assertNothingSent();
});

it('sends the code over the phone channel the owner chose', function () {
    $result = app(SignerIdentityVerifier::class)->requestCode(
        $this->form,
        'signer@example.com',
        FormSigningStep::CHANNEL_WHATSAPP,
        '+972522345678',
    );

    expect($result['channel'])->toBe(FormSigningStep::CHANNEL_WHATSAPP);
    Mail::assertNothingSent();
    Http::assertSent(fn ($request) => $request['ContentSid'] === 'HXtest'
        && $request['To'] === 'whatsapp:+972522345678');
});

/*
| The WhatsApp template trap
|
| TwilioProvider resolves a null templateSid to `whatsapp_template_sid` — the
| signing-*invitation* template, which takes four variables and carries a URL.
| An OTP pushed through it either fails on the variable mismatch or renders the
| code into the recipient-name slot of a message containing a signing link,
| which is the Meta policy violation the separate authentication template
| exists to prevent. No template configured therefore has to mean "not over
| Twilio WhatsApp", not "over Twilio WhatsApp without a template".
*/
it('refuses Twilio WhatsApp for codes when no authentication template is configured', function () {
    config([
        'messaging.twilio.whatsapp_otp_template_sid' => null,
    ]);

    $result = app(SignerIdentityVerifier::class)->requestCode(
        $this->form,
        'signer@example.com',
        FormSigningStep::CHANNEL_WHATSAPP,
        '+972522345678',
    );

    expect($result['channel'])->toBe(SignerIdentityVerifier::DELIVERY_EMAIL);
    Mail::assertSent(SignerIdentityCodeMail::class);
    Http::assertNothingSent();
});

it('sends WhatsApp codes with GREEN-API without any Twilio configuration', function (string $number, string $chatId) {
    config([
        'messaging.driver' => 'green_api',
        'messaging.twilio.account_sid' => null,
        'messaging.twilio.auth_token' => null,
        'messaging.twilio.whatsapp_from' => null,
        'messaging.twilio.whatsapp_otp_template_sid' => null,
        'messaging.green_api.api_url' => 'https://green-api.example.test',
        'messaging.green_api.instance_id' => 'test-instance',
        'messaging.green_api.api_token' => 'test-token',
    ]);
    Http::fake(['https://green-api.example.test/*' => Http::response(['idMessage' => 'otp-message'], 200)]);

    $result = app(SignerIdentityVerifier::class)->requestCode(
        $this->form,
        'signer@example.com',
        FormSigningStep::CHANNEL_WHATSAPP,
        $number,
    );

    expect($result['channel'])->toBe(FormSigningStep::CHANNEL_WHATSAPP)
        ->and(otpCacheEntry($this->form->id, 'signer@example.com')['channel'])->toBe('whatsapp');
    Mail::assertNothingSent();
    Http::assertSentCount(1);
    Http::assertSent(fn ($request) => $request['chatId'] === $chatId
        && preg_match('/\b\d{6}\b/', $request['message']) === 1);
})->with([
    ['0522345678', '972522345678@c.us'],
    ['08-6304506', '97286304506@c.us'],
]);

it('emails the code when GREEN-API has no credentials', function () {
    config([
        'messaging.driver' => 'green_api',
        'messaging.twilio.whatsapp_otp_template_sid' => null,
        'messaging.green_api.api_token' => null,
    ]);
    Http::fake();

    $result = app(SignerIdentityVerifier::class)->requestCode(
        $this->form,
        'signer@example.com',
        FormSigningStep::CHANNEL_WHATSAPP,
        '08-6304506',
    );

    expect($result['channel'])->toBe(SignerIdentityVerifier::DELIVERY_EMAIL);
    Mail::assertSent(SignerIdentityCodeMail::class);
    Http::assertNothingSent();
});

it('emails an SMS code instead of attempting to text a landline', function () {
    $result = app(SignerIdentityVerifier::class)->requestCode(
        $this->form,
        'signer@example.com',
        FormSigningStep::CHANNEL_SMS,
        '08-6304506',
    );

    expect($result['channel'])->toBe(SignerIdentityVerifier::DELIVERY_EMAIL);
    Mail::assertSent(SignerIdentityCodeMail::class);
    Http::assertNothingSent();
});

it('still sends codes by SMS without any template configured', function () {
    // SMS is never templated by the driver, so the missing WhatsApp template
    // must not disable it too.
    config([
        'messaging.twilio.whatsapp_otp_template_sid' => null,
    ]);

    $result = app(SignerIdentityVerifier::class)->requestCode(
        $this->form,
        'signer@example.com',
        FormSigningStep::CHANNEL_SMS,
        '+972522345678',
    );

    expect($result['channel'])->toBe(FormSigningStep::CHANNEL_SMS);
    Mail::assertNothingSent();
    Http::assertSent(fn ($request) => $request['To'] === '+972522345678'
        && preg_match('/\b\d{6}\b/', $request['Body']) === 1);
});

it('records the delivering channel against the code, for the evidence', function () {
    app(SignerIdentityVerifier::class)->requestCode(
        $this->form,
        'signer@example.com',
        FormSigningStep::CHANNEL_SMS,
        '+972522345678',
    );

    expect(otpCacheEntry($this->form->id, 'signer@example.com')['channel'] ?? null)
        ->toBe(FormSigningStep::CHANNEL_SMS);
});

it('falls back to email when the workspace plan has no phone delivery', function () {
    // Free carries `phone_delivery => false`, so the dispatcher refuses the
    // credit and the code has to travel by mail rather than not travel at all.
    $freeOwner = $this->createUser();
    $freeWorkspace = $this->createUserWorkspace($freeOwner);
    $freeForm = $this->createForm($freeOwner, $freeWorkspace);

    $result = app(SignerIdentityVerifier::class)->requestCode(
        $freeForm,
        'signer@example.com',
        FormSigningStep::CHANNEL_SMS,
        '+972522345678',
    );

    expect($result['channel'])->toBe(SignerIdentityVerifier::DELIVERY_EMAIL);
    Mail::assertSent(SignerIdentityCodeMail::class);
    Http::assertNothingSent();
});

it('emails codes when the provider cannot actually deliver', function (string $driver, string $channel) {
    config([
        'messaging.driver' => $driver,
        'messaging.twilio.whatsapp_otp_template_sid' => null,
    ]);

    $result = app(SignerIdentityVerifier::class)->requestCode(
        $this->form,
        'signer@example.com',
        $channel,
        '+972522345678',
    );

    expect($result['channel'])->toBe(SignerIdentityVerifier::DELIVERY_EMAIL)
        ->and(otpCacheEntry($this->form->id, 'signer@example.com')['channel'])->toBe('email');
    Mail::assertSent(SignerIdentityCodeMail::class);
    Http::assertNothingSent();
})->with(['log', 'null'])->with(['sms', 'whatsapp']);

it('falls back to email when the number cannot be parsed', function () {
    $result = app(SignerIdentityVerifier::class)->requestCode(
        $this->form,
        'signer@example.com',
        FormSigningStep::CHANNEL_SMS,
        'not-a-number',
    );

    expect($result['channel'])->toBe(SignerIdentityVerifier::DELIVERY_EMAIL);
    Mail::assertSent(SignerIdentityCodeMail::class);
});

it('emails the code when no phone channel was asked for', function () {
    $result = app(SignerIdentityVerifier::class)->requestCode($this->form, 'signer@example.com');

    expect($result['channel'])->toBe(SignerIdentityVerifier::DELIVERY_EMAIL);
    Mail::assertSent(SignerIdentityCodeMail::class);
});

it('still verifies a code that was emailed, and reports it as emailed', function () {
    $verifier = app(SignerIdentityVerifier::class);

    $verifier->requestCode($this->form, 'signer@example.com');

    $mailed = Mail::sent(SignerIdentityCodeMail::class)->first();

    $confirmed = $verifier->confirmCode($this->form, 'signer@example.com', $mailed->code);

    expect($confirmed['channel'])->toBe(SignerIdentityVerifier::DELIVERY_EMAIL)
        ->and($confirmed['email'])->toBe('signer@example.com')
        ->and($confirmed['token'])->not->toBeEmpty();
});

it('treats a code issued before this feature as an emailed one', function () {
    $verifier = app(SignerIdentityVerifier::class);

    $verifier->requestCode($this->form, 'legacy@example.com');

    // A cache entry written by an older release carries no channel at all.
    $key = 'signer_otp:'.$this->form->id.':'.hash('sha256', 'legacy@example.com');
    $entry = Cache::get($key);
    unset($entry['channel']);
    Cache::put($key, $entry, now()->addMinutes(10));

    $mailed = Mail::sent(SignerIdentityCodeMail::class)->first();

    expect($verifier->confirmCode($this->form, 'legacy@example.com', $mailed->code)['channel'])
        ->toBe(SignerIdentityVerifier::DELIVERY_EMAIL);
});

it('leaves the brute-force counter intact when a channel is recorded', function () {
    $verifier = app(SignerIdentityVerifier::class);

    $verifier->requestCode($this->form, 'signer@example.com', FormSigningStep::CHANNEL_SMS, '+972522345678');

    // The channel write must merge into the entry rather than replace it:
    // losing the attempt counter here would silently remove the brute-force
    // defence on a six-digit code.
    $entry = otpCacheEntry($this->form->id, 'signer@example.com');

    expect($entry)->toHaveKeys(['code_hash', 'attempts', 'channel'])
        ->and($entry['attempts'])->toBe(0);
});

/*
| The abuse boundary
|
| The public form endpoint takes an email straight from request input. If it
| could also carry a phone number, an unauthenticated stranger would be able to
| make us pay to message anyone they liked, as often as the throttle allowed.
| That endpoint must therefore never reach the paid transport — only the
| participant endpoint, whose number comes off a row the workspace owner built.
*/
it('never sends a paid message from the public, request-addressed endpoint', function () {
    $this->form->update(['visibility' => 'public']);

    $this->postJson(
        route('forms.signer-verification.request', $this->form->slug),
        ['email' => 'attacker@example.com']
    );

    // Whatever the endpoint decided to do, it did not spend money.
    Http::assertNothingSent();
});
