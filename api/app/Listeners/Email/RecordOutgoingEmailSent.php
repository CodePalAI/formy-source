<?php

namespace App\Listeners\Email;

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailMessageEvent;
use App\Service\Email\EmailMessageRecorder;
use Illuminate\Mail\Events\MessageSent;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Closes the loop on a send: marks the ledger row sent, and records the
 * provider's own message id against it.
 *
 * The provider id is the join key for everything that happens afterwards.
 * Delivery, bounce and complaint notifications arrive on an SQS queue carrying
 * only `mail.messageId`, so without this write those events have nothing to
 * attach to and the ledger would stop at "we handed it over".
 *
 * The extraction below mirrors {@see \App\Listeners\Auth\RecordEmailVerificationSent},
 * which has been reading the same header in production for the verification
 * flow; this generalises it to all mail.
 */
class RecordOutgoingEmailSent
{
    public function __construct(private readonly EmailMessageRecorder $recorder)
    {
    }

    public function handle(MessageSent $event): void
    {
        if (! config('email.ledger.enabled', true)) {
            return;
        }

        try {
            $this->record($event);
        } catch (Throwable $e) {
            Log::warning('Could not record an email ledger send', [
                'exception' => $e::class,
                'classification' => 'email_ledger_send_failed',
            ]);
        }
    }

    private function record(MessageSent $event): void
    {
        $uuid = $this->ledgerUuid($event);

        if ($uuid === null) {
            return;
        }

        $message = EmailMessage::query()->where('uuid', $uuid)->first();

        if ($message === null) {
            return;
        }

        $providerMessageId = $this->providerMessageId($event);

        if ($providerMessageId !== null && $message->provider_message_id !== $providerMessageId) {
            // Written before the event is recorded so the recorder copies it
            // onto the event row too, which keeps the timeline self-contained
            // when a message is later inspected in isolation.
            $message->provider_message_id = $providerMessageId;
            $message->save();
        }

        $this->recorder->record(
            $message,
            EmailMessageEvent::SENT,
            dedupeKey: 'sent:' . $message->uuid,
            metadata: array_filter([
                'mailer' => $message->mailer,
                'provider_message_id' => $providerMessageId,
            ], static fn ($value) => $value !== null && $value !== ''),
        );
    }

    private function ledgerUuid(MessageSent $event): ?string
    {
        $header = config('email.headers.message_id', 'X-Formy-Message-Id');

        try {
            $value = $event->message->getHeaders()->get($header)?->getBodyAsString();
        } catch (Throwable) {
            return null;
        }

        $value = is_string($value) ? trim($value) : '';

        return $value === '' ? null : $value;
    }

    /**
     * SES puts its id in `X-SES-Message-ID` on the sent message. Other
     * transports only populate Symfony's own message id, which is still worth
     * storing — it is what appears in an SMTP server's logs.
     */
    private function providerMessageId(MessageSent $event): ?string
    {
        try {
            $headers = $event->sent->getSymfonySentMessage()?->getOriginalMessage()?->getHeaders();
            $value = $headers?->get('X-SES-Message-ID')?->getBodyAsString()
                ?: $event->sent->getMessageId();
        } catch (Throwable) {
            return null;
        }

        $value = is_string($value) ? trim($value) : '';

        return $value === '' ? null : $value;
    }
}
