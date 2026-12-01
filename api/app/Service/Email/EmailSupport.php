<?php

namespace App\Service\Email;

class EmailSupport
{
    public function address(): ?string
    {
        foreach ([config('email.sender_identity.contact'), config('formy.support_email')] as $address) {
            if (is_string($address) && filter_var(trim($address), FILTER_VALIDATE_EMAIL)) {
                return trim($address);
            }
        }

        return null;
    }

    public function templateReplyTo(?string $replyTo): ?string
    {
        return $replyTo ?: $this->address();
    }

    /**
     * @param  list<string>  $replyTo
     * @param  list<string>  $from
     * @return array{email: string, can_reply: bool}|null
     */
    public function footer(array $replyTo = [], array $from = [], ?string $mailer = null): ?array
    {
        $support = $this->address();
        $mailer ??= config('mail.default');

        if ($support === null || $mailer === 'custom_smtp') {
            return null;
        }

        // Laravel adds a global Reply-To to explicit recipients rather than
        // replacing it. Invite replies only when they reach support alone.
        $globalReplyTo = $this->globalAddress($mailer, 'reply_to');
        $destinations = array_merge($globalReplyTo === null ? [] : [$globalReplyTo], $replyTo);

        if ($destinations === []) {
            $globalFrom = $this->globalAddress($mailer, 'from');
            $destinations = $from ?: ($globalFrom === null ? [] : [$globalFrom]);
        }

        $destinations = array_values(array_unique(array_map(
            fn (string $address) => strtolower(trim($address)),
            $destinations,
        )));

        return [
            'email' => $support,
            'can_reply' => $destinations === [strtolower($support)],
        ];
    }

    private function globalAddress(string $mailer, string $type): ?string
    {
        $address = config('mail.mailers.'.$mailer.'.'.$type, config('mail.'.$type));

        return is_array($address) && is_string($address['address'] ?? null)
            ? $address['address']
            : null;
    }
}
