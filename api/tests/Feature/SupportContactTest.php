<?php

use App\Mail\SupportContactMail;
use App\Models\Email\EmailMessage;
use App\Service\Email\OutgoingMailIdentity;
use Illuminate\Mail\PendingMail;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;

beforeEach(function () {
    Mail::fake();
    Queue::fake();
    config([
        'email.sender_identity.contact' => null,
        'formy.support_email' => 'support@formy.test',
        'formy.support.retry_enabled' => true,
    ]);
});

function supportContactPayload(array $overrides = []): array
{
    return array_replace([
        'request_id' => (string) Str::uuid(),
        'email' => 'person@example.test',
        'topic' => 'support',
        'message' => 'Please help with my form.',
    ], $overrides);
}

it('accepts contact without login, a name, a phone number, or marketing consent', function () {
    $response = $this->postJson(route('support.contact'), supportContactPayload())
        ->assertStatus(202)
        ->assertJsonStructure(['message', 'reference']);

    expect(Str::isUuid($response->json('reference')))->toBeTrue();
    Mail::assertQueued(SupportContactMail::class, function ($mail) use ($response) {
        return $mail->hasTo('support@formy.test')
            && $mail->reference === $response->json('reference')
            && $mail->payload['email'] === 'person@example.test';
    });
    expect($response->json())->not->toHaveKey('marketing_event');
});

it('preserves a known topic so any kind of inquiry is triageable', function (string $topic) {
    $this->postJson(route('support.contact'), supportContactPayload(['topic' => $topic]))->assertStatus(202);
    Mail::assertQueued(SupportContactMail::class, fn ($mail) => $mail->payload['topic'] === $topic);
})->with(['support', 'billing', 'sales', 'feedback', 'other']);

it('sets reply-to to the sender and includes the reference in the mail', function () {
    $payload = supportContactPayload(['name' => 'Synthetic Person', 'page' => 'forms-slug-edit']);
    $mail = (new SupportContactMail($payload, 'support-reference'))->build();

    expect($mail->hasReplyTo('person@example.test', 'Synthetic Person'))->toBeTrue();
    expect($mail->subject)->toContain('support-reference');
    expect($mail->render())->toContain('forms-slug-edit', 'Please help with my form.');
    expect(OutgoingMailIdentity::fromEventData(['__laravel_mailable' => SupportContactMail::class])->category)
        ->toBe(EmailMessage::CATEGORY_OPERATIONAL);
});

it('escapes sender content in the rendered email', function () {
    $mail = new SupportContactMail(supportContactPayload([
        'message' => '<script>alert("private")</script>',
        'name' => '<img src=x onerror=alert(1)>',
    ]), 'support-reference');

    expect($mail->render())->not->toContain('<script>', '<img src=x');
});

it('breaks the sender message once per line break', function () {
    $html = (new SupportContactMail(supportContactPayload([
        'message' => "שלום,\nתודה",
    ]), 'support-reference'))->render();

    // nl2br() already supplies the <br>; pre-wrap on top of it doubled every break.
    expect($html)->toMatch('/שלום,<br\s*\/?>\s*תודה/u')
        ->and($html)->not->toContain('pre-wrap');
});

it('rejects invalid or excessive fields and the honeypot without sending mail', function (array $fields, string $field) {
    $this->postJson(route('support.contact'), supportContactPayload($fields))
        ->assertStatus(422)->assertJsonValidationErrors([$field]);
    Mail::assertNothingQueued();
})->with([
    'invalid email' => [['email' => 'not-an-address'], 'email'],
    'empty message' => [['message' => ' '], 'message'],
    'long message' => [['message' => str_repeat('x', 5001)], 'message'],
    'unknown topic' => [['topic' => 'arbitrary-inbox'], 'topic'],
    'missing request id' => [['request_id' => null], 'request_id'],
    'honeypot' => [['website' => 'https://spam.example.test'], 'website'],
    'private url as context' => [['page' => '/password/reset/secret?email=private'], 'page'],
    'name with header delimiter' => [['name' => "Person\r\nBcc: stranger@example.test"], 'name'],
]);

