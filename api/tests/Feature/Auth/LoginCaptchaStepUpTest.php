<?php

use App\Http\Controllers\Auth\LoginController;
use App\Models\User;
use App\Rules\ValidReCaptcha;
use Illuminate\Support\Facades\Http;
use Tests\Helpers\McpOAuth;

/**
 * The per-origin login limiter cannot see a guesser who spreads one address's
 * attempts over many origins. Past a handful of wrong passwords from anywhere,
 * the address asks for a CAPTCHA instead of locking anyone out.
 */
beforeEach(function () {
    config([
        'services.re_captcha.site_key' => 're-site-key',
        'services.re_captcha.secret_key' => 're-secret-key',
    ]);
    Http::fake([
        ValidReCaptcha::RECAPTCHA_VERIFY_URL => fn ($request) => Http::response([
            'success' => $request['response'] === 'solved-token',
        ]),
    ]);
});

function stepUpLogin(string $email, string $ip, string $password = 'wrong-password-1!', ?string $captcha = null)
{
    McpOAuth::resetAuth();
    $body = ['email' => $email, 'password' => $password];
    if ($captcha !== null) {
        $body['g-recaptcha-response'] = $captcha;
    }

    return test()->withoutToken()->withHeaders(['X-Forwarded-For' => $ip])->postJson('/login', $body);
}

/** One wrong password per origin, so the per-origin limiter never fires. */
function spreadFailures(string $email, int $count): void
{
    foreach (range(1, $count) as $i) {
        stepUpLogin($email, '203.0.113.' . $i)->assertStatus(422)->assertJsonPath('error_code', 'invalid_credentials');
    }
}

it('asks for a CAPTCHA once an address has had too many wrong passwords from many origins', function () {
    $user = User::factory()->create();
    spreadFailures($user->email, LoginController::ACCOUNT_FAILURES_BEFORE_CAPTCHA);

    // The right password from a fresh origin is not even checked without one.
    stepUpLogin($user->email, '198.51.100.7', 'Abcd@1234')
        ->assertStatus(422)
        ->assertJsonValidationErrors('g-recaptcha-response');

    stepUpLogin($user->email, '198.51.100.7', 'Abcd@1234', 'forged-token')
        ->assertStatus(422)
        ->assertJsonValidationErrors('g-recaptcha-response');

    // The owner solves it and is in.
    stepUpLogin($user->email, '198.51.100.7', 'Abcd@1234', 'solved-token')->assertSuccessful();
});

it('keeps asking after the owner signs in, so a guesser gets no fresh allowance', function () {
    $user = User::factory()->create();
    spreadFailures($user->email, LoginController::ACCOUNT_FAILURES_BEFORE_CAPTCHA);
    stepUpLogin($user->email, '198.51.100.8', 'Abcd@1234', 'solved-token')->assertSuccessful();

    stepUpLogin($user->email, '203.0.113.99')->assertJsonValidationErrors('g-recaptcha-response');
});

it('asks for it the same way whether or not the address has an account', function () {
    $user = User::factory()->create();
    spreadFailures($user->email, LoginController::ACCOUNT_FAILURES_BEFORE_CAPTCHA);
    spreadFailures('nobody-here@example.com', LoginController::ACCOUNT_FAILURES_BEFORE_CAPTCHA);

    $known = stepUpLogin($user->email, '198.51.100.9');
    $unknown = stepUpLogin('nobody-here@example.com', '198.51.100.9');

    expect($known->status())->toBe($unknown->status())
        ->and($known->json('errors'))->toBe($unknown->json('errors'));
});

it('does not ask below the threshold, nor for another address', function () {
    $user = User::factory()->create();
    $other = User::factory()->create();
    spreadFailures($user->email, LoginController::ACCOUNT_FAILURES_BEFORE_CAPTCHA - 1);
    spreadFailures($other->email, LoginController::ACCOUNT_FAILURES_BEFORE_CAPTCHA);

    stepUpLogin($user->email, '198.51.100.10', 'Abcd@1234')->assertSuccessful();
});

it('counts the address case-insensitively', function () {
    $user = User::factory()->create(['email' => 'owner@example.com']);
    spreadFailures('Owner@Example.com', LoginController::ACCOUNT_FAILURES_BEFORE_CAPTCHA);

    stepUpLogin('owner@example.com', '198.51.100.11', 'Abcd@1234')->assertJsonValidationErrors('g-recaptcha-response');
});

it('changes nothing where the API cannot verify a CAPTCHA', function () {
    config(['services.re_captcha.secret_key' => null]);
    $user = User::factory()->create();
    spreadFailures($user->email, LoginController::ACCOUNT_FAILURES_BEFORE_CAPTCHA + 2);

    stepUpLogin($user->email, '198.51.100.12', 'Abcd@1234')->assertSuccessful();
});

it('answers an origin over its own limit with a 429, without calling Google', function () {
    $user = User::factory()->create();
    foreach (range(1, 5) as $ignored) {
        stepUpLogin($user->email, '203.0.113.200')->assertStatus(422);
    }

    stepUpLogin($user->email, '203.0.113.200', captcha: 'forged-token')->assertStatus(429);
    Http::assertNothingSent();
});
