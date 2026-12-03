<?php

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailMessageBody;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Monolog\Handler\TestHandler;

it('keeps ordinary ledger failure warnings useful without exception bodies or SQL bindings', function () {
    config(['mail.default' => 'array', 'email.consent.enabled' => false]);
    $handler = new TestHandler();
    Log::getLogger()->pushHandler($handler);
    $canary = 'https://example.test/signing/ORDINARY_MAIL_PRIVATE_LINK';
    $exception = new QueryException('sqlite', 'insert into private values (?)', [$canary], new PDOException('PRIVATE_CREDENTIAL'));
    expect(str_contains($exception->getMessage(), $canary))->toBeTrue();
    Event::listen('eloquent.creating: '.EmailMessageBody::class, static function () use ($exception): never {
        throw $exception;
    });
    Event::listen('eloquent.updating: '.EmailMessage::class, static function () use ($exception): never {
        throw $exception;
    });
    Mail::raw('ordinary body', static fn ($message) => $message->to('recipient@example.test')->subject('ordinary'));
    $records = $handler->getRecords();
    expect(array_column($records, 'message'))->toContain('Could not open an email ledger row', 'Could not record an email ledger send');
    foreach ($records as $record) {
        if (!in_array($record->message, ['Could not open an email ledger row', 'Could not record an email ledger send'], true)) {
            continue;
        }
        expect(array_keys($record->context))->toBe(['exception', 'classification'])
            ->and($record->context['exception'])->toBe(QueryException::class);
    }
    $encoded = json_encode($records, JSON_THROW_ON_ERROR);
    expect(str_contains($encoded, $canary))->toBeFalse()
        ->and(str_contains($encoded, 'PRIVATE_CREDENTIAL'))->toBeFalse()
        ->and(str_contains($encoded, 'insert into'))->toBeFalse();
});

it('preserves the ordinary contact gate fail-open decision with a content-safe diagnostic', function () {
    config(['mail.default' => 'array', 'email.consent.enabled' => false, 'email.contact_policy.mode' => 'enforce']);
    $handler = new TestHandler();
    Log::getLogger()->pushHandler($handler);
    Event::listen('eloquent.retrieved: '.EmailMessage::class, static function (): never {
        throw new QueryException('sqlite', 'select * from secret where value = ?', ['PRIVATE_CONTACT_BINDING'], new PDOException('PRIVATE_CONTACT_CREDENTIAL'));
    });
    Mail::raw('ordinary body', static fn ($message) => $message->to('recipient@example.test')->subject('ordinary'));
    $records = $handler->getRecords();
    $record = collect($records)->first(static fn ($record) => $record->message === 'Contact policy check failed; allowing the send');
    expect($record)->not->toBeNull()
        ->and($record->context)->toBe([
            'exception' => QueryException::class,
            'classification' => 'email_contact_policy_check_failed',
        ]);
    $encoded = json_encode($records, JSON_THROW_ON_ERROR);
    expect(str_contains($encoded, 'PRIVATE_CONTACT_BINDING'))->toBeFalse()
        ->and(str_contains($encoded, 'PRIVATE_CONTACT_CREDENTIAL'))->toBeFalse();
});
