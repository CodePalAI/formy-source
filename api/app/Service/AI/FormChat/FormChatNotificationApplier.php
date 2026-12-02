<?php

namespace App\Service\AI\FormChat;

use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\User;
use App\Service\AI\Prompts\Form\FormNotificationBuilder;
use App\Service\Forms\FormIntegrationGate;
use App\Service\Forms\FormDefinitionOperations;

/**
 * Carries out the notification work a chat turn resolved, against the form's
 * real integration rows.
 *
 * Everything else a chat turn produces is a patch the client merges into an
 * unsaved form and can undo in one click. This cannot be: a notification is a
 * database row with its own endpoint, its own plan gate and its own delivery
 * pipeline, and none of that is reachable from the editor's undo stack.
 *
 * Two consequences are deliberate rather than incidental.
 *
 * The assistant never deletes a notification. Pausing keeps the wording the
 * owner wrote, stops the delivery they asked to stop, and is undone by the next
 * sentence — which is everything deleting would have achieved, minus the part
 * that cannot be taken back.
 *
 * And a notification is found by what it does, not by a marker we wrote on it.
 * The owner's copy is the one addressed to fixed addresses; the respondent's is
 * the one addressed by interpolating an answer. That distinction already
 * decides how `EmailIntegration` resolves recipients, so a notification set up
 * by hand in the sidebar is recognised by the assistant exactly as one it
 * created itself — which is what keeps "change the subject line" from quietly
 * producing a second notification alongside the first.
 */
final class FormChatNotificationApplier
{
    public function __construct(
        private readonly Form $form,
        private readonly User $owner,
    ) {
    }

    /**
     * Schema key => the column of the integration payload it writes to.
     *
     * Recipients are absent because they are not a straight copy: the acting
     * user's own address is always part of `send_to`, so the two are resolved
     * together, above.
     */
    private const STORED_KEYS = [
        'subject' => 'subject',
        'email_content' => 'email_content',
        'include_submission_data' => 'include_submission_data',
        'include_hidden_fields_submission_data' => 'include_hidden_fields_submission_data',
        'attach_pdf' => 'attach_pdf',
        'link_edit_submission' => 'link_edit_submission',
        'reply_to_field' => 'reply_to',
    ];

    /**
     * @param  array<int, array> $intents from `FormChatNotificationEditor::resolve()`
     * @return array{changes: array<int, array>, outcomes: array<int, array>}
     */
    public function apply(array $intents): array
    {
        if ($intents === []) {
            return ['changes' => [], 'outcomes' => []];
        }

        return app(FormDefinitionOperations::class)->withLiveForm(
            $this->owner, $this->form,
            fn (Form $locked) => (new self($locked, $this->owner))->applyLocked($intents),
            'manageIntegrations',
        );
    }

    private function applyLocked(array $intents): array
    {
        $existing = $this->existingByRole();
        $changes = [];
        $outcomes = [];

        foreach (self::ordered($intents) as $intent) {
            foreach ($this->applyOne($intent, $existing) as $outcome) {
                $outcomes[] = $outcome;

                if ($outcome['status'] === 'applied') {
                    $changes[] = [
                        'type' => FormChatEditor::CHANGE_NOTIFICATIONS,
                        'id' => $outcome['id'],
                        'name' => $outcome['action'],
                        'field_type' => null,
                        'changed_keys' => $outcome['changed_keys'],
                    ];
                }
            }
        }

        return ['changes' => $changes, 'outcomes' => $outcomes];
    }

