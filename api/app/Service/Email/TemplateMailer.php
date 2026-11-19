<?php

namespace App\Service\Email;

use App\Mail\Email\RenderedTemplateMail;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use Illuminate\Support\Facades\Mail;

/**
 * Sends a stored template to one recipient.
 *
 * Automations and broadcasts send through here; explicit admin diagnostics
 * share its globals and transport selection. The steps between "I
 * have a template and a user" and "an email left" are easy to get subtly wrong
 * and expensive to get wrong twice: the globals have to be merged in, the
 * unsubscribe link has to be generated for the right categories only, the
 * locale has to be resolved, and the send has to carry the headers the ledger
 * reads.
 *
 * It does not enforce consent. {@see \App\Listeners\Email\EnforceEmailConsent}
 * does, on the transport event, because that is the only place a block cannot
 * be bypassed by a future caller who forgets to ask. This checks first anyway,
 * to avoid rendering an email nobody will receive — an optimisation, not the
 * guarantee.
 *
 * It does enforce the deliverability breaker, and that one is not an
 * optimisation. Consent is a question about one recipient; the breaker is a
 * question about the account, and every bulk caller has to pass it. Callers
 * that batch — the automation engine, the broadcast dispatcher — check it
 * themselves first so they can defer their work instead of burning through a
 * list one refusal at a time. This is the backstop for everything else.
 */
class TemplateMailer
{
    /**
     * Variable roots this class supplies at send time.
     *
     * Published so a caller can tell "the context is missing something" from
     * "the mailer will fill that in", which is the difference between refusing
     * a resend and sending a broken one.
     */
    public const GLOBAL_VARIABLE_ROOTS = [
        'app',
        'recipient',
        'unsubscribe_url',
        'preferences_url',
    ];

    public function __construct(
        private readonly EmailTemplateRenderer $renderer,
        private readonly EmailConsentService $consent,
        private readonly EmailDeliverabilityGuard $deliverability,
        private readonly EmailSupport $support,
        private readonly EmailTemplateTransport $transport,
    ) {
    }

    /**
     * @param  array  $data  The trigger's context: user, form, subscription…
     * @param  bool  $bypassDeliverabilityGuard  For an explicit human test send
     *                                           only: an operator diagnosing a
     *                                           paused system still has to be
     *                                           able to send themselves a proof.
     * @return bool  Whether the email was handed to the mailer.
     */
    public function send(
        EmailTemplate $template,
        string $email,
        array $data = [],
        ?User $user = null,
        ?string $locale = null,
        ?string $subjectPrefix = null,
        ?int $automationRunId = null,
        ?int $broadcastId = null,
        bool $bypassDeliverabilityGuard = false,
        ?string $resendOf = null,
        ?string $initiation = null,
        ?string $policyCheck = null,
    ): bool {
        return ! $this->dispatch(
            template: $template,
            email: $email,
            data: $data,
            user: $user,
            locale: $locale,
            subjectPrefix: $subjectPrefix,
            automationRunId: $automationRunId,
            broadcastId: $broadcastId,
            bypassDeliverabilityGuard: $bypassDeliverabilityGuard,
            resendOf: $resendOf,
            initiation: $initiation,
            policyCheck: $policyCheck,
        )->isRefused();
    }

