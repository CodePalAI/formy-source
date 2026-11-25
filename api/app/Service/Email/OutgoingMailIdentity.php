<?php

namespace App\Service\Email;

use App\Models\Email\EmailMessage;
use Illuminate\Support\Str;
use Symfony\Component\Mime\Email;

/**
 * Works out what a message about to leave the app actually *is*.
 *
 * Laravel tells us almost nothing at the transport boundary: `MessageSending`
 * carries a Symfony `Email` and the view data. The one useful thing in that
 * data is the originating class, which Laravel stamps as `__laravel_mailable`
 * or `__laravel_notification`, and from that everything else — category,
 * template key — is a lookup.
 */
class OutgoingMailIdentity
{
    public function __construct(
        public readonly ?string $originClass,
        public readonly string $category,
        public readonly ?string $templateKey,
        public readonly string $initiation = EmailMessage::INITIATION_PROACTIVE,
    ) {
    }

    public static function fromEventData(array $data): self
    {
        $class = $data['__laravel_mailable']
            ?? $data['__laravel_notification']
            ?? null;

        $class = is_string($class) && $class !== '' ? $class : null;

        return new self(
            originClass: $class,
            category: self::categoryFor($class),
            templateKey: self::templateKeyFor($class),
            initiation: self::initiationFor($class),
        );
    }

    /**
     * An unmapped class is treated as transactional on purpose. See the
     * reasoning on `default_category` in config/email.php: wrongly sending is
     * recoverable, wrongly blocking a password reset is not.
     */
    private static function categoryFor(?string $class): string
    {
        $default = config('email.default_category', EmailMessage::CATEGORY_TRANSACTIONAL);

        if ($class === null) {
            return $default;
        }

        return config('email.categories.' . $class, $default);
    }

    /**
     * Who decided this email should exist.
     *
     * The mirror image of the default above, and deliberately so. An unmapped
     * class defaults to `transactional` because wrongly blocking a password
     * reset is unrecoverable; it defaults to `proactive` because wrongly
     * exempting a nudge from the volume budget is how somebody ends up with
     * four emails in an hour. Each default is the cautious answer to its own
     * question, and they point in opposite directions.
     */
    private static function initiationFor(?string $class): string
    {
        $default = config('email.default_initiation', EmailMessage::INITIATION_PROACTIVE);
        $default = in_array($default, EmailMessage::INITIATIONS, true)
            ? $default
            : EmailMessage::INITIATION_PROACTIVE;

        if ($class === null) {
            return $default;
        }

        $mapped = config('email.initiations.' . $class);

        return in_array($mapped, EmailMessage::INITIATIONS, true) ? $mapped : $default;
    }

    private static function templateKeyFor(?string $class): ?string
    {
        if ($class === null) {
            return null;
        }

        $mapped = config('email.system_template_keys.' . $class);

        if (is_string($mapped) && $mapped !== '') {
            return $mapped;
        }

        return 'system.' . Str::kebab(class_basename($class));
    }

    /**
     * The address the message is *about*.
     *
     * A Mailable may carry several recipients; the ledger records one row per
     * message rather than one per address, so the first To wins and the rest
     * are kept in metadata. Engine-sent mail always has exactly one recipient,
     * so this only ever approximates for the pre-existing Mailables — where
     * "who was this sent to" is answered well enough by the full list.
     */
    public static function primaryRecipient(Email $message): ?string
    {
        foreach ([$message->getTo(), $message->getCc(), $message->getBcc()] as $addresses) {
            foreach ($addresses as $address) {
                $email = trim($address->getAddress());

                if ($email !== '') {
                    return $email;
                }
            }
        }

        return null;
    }

    public static function primaryRecipientName(Email $message): ?string
    {
        foreach ($message->getTo() as $address) {
            $name = trim($address->getName());

            if ($name !== '') {
                return $name;
            }
        }

        return null;
    }

    /**
     * @return array{to: list<string>, cc: list<string>, bcc: list<string>}
     */
    public static function allRecipients(Email $message): array
    {
        $map = static fn (array $addresses): array => array_values(array_filter(
            array_map(static fn ($address) => trim($address->getAddress()), $addresses),
            static fn (string $email) => $email !== '',
        ));

        return [
            'to' => $map($message->getTo()),
            'cc' => $map($message->getCc()),
            'bcc' => $map($message->getBcc()),
        ];
    }
}