    /**
     * Configure before pause or resume, whatever order the answer listed them.
     *
     * "Set it back up and start sending again" is one request, and the two
     * halves of it are order-dependent in a way the model has no reason to get
     * right: resuming a notification that the same turn is about to create
     * finds nothing to resume and reports it missing. Sorting here makes the
     * pair work either way round, and does not change the meaning of any
     * single-intent turn.
     *
     * The order within each group is preserved, so operation indexes still read
     * in the order the owner's request was decomposed.
     *
     * @param  array<int, array> $intents
     * @return array<int, array>
     */
    private static function ordered(array $intents): array
    {
        $configure = array_filter($intents, static fn (array $intent): bool => $intent['mode'] === 'configure');
        $switch = array_filter($intents, static fn (array $intent): bool => $intent['mode'] !== 'configure');

        return array_merge(array_values($configure), array_values($switch));
    }

    /**
     * @param  array<string, ?FormIntegration> $existing by reference, so a row created by one
     *         intent is the row the next one updates
     * @return array<int, array>
     */
    private function applyOne(array $intent, array &$existing): array
    {
        $index = $intent['operation_index'];
        $action = $intent['action'];

        try {
            FormIntegrationGate::assert($this->form, 'email');
        } catch (\Throwable $e) {
            return [self::outcome($index, $action, 'rejected', 'capability_unavailable')];
        }

        return $intent['mode'] === 'configure'
            ? $this->configure($intent, $existing)
            : $this->switchStatus($intent, $existing);
    }

    /**
     * @param  array<string, ?FormIntegration> $existing
     * @return array<int, array>
     */
    private function configure(array $intent, array &$existing): array
    {
        $index = $intent['operation_index'];
        $action = $intent['action'];
        $role = $intent['roles'][0];
        $current = $existing[$role] ?? null;
        $data = $current === null ? [] : (array) json_decode(json_encode($current->data ?? []), true);

        $resolved = $this->resolveData($role, $intent['settings'], $data);

        if ($resolved === null) {
            return [self::outcome($index, $action, 'rejected', 'incomplete_notification')];
        }

        [$data, $changedKeys] = $resolved;

        $outcomes = [];

        if ($changedKeys === []) {
            $outcomes[] = self::outcome($index, $action, 'no_change', null, $current?->id);
        } else {
            if ($current === null) {
                $current = FormIntegration::create([
                    'form_id' => $this->form->id,
                    'integration_id' => 'email',
                    'status' => FormIntegration::STATUS_ACTIVE,
                    'data' => $data,
                    'logic' => [],
                ]);
                $existing[$role] = $current;
            } else {
                $current->data = $data;
                $current->save();
            }

            $outcomes[] = array_replace(
                self::outcome($index, $action, 'applied', null, $current->id),
                ['changed_keys' => $changedKeys],
            );
        }

        foreach ($intent['refused'] as $reason => $keys) {
            $outcomes[] = array_replace(
                self::outcome($index, $action, 'rejected', $reason, $current?->id),
                ['changed_keys' => $keys],
            );
        }

        return $outcomes;
    }

