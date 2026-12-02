<?php

use App\Models\User;
use App\Notifications\VerifyEmail;
use App\Rules\ValidReCaptcha;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;

it('can register', function () {

    Http::fake([
        ValidReCaptcha::RECAPTCHA_VERIFY_URL => Http::response(['success' => true])
    ]);

    $response = $this->postJson('/register', [
        'name' => 'Test User',
        'email' => 'test@test.app',
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
        'g-recaptcha-response' => 'test-token', // Mock token for testing
    ], [
        'x-formy-marketing-consent' => 'granted',
    ])
        ->assertSuccessful()
        ->assertJsonStructure([
            'token',
            'token_type',
            'expires_in',
            'appsumo_license',
            'new_user',
            'marketing_event' => ['name', 'id', 'data'],
            'user' => [
                'name',
                'email'
            ]
        ]);

    $user = User::where('email', 'test@test.app')->first();
    expect($user)->not->toBeNull();
    $response->assertJsonPath('marketing_event.name', 'CompleteRegistration');
    $response->assertJsonPath('marketing_event.id', 'registration:' . $user->id);
    $response->assertJsonPath('marketing_event.data.registration_method', 'credentials');
    expect($user->hear_about_us)->toBeNull();
    expect($user->meta)->toHaveKey('registration_ip');
    expect($user->meta['registration_ip'])->toBe(request()->ip());
    expect($user->meta['marketing_consent'])->toBeTrue();
});

it('accepts a long password with no special character', function () {
    Http::fake([
        ValidReCaptcha::RECAPTCHA_VERIFY_URL => Http::response(['success' => true])
    ]);

    // Composition rules beyond "a letter and a digit" reject strong passwords
    // like this one, so registration must accept it.
    $this->postJson('/register', [
        'name' => 'Test User',
        'email' => 'test@test.app',
        'password' => 'longbutsimplepassword1',
        'password_confirmation' => 'longbutsimplepassword1',
        'agree_terms' => true,
        'g-recaptcha-response' => 'test-token',
    ])->assertSuccessful();

    expect(User::where('email', 'test@test.app')->exists())->toBeTrue();
});

it('rejects a password with no digit and says which requirement failed', function () {
    Http::fake([
        ValidReCaptcha::RECAPTCHA_VERIFY_URL => Http::response(['success' => true])
    ]);

    $response = $this->postJson('/register', [
        'name' => 'Test User',
        'email' => 'test@test.app',
        'password' => 'onlylettershere',
        'password_confirmation' => 'onlylettershere',
        'agree_terms' => true,
        'g-recaptcha-response' => 'test-token',
    ])->assertStatus(422)
        ->assertJsonValidationErrors(['password']);

    // The generic "format is invalid" message tells the user nothing.
    expect($response->json('errors.password.0'))
        ->toBe(trans('validation.custom.password.regex'))
        ->not->toBe(trans('validation.regex', ['attribute' => trans('validation.attributes.password')]));
});

it('cannot register with existing email', function () {
    User::factory()->create(['email' => 'test@test.app']);

    $this->postJson('/register', [
        'name' => 'Test User',
        'email' => 'test@test.app',
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'g-recaptcha-response' => 'test-token',
    ])
        ->assertStatus(422)
        ->assertJsonValidationErrors(['email']);
});

it('keeps registration limits separate from normal API traffic and each time window', function () {
    config(['app.env' => 'production']);
    $this->withMiddleware(ThrottleRequests::class);
    $server = ['REMOTE_ADDR' => '203.0.113.10'];

    for ($request = 0; $request < 6; $request++) {
        $this->withServerVariables($server)
            ->getJson('/content/feature-flags')
            ->assertSuccessful();
    }

    for ($attempt = 0; $attempt < 5; $attempt++) {
        $this->withServerVariables($server)
            ->postJson('/register')
            ->assertStatus(422);
    }

    $this->withServerVariables($server)
        ->postJson('/register')
        ->assertStatus(429);
});

it('does not apply upstream license seat limits on self-hosted instances', function () {
    config(['app.self_hosted' => true]);
    // Mirrors the hosted deployment, which runs self-hosted with public
    // registration opted in. Without it the registration gate — not the seat
    // limit under test — is what would reject this sign-up.
    config(['formy.allow_public_registration' => true]);
    config(['cashier.key' => null]);

    User::factory()->create(['email' => 'owner@example.com']);
    User::factory()->create(['email' => 'member@example.com']);

    $this->postJson('/register', [
        'name' => 'Third User',
        'email' => 'third@example.com',
        'hear_about_us' => 'google',
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
        'g-recaptcha-response' => 'test-token',
    ])
        ->assertSuccessful();

    expect(User::where('email', 'third@example.com')->exists())->toBeTrue();
});

