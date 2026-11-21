<?php

namespace App\Service\AI\Prompts\Form;

use App\Integrations\Handlers\EmailIntegration;
use App\Models\Forms\Form;
use App\Models\User;
use Illuminate\Support\Arr;

/**
 * Formy: turns the notification copy the generator produced into ready-to-save
 * form integration payloads.
 *
 * The AI only ever writes the wording. Recipients, sender identity and delivery
 * settings are decided here, because `EmailIntegration::getValidationRules()`
 * constrains them by plan - on the free plan a form may have exactly one email
 * integration, addressed to the owner's own address, with no mentions. A
 * model-chosen recipient would therefore fail validation at best, and email an
 * uninvolved third party at worst.
 */
class FormNotificationBuilder
{
    /**
     * Mention markup the editor uses to interpolate a field's answer into a
     * recipient list. Mirrors `client/lib/forms/conditionFieldReference.js`.
     */
    private const MENTION_TEMPLATE = '<span mention="true" mention-field-id="%s" mention-field-name="%s" mention-fallback="" contenteditable="false" class="mention-item">%s</span>';

    /**
     * Build the integrations to create once the form has been saved.
     *
     * @param array $notifications the sanitized `notifications` block
     *
     * @return array<int, array{integration_id: string, status: string, settings: array}>
     */
    public static function build(array $notifications, Form $form, User $owner): array
    {
        $ownerNotification = self::ownerNotification($notifications, $owner);

        // A plan without advanced recipients allows exactly one email
        // integration per form, addressed to the owner. Keeping the owner
        // notification by name rather than by position means reordering the
        // two below cannot silently hand a free workspace the confirmation -
        // which it is not allowed to address, and so would deliver nothing.
        if (! self::supportsMultipleRecipients($form)) {
            return array_values(array_filter([$ownerNotification]));
        }

        return array_values(array_filter([
            $ownerNotification,
            self::respondentConfirmation($notifications, $form),
        ]));
    }

    private static function supportsMultipleRecipients(?Form $form): bool
    {
        return $form?->hasFeature('email_advanced_recipients') ?? false;
    }

    private static function ownerNotification(array $notifications, User $owner): ?array
    {
        $subject = Arr::get($notifications, 'owner_notification.subject');
        $content = Arr::get($notifications, 'owner_notification.email_content');

        if (! filled($subject) || ! filled($content)) {
            return null;
        }

        return self::emailIntegration([
            'send_to' => $owner->email,
            'sender_name' => config('app.name'),
            'subject' => $subject,
            'email_content' => $content,
            'include_submission_data' => true,
            'include_hidden_fields_submission_data' => true,
            'reply_to' => null,
        ]);
    }

    /**
     * A confirmation can only be addressed by interpolating the respondent's own
     * email answer, which needs both a real email field and a plan that permits
     * mention recipients.
     */
    private static function respondentConfirmation(array $notifications, Form $form): ?array
    {
        if (! self::supportsMultipleRecipients($form)) {
            return null;
        }

        $fieldId = Arr::get($notifications, 'respondent_confirmation.email_field_id');
        $subject = Arr::get($notifications, 'respondent_confirmation.subject');
        $content = Arr::get($notifications, 'respondent_confirmation.email_content');

        if (! filled($fieldId) || ! filled($subject) || ! filled($content)) {
            return null;
        }

        // Re-check against the saved form: the blueprint is client-supplied by
        // the time it comes back, so the field must be proven to exist here.
        $field = collect($form->properties ?? [])->firstWhere('id', $fieldId);

        // Sending to a non-email field would bounce for every respondent.
        if ($field === null || ($field['type'] ?? null) !== 'email') {
            return null;
        }

        return self::emailIntegration([
            'send_to' => self::mention($fieldId, $field['name'] ?? ''),
            'sender_name' => config('app.name'),
            'subject' => $subject,
            'email_content' => $content,
            // The respondent already knows what they typed, and echoing it back
            // would leak the answers to whoever else reads that inbox.
            'include_submission_data' => false,
            'include_hidden_fields_submission_data' => false,
            'reply_to' => null,
        ]);
    }

    private static function emailIntegration(array $settings): array
    {
        return [
            'integration_id' => 'email',
            'status' => 'active',
            'settings' => $settings,
        ];
    }

    /**
     * Recipient markup that resolves to a field's answer at delivery time.
     *
     * Public because the chat editor addresses a confirmation the same way, and
     * two copies of this markup would be two chances for one of them to stop
     * matching what `MentionParser` looks for.
     */
    public static function mention(string $fieldId, string $fieldName): string
    {
        $label = mb_strlen($fieldName) > 25
            ? mb_substr($fieldName, 0, 25) . '...'
            : $fieldName;

        return sprintf(
            self::MENTION_TEMPLATE,
            e($fieldId),
            e($fieldName),
            e($label)
        );
    }

    /**
     * Validation rule names the email integration enforces, exposed so callers
     * can confirm a built payload before persisting it.
     */
    public static function emailValidationRules(?Form $form): array
    {
        return $form === null ? [] : EmailIntegration::getValidationRules($form);
    }
}