    /**
     * Merge one notification's requested settings over what it already holds.
     *
     * Returns null when the result would not be a sendable email: no
     * recipients, no subject or no body. That is only reachable for a
     * notification being created — an existing one already has all three, and
     * the turn can only have changed some of them.
     *
     * The keys it reports back are the ones the assistant was asked about, not
     * the stored columns they land in. `recipients` is one word in the summary
     * the owner reads; `send_to`, and the three defaults a brand-new row also
     * acquires, are not things they asked for and not things worth listing.
     *
     * @param  array<string, mixed> $settings
     * @param  array<string, mixed> $data the row's current payload, or [] for a new one
     * @return array{0: array<string, mixed>, 1: array<int, string>}|null
     */
    private function resolveData(string $role, array $settings, array $data): ?array
    {
        $next = $data === [] ? self::defaults($role) : $data;
        $changed = [];

        $address = $role === FormNotificationCatalog::ROLE_RESPONDENT
            ? $this->respondentAddress($settings, $data)
            : $this->ownerAddress($settings, $data);

        if (($data['send_to'] ?? null) !== $address) {
            $next['send_to'] = $address;
            $changed[] = $role === FormNotificationCatalog::ROLE_RESPONDENT ? 'email_field' : 'recipients';
        }

        foreach (self::STORED_KEYS as $key => $column) {
            if (! array_key_exists($key, $settings)) {
                continue;
            }

            $value = $key === 'reply_to_field' && $settings[$key] !== null
                ? FormNotificationBuilder::mention($settings[$key], $this->blockName($settings[$key]))
                : $settings[$key];

            if (($data[$column] ?? null) === $value) {
                continue;
            }

            $next[$column] = $value;
            $changed[] = $key;
        }

        // "Email me when someone submits" is a complete request, and a turn
        // that carries it will often carry no wording at all. Falling back to
        // the same copy the editor's own Add-notification button writes turns
        // that into a working notification the owner can reword later, instead
        // of a refusal they cannot act on because nothing told them what was
        // missing. Only a new row can reach this: an existing one has both.
        if ($data === []) {
            foreach ($this->fallbackCopy($role) as $column => $value) {
                $next[$column] ??= null;

                if (! filled($next[$column])) {
                    $next[$column] = $value;
                }
            }
        }

        if (! filled($next['send_to'] ?? null) || ! filled($next['subject'] ?? null) || ! filled($next['email_content'] ?? null)) {
            return null;
        }

        // A row that did not exist is a change even when every value in it
        // matches a default, because the owner had no notification before this
        // turn and has one now.
        if ($data === [] && $changed === []) {
            $changed[] = 'subject';
        }

        return [$next, $changed];
    }

    /**
     * Who the owner's copy goes to.
     *
     * The acting user's own address is always in the list, and always first.
     * Extra addresses were proved against the owner's own words upstream, and
     * are only offered at all on a plan that permits more than one recipient —
     * so a workspace that cannot have them cannot reach this branch with any.
     *
     * An operation that said nothing about recipients leaves the existing list
     * alone. Rewriting it to the acting user would quietly drop a colleague a
     * teammate had added, on a turn that only asked to reword the subject.
     *
     * @param array<string, mixed> $settings
     * @param array<string, mixed> $data
     */
    private function ownerAddress(array $settings, array $data): string
    {
        if (! array_key_exists('recipients', $settings)) {
            return (string) ($data['send_to'] ?? $this->owner->email);
        }

        $addresses = [$this->owner->email];

        foreach ($settings['recipients'] as $address) {
            if (mb_strtolower($address) !== mb_strtolower($this->owner->email)) {
                $addresses[] = $address;
            }
        }

        return implode("\n", $addresses);
    }

    /**
     * Who the confirmation goes to: whoever filled in the named email question.
     *
     * @param array<string, mixed> $settings
     * @param array<string, mixed> $data
     */
    private function respondentAddress(array $settings, array $data): string
    {
        if (! array_key_exists('email_field', $settings)) {
            return (string) ($data['send_to'] ?? '');
        }

        return FormNotificationBuilder::mention(
            $settings['email_field'],
            $this->blockName($settings['email_field']),
        );
    }

    /**
     * @param  array<string, ?FormIntegration> $existing
     * @return array<int, array>
     */
    private function switchStatus(array $intent, array &$existing): array
    {
        $index = $intent['operation_index'];
        $action = $intent['action'];
        $target = $intent['mode'] === 'pause'
            ? FormIntegration::STATUS_INACTIVE
            : FormIntegration::STATUS_ACTIVE;

        $touched = [];
        $missing = [];

        foreach ($intent['roles'] as $role) {
            $integration = $existing[$role] ?? null;

            if ($integration === null) {
                $missing[] = $role;

                continue;
            }

            if ($integration->status === $target) {
                continue;
            }

            $integration->status = $target;
            $integration->save();
            $touched[] = $role;
        }

        $outcomes = [];

        if ($touched !== []) {
            $outcomes[] = array_replace(
                self::outcome($index, $action, 'applied', null),
                ['changed_keys' => $touched],
            );
        }

        // Only reported when nothing at all happened. "Stop all notifications"
        // on a form that has only the owner's copy did what was asked, and
        // naming the confirmation that was never set up would read as a failure.
        if ($touched === [] && $missing !== []) {
            $outcomes[] = array_replace(
                self::outcome($index, $action, 'rejected', 'notification_missing'),
                ['changed_keys' => $missing],
            );
        }

        return $outcomes === []
            ? [self::outcome($index, $action, 'no_change', null)]
            : $outcomes;
    }