it('returns the same reference on a retry without queueing the message again', function () {
    $payload = supportContactPayload(['page' => 'home']);
    $first = $this->postJson(route('support.contact'), $payload)->assertStatus(202);
    $retry = $this->postJson(route('support.contact'), $payload)->assertStatus(202);
    expect($retry->json())->toBe($first->json());
    Mail::assertQueued(SupportContactMail::class, 1);
});

it('does not bind a retry to navigation, auth, or cookie-consent changes', function () {
    $payload = supportContactPayload();
    $first = $this->withHeader('Referer', 'https://formy.test/home')
        ->postJson(route('support.contact'), $payload)->assertStatus(202);
    $retry = $this->withHeaders([
        'Referer' => 'https://formy.test/forms/example/edit',
        'X-Formy-Marketing-Consent' => 'denied',
    ])->postJson(route('support.contact'), $payload)->assertStatus(202);

    expect($retry->json())->toBe($first->json());
    Mail::assertQueued(SupportContactMail::class, 1);
});

it('refuses a changed retry payload without leaking the first receipt', function (string $field, string $value) {
    $payload = supportContactPayload();
    $this->postJson(route('support.contact'), $payload)->assertStatus(202);
    $this->postJson(route('support.contact'), array_replace($payload, [$field => $value]))
        ->assertStatus(409)->assertJsonPath('code', 'support_retry_conflict')->assertJsonMissingPath('reference');
    Mail::assertQueued(SupportContactMail::class, 1);
})->with([
    ['email', 'another@example.test'],
    ['topic', 'billing'],
    ['message', 'An entirely different request.'],
    ['page', 'pricing'],
    ['name', 'Different person'],
]);

it('uses the existing monitored support-address precedence', function () {
    config(['email.sender_identity.contact' => 'team@formy.test']);
    $this->postJson(route('support.contact'), supportContactPayload())->assertStatus(202);
    Mail::assertQueued(SupportContactMail::class, fn ($mail) => $mail->hasTo('team@formy.test'));
});

it('rejects unavailable delivery before claiming an ID and permits a later retry', function () {
    config(['formy.support_email' => '']);
    $payload = supportContactPayload();
    $this->postJson(route('support.contact'), $payload)
        ->assertStatus(503)->assertJsonPath('code', 'support_unavailable');
    Mail::assertNothingQueued();
    config(['formy.support_email' => 'support@formy.test']);
    $this->postJson(route('support.contact'), $payload)->assertStatus(202);
});

it('fails closed when replay protection is disabled', function () {
    config(['formy.support.retry_enabled' => false]);
    $this->postJson(route('support.contact'), supportContactPayload())
        ->assertStatus(503)->assertJsonPath('code', 'support_retry_unavailable');
    Mail::assertNothingQueued();
});

it('does not acknowledge a failed queue handoff or duplicate an uncertain request', function () {
    $pending = Mockery::mock(PendingMail::class);
    Mail::shouldReceive('to')->once()->with('support@formy.test')->andReturn($pending);
    $pending->shouldReceive('send')->once()->andThrow(new RuntimeException('Synthetic queue unavailable'));
    $payload = supportContactPayload();
    $this->withoutExceptionHandling();

    expect(fn () => $this->postJson(route('support.contact'), $payload))
        ->toThrow(RuntimeException::class, 'Synthetic queue unavailable');

    $this->withExceptionHandling();
    $this->postJson(route('support.contact'), $payload)
        ->assertStatus(409)->assertJsonPath('code', 'support_retry_pending')->assertJsonMissingPath('reference');
});

it('keeps its sending budget separate from page loads and still rate limits repeated requests', function () {
    config(['app.env' => 'production']);
    $this->withMiddleware(ThrottleRequests::class);
    $this->withServerVariables(['REMOTE_ADDR' => '203.0.113.42']);

    for ($index = 0; $index < 6; $index++) {
        $this->getJson('/content/feature-flags')->assertSuccessful();
    }
    for ($index = 0; $index < 5; $index++) {
        $this->postJson(route('support.contact'), supportContactPayload())->assertStatus(202);
    }
    $this->postJson(route('support.contact'), supportContactPayload())->assertStatus(429);
    Mail::assertQueued(SupportContactMail::class, 5);
});
