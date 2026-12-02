<?php

declare(strict_types=1);

namespace App\Services\Signing;

use App\Services\Messaging\OutboundMessage;
use WeakMap;

final class SigningReminderDiagnostics
{
    /** @var WeakMap<OutboundMessage, true>|null */
    private static ?WeakMap $messages = null;

    public static function registerPhone(SigningReminderAttempt $attempt, OutboundMessage $message): void
    {
        $attempt->assertDiagnosticMessage($message);
        self::$messages ??= new WeakMap();
        self::$messages[$message] = true;
    }

    public static function isNativePhone(OutboundMessage $message): bool
    {
        return self::$messages !== null && isset(self::$messages[$message]);
    }

    public static function twilioCode(mixed $code): string
    {
        return (is_int($code) || is_string($code))
            && preg_match('/\A[0-9]{1,6}\z/', (string) $code) === 1
                ? (string) $code
                : 'provider_rejected';
    }
}