    /**
     * The form's email notifications, one per audience.
     *
     * Ordered oldest first so a form carrying two fixed-address notifications —
     * possible on a plan that allows several — resolves to the one that has
     * been receiving submissions, not to whichever row the database happened to
     * return first.
     *
     * @return array<string, ?FormIntegration>
     */
    private function existingByRole(): array
    {
        $roles = [
            FormNotificationCatalog::ROLE_OWNER => null,
            FormNotificationCatalog::ROLE_RESPONDENT => null,
        ];

        $integrations = FormIntegration::where('form_id', $this->form->id)
            ->where('integration_id', 'email')
            ->orderBy('id')
            ->get();

        foreach ($integrations as $integration) {
            $role = FormChatNotificationReader::roleFor((string) ($integration->data->send_to ?? ''));

            $roles[$role] ??= $integration;
        }

        return $roles;
    }

    /**
     * The name of a block, for the label inside a recipient mention.
     *
     * Read from the form as it is saved. A block added in the same turn is not
     * there yet, and its label falls back to empty — which the mention markup
     * tolerates, and which the editor rewrites the first time the owner opens
     * the notification.
     */
    private function blockName(string $id): string
    {
        foreach ($this->form->properties ?? [] as $block) {
            if (is_array($block) && ($block['id'] ?? null) === $id) {
                return (string) ($block['name'] ?? '');
            }
        }

        return '';
    }

    /**
     * What a notification this assistant creates starts out as.
     *
     * Mirrors the defaults the editor's own sidebar applies, so a notification
     * the assistant set up and one the owner set up by hand are the same kind
     * of object — with one deliberate difference: the respondent's copy does
     * not echo their answers back. They already know what they typed, and that
     * inbox is not necessarily theirs alone.
     *
     * @return array<string, mixed>
     */
    /**
     * The wording a brand-new notification gets when the turn supplied none.
     *
     * Deliberately the product's own copy rather than something written here:
     * it is the same text the owner would have got by adding the notification
     * by hand, it is translated, and it names the form so the email is legible
     * on its own. The assistant's own wording always wins when it wrote any.
     *
     * @return array<string, string>
     */
    private function fallbackCopy(string $role): array
    {
        $prefix = $role === FormNotificationCatalog::ROLE_RESPONDENT ? 'respondent' : 'owner';
        $title = (string) $this->form->title;

        return [
            'subject' => trans("messages.ai_form_chat.{$prefix}_notification_subject", ['formName' => $title]),
            // The content is HTML and the title is the owner's own text.
            'email_content' => trans("messages.ai_form_chat.{$prefix}_notification_content", ['formName' => e($title)]),
        ];
    }

    private static function defaults(string $role): array
    {
        $respondent = $role === FormNotificationCatalog::ROLE_RESPONDENT;

        return [
            'sender_name' => config('app.name'),
            'sender_email' => null,
            'reply_to' => null,
            'include_submission_data' => ! $respondent,
            'include_hidden_fields_submission_data' => false,
            'attach_pdf' => false,
            'embed_uploaded_images' => false,
            'link_edit_submission' => false,
        ];
    }

    private static function outcome(int $index, string $action, string $status, ?string $reason, mixed $id = null): array
    {
        return array_replace(
            FormChatNotificationEditor::outcome($index, $action, $status, $reason),
            ['id' => $id === null ? null : (string) $id],
        );
    }
}
