<?php

namespace App\Services\BatchFill;

use App\Integrations\Handlers\EmailIntegration;
use App\Models\Integration\FormIntegration;

/**
 * The one reading of "what kind of message does this integration send", used
 * both to tell the owner before a run what will go out and to hold back what
 * they switched off. Two readings would let the confirmation promise one
 * thing and the delivery do another.
 *
 * Only messages can be switched off for a run. Everything else a response
 * sets off (spreadsheets, webhooks, chat notifications, Morning) is part of
 * what the form does with every response, and is listed, not offered.
 */
final class BatchFillMessageKinds
{
    /** Email to fixed addresses: the owner and their team. */
    public const OWNER_EMAIL = 'owner_email';

    /**
     * Email to an address an answer holds, which is what "שליחת עותק מהטופס"
     * sets up. The same test EmailIntegration uses to tell its audience apart.
     */
    public const RESPONDENT_COPY = 'respondent_copy';

    public const SMS = 'sms';

    public const ALL = [self::OWNER_EMAIL, self::RESPONDENT_COPY, self::SMS];

    public static function kindOf(FormIntegration $integration): ?string
    {
        $data = (array) ($integration->data ?? []);

        return match ($integration->integration_id) {
            'email' => EmailIntegration::containsMention((string) ($data['send_to'] ?? ''))
                ? self::RESPONDENT_COPY
                : self::OWNER_EMAIL,
            'sms' => self::SMS,
            default => null,
        };
    }

    /**
     * Whether this response's delivery context holds this integration back.
     *
     * @param  array<string, mixed>  $deliveryContext
     */
    public static function suppressed(array $deliveryContext, FormIntegration $integration): bool
    {
        $suppress = $deliveryContext['batch_fill']['suppress'] ?? [];
        if (!is_array($suppress) || $suppress === []) {
            return false;
        }

        $kind = self::kindOf($integration);

        return $kind !== null && in_array($kind, $suppress, true);
    }

    /**
     * Field ids an email integration addresses through mentions.
     *
     * @return list<string>
     */
    public static function mentionedFieldIds(FormIntegration $integration): array
    {
        $data = (array) ($integration->data ?? []);
        $content = (string) ($data['send_to'] ?? '');
        if (preg_match_all('/mention-field-id\s*=\s*["\']([^"\']+)["\']/i', $content, $matches) < 1) {
            return [];
        }

        return array_values(array_unique($matches[1]));
    }
}
