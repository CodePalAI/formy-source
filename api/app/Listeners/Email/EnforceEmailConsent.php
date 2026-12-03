<?php

namespace App\Listeners\Email;

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailMessageEvent;
use App\Models\Email\EmailSuppression;
use App\Models\User;
use App\Service\Email\EmailConsentService;
use App\Service\Email\EmailMessageRecorder;
use App\Service\Email\OutgoingMailIdentity;
use Illuminate\Mail\Events\MessageSending;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * The last thing between a rendered email and the transport.
 *
 * Returning `false` from a `MessageSending` listener cancels the send, which
 * makes this the only place a block is guaranteed. Checking consent at dispatch
 * time instead would leave every future caller — a new job, a broadcast, an
 * agent running an artisan command — free to forget, and each of those would
 * be a real email to somebody who asked us not to.
 *
 * It runs *after* {@see StampOutgoingEmail} on purpose. That listener has
 * already opened the ledger row, so a blocked send is visible in the log with
 * its reason rather than vanishing. "We never sent it" and "we have no record
 * of it" look identical to an operator otherwise.
 */
class EnforceEmailConsent
{
    public function __construct(
        private readonly EmailConsentService $consent,
        private readonly EmailMessageRecorder $recorder,
    ) {
    }

    /**
     * `null` to allow, `false` to cancel — never `true`.
     *
     * `MessageSending` is dispatched with `until()`, which stops at the first
     * listener that returns anything other than `null`. A gate that answers
     * "yes" out loud therefore silences every gate registered after it, and
     * silences it invisibly: the later listener is still registered, still
     * constructed, still covered by its own unit tests, and simply never asked.
     *
     * That is not hypothetical. This listener returned `true` on the allow
     * path, which meant {@see EnforceContactPolicy} — registered immediately
     * after it, and the entire backstop for how much mail we send people — did
     * not run on a single email in the product.
     *
     * So the contract is: say nothing when you have no objection.
     */
    public function handle(MessageSending $event): ?bool
    {
        if (! config('email.consent.enabled', true)) {
            return null;
        }

        try {
            return $this->decide($event) ? null : false;
        } catch (Throwable $e) {
            // Fail open. A consent lookup that errors is a database problem;
            // turning that into a mail outage would take down password resets
            // to protect people from a newsletter. The inverse — one email to
            // someone who unsubscribed during an incident — is recoverable.
            Log::error('Email consent check failed; allowing the send', [
                'exception' => $e::class,
            ]);

            return null;
        }
    }

    private function decide(MessageSending $event): bool
    {
        $recipients = collect(OutgoingMailIdentity::allRecipients($event->message))
            ->flatten()
            ->map(fn ($email) => EmailSuppression::normalize($email))
            ->filter()
            ->unique()
            ->values();

        if ($recipients->isEmpty()) {
            return true;
        }

        $ledgerMessage = $this->ledgerMessage($event);
        $declaredCategory = $event->message->getHeaders()
            ->get(config('email.headers.category', 'X-Formy-Category'))?->getBodyAsString();
        $category = $ledgerMessage?->category
            ?? (in_array($declaredCategory, EmailMessage::CATEGORIES, true)
                ? $declaredCategory
                : OutgoingMailIdentity::fromEventData($event->data)->category);

        $users = $this->consent->isOptional($category)
            ? User::query()->whereIn(DB::raw('LOWER(email)'), $recipients)->get()
                ->keyBy(fn (User $user) => EmailSuppression::normalize($user->email))
            : collect();
        $reason = null;

        // Cancel the envelope as a whole rather than rewriting To/Cc/Bcc and
        // making the ledger describe a different send from the actual message.
        foreach ($recipients as $recipient) {
            $reason = $this->consent->blockReason($recipient, $category, $users->get($recipient));

            if ($reason !== null) {
                break;
            }
        }

        if ($reason === null) {
            return true;
        }

        if ($ledgerMessage !== null) {
            // Only the reason is written here. The status and `suppressed_at`
            // belong to the recorder, which owns status transitions for every
            // other event too — setting them here as well would mean two places
            // deciding what a message's state is, and they would disagree the
            // first time the transition rules change.
            $ledgerMessage->suppression_reason = $reason;
            $ledgerMessage->save();

            $this->recorder->record(
                $ledgerMessage,
                EmailMessageEvent::SUPPRESSED,
                dedupeKey: 'consent:'.$ledgerMessage->uuid,
                metadata: ['reason' => $reason],
            );
        }

        Log::info('Email suppressed before sending', [
            'category' => $category,
            'reason' => $reason,
            'template_key' => $ledgerMessage?->template_key,
        ]);

        return false;
    }

    /**
     * The row the stamping listener just opened, found through the header it
     * writes rather than by re-deriving the recipient — the header is the only
     * thing that is certain to identify *this* send.
     */
    private function ledgerMessage(MessageSending $event): ?EmailMessage
    {
        $header = config('email.headers.message_id', 'X-Formy-Message-Id');
        $value = $event->message->getHeaders()->get($header)?->getBodyAsString();

        if (! is_string($value) || $value === '') {
            return null;
        }

        return EmailMessage::query()->where('uuid', $value)->first();
    }
}
