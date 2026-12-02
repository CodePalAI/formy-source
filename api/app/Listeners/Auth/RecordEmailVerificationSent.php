<?php

namespace App\Listeners\Auth;

use App\Models\EmailVerificationEvent;
use App\Models\User;
use App\Notifications\VerifyEmail;
use App\Service\Auth\EmailVerificationTelemetry;
use Illuminate\Notifications\Events\NotificationSent;
use Throwable;

class RecordEmailVerificationSent
{
    public function __construct(private readonly EmailVerificationTelemetry $telemetry)
    {
    }

    public function handle(NotificationSent $event): void
    {
        if (
            $event->channel !== 'mail'
            || ! $event->notifiable instanceof User
            || ! $event->notification instanceof VerifyEmail
        ) {
            return;
        }

        try {
            $headers = $event->response
                ?->getSymfonySentMessage()
                ?->getOriginalMessage()
                ?->getHeaders();
            $providerMessageId = $headers?->get('X-SES-Message-ID')?->getBodyAsString()
                ?: $event->response?->getMessageId();
        } catch (Throwable) {
            $providerMessageId = null;
        }

        $this->telemetry->record(
            $event->notifiable,
            $event->notification->attemptId,
            EmailVerificationEvent::SENT,
            $event->notification->source,
            $event->notification->sendCount,
            $providerMessageId,
        );
    }
}
