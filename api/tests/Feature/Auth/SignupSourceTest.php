<?php

use App\Models\User;
use App\Rules\ValidReCaptcha;
use Illuminate\Support\Facades\Http;

/**
 * "How did you hear about us", asked once on /welcome rather than in the
 * register form. Feeds the backoffice `signup_source` column.
 *
 * The factory seeds an answer by default, which is not what a real sign-up
 * looks like — every test here starts from an account that has not answered.
 */
function freshSignup(): User
{
    return User::factory()->create(['hear_about_us' => null]);
}

it('reports the question as unanswered for a brand new user', function () {
    $this->actingAsUser(freshSignup());

    $this->getJson(route('user.current'))
        ->assertSuccessful()
        ->assertJsonPath('signup_source_recorded', false);
});

it('records an allowlisted signup source', function () {
    $user = $this->actingAsUser(freshSignup());

    $this->postJson(route('user.signup-source'), ['source' => 'google_search'])
        ->assertSuccessful()
        ->assertJsonPath('id', $user->id)
        ->assertJsonPath('signup_source_recorded', true);

    expect($user->fresh()->hear_about_us)->toBe('google_search');
});

it('appends the free-text note for the "other" option', function () {
    $user = $this->actingAsUser(freshSignup());

    $this->postJson(route('user.signup-source'), [
        'source' => 'other',
        'note' => 'שמעתי בכנס',
    ])->assertSuccessful();

    expect($user->fresh()->hear_about_us)->toBe('other: שמעתי בכנס');
});

it('keeps "other" alone when no note is supplied', function () {
    $user = $this->actingAsUser(freshSignup());

    $this->postJson(route('user.signup-source'), ['source' => 'other'])
        ->assertSuccessful();

    expect($user->fresh()->hear_about_us)->toBe('other');
});

it('rejects a source outside the allowlist so the column stays groupable', function () {
    $user = $this->actingAsUser(freshSignup());

    $this->postJson(route('user.signup-source'), ['source' => 'carrier pigeon'])
        ->assertStatus(422)
        ->assertJsonValidationErrors('source');

    expect($user->fresh()->hear_about_us)->toBeNull();
});

it('is write-once: a second answer never overwrites the first', function () {
    $user = $this->actingAsUser(freshSignup());

    $this->postJson(route('user.signup-source'), ['source' => 'friend'])
        ->assertSuccessful();
    $this->postJson(route('user.signup-source'), ['source' => 'tiktok'])
        ->assertSuccessful();

    expect($user->fresh()->hear_about_us)->toBe('friend');
});

it('never leaks the raw answer back to the account owner', function () {
    $this->actingAsUser(freshSignup());

    $this->postJson(route('user.signup-source'), ['source' => 'linkedin'])
        ->assertSuccessful()
        ->assertJsonMissingPath('hear_about_us');
});

it('requires authentication', function () {
    $this->postJson(route('user.signup-source'), ['source' => 'facebook'])
        ->assertStatus(401);
});

/**
 * Registration used to accept `hear_about_us` as an unbounded free-text field,
 * and the client seeded it with 'invite' / 'setup'. Two things went wrong:
 * the value bypassed the allowlist this whole feature exists to protect, and
 * because the post-signup write is `whereNull`, a seeded value permanently won
 * that race — so `signup_source_recorded` came back true, the card never
 * rendered, and the account was stuck in a cohort nothing groups by.
 *
 * The column is varchar(255), so an over-long value also 500'd the public
 * endpoint on Postgres after validation had already passed.
 */
it('ignores a signup source supplied at registration, so the real question still gets asked', function (string $submitted) {
    Http::fake([
        ValidReCaptcha::RECAPTCHA_VERIFY_URL => Http::response(['success' => true]),
    ]);

    $response = $this->postJson('/register', [
        'name' => 'Seeded Source',
        'email' => 'seeded@test.app',
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
        'g-recaptcha-response' => 'test-token',
        'hear_about_us' => $submitted,
    ])->assertSuccessful();

    $user = User::where('email', 'seeded@test.app')->sole();

    expect($user->hear_about_us)->toBeNull()
        ->and($response->json('user.signup_source_recorded'))->toBeFalse();

    // And the answer the user actually gives still lands.
    $this->actingAs($user)
        ->postJson('/user/signup-source', ['source' => 'friend'])
        ->assertSuccessful();

    expect($user->refresh()->hear_about_us)->toBe('friend');
})->with([
    'invite',
    'setup',
    'not-in-any-allowlist',
    // Longer than the varchar(255) the column is declared as, which used to
    // reach Postgres and 500 the public endpoint after validation passed.
    'x-in-no-allowlist-and-far-too-long-for-the-column-000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000',
]);

it('does not answer the question for the account holder from an impersonated session', function () {
    $user = freshSignup();
    $token = auth('api')->claims(['admin_impersonating' => true, 'impersonator_id' => 999])->login($user);

    $this->withToken($token)
        ->postJson(route('user.signup-source'), ['source' => 'friend'])
        ->assertSuccessful();

    expect($user->fresh()->hear_about_us)->toBeNull();
});
