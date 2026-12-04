<?php

namespace App\Listeners\Email;

use App\Models\Email\EmailBroadcast;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailMessageBody;
use App\Models\User;
use App\Service\Email\OutgoingMailIdentity;
use Illuminate\Mail\Events\MessageSending;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Symfony\Component\Mime\Email;
use Throwable;

/**
 * Opens a ledger row for every email leaving the app, and stamps its id onto
 * the outgoing message.
 *
 * That stamp is the whole point. SES reports a bounce three days later knowing
 * only its own message id; the header is what lets us tie that back to the send
 * — and, through it, to the user, the template and the automation step that
 * caused it. Without it the provider's events are an anonymous stream.
 *
 * This runs on the send path of *every* email in the product, including mail
 * this engine does not own. It therefore never throws: a ledger that cannot
 * write is a reporting outage, but a listener that raises here is an outage of
 * password resets.
 */
class StampOutgoingEmail
{
    public function handle(MessageSending $event): void
    {
        if (! config('email.ledger.enabled', true)) {
            return;
        }

        try {
            $this->stamp($event);
        } catch (Throwable $e) {
            // `warning`, not `error`: mail still went out and the customer is
            // unaffected. The Sentry channel starts at `error` and this must
            // not page anyone.
            Log::warning('Could not open an email ledger row', [
                'exception' => $e::class,
                'classification' => 'email_ledger_open_failed',
            ]);
        }
    }

    private function stamp(MessageSending $event): void
    {
        $header = config('email.headers.message_id', 'X-Formy-Message-Id');
        $message = $event->message;

        // Already stamped means the dispatcher created the row itself, with
        // context this listener cannot see — the automation run, the template,
        // the resolved recipient. Re-creating it here would double-count every
        // engine-sent email in every rate on the dashboard.
        //
        // The internal headers still have to come off. They are how the
        // dispatcher declared what it was sending, they are addressed to us and
        // to nobody else, and returning without stripping them would put our
        // template keys and run ids in the recipient's message source. The call
        // below is made for that side effect; its return value is genuinely
        // unused here.
        if ($message->getHeaders()->has($header)) {
            $this->declaredIdentity($message);
            $this->storeBodyFor($this->stampedUuid($message, $header), $message);

            return;
        }

        $recipient = OutgoingMailIdentity::primaryRecipient($message);

        if ($recipient === null) {
            return;
        }

        $identity = OutgoingMailIdentity::fromEventData($event->data);
        $declared = $this->declaredIdentity($message);

        $ledgerMessage = EmailMessage::create([
            'template_key' => $declared['template_key'] ?? $identity->templateKey,
            'mailable_class' => $identity->originClass,
            'category' => $declared['category'] ?? $identity->category,
            'initiation' => $declared['initiation'] ?? $identity->initiation,
            'status' => EmailMessage::STATUS_QUEUED,
            'to_email' => $recipient,
            'to_name' => OutgoingMailIdentity::primaryRecipientName($message),
            'subject' => $message->getSubject(),
            'user_id' => $this->resolveUserId($recipient),
            'locale' => app()->getLocale(),
            'provider' => $this->resolveProvider(),
            'email_automation_run_id' => $declared['automation_run'] ?? null,
            'source_type' => isset($declared['broadcast']) ? EmailBroadcast::class : null,
            'source_id' => $declared['broadcast'] ?? null,
            'metadata' => $this->buildMetadata($message, $declared),
        ]);

        $message->getHeaders()->addTextHeader($header, $ledgerMessage->uuid);

        $this->storeBody($ledgerMessage->id, $message);
    }

    /**
     * The ledger id a dispatcher already stamped on this message.
     */
    private function stampedUuid(Email $message, string $header): ?string
    {
        $value = trim((string) $message->getHeaders()->get($header)?->getBodyAsString());

        return $value === '' ? null : $value;
    }

    private function storeBodyFor(?string $uuid, Email $message): void
    {
        if ($uuid === null || ! config('email.ledger.store_bodies', true)) {
            return;
        }

        $id = EmailMessage::query()->where('uuid', $uuid)->value('id');

        if ($id !== null) {
            $this->storeBody((int) $id, $message);
        }
    }

    /**
     * Keep what this email said.
     *
     * Read from the Symfony message rather than from the template, because by
     * this point it is the finished article: variables substituted, layout
     * applied, tracking rewritten. A re-render months later would show what the
     * template says *now*, which is the question nobody is asking.
     *
     * `updateOrCreate` on the message id, because a queued message can reach
     * this listener again on retry and a second copy of a body is pure cost.
     */
    private function storeBody(int $messageId, Email $message): void
    {
        if (! config('email.ledger.store_bodies', true)) {
            return;
        }

        $html = $this->clip(self::redactKeys($message->getHtmlBody()));
        $text = $this->clip(self::redactKeys($message->getTextBody()));

        if ($html['value'] === null && $text['value'] === null) {
            return;
        }

        EmailMessageBody::updateOrCreate(
            ['email_message_id' => $messageId],
            [
                'html' => $html['value'],
                'text' => $text['value'],
                'truncated' => $html['truncated'] || $text['truncated'],
                'bytes' => $html['bytes'] + $text['bytes'],
            ],
        );
    }

