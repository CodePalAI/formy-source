<?php

namespace App\Service\AI\FormChat;

use App\Integrations\Handlers\EmailIntegration;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;

/**
 * Reads a form's existing notification emails into the shape the prompt lists
 * them in.
 *
 * Separate from the applier for one reason: the listing is built before the
 * model is called and the applier runs after it answered, and a single class
 * holding both would have to be constructed with a user it does not need in
 * order to answer a question about a form. Role is classified the same way in
 * both — the same way the delivery pipeline classifies it — so what the model
 * is shown and what the applier later edits cannot describe different rows.
 */
final class FormChatNotificationReader
{
    /**
     * @return array<string, array{status: string, send_to: string, subject: ?string, email_content: ?string}>
     */
    public static function current(?Form $form): array
    {
        if ($form === null || $form->id === null) {
            return [];
        }

        $notifications = [];

        $integrations = FormIntegration::where('form_id', $form->id)
            ->where('integration_id', 'email')
            ->orderBy('id')
            ->get();

        foreach ($integrations as $integration) {
            $data = (array) json_decode(json_encode($integration->data ?? []), true);
            $sendTo = (string) ($data['send_to'] ?? '');
            $role = self::roleFor($sendTo);

            if (isset($notifications[$role])) {
                continue;
            }

            $notifications[$role] = [
                'status' => (string) $integration->status,
                // Shown as the audience rather than the address. The owner's
                // own address in a prompt is one more string for a model to
                // reuse somewhere it was not asked to, and the listing exists
                // to answer "does one of these exist and what does it say" —
                // a question the address does not help with.
                'send_to' => $role === FormNotificationCatalog::ROLE_RESPONDENT
                    ? 'the answer to an email question in this form'
                    : self::describeRecipients($sendTo),
                'subject' => isset($data['subject']) ? (string) $data['subject'] : null,
                'email_content' => isset($data['email_content']) ? (string) $data['email_content'] : null,
            ];
        }

        return $notifications;
    }

    /**
     * Which audience a notification serves, read from how it is addressed.
     *
     * A recipient carrying a field mention resolves to whatever the respondent
     * typed; anything else is a fixed address, which in practice is the owner.
     * This is the same test `EmailIntegration` applies when it decides how to
     * resolve recipients at delivery time.
     */
    public static function roleFor(string $sendTo): string
    {
        return EmailIntegration::containsMention($sendTo)
            ? FormNotificationCatalog::ROLE_RESPONDENT
            : FormNotificationCatalog::ROLE_OWNER;
    }

    /** How many fixed addresses a notification goes to, without naming them. */
    private static function describeRecipients(string $sendTo): string
    {
        $count = count(array_filter(array_map(
            'trim',
            preg_split('/[\s,]+/', $sendTo) ?: [],
        )));

        return match (true) {
            $count <= 1 => 'the form owner',
            default => 'the form owner and ' . ($count - 1) . ' more address(es)',
        };
    }
}
