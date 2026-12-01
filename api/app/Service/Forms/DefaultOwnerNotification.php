<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\User;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Every new form emails its owner on each new response, from the start.
 *
 * For a small business the first "a customer filled my form" is the moment the
 * product proves itself, and a response nobody hears about is one that waits
 * in a dashboard nobody opened. So a form is created with one email
 * integration, addressed to its creator, that the owner can pause or delete on
 * the form's integrations tab like any other.
 *
 * Called from the paths where a person creates a form (the editor, imports,
 * a converted paper form), not from forms the product provisions on its own,
 * and only after the form's transaction has committed, so a notification can
 * never roll a new form back. Existing forms keep exactly the settings they
 * have. The
 * integration carries a marker in its data so the AI generator, which writes
 * its own owner notification, can replace this one instead of stacking a
 * second email on the same response. Editing the integration in the UI saves
 * the form's own fields and drops the marker, so from then on it is the
 * owner's and nothing replaces it.
 */
class DefaultOwnerNotification
{
    public const MARKER = 'formy_default_owner_notification';

    public function attach(Form $form, User $owner): ?FormIntegration
    {
        if (! config('formy.forms.default_owner_notification', true)) {
            return null;
        }

        if (! filled($owner->email)) {
            return null;
        }

        if (FormIntegration::where('form_id', $form->id)->where('integration_id', 'email')->exists()) {
            return null;
        }

        $settings = $this->settings($form, $owner);

        try {
            // The payload is built here, addressed only to the creator, so it
            // meets every plan's recipient rules by construction. The plan
            // gate still decides whether the form may email at all.
            FormIntegrationGate::assert($form, 'email');

            return FormIntegration::create([
                'form_id' => $form->id,
                'integration_id' => 'email',
                'status' => FormIntegration::STATUS_ACTIVE,
                'data' => $settings + [self::MARKER => true],
            ]);
        } catch (Throwable $e) {
            // A form is worth more than its notification: one the plan or the
            // address refuses is skipped, and the owner can add it by hand.
            Log::info('Skipped the default owner notification', [
                'form_id' => $form->id,
                'reason' => $e->getMessage(),
            ]);

            return null;
        }
    }

    /** Whether an integration is the untouched default this class created. */
    public static function isDefault(FormIntegration $integration): bool
    {
        $data = $integration->data;

        return $integration->integration_id === 'email'
            && (bool) (is_object($data) ? ($data->{self::MARKER} ?? false) : ($data[self::MARKER] ?? false));
    }

    /** @return array<string, mixed> */
    private function settings(Form $form, User $owner): array
    {
        $title = trim((string) $form->title) !== '' ? trim((string) $form->title) : trans('messages.default_owner_notification.untitled');

        return [
            'send_to' => $owner->email,
            'sender_name' => config('app.name'),
            'subject' => trans('messages.default_owner_notification.subject', ['title' => $title]),
            // The content is HTML and the title is the owner's own text.
            'email_content' => trans('messages.default_owner_notification.content', ['title' => e($title)]),
            'include_submission_data' => true,
            'include_hidden_fields_submission_data' => false,
            'reply_to' => null,
        ];
    }
}