    /**
     * The same send, with an honest answer about what happened to it.
     *
     * {@see send()} above returns a boolean and always has; every existing
     * caller treats it as "did we try", which is all they need. This is for the
     * callers where the answer is load-bearing — where a durable record is
     * about to be written on the strength of it, and getting it wrong means
     * either a person we meant to help hears nothing or a person we already
     * emailed hears it twice.
     *
     * The verdict is read back off the ledger rather than inferred from the
     * call returning. A consent listener can cancel a message after this method
     * has handed it over, and the transport can accept one on a call that then
     * throws; in both cases the ledger row is the only thing that knows.
     *
     * @param  EmailMessage|null  $ledgerMessage  A row opened by the caller
     *                                            before the send, when it needs
     *                                            the id in advance.
     */
    public function dispatch(
        EmailTemplate $template,
        string $email,
        array $data = [],
        ?User $user = null,
        ?string $locale = null,
        ?string $subjectPrefix = null,
        ?int $automationRunId = null,
        ?int $broadcastId = null,
        bool $bypassDeliverabilityGuard = false,
        ?string $resendOf = null,
        ?EmailMessage $ledgerMessage = null,
        bool $captureTransportErrors = false,
        ?array $approvedSender = null,
        ?string $initiation = null,
        ?string $policyCheck = null,
    ): TemplateSendOutcome {
        if (! $bypassDeliverabilityGuard && ! $this->deliverability->allows($template->category)) {
            return TemplateSendOutcome::refused('deliverability_paused', $ledgerMessage);
        }

        if (! $this->consent->allows($email, $template->category, $user)) {
            return TemplateSendOutcome::refused('consent_blocked', $ledgerMessage);
        }

        $unsubscribeUrl = $this->consent->unsubscribeUrlFor($email, $template->category);
        $oneClickUnsubscribeUrl = $this->consent->oneClickUnsubscribeUrlFor($email, $template->category);

        // Render failures are left to propagate. They are editorial mistakes —
        // a merge tag the context cannot answer — and every caller relies on
        // them surfacing as an exception so the run is marked failed and
        // somebody fixes the template. Turning one into a quiet refusal would
        // convert a loud, fixable problem into an email that stops arriving.
        $rendered = $this->renderer->render(
            $template,
            $this->withGlobals($data, $email, $unsubscribeUrl),
            $locale,
        );

        if ($ledgerMessage !== null) {
            $ledgerMessage->forceFill([
                'subject' => $subjectPrefix ? $subjectPrefix.$rendered['subject'] : $rendered['subject'],
                'locale' => $rendered['locale'],
            ])->save();
        }

        $mail = new RenderedTemplateMail(
            template: $template,
            renderedSubject: $subjectPrefix ? $subjectPrefix.$rendered['subject'] : $rendered['subject'],
            bodyHtml: $rendered['html'],
            locale: $rendered['locale'],
            unsubscribeUrl: $unsubscribeUrl,
            oneClickUnsubscribeUrl: $oneClickUnsubscribeUrl,
            automationRunId: $automationRunId,
            broadcastId: $broadcastId,
            resendOf: $resendOf,
            ledgerUuid: $ledgerMessage?->uuid,
            approvedSender: $approvedSender,
            initiation: $initiation,
            policyCheck: $policyCheck,
        );

        // Existing callers keep exception-based retry behavior. Broadcasts
        // opt into classified outcomes because a transport exception cannot
        // prove the provider did not already accept this message.
        try {
            $sent = Mail::mailer($this->mailerName($template))->to($email, $user?->name)->send($mail);
        } catch (\Throwable $exception) {
            if (! $captureTransportErrors) {
                throw $exception;
            }

            return $this->classify($ledgerMessage, 'transport_acceptance_unknown');
        }
        if ($captureTransportErrors && $sent !== null) {
            try {
                if ($ledgerMessage !== null && $ledgerMessage->fresh()?->sent_at === null) {
                    $providerId = $sent->getSymfonySentMessage()?->getOriginalMessage()?->getHeaders()
                        ->get('X-SES-Message-ID')?->getBodyAsString() ?: $sent->getMessageId();
                    $ledgerMessage->forceFill(['provider_message_id' => $providerId])->save();
                    app(EmailMessageRecorder::class)->record(
                        $ledgerMessage,
                        \App\Models\Email\EmailMessageEvent::SENT,
                        'sent:'.$ledgerMessage->uuid,
                    );
                }
            } catch (\Throwable $exception) {
                \Illuminate\Support\Facades\Log::warning('Accepted broadcast could not update its email ledger.', [
                    'message_uuid' => $ledgerMessage?->uuid, 'exception' => $exception::class,
                ]);
            }

            // A real transport return is proof, even if a best-effort ledger
            // listener was disabled or its write failed.
            return TemplateSendOutcome::accepted($ledgerMessage);
        }

        return $this->classify($ledgerMessage, 'no_transport_confirmation');
    }

