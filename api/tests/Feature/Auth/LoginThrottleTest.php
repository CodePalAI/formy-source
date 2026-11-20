<?php

use App\Models\User;

/**
 * The login limiter has to stop someone guessing their way into an account
 * without handing them a way to shut its owner out of it. Keying on the email
 * alone fails the second half: the limiter cannot tell whose requests it is
 * counting, so an attacker who knows an address can keep its budget exhausted
 * for as long as they care to.
 */
function attemptLogin(string $email, string $ip, string $password = 'wrong-password-1!')
{
    return test()->withHeaders(['X-Forwarded-For' => $ip])->postJson('/login', [
        'email' => $email,
        'password' => $password,
    ]);
}

it('does not let one origin lock another out of an account', function () {
    $user = User::factory()->create();

    // Attacker burns the whole budget against a known address.
    foreach (range(1, 5) as $ignored) {
        attemptLogin($user->email, '203.0.113.10')->assertStatus(422);
    }
    attemptLogin($user->email, '203.0.113.10')
        ->assertStatus(429);

    // The owner, elsewhere, is unaffected and can still sign in.
    attemptLogin($user->email, '198.51.100.20', 'Abcd@1234')
        ->assertSuccessful();
});

it('still throttles repeated guesses from the same origin', function () {
    $user = User::factory()->create();

    foreach (range(1, 5) as $ignored) {
        attemptLogin($user->email, '203.0.113.30')->assertStatus(422);
    }

    // Sixth guess is refused outright rather than checked, and the lockout
    // holds even once the attacker produces the correct password.
    attemptLogin($user->email, '203.0.113.30')->assertStatus(429);
    attemptLogin($user->email, '203.0.113.30', 'Abcd@1234')->assertStatus(429);
});

it('counts each account separately from the same origin', function () {
    $first = User::factory()->create();
    $second = User::factory()->create();

    foreach (range(1, 5) as $ignored) {
        attemptLogin($first->email, '203.0.113.40')->assertStatus(422);
    }
    attemptLogin($first->email, '203.0.113.40')->assertStatus(429);

    // Shared office / NAT: exhausting one account's budget must not spill over
    // onto a colleague behind the same address.
    attemptLogin($second->email, '203.0.113.40', 'Abcd@1234')->assertSuccessful();
});
