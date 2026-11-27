<?php

use App\Jobs\Auth\SendPasswordResetLink;
use App\Models\User;
use App\Notifications\ResetPassword;
use Illuminate\Http\Request;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\RateLimiter;

/**
 * The reset form used to answer differently depending on whether the address
 * was registered: 200 for a real account, 400 "we can't find a user with that
 * email address" for anything else. That turned a public, unauthenticated
 * endpoint into a membership directory -- feed it a list of addresses and it
 * tells you which of those people have an account here, which for a product
 * businesses use to collect signed documents is worth harvesting on its own.
 *
 * These cover the two halves of closing it: one identical answer for everybody,
 * and the lookup moved somewhere the caller cannot time.
 */

it('answers a registered address and an unknown one identically', function () {
    Queue::fake();

    $user = User::factory()->create(['email' => 'known@example.com']);

    $known = $this->postJson('/password/email', ['email' => $user->email]);
    $unknown = $this->postJson('/password/email', ['email' => 'nobody-here@example.com']);

    $known->assertSuccessful();
    $unknown->assertSuccessful();
    expect($unknown->json())->toEqual($known->json());
    expect($known->json('status'))->toBe(trans('passwords.sent_if_exists'));
});

it('no longer tells a stranger that an account does not exist', function () {
    Queue::fake();

    $response = $this->postJson('/password/email', ['email' => 'nobody-here@example.com']);

    $response->assertSuccessful();
    expect($response->json())->not->toHaveKey('email');
    expect(json_encode($response->json(), JSON_UNESCAPED_UNICODE))
        ->not->toContain(trans('passwords.user'));
});

it('does the lookup off the request so the response cannot be timed', function () {
    Queue::fake();

    $this->postJson('/password/email', ['email' => 'someone@example.com'])->assertSuccessful();

    Queue::assertPushed(
        SendPasswordResetLink::class,
        fn (SendPasswordResetLink $job) => $job->email === 'someone@example.com',
    );
});

it('normalizes the address the way it is stored', function () {
    Queue::fake();

    $this->postJson('/password/email', ['email' => '  Known@Example.COM '])->assertSuccessful();

    Queue::assertPushed(
        SendPasswordResetLink::class,
        fn (SendPasswordResetLink $job) => $job->email === 'known@example.com',
    );
});

it('still refuses something that is not an email address', function () {
    Queue::fake();

    $this->postJson('/password/email', ['email' => 'not-an-address'])
        ->assertStatus(422)
        ->assertJsonValidationErrors('email');

    Queue::assertNothingPushed();
});

it('still delivers the link end to end', function () {
    Notification::fake();

    $user = User::factory()->create(['email' => 'real@example.com']);

    $this->postJson('/password/email', ['email' => 'real@example.com'])->assertSuccessful();

    Notification::assertSentTo($user, ResetPassword::class);
});

it('lets a Google account with no password set one through the same flow', function () {
    Notification::fake();

    $user = User::factory()->create([
        'email' => 'google-user@example.com',
        'password' => null,
    ]);

    (new SendPasswordResetLink('google-user@example.com'))->handle();

    Notification::assertSentTo($user, ResetPassword::class);
});

it('quietly does nothing for an address with no account', function () {
    Notification::fake();

    (new SendPasswordResetLink('ghost@example.com'))->handle();

    Notification::assertNothingSent();
});

it('caps a burst from one connection with an explanation, not "Too Many Attempts"', function () {
    Queue::fake();
    $this->freezeTime();
    $this->withMiddleware(ThrottleRequests::class);

    for ($i = 0; $i < 5; $i++) {
        $this->postJson('/password/email', ['email' => "burst{$i}@example.com"])->assertSuccessful();
    }

    $blocked = $this->postJson('/password/email', ['email' => 'burst-over@example.com']);

    $blocked->assertStatus(429)
        ->assertHeader('Retry-After', '60')
        ->assertHeader('X-RateLimit-Remaining', '0');
    expect($blocked->json('message'))->toBe(trans('passwords.reset_throttled_ip'));
    expect($blocked->json('message'))->not->toBe('Too Many Attempts.');
});

it('stops someone using the form as a mail cannon aimed at one inbox', function () {
    Queue::fake();
    $this->freezeTime();
    $this->withMiddleware(ThrottleRequests::class);

    $target = 'victim@example.com';

    // Spread out, so the per-minute burst limit is not what stops it -- this is
    // the address ceiling doing the work, which is what protects the victim.
    for ($i = 0; $i < 5; $i++) {
        $this->postJson('/password/email', ['email' => $target])->assertSuccessful();
        $this->travel(61)->seconds();
    }

    $blocked = $this->postJson('/password/email', ['email' => $target]);

    $blocked->assertStatus(429)
        ->assertHeader('Retry-After', (string) (3600 - 5 * 61))
        ->assertHeader('X-RateLimit-Remaining', '0');
    expect($blocked->json('message'))->toBe(trans('passwords.reset_throttled_email'));
});

it('does not let one abused address lock everybody else out', function () {
    Queue::fake();
    $this->withMiddleware(ThrottleRequests::class);

    $target = 'victim@example.com';

    for ($i = 0; $i < 5; $i++) {
        $this->postJson('/password/email', ['email' => $target])->assertSuccessful();
        $this->travel(61)->seconds();
    }

    $this->postJson('/password/email', ['email' => $target])->assertStatus(429);

    // A different person on the same office connection still gets through.
    $this->postJson('/password/email', ['email' => 'someone-else@example.com'])
        ->assertSuccessful();
});

it('leaves an hour of headroom for a shared connection', function () {
    $limiter = RateLimiter::limiter('password-reset');
    $limits = $limiter(Request::create('/password/email', 'POST', ['email' => 'a@b.com']));

    expect($limits)->toHaveCount(3);
    // Burst is what stops a script; the hour ceiling must not punish an office
    // or a mobile carrier that puts many subscribers behind one address.
    expect($limits[0]->maxAttempts)->toBe(5);
    expect($limits[1]->maxAttempts)->toBe(60);
    expect($limits[2]->maxAttempts)->toBe(5);
});

it('keys the address ceiling by a hash, never the address itself', function () {
    $limiter = RateLimiter::limiter('password-reset');
    $limits = $limiter(Request::create('/password/email', 'POST', ['email' => 'Person@Example.com']));

    expect($limits[2]->key)->not->toContain('person@example.com');
    expect($limits[2]->key)->toContain(hash('sha256', 'person@example.com'));
});