    /**
     * Blank out keys a mail carries for its reader alone: the token in a
     * "continue later" link opens somebody's saved answers, and the store
     * keeps only its hash. The ledger shows that the mail went and what it
     * said, never the key (also when a link arrives URL-encoded).
     */
    public static function redactKeys(mixed $body): mixed
    {
        if (! is_string($body) || $body === '') {
            return $body;
        }

        return preg_replace('/((?:#|&|%23|%26)resume(?:=|%3D))[A-Za-z0-9]{40}/i', '$1[redacted]', $body) ?? $body;
    }

    /**
     * @return array{value: ?string, truncated: bool, bytes: int}
     */
    private function clip(mixed $body): array
    {
        // A body can arrive as a resource when the message was built from a
        // stream. Anything that is not already a string is not worth the read.
        if (! is_string($body) || $body === '') {
            return ['value' => null, 'truncated' => false, 'bytes' => 0];
        }

        $limit = max(0, (int) config('email.ledger.body_max_bytes', 262144));
        $bytes = strlen($body);

        if ($limit === 0 || $bytes <= $limit) {
            return ['value' => $body, 'truncated' => false, 'bytes' => $bytes];
        }

        // `Str::limit` counts characters and would still cut a multi-byte one
        // in half at the boundary; this trims back to a whole character so the
        // stored value stays valid UTF-8.
        $clipped = mb_strcut($body, 0, $limit, 'UTF-8');

        return ['value' => $clipped, 'truncated' => true, 'bytes' => $bytes];
    }

    /**
     * What the sender said this message is, if it said anything.
     *
     * Inference from the Mailable class cannot work for template-driven mail:
     * every admin-authored email shares one Mailable, so the class name is the
     * same for all of them. A sender that knows better declares it in a header,
     * which is then removed so it never reaches the recipient.
     *
     * @return array{template_key?: string, category?: string, initiation?: string, automation_run?: int, broadcast?: int, resend_of?: string}
     */
    private function declaredIdentity(Email $message): array
    {
        $headers = $message->getHeaders();
        $declared = [];

        foreach (['template_key', 'category', 'initiation', 'automation_run', 'broadcast', 'resend_of'] as $field) {
            $name = config('email.headers.'.$field);

            if (! is_string($name) || $name === '' || ! $headers->has($name)) {
                continue;
            }

            $value = trim((string) $headers->get($name)?->getBodyAsString());
            $headers->remove($name);

            if ($value === '') {
                continue;
            }

            // A category outside the enum would land in the ledger as an
            // unfilterable string and quietly escape every consent rule keyed
            // on it, so an unrecognised one falls back to inference.
            if ($field === 'category' && ! in_array($value, EmailMessage::CATEGORIES, true)) {
                continue;
            }

            // Same reasoning, opposite consequence. An unrecognised initiation
            // falling through to inference means the message is treated as
            // proactive and lands inside the budget — the safe direction for
            // this axis, where the unsafe one is an unknown value escaping the
            // ceiling because nothing matches it.
            if ($field === 'initiation' && ! in_array($value, EmailMessage::INITIATIONS, true)) {
                continue;
            }

            // The run id is a foreign key, so anything non-numeric is dropped
            // rather than allowed to fail the insert and take down a send.
            if ($field === 'automation_run' || $field === 'broadcast') {
                if (! ctype_digit($value)) {
                    continue;
                }

                $declared[$field] = (int) $value;

                continue;
            }

            $declared[$field] = $value;
        }

        return $declared;
    }

    /**
     * Best-effort link to an account.
     *
     * Deliberately a lookup rather than a join at read time: the address on a
     * signing invitation or a form notification often belongs to nobody with a
     * Formy account, and the ones that do should still be findable from the
     * user's own page years later — including after they change their address.
     */
    private function resolveUserId(string $email): ?int
    {
        return User::query()
            ->where('email', Str::lower(trim($email)))
            ->value('id');
    }

    private function resolveProvider(): ?string
    {
        $mailer = config('mail.default');

        return is_string($mailer) ? $mailer : null;
    }

    /**
     * @return array<string, mixed>|null
     */
    private function buildMetadata(Email $message, array $declared = []): ?array
    {
        $recipients = OutgoingMailIdentity::allRecipients($message);

        $metadata = array_filter([
            // Only worth storing when it says something the `to_email` column
            // does not — a single-recipient send is the overwhelming majority.
            'recipients' => (count($recipients['to']) > 1 || $recipients['cc'] !== [] || $recipients['bcc'] !== [])
                ? $recipients
                : null,
            'has_attachments' => $message->getAttachments() !== [] ? true : null,
            'resend_of' => $declared['resend_of'] ?? null,
        ], static fn ($value) => $value !== null);

        return $metadata === [] ? null : $metadata;
    }
}
