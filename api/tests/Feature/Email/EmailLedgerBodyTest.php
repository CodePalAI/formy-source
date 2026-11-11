<?php

declare(strict_types=1);

/*
| Formy — what each email actually said.
|
| The ledger recorded that a message existed and what happened to it, but not a
| word of its contents, so support could only answer "what did we send her?" by
| reading the code that produced it. These tests pin the capture: it keeps the
| finished article, it refuses to grow without bound, and it can be switched off
| without taking the rest of the ledger with it.
*/

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailMessageBody;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;

it('keeps the rendered body of an outgoing email', function () {
    Mail::html('<p>שלום</p>', function ($message) {
        $message->to('someone@example.com')->subject('With a body');
    });

    $body = EmailMessage::query()->first()->body;

    expect($body)->not->toBeNull()
        ->and($body->html)->toContain('שלום')
        ->and($body->truncated)->toBeFalse()
        ->and($body->bytes)->toBeGreaterThan(0);
});

it('keeps the plain-text part of a text-only email', function () {
    Mail::raw('גוף ההודעה', function ($message) {
        $message->to('someone@example.com')->subject('Text only');
    });

    $body = EmailMessage::query()->first()->body;

    expect($body)->not->toBeNull()
        ->and($body->text)->toContain('גוף ההודעה')
        ->and($body->html)->toBeNull();
});

it('cuts an oversized body and says that it did', function () {
    config(['email.ledger.body_max_bytes' => 64]);

    Mail::html('<p>' . str_repeat('a', 500) . '</p>', function ($message) {
        $message->to('someone@example.com')->subject('Long');
    });

    $body = EmailMessage::query()->first()->body;

    expect($body->truncated)->toBeTrue()
        // The stored value is clipped, while `bytes` still reports the size of
        // the original — otherwise the cost of this table could not be read
        // from the data.
        ->and(strlen($body->html))->toBeLessThanOrEqual(64)
        ->and($body->bytes)->toBeGreaterThan(64);
});

it('cuts on a character boundary so the stored value stays valid utf-8', function () {
    config(['email.ledger.body_max_bytes' => 9]);

    // Three-byte characters, so a byte-exact cut at 9 lands mid-character
    // unless the clip steps back.
    Mail::html(str_repeat('ש', 20), function ($message) {
        $message->to('someone@example.com')->subject('Hebrew');
    });

    $html = EmailMessage::query()->first()->body->html;

    expect(mb_check_encoding($html, 'UTF-8'))->toBeTrue();
});

it('does not store bodies when capture is switched off', function () {
    config(['email.ledger.store_bodies' => false]);

    Mail::html('<p>secret</p>', function ($message) {
        $message->to('someone@example.com')->subject('Not kept');
    });

    expect(EmailMessage::query()->first())->not->toBeNull()
        ->and(EmailMessageBody::query()->count())->toBe(0);
});

it('keeps one body per message when the same send is seen twice', function () {
    Mail::html('<p>first</p>', function ($message) {
        $message->to('someone@example.com')->subject('Once');
    });

    $record = EmailMessage::query()->first();

    // A queued message that reaches the listener again — a retry — must not
    // leave a second copy of a large blob behind.
    event(new Illuminate\Mail\Events\MessageSending(
        tap(new Symfony\Component\Mime\Email(), function (Symfony\Component\Mime\Email $email) use ($record) {
            $email->to('someone@example.com')
                ->subject('Once')
                ->html('<p>second</p>')
                ->getHeaders()
                ->addTextHeader(config('email.headers.message_id'), $record->uuid);
        }),
    ));

    expect(EmailMessageBody::query()->count())->toBe(1)
        ->and($record->fresh()->body->html)->toContain('second');
});

it('keeps the key of a "continue later" link out of the stored body', function () {
    // The link opens somebody's saved answers, and the link store keeps only
    // a hash of its token: the ledger must not become the place it can be
    // read back from, whether the link arrives as is or URL-encoded.
    $token = str_repeat('Ab3d', 10);
    Mail::html(
        '<a href="https://forms.example.test/forms/intake#resume=' . $token . '">להמשך</a>'
        . '<p>https://forms.example.test/forms/intake%23resume%3D' . $token . '</p>',
        function ($message) {
            $message->to('someone@example.com')->subject('Continue later');
        },
    );

    $body = EmailMessage::query()->first()->body;

    expect($body->html)->not->toContain($token)
        ->and($body->html)->toContain('#resume=[redacted]')
        ->and($body->html)->toContain('%23resume%3D[redacted]');
});

it('is declared to drop the body with the message it belongs to', function () {
    // Asserted against the schema rather than by deleting a row: the suite runs
    // SQLite with foreign keys off, and the pragma that would enable them
    // cannot be changed inside the transaction each test runs in. What matters
    // is that the constraint is declared — that is what makes ledger pruning
    // take the bodies with it without needing to know they exist.
    $constraint = collect(DB::select("PRAGMA foreign_key_list('email_message_bodies')"))
        ->firstWhere('table', 'email_messages');

    expect($constraint)->not->toBeNull()
        ->and($constraint->on_delete)->toBe('CASCADE');
})->skip(fn () => DB::connection()->getDriverName() !== 'sqlite', 'Reads the SQLite schema directly.');