    /**
     * Ask the ledger what became of the message.
     *
     * Without a pre-opened row there is nothing to ask, and the best available
     * answer is that the call returned without throwing. That is the same
     * answer {@see send()} has always given, and it is why the recovery path
     * opens a row first.
     */
    private function classify(?EmailMessage $ledgerMessage, string $uncertainReason): TemplateSendOutcome
    {
        if ($ledgerMessage === null) {
            return TemplateSendOutcome::accepted();
        }

        $ledgerMessage->refresh();

        if ($ledgerMessage->sent_at !== null || in_array($ledgerMessage->status, [
            EmailMessage::STATUS_SENT, EmailMessage::STATUS_DELIVERED,
            EmailMessage::STATUS_BOUNCED, EmailMessage::STATUS_COMPLAINED,
        ], true)) {
            return TemplateSendOutcome::accepted($ledgerMessage);
        }

        return match ($ledgerMessage->status) {
            EmailMessage::STATUS_SENT,
            EmailMessage::STATUS_DELIVERED => TemplateSendOutcome::accepted($ledgerMessage),

            // A listener cancelled it on the way out. Definite, and the reason
            // is already on the row.
            EmailMessage::STATUS_SUPPRESSED => TemplateSendOutcome::refused('consent_blocked', $ledgerMessage),
            EmailMessage::STATUS_CANCELLED => TemplateSendOutcome::refused('cancelled', $ledgerMessage),

            EmailMessage::STATUS_FAILED => TemplateSendOutcome::refused('delivery_failed', $ledgerMessage),

            // Still sitting where we left it. Something took the message and
            // said nothing, or died holding it.
            default => TemplateSendOutcome::uncertain($uncertainReason, $ledgerMessage),
        };
    }

    public function mailerName(EmailTemplate $template): string
    {
        return $this->transport->mailerName($template->category);
    }

    /**
     * The variables every template may use, merged under whatever the caller
     * supplied.
     *
     * Caller data wins on a collision: an automation that has already resolved
     * a workspace-specific `app.url` knows something this does not. In practice
     * nothing collides, because the globals are namespaced to `app`.
     */
    public function withGlobals(array $data, ?string $email = null, ?string $unsubscribeUrl = null): array
    {
        $globals = [
                'app' => [
                    'name' => config('app.name'),
                    'url' => config('app.front_url', config('app.url')),
                    'support_email' => $this->support->address() ?? '',
                ],
                // Always present, even when the category has no unsubscribe link.
                // A template that renders `{{ unsubscribe_url }}` in a transactional
                // email is caught by the validator; leaving the key missing here
                // would instead make it a strict-mode render failure at send time,
                // which turns an editorial mistake into an outage.
                'unsubscribe_url' => $unsubscribeUrl ?? '',
                // Signed, not concatenated.
                //
                // This used to be the front-end URL with `/settings/notifications`
                // glued on, and that route existed on neither side — so sixteen
                // shipped templates rendered a "manage your preferences" link
                // that went to a 404. Worse than a missing link: a reader who
                // wanted less mail was shown a way to ask for it, tried it, and
                // was told the page did not exist. The next button they reach
                // for is the one marked spam.
                //
                // Signing it also means it works from a mail client with no
                // session, which is where it is always clicked.
                'preferences_url' => $this->consent->preferencesUrlFor($email) ?? '',
            ];

        if ($email !== null) {
            $globals['recipient'] = ['email' => $email];
        }

        return array_replace_recursive($globals, $data);
    }

    /**
     * Send by key rather than by model, for callers that only know what kind of
     * email they want.
     *
     * Silently does nothing when the template is missing or not active. That is
     * the point of the status: turning an email off must not mean editing code,
     * and must not raise when the code that would have sent it runs.
     */
    public function sendByKey(
        string $key,
        string $email,
        array $data = [],
        ?User $user = null,
        ?string $locale = null,
    ): bool {
        $template = EmailTemplate::query()
            ->where('key', $key)
            ->where('status', EmailTemplate::STATUS_ACTIVE)
            ->first();

        if ($template === null) {
            return false;
        }

        return $this->send($template, $email, $data, $user, $locale);
    }

    /**
     * Whether a category's mail is worth attempting for this address at all.
     *
     * Exposed so a sweep can skip a recipient before building its context,
     * which for something like "forms with no responses" means not running a
     * per-user query for somebody who unsubscribed months ago.
     */
    public function allows(string $email, string $category, ?User $user = null): bool
    {
        return $this->consent->allows($email, $category, $user);
    }
}
