<?php

namespace App\Mail;

use App\Service\Email\EmailConsentService;
use App\Service\Email\EmailSupport;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Headers;
use Illuminate\Queue\SerializesModels;

abstract class OpenFormMail extends Mailable
{
    use Queueable;
    use SerializesModels;

    public $locale = 'he';

    public function buildViewData(): array
    {
        return array_merge(parent::buildViewData(), [
            'mailSupport' => app(EmailSupport::class)->footer(
                array_column($this->replyTo, 'address'),
                array_column($this->from, 'address'),
                $this->mailer,
            ),
            'mailUnsubscribeUrl' => ($address = $this->soleRecipient()) === null
                ? null
                : app(EmailConsentService::class)->unsubscribeUrlFor($address, $this->mailCategory()),
        ]);
    }

    /**
     * Mail a reader may decline (lifecycle, marketing) carries their own way
     * out: the footer link above, and the List-Unsubscribe pair that puts a
     * native control in Gmail and Outlook. Coded emails carried neither, so the
     * trial and upload emails could only be stopped from a template-driven one.
     * Transactional mail gets nothing, because an unsubscribe does not stop it.
     */
    public function headers(): Headers
    {
        $address = $this->soleRecipient();
        $oneClick = $address === null
            ? null
            : app(EmailConsentService::class)->oneClickUnsubscribeUrlFor($address, $this->mailCategory());

        return new Headers(text: $oneClick === null ? [] : [
            'List-Unsubscribe' => '<'.$oneClick.'>',
            'List-Unsubscribe-Post' => 'List-Unsubscribe=One-Click',
        ]);
    }

    private function mailCategory(): string
    {
        return (string) config('email.categories.'.static::class, config('email.default_category', 'transactional'));
    }

    /** A link that unsubscribes one address must never reach another. */
    private function soleRecipient(): ?string
    {
        if (count($this->to) !== 1 || $this->cc !== [] || $this->bcc !== []) {
            return null;
        }

        $address = $this->to[0]['address'] ?? null;

        return is_string($address) && $address !== '' ? $address : null;
    }
}
