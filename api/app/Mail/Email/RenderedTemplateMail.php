<?php

namespace App\Mail\Email;

use App\Models\Email\EmailTemplate;
use App\Service\Email\EmailPlainTextRenderer;
use App\Service\Email\EmailSupport;
use App\Service\Email\SenderDomainPolicy;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Address;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Mail\Mailables\Headers;
use Illuminate\Queue\SerializesModels;

/**
 * The single Mailable behind every admin-authored email.
 *
 * It carries HTML that has already been rendered rather than a view name,
 * because by the time this exists the interesting work — Liquid interpolation,
 * block assembly, sanitisation, the branded layout — is done. Passing a view
 * here would mean re-rendering at send time with a context the queue would have
 * had to serialise, and would put admin content back inside Blade, which is the
 * one thing the template system is built to avoid.
 *
 * Identity is declared in headers rather than inferred from this class. One
 * Mailable serves every template, so `mailable_class` alone would record fifty
 * different emails as the same thing; {@see \App\Listeners\Email\StampOutgoingEmail}
 * reads those headers and strips them before the message leaves.
 */
class RenderedTemplateMail extends Mailable
{
    use Queueable;
    use SerializesModels;

    public function __construct(
        public readonly EmailTemplate $template,
        public readonly string $renderedSubject,
        public readonly string $bodyHtml,
        string $locale = 'he',
        public readonly ?string $unsubscribeUrl = null,
        public readonly ?string $oneClickUnsubscribeUrl = null,
        public readonly ?int $automationRunId = null,
        public readonly ?int $broadcastId = null,
        public readonly ?string $resendOf = null,
        /**
         * A ledger row opened before the send.
         *
         * Normally the stamping listener opens it as the message leaves. A
         * caller that must know the row id *before* handing over — because
         * something durable references it, and because a process that dies
         * mid-send has to be reconcilable afterwards — creates it itself and
         * passes the uuid here. The listener sees the header, leaves the row
         * alone, and strips the rest of our internal headers as usual.
         */
        public readonly ?string $ledgerUuid = null,
        public readonly ?array $approvedSender = null,
        /**
         * Which of the three kinds of email this template is being used as.
         *
         * Not a property of the template. The same verification template is a
         * `requested` email when somebody just clicked "resend" and a
         * `proactive` one when a journey chases them a day later, and those two
         * must be governed differently. Only the caller knows which it is.
         */
        public readonly ?string $initiation = null,
        /**
         * Proof that the caller already asked the contact policy.
         *
         * Single-use, and consumed by the transport gate. Without it the gate
         * would re-run the budget against a ledger that by then contains this
         * very message, and refuse a send that was correctly authorised.
         */
        public readonly ?string $policyCheck = null,
    ) {
        // The parent's own property, not a shadow of it: Laravel switches the
        // app locale around the build from here, so anything the framework
        // renders around this body comes out in the same language.
        $this->locale($locale);
    }

    public function envelope(): Envelope
    {
        return new Envelope(
            subject: $this->renderedSubject,
            from: $this->fromAddress(),
            replyTo: array_values(array_filter([
                app(EmailSupport::class)->templateReplyTo($this->template->reply_to),
            ])),
            using: $this->approvedSender === null ? [] : [
                function (\Symfony\Component\Mime\Email $message): void {
                    $address = fn (array $value) => new \Symfony\Component\Mime\Address(
                        $value['address'],
                        $value['name'] ?? '',
                    );
                    $message->from($address(app(SenderDomainPolicy::class)->resolve(
                        $this->approvedSender['from'],
                        (array) config('mail.from'),
                        ['template' => $this->template->key, 'broadcast_id' => $this->broadcastId],
                    )));
                    $message->replyTo(...array_map($address, $this->approvedSender['reply_to']));
                },
            ],
        );
    }

    public function content(): Content
    {
        // `htmlString`, not `view`: the body is finished HTML and must not be
        // handed back to a template engine.
        //
        // The text part is derived from that same HTML at send time rather than
        // carried alongside it, so the two halves cannot disagree and no caller
        // has to remember to produce one. `text:` takes a view name, so the
        // finished string is passed through a view that only echoes it.
        return new Content(
            htmlString: $this->bodyHtml,
            text: 'mail.template.plain',
            with: ['plainText' => app(EmailPlainTextRenderer::class)->fromHtml($this->bodyHtml)],
        );
    }

    public function headers(): Headers
    {
        $headers = [
            config('email.headers.template_key', 'X-Formy-Template-Key') => $this->template->key,
            config('email.headers.category', 'X-Formy-Category') => $this->template->category,
        ];

        // Declaring the ledger row up front tells the stamping listener not to
        // open a second one. Unlike the headers above, this one is meant to
        // survive: it travels to the transport and comes back on the provider's
        // bounce three days later, which is what ties that bounce to this send.
        if ($this->ledgerUuid !== null) {
            $headers[config('email.headers.message_id', 'X-Formy-Message-Id')] = $this->ledgerUuid;
        }

        if ($this->initiation !== null) {
            $headers[config('email.headers.initiation', 'X-Formy-Initiation')] = $this->initiation;
        }

        if ($this->policyCheck !== null) {
            $headers[config('email.headers.policy_check', 'X-Formy-Policy-Check')] = $this->policyCheck;
        }

        if ($this->automationRunId !== null) {
            $headers[config('email.headers.automation_run', 'X-Formy-Automation-Run')]
                = (string) $this->automationRunId;
        }

        if ($this->broadcastId !== null) {
            $headers[config('email.headers.broadcast', 'X-Formy-Broadcast')]
                = (string) $this->broadcastId;
        }

        if ($this->resendOf !== null) {
            $headers[config('email.headers.resend_of', 'X-Formy-Resend-Of')]
                = $this->resendOf;
        }

        $listUnsubscribeUrl = $this->oneClickUnsubscribeUrl ?? $this->unsubscribeUrl;

        if ($listUnsubscribeUrl !== null) {
            // Gmail and Outlook surface a native unsubscribe control from these
            // two headers, and senders that provide them are treated better by
            // reputation systems than ones that only bury a link in the body.
            $headers['List-Unsubscribe'] = '<'.$listUnsubscribeUrl.'>';
            $headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
        }

        return new Headers(text: $headers);
    }

    private function fromAddress(): ?Address
    {
        if (! $this->template->from_email) {
            return null;
        }
        // A From outside the allowed domains falls back to the mailer's own.
        if (app(SenderDomainPolicy::class)->resolve(['address' => $this->template->from_email], null, ['template' => $this->template->key]) === null) {
            return null;
        }

        return new Address(
            $this->template->from_email,
            $this->template->from_name ?: config('mail.from.name'),
        );
    }
}
