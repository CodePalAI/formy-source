<?php

use App\Models\EmailVerificationEvent;
use App\Models\User;
use App\Notifications\VerifyEmail;
use App\Rules\ValidReCaptcha;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;

/**
 * Registration used to send the verification email inline and let any failure
 * bubble out of `registered()`. Because the JWT is minted *after* that call, a
 * transient SES error turned a successful sign-up into a 500: the row was
 * already committed, so the person could neither get in nor sign up again with
 * the same address. Delivery is best-effort now — the account is the thing that
 * must survive, and the user can always resend from /welcome.
 */
it('still completes registration when the verification email cannot be sent', function () {
    Http::fake([
        ValidReCaptcha::RECAPTCHA_VERIFY_URL => Http::response(['success' => true]),
    ]);

    Notification::fake();
    Notification::shouldReceive('send')
        ->andThrow(new RuntimeException('SES is having a moment'));

    $this->postJson('/register', [
        'name' => 'Mail Down',
        'email' => 'maildown@test.app',
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
        'g-recaptcha-response' => 'test-token',
    ])
        ->assertSuccessful()
        ->assertJsonStructure(['token', 'user' => ['name', 'email']]);

    expect(User::where('email', 'maildown@test.app')->exists())->toBeTrue();
});

/**
 * The mail is queued now, so a slow SES round-trip no longer sits inside the
 * sign-up request. In tests QUEUE_CONNECTION=sync, so this asserts the contract
 * rather than the transport.
 */
it('queues the verification notification', function () {
    expect(new VerifyEmail('attempt-id', 'registration', 1))
        ->toBeInstanceOf(\Illuminate\Contracts\Queue\ShouldQueue::class);
});

/**
 * The queue boundary swallowed every real send failure.
 *
 * `EmailVerificationSender` wraps `notify()` in a try/catch to record
 * SEND_FAILED, but with the notification queued that call returns the moment
 * the job is enqueued. In production (`QUEUE_CONNECTION=redis`) an SES
 * credential, throttling or transport error therefore happens inside
 * `queue:work`, long after the catch block is out of scope — so the attempt
 * ended as a lone `requested` event, indistinguishable in the funnel from a
 * user who simply never clicked. `VerifyEmail::failed()` closes that gap.
 */
it('records a send failure that happens inside the queue worker', function () {
    $user = User::factory()->create(['email' => 'queued-failure@test.app']);

    $notification = new VerifyEmail('11111111-1111-4111-8111-111111111111', 'registration', 1, (string) $user->getKey());

    $notification->failed(new RuntimeException('SES rejected the credentials'));

    $event = EmailVerificationEvent::query()
        ->where('user_id', $user->getKey())
        ->where('event_type', EmailVerificationEvent::SEND_FAILED)
        ->sole();

    expect($event->attempt_id)->toBe('11111111-1111-4111-8111-111111111111')
        ->and($event->source)->toBe('registration')
        ->and($event->send_count)->toBe(1)
        ->and($event->metadata['exception'])->toBe(RuntimeException::class)
        // Distinguishes a worker-side failure from one the request caught.
        ->and($event->metadata['queued'])->toBeTrue();
});

it('carries the recipient so a worker-side failure can be attributed', function () {
    $user = User::factory()->create(['email' => 'carries-id@test.app']);

    Notification::fake();

    app(\App\Service\Auth\EmailVerificationSender::class)->send($user, 'registration');

    Notification::assertSentTo(
        $user,
        VerifyEmail::class,
        fn (VerifyEmail $notification) => $notification->userId === (string) $user->getKey(),
    );
});

/**
 * A failure with no recoverable recipient must not take the worker down with
 * it — the job has already failed, and throwing here would mask the original
 * exception in `failed_jobs`.
 */
it('stays silent rather than throwing when the recipient cannot be resolved', function (?string $userId) {
    $notification = new VerifyEmail('22222222-2222-4222-8222-222222222222', 'registration', 1, $userId);

    $notification->failed(new RuntimeException('boom'));

    expect(EmailVerificationEvent::query()->where('event_type', EmailVerificationEvent::SEND_FAILED)->count())->toBe(0);
})->with([null, '99999999-9999-4999-8999-999999999999']);