it('cannot register with disposable email', function () {
    config(['app.locale' => 'he']);

    Http::fake([
        ValidReCaptcha::RECAPTCHA_VERIFY_URL => Http::response(['success' => true])
    ]);

    // Select random email
    $email = [
        'dumliyupse@gufum.com',
        'kcs79722@zslsz.com',
        'pfizexwxtdifxupdhr@tpwlb.com',
        'qvj86ypqfm@email.edu.pl',
    ][rand(0, 3)];

    $this->postJson('/register', [
        'name' => 'Test disposable',
        'email' => $email,
        'hear_about_us' => 'google',
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
        'g-recaptcha-response' => 'test-token',
    ])
        ->assertStatus(422)
        ->assertJsonValidationErrors(['email'])
        ->assertJson([
            'message' => 'לא ניתן להירשם באמצעות כתובת אימייל זמנית.',
            'errors' => [
                'email' => [
                    'לא ניתן להירשם באמצעות כתובת אימייל זמנית.',
                ],
            ],
        ]);
});

it('requires hcaptcha token in production', function () {
    config(['services.re_captcha.secret_key' => 'test-key']);

    Http::fake([
        ValidReCaptcha::RECAPTCHA_VERIFY_URL => Http::response(['success' => true])
    ]);

    $this->postJson('/register', [
        'name' => 'Test User',
        'email' => 'test@test.app',
        'hear_about_us' => 'google',
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
    ])
        ->assertStatus(422)
        ->assertJsonValidationErrors(['g-recaptcha-response']);
});

// The register page draws the widget only once the email path is in use, so
// the API alone decides whether a credentials sign-up is human. A token Google
// refuses must stop the account being created, not just the widget.
it('rejects a captcha token that Google refuses and creates no account', function () {
    config(['services.re_captcha.secret_key' => 'test-key']);

    Http::fake([
        ValidReCaptcha::RECAPTCHA_VERIFY_URL => Http::response(['success' => false]),
    ]);

    $this->postJson('/register', [
        'name' => 'Test User',
        'email' => 'scripted@test.app',
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
        'g-recaptcha-response' => 'forged-token',
    ])
        ->assertStatus(422)
        ->assertJsonValidationErrors(['g-recaptcha-response']);

    expect(User::where('email', 'scripted@test.app')->exists())->toBeFalse();
});

it('sends a verification email on registration but keeps the user logged in', function () {
    Notification::fake();

    Http::fake([
        ValidReCaptcha::RECAPTCHA_VERIFY_URL => Http::response(['success' => true]),
    ]);

    $this->postJson('/register', [
        'name' => 'Test User',
        'email' => 'verify-me@test.app',
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
        'g-recaptcha-response' => 'test-token',
    ])
        ->assertSuccessful()
        // The user stays authenticated (soft gate): a JWT is still returned.
        ->assertJsonStructure(['token']);

    $user = User::where('email', 'verify-me@test.app')->first();
    expect($user)->not->toBeNull();
    expect($user->email_verified_at)->toBeNull();

    Notification::assertSentTo($user, VerifyEmail::class);
});

// The outage: the API held both keys and demanded a token, while the register
// page read a separate, empty client-side env var and drew no widget. Whenever
// registration enforces the captcha, the page must be able to obtain the key.
it('serves a site key to the register page whenever it enforces the captcha', function () {
    config(['services.re_captcha.secret_key' => 'secret']);
    config(['services.re_captcha.site_key' => 'site-key']);

    expect(\App\Service\Forms\CaptchaConfig::isVerifiable('recaptcha'))->toBeTrue();

    $this->getJson(route('content.feature-flags'))
        ->assertJsonPath('services.captcha_site_keys.recaptcha', 'site-key');
});

it('does not demand a captcha token when no secret is configured', function () {
    config(['services.re_captcha.secret_key' => null]);

    $this->postJson('/register', [
        'name' => 'Test User',
        'email' => 'nocaptcha@test.app',
        'hear_about_us' => 'google',
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
    ])->assertSuccessful();
});

// Guards the security regression an earlier attempt at this fix introduced:
// gating enforcement on the site key would let a deployment that configured
// the secret but not the site key silently stop verifying tokens.
it('still verifies the captcha token when only the secret key is configured', function () {
    config(['services.re_captcha.secret_key' => 'secret']);
    config(['services.re_captcha.site_key' => null]);

    $this->postJson('/register', [
        'name' => 'Test User',
        'email' => 'test@test.app',
        'hear_about_us' => 'google',
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
    ])
        ->assertStatus(422)
        ->assertJsonValidationErrors(['g-recaptcha-response']);
});
