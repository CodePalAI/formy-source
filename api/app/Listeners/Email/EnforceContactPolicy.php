<?php

namespace App\Listeners\Email;

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailMessageEvent;
use App\Models\User;
use App\Service\Email\ContactPolicy;
use App\Service\Email\EmailMessageRecorder;
use App\Service\Email\OutgoingMailIdentity;
use Illuminate\Mail\Events\MessageSending;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * The backstop for the contact policy.
 *
 * The budget and the send window were both real, both correct, and both
 * enforced in exactly one place: {@see \App\Service\Email\EmailAutomationEngine}.
 * Every other way of sending an email in this product — a `notify()` call in a
 * controller, a `Mail::send()` in a command, a job written next year — went
 * around them. That is not a hypothetical: it is how one account received four
 * emails inside an hour while a ceiling of one governed email a day was
 * switched on and working exactly as written.
 *
 * A planner is the right place to *decide*, because only a planner can defer:
 * it knows the step, it can reschedule, and nothing is lost. This listener
 * cannot defer — a message has already been built and rendered by the time it
 * runs — so it only ever cancels. That asymmetry is correct rather than
 * regrettable. Anything arriving here without a reservation came from a caller
 * that never asked whether it could send, and a caller that never asked has no
 * deferral to fall back on.
 *
 * It runs last, after {@see EnforceEmailConsent}, because consent is the
 * stronger claim: somebody who unsubscribed should be recorded as suppressed,
 * not as over-budget.
 *
 * ### Mode
 *
 * Ships as `log`. A gate that can cancel any email in the product is not
 * something to switch straight to enforcing on the strength of a test suite.
 * Run it, read what it says it would have stopped, and promote it once that
 * list is boring.
 */
class EnforceContactPolicy
{
    public function __construct(
        private readonly ContactPolicy $policy,
        private readonly EmailMessageRecorder $recorder,
    ) {
    }

    /**
     * `null` to allow, `false` to cancel.
     *
     * Same contract as {@see EnforceEmailConsent}, and for the same reason:
     * `MessageSending` halts at the first non-null answer. This listener is
     * last today, so `true` would be harmless — right up until somebody adds a
     * gate after it and spends an afternoon working out why it never fires.
     */
    public function handle(MessageSending $event): ?bool
    {
        $mode = (string) config('email.contact_policy.mode', 'log');

        if ($mode === 'off') {
            return null;
        }

        try {
            return $this->decide($event, $mode === 'enforce') ? null : false;
        } catch (Throwable $e) {
            // Fail open, for the same reason the consent gate does: a policy
            // lookup that errors is a database problem, and turning that into a
            // mail outage would be a far larger fault than the one email it
            // avoids.
            Log::error('Contact policy check failed; allowing the send', [
                'exception' => $e::class,
                'classification' => 'email_contact_policy_check_failed',
            ]);

            return null;
        }
    }

