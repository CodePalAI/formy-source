<?php

namespace App\Mail\Fireberry;

use App\Mail\OpenFormMail;
use App\Models\Forms\FillLink;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Queue\SerializesModels;

/**
 * "Please fill this in", sent from a Fireberry card by email.
 *
 * Carries only the personal link; the values the form opens with stay on
 * the server. Replies go to the person who sent it from the CRM.
 */
class FillLinkInvitationMail extends OpenFormMail implements ShouldBeEncrypted, ShouldQueue
{
    use Queueable;
    use SerializesModels;

    public function __construct(
        public FillLink $link,
        public string $url,
        public string $formTitle,
        public string $senderName,
        public ?string $replyToAddress = null,
    ) {
    }

    /**
     * Names and titles typed by people go into a Markdown email: brackets,
     * angle brackets and emphasis marks become plain look-alikes, so no value
     * can turn into a link or markup in someone's inbox.
     */
    public static function plain(string $value): string
    {
        return strtr($value, [
            '[' => '(', ']' => ')', '<' => '‹', '>' => '›', '*' => '∗', '_' => ' ', '`' => "'", '#' => '♯', '|' => '¦', '~' => '-',
        ]);
    }

    public function build()
    {
        $name = self::plain(trim((string) $this->link->recipient_name));
        $sender = self::plain($this->senderName);
        $form = self::plain($this->formTitle);

        $mail = $this
            ->markdown('mail.fireberry.fill-link-invitation', [
                'greeting' => $name !== '' && mb_strlen($name) <= 40
                    ? trans('fireberry.send.mail_greeting', ['name' => $name])
                    : trans('fireberry.send.mail_greeting_anonymous'),
                'intro' => trans('fireberry.send.mail_intro', ['sender' => $sender, 'form' => $form]),
                'cta' => trans('fireberry.send.mail_cta'),
                'url' => $this->url,
                'expiry' => trans('fireberry.send.mail_expiry', [
                    'date' => $this->link->expires_at?->timezone('Asia/Jerusalem')->format('d.m.Y') ?? '',
                ]),
                'preheader' => trans('fireberry.send.mail_preheader'),
            ])
            ->subject(trans('fireberry.send.mail_subject', ['sender' => $sender, 'form' => $form]));

        if ($this->replyToAddress !== null && filter_var($this->replyToAddress, FILTER_VALIDATE_EMAIL)) {
            $mail->replyTo($this->replyToAddress, $sender);
        }

        return $mail;
    }
}
