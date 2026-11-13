<?php

namespace App\Service\Auth;

use App\Models\EmailVerificationEvent;
use App\Models\User;
use App\Notifications\VerifyEmail;
use Illuminate\Support\Str;
use Throwable;

class EmailVerificationSender
{
    public const SOURCE_REGISTRATION = 'registration';
    public const SOURCE_WELCOME = 'welcome';
    public const SOURCE_DASHBOARD = 'dashboard';

    public const SOURCE_FORM_CREATION = 'form_creation';
    public const SOURCE_PUBLISH_GATE = 'publish_gate';
    public const SOURCE_VERIFICATION_PAGE = 'verification_page';
    public const SOURCE_ADMIN = 'admin';
    public const SOURCE_UNKNOWN = 'unknown';

    public const SOURCES = [
        self::SOURCE_REGISTRATION,
        self::SOURCE_WELCOME,
        self::SOURCE_DASHBOARD,
        self::SOURCE_FORM_CREATION,
        self::SOURCE_PUBLISH_GATE,
        self::SOURCE_VERIFICATION_PAGE,
        self::SOURCE_ADMIN,
        self::SOURCE_UNKNOWN,
    ];

    public function __construct(private readonly EmailVerificationTelemetry $telemetry)
    {
    }

    public function send(User $user, string $source = self::SOURCE_UNKNOWN): void
    {
        $source = in_array($source, self::SOURCES, true) ? $source : self::SOURCE_UNKNOWN;
        $attemptId = (string) Str::uuid();
        $sendCount = $this->telemetry->nextSendCount($user);

        $this->telemetry->record(
            $user,
            $attemptId,
            EmailVerificationEvent::REQUESTED,
            $source,
            $sendCount,
        );

        try {
            $user->notify(new VerifyEmail($attemptId, $source, $sendCount, (string) $user->getKey()));
        } catch (Throwable $exception) {
            // Reached when the dispatch itself fails (a queue backend that is
            // down, or a synchronous connection). A transport failure inside
            // the worker is recorded by VerifyEmail::failed() instead, so both
            // sides of the queue boundary produce a terminal event.
            $this->telemetry->record(
                $user,
                $attemptId,
                EmailVerificationEvent::SEND_FAILED,
                $source,
                $sendCount,
                metadata: ['exception' => $exception::class],
            );

            throw $exception;
        }
    }
}