    private function decide(MessageSending $event, bool $enforcing): bool
    {
        $headers = $event->message->getHeaders();
        $receiptHeader = config('email.headers.policy_check', 'X-Formy-Policy-Check');
        $receipt = null;

        // Read and remove in one step, whatever happens next. The receipt is
        // addressed to this listener and to nobody else; letting it reach a
        // recipient's message source would leak an internal token.
        if (is_string($receiptHeader) && $receiptHeader !== '' && $headers->has($receiptHeader)) {
            $receipt = trim((string) $headers->get($receiptHeader)?->getBodyAsString());
            $headers->remove($receiptHeader);
        }

        $ledgerMessage = $this->ledgerMessage($event);
        $initiation = $ledgerMessage?->initiation
            ?? OutgoingMailIdentity::fromEventData($event->data)->initiation;

        // Requested and reactive mail is never judged here. That is also what
        // keeps this gate in step with the engine's quiet-hours exemption for
        // a fresh reaction: a welcome sent at 21:09 was released by the
        // planner, and judging it again at the transport without its trigger
        // time would log a cancellation the engine deliberately did not make.
        if (! $this->policy->governs($initiation)) {
            return true;
        }

        // A planner already asked and was told yes. Re-deciding here would
        // check a budget that now contains this very message and refuse a send
        // that was correctly authorised a moment ago.
        if ($this->policy->consumeToken($receipt)) {
            return true;
        }

        $user = $this->resolveUser($event, $ledgerMessage);
        $category = $ledgerMessage?->category ?? OutgoingMailIdentity::fromEventData($event->data)->category;

        // Read-only while observing, claiming only while enforcing.
        //
        // The distinction matters more than it looks. `reserve()` takes a real
        // slot, so a gate in log mode that reserved would hold back the *next*
        // legitimate planner-sent email — a behaviour change in the one mode
        // whose whole promise is that it changes nothing.
        //
        // Nothing is lost by observing read-only. `decide()` counts the ledger,
        // and by the time this runs every earlier send already has a row there.
        // The duplicate this gate exists to catch is therefore still seen; only
        // a genuine same-instant race escapes the preview, and that is exactly
        // the case the atomic claim is for once enforcing.
        $decision = $enforcing
            ? $this->policy->reserve($user, $category, $initiation, ignoreMessageId: $ledgerMessage?->id)
            : $this->policy->decide($user, $category, $initiation, ignoreMessageId: $ledgerMessage?->id);

        if ($decision->allowed) {
            return true;
        }

        $context = [
            'mode' => $enforcing ? 'enforce' : 'log',
            'template_key' => $ledgerMessage?->template_key,
            'mailable_class' => $ledgerMessage?->mailable_class,
            'user_id' => $user?->id,
        ] + $decision->toLog();

        if (! $enforcing) {
            // `info`, not `warning`: in log mode this is the expected output of
            // a gate that is doing its job, and a week of warnings would train
            // somebody to ignore the channel before the gate is ever promoted.
            Log::info('Contact policy would have cancelled this email', $context);

            return true;
        }

        Log::warning('Contact policy cancelled an email', $context);

        if ($ledgerMessage !== null) {
            // The status transition is left to the recorder, which owns it for
            // every other event too. Setting it here as well would mean two
            // places deciding what a message's state is, and they would
            // disagree the first time the transition rules change.
            //
            // Cancelled rather than suppressed. The distinction is the whole
            // value of the row: suppressed means they asked us to stop and the
            // answer is permanent; cancelled means we chose not to send right
            // now, and an operator reading the account needs to be able to tell
            // "over budget until Thursday" from "unsubscribed in March".
            $this->recorder->record(
                $ledgerMessage,
                EmailMessageEvent::CANCELLED,
                dedupeKey: 'contact-policy:'.$ledgerMessage->uuid,
                metadata: $decision->toLog(),
            );
        }

        return false;
    }

    private function ledgerMessage(MessageSending $event): ?EmailMessage
    {
        $header = config('email.headers.message_id', 'X-Formy-Message-Id');
        $value = $event->message->getHeaders()->get($header)?->getBodyAsString();

        if (! is_string($value) || $value === '') {
            return null;
        }

        return EmailMessage::query()->where('uuid', trim($value))->first();
    }

    /**
     * The account this email is about.
     *
     * Prefers the ledger's own link, which was resolved from the recipient when
     * the row was opened. Falls back to a lookup so a send that failed to open
     * a row is still governed rather than silently exempt.
     */
    private function resolveUser(MessageSending $event, ?EmailMessage $ledgerMessage): ?User
    {
        if ($ledgerMessage?->user_id !== null) {
            return User::query()->find($ledgerMessage->user_id);
        }

        $recipient = OutgoingMailIdentity::primaryRecipient($event->message);

        if ($recipient === null) {
            return null;
        }

        return User::query()->whereRaw('LOWER(email) = ?', [mb_strtolower(trim($recipient))])->first();
    }
}
