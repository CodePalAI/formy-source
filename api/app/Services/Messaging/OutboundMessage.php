<?php

namespace App\Services\Messaging;

/**
 * One message, ready to hand to a transport.
 *
 * Carries the resolved PhoneNumber rather than a raw string so a driver
 * cannot accidentally dial something that was never validated: by the time a
 * message exists, the number has already been through PhoneNumber::parse().
 */
final class OutboundMessage
{
    public const CHANNEL_SMS = 'sms';
    public const CHANNEL_WHATSAPP = 'whatsapp';
    public const PURPOSE_INVITATION = 'signing_invitation';
    public const PURPOSE_AUTHENTICATION = 'signer_identity';
    public const PURPOSE_FORM_NOTIFICATION = 'form_notification';
    /**
     * Formy writing to its own account holder: the WhatsApp welcome. A
     * platform message, so no workspace pays for it or is asked to allow it;
     * see MessageDispatcher::sendAccountWelcome().
     */
    public const PURPOSE_ACCOUNT_WELCOME = 'account_welcome';

    public const CHANNELS = [
        self::CHANNEL_SMS,
        self::CHANNEL_WHATSAPP,
    ];

    /**
     * @param array<string,string> $templateVariables ordered WhatsApp template
     *                                                substitutions, keyed "1", "2", …
     * @param array<string,mixed>  $context           logging/correlation only, never sent
     */
    public function __construct(
        public readonly PhoneNumber $to,
        public readonly string $channel,
        public readonly string $body,
        public readonly ?string $templateSid = null,
        public readonly array $templateVariables = [],
        public readonly array $context = [],
        public readonly ?MetaTemplate $metaTemplate = null,
        public readonly string $purpose = self::PURPOSE_INVITATION,
        public readonly ?\DateTimeImmutable $expiresAt = null,
        public readonly ?string $correlationId = null,
    ) {
    }

    public function withCorrelationId(string $id): self
    {
        return new self(
            to: $this->to,
            channel: $this->channel,
            body: $this->body,
            templateSid: $this->templateSid,
            templateVariables: $this->templateVariables,
            context: $this->context,
            metaTemplate: $this->metaTemplate,
            purpose: $this->purpose,
            expiresAt: $this->expiresAt,
            correlationId: $id,
        );
    }

    public static function isChannel(?string $channel): bool
    {
        return $channel !== null && in_array($channel, self::CHANNELS, true);
    }
}
