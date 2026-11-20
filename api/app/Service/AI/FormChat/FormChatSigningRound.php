<?php

namespace App\Service\AI\FormChat;

use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\User;
use App\Models\Workspace;
use App\Service\AI\Prompts\Form\FormChatOperationSchemas;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;
use App\Service\Plans\PlanPolicy;
use App\Services\Evidence\Admission\UseAllowlist;
use App\Services\Signature\SignatureStamps;

/**
 * A signing round the owner asked for in the chat, turned into a change they
 * confirm.
 *
 * "After the client signs, I sign too", "and a copy to the office" — the
 * round is the paid core of the product, and setting it up by hand means a
 * settings tab, a section and a builder most owners have never opened. The
 * assistant now writes the round, but never applies it: a round decides who
 * receives every future response and who is asked to sign, so the owner sees
 * exactly who and in what order, and confirms. Nothing is saved until they
 * press the button, and then through the builder's own endpoint, with its
 * validation, its plan checks and its revision check.
 *
 * The model names the round as it should be after the change — every step,
 * in order — and marks the steps it keeps from the current round, so the
 * settings the chat does not describe (reminders, an email code, a phone
 * channel) stay as the owner set them. Addresses come only from the owner's
 * own words, the rule notifications follow: an address the model worked out
 * from a name or a domain is refused even when it would have been right.
 *
 * Nothing here touches the database: the job reads the round into
 * {@see context()}, and this turns an answer into a proposal or a refusal.
 */
final class FormChatSigningRound
{
    public const ACTION = FormChatOperationSchemas::ACTION_SET_SIGNING_ROUND;

    /** Where the current round rides inside the generation params. */
    public const PARAM_CONTEXT = 'signing_round';

    public const FEATURE = 'signing_flows';

    /**
     * Participants one round is saved with, whatever the plan
     * (`UpdateSigningStepsRequest`: `steps` max:20).
     */
    public const MAX_PARTICIPANTS = 20;

    public const FORM_NOT_SAVED = 'signing_form_not_saved';
    public const STEP_LIMIT = 'signing_step_limit';
    public const TOO_MANY_STEPS = 'signing_too_many_steps';
    public const UNKNOWN_STEP = 'signing_unknown_step';
    public const NO_RECIPIENT = 'signing_no_recipient';
    public const INVALID_EMAIL = 'signing_invalid_email';
    public const UNVOUCHED = 'unvouched_recipient';
    public const UNKNOWN_FIELD = 'signing_unknown_field';
    public const FIELD_NOT_SAVED = 'signing_field_not_saved';
    public const FIELD_NOT_EMAIL = 'signing_field_not_email';
    public const NEEDS_ACTIONABLE = 'signing_needs_actionable';
    public const DOCUMENT_UNSUPPORTED = 'signing_document_unsupported';
    public const PARALLEL = 'signing_round_parallel';
    public const UNCHANGED = 'signing_round_unchanged';

    /** Every reason a requested round can be refused for. */
    public const REASONS = [
        self::FORM_NOT_SAVED, self::STEP_LIMIT, self::TOO_MANY_STEPS, self::UNKNOWN_STEP,
        self::NO_RECIPIENT, self::INVALID_EMAIL, self::UNVOUCHED, self::UNKNOWN_FIELD,
        self::FIELD_NOT_SAVED, self::FIELD_NOT_EMAIL, self::NEEDS_ACTIONABLE,
        self::DOCUMENT_UNSUPPORTED, self::PARALLEL, self::UNCHANGED,
    ];

    /** The settings a step is compared on, and written with. */
    private const STEP_KEYS = [
        'id', 'routing_order', 'action', 'assignment_mode', 'assigned_email', 'assigned_name',
        'assigned_field_id', 'assigned_locale', 'delivery_channel', 'assigned_phone',
        'assigned_phone_field_id', 'label', 'can_request_changes', 'require_identity_verification',
        'is_optional', 'stamp', 'reminder_after_hours', 'expires_after_hours',
    ];

    private const TEXT_LIMIT = 120;

    /**
     * What the job knows about the form's round: whether there is a saved
     * form to hang one on, what the round is now, what the plan allows, and
     * the address "me" stands for.
     *
     * @return array<string, mixed>
     */
    public static function context(?Form $form, ?Workspace $workspace, ?User $user): array
    {
        if ($form === null) {
            return ['saved' => false];
        }

        $settings = is_array($form->signing_flow_settings) ? $form->signing_flow_settings : [];

        return [
            'saved' => true,
            'form_id' => $form->id,
            'revision' => (int) $form->definition_revision,
            'enabled' => (bool) $form->signing_flow_enabled,
            'notify_respondent' => ($settings['notify_respondent'] ?? true) === true,
            'start_conditions' => $settings['start_conditions'] ?? null,
            'steps' => $form->signingSteps()
                ->orderBy('routing_order')
                ->orderBy('id')
                ->get()
                ->map(fn (FormSigningStep $step): array => $step->toConfigurationArray())
                ->values()
                ->all(),
            'max_steps' => $workspace !== null ? PlanPolicy::maxSigningSteps($workspace) : null,
            'upgrade_caps' => $workspace !== null ? self::upgradeCaps(PlanPolicy::tierForWorkspace($workspace)) : [],
            'document_supported' => ! app(UseAllowlist::class)->isBlocked((string) $form->signing_document_type),
            'owner_email' => is_string($user?->email) && $user->email !== '' ? $user->email : null,
        ];
    }

    /**
     * The round as the prompt shows it: each step under the key the answer
     * keeps it by, with who it goes to.
     *
     * @param  array<string, array<string, mixed>> $blocksByRef the editor's blocks, by ref
     */
    public static function promptListing(array $params, array $blocksByRef): string
    {
        $context = self::contextFrom($params);
        if (! $context['saved']) {
            return 'The form has never been saved, so it has no signing round, and none can be set up until it is.';
        }

        $refById = [];
        foreach ($blocksByRef as $ref => $block) {
            if (is_scalar($block['id'] ?? null)) {
                $refById[(string) $block['id']] = $ref;
            }
        }

        $lines = [];
        $steps = $context['steps'];
        $lines[] = $steps === []
            ? 'No signing round: no steps.'
            : 'Signing round ' . ($context['enabled'] ? 'ON' : 'OFF (kept, not running)') . ', ' . count($steps)
                . ' step(s), one after another, after the respondent:';
        foreach (array_values($steps) as $position => $step) {
            $lines[] = '- s' . ($position + 1) . ': ' . $step['action'] . ' — ' . self::describeRecipient($step, $context, $refById)
                . (filled($step['label'] ?? null) ? ' — step title "' . self::clean($step['label']) . '"' : '')
                . (($step['is_optional'] ?? false) === true ? ' — optional: skipped when that answer is left blank' : '')
                . (self::stampOf($step) !== SignatureStamps::MODE_OFF ? ' — asks for a company stamp under the signature (' . self::stampOf($step) . ')' : '');
        }

        $max = $context['max_steps'];
        $lines[] = 'Participants this plan allows in one round: ' . ($max === null
            ? 'up to ' . self::MAX_PARTICIPANTS
            : min($max, self::MAX_PARTICIPANTS)) . ' (the respondent is not counted).';
        if (! $context['document_supported']) {
            $lines[] = 'The form is declared a will or inheritance document: a round cannot be switched on and no step may sign.';
        }

        return implode("\n", $lines);
    }

    /**
     * Turn the answer's `set_signing_round` into a proposal the owner
     * confirms, or into the reason it cannot be one.
     *
     * @param  mixed                                $formOperations the answer's `form_operations`
     * @param  array<string, array<string, mixed>>  $blocksByRef    the editor's blocks, by the refs the model was shown
     * @param  array<int, mixed>                    $operations     this turn's block operations, to recognise a field it adds
     * @param  array<string, mixed>|null            $published      the saved form, or null when it never was
     * @return array{proposals: list<array<string, mixed>>, outcomes: list<array<string, mixed>>}
     */
    public static function propose(mixed $formOperations, array $params, array $blocksByRef, array $operations, ?array $published): array
    {
        $result = ['proposals' => [], 'outcomes' => []];
        if (! is_array($formOperations)) {
            return $result;
        }

        $requested = [];
        foreach (array_values($formOperations) as $index => $operation) {
            if (is_array($operation) && ($operation['action'] ?? null) === self::ACTION) {
                $requested[$index] = $operation;
            }
        }
        if ($requested === []) {
            return $result;
        }

        $index = array_key_first($requested);
        $operation = $requested[$index];
        // One round per answer. A second is the same decision asked twice,
        // which the owner cannot answer coherently.
        foreach (array_slice(array_keys($requested), 1) as $extra) {
            $result['outcomes'][] = self::outcome($extra, 'rejected', 'conflicting_operations');
        }

        $built = self::build($operation, $params, $blocksByRef, $operations, $published);
        if (isset($built['reason'])) {
            $result['outcomes'][] = self::outcome($index, $built['status'] ?? 'rejected', $built['reason'], $built['field'] ?? null, $built['value'] ?? null);

            return $result;
        }

        $result['proposals'][] = $built['proposal'];

        return $result;
    }

    /**
     * @return array{proposal: array<string, mixed>}|array{reason: string, status?: string, field?: ?string, value?: ?string}
     */
    private static function build(array $operation, array $params, array $blocksByRef, array $operations, ?array $published): array
    {
        $context = self::contextFrom($params);
        if (! $context['saved']) {
            return ['reason' => self::FORM_NOT_SAVED];
        }
        if (! GeneratedFormCapabilities::fromParams($params)->allowsFeature(self::FEATURE)) {
            return ['reason' => 'capability_unavailable'];
        }

        $current = array_values($context['steps']);
        $orders = array_map(static fn (array $step): int => (int) ($step['routing_order'] ?? 0), $current);
        // Steps the API placed side by side. The chat writes a round one step
        // after another, so rewriting this one would quietly turn people who
        // sign at the same time into a queue.
        if (count($orders) !== count(array_unique($orders))) {
            return ['reason' => self::PARALLEL];
        }

        $requested = is_array($operation['steps'] ?? null) ? array_values($operation['steps']) : null;
        if ($requested === null || ! is_bool($operation['enabled'] ?? null)) {
            return ['reason' => 'invalid_operation'];
        }
        // The plan's cap when it is the tighter one, so an owner on three
        // participants is not told about twenty.
        $max = $context['max_steps'];
        if ($max !== null && $max < self::MAX_PARTICIPANTS && count($requested) > $max) {
            return ['reason' => self::STEP_LIMIT, 'value' => (string) $max, 'field' => self::tierFor(count($requested), $context['upgrade_caps'])];
        }
        if (count($requested) > self::MAX_PARTICIPANTS) {
            return ['reason' => self::TOO_MANY_STEPS, 'value' => (string) self::MAX_PARTICIPANTS];
        }

        $byKey = [];
        foreach ($current as $position => $step) {
            $byKey['s' . ($position + 1)] = $step;
        }
        $known = self::knownAddresses($current, $context['owner_email']);
        $owner = FormChatOwnerWords::fromParams($params);
        $saved = self::fieldsById($published['properties'] ?? []);
        $added = self::addedRefs($operations);
        $kept = [];
        $steps = [];

        foreach ($requested as $position => $raw) {
            if (! is_array($raw) || ! in_array($raw['action'] ?? null, FormSigningStep::ACTIONS, true)) {
                return ['reason' => 'invalid_operation'];
            }

            $key = self::stepKey($raw['keep'] ?? null);
            $previous = null;
            if ($key !== null) {
                if (! isset($byKey[$key]) || isset($kept[$key])) {
                    return ['reason' => self::UNKNOWN_STEP, 'value' => $key];
                }
                $previous = $byKey[$key];
                $kept[$key] = true;
            }

            $recipient = self::recipient($raw, $previous, $context, $owner, $known, $blocksByRef, $saved, $added, $operations);
            if (isset($recipient['reason'])) {
                return $recipient;
            }
            // Someone already in the round, written out again rather than
            // kept by key, is still the same step: recreating it would drop
            // their reminders, their channel and their email code.
            if ($previous === null) {
                $match = self::sameRecipient($byKey, $kept, $recipient);
                if ($match !== null) {
                    $previous = $byKey[$match];
                    $kept[$match] = true;
                    $recipient = ['changed' => false];
                }
            }

            $step = $previous ?? self::blankStep();
            $step['routing_order'] = $position + 1;
            $step['action'] = $raw['action'];
            // A company stamp under the signature ("חתימה וחותמת") is asked of
            // a sign step only. Null keeps what a kept step has; a new step
            // starts without one.
            $step['stamp'] = in_array($raw['stamp'] ?? null, SignatureStamps::MODES, true)
                ? $raw['stamp']
                : ($step['stamp'] ?? SignatureStamps::MODE_OFF);
            $step['stamp'] = self::stampOf($step);
            $name = self::clean($raw['name'] ?? null);
            if ($recipient['changed']) {
                // A new person. What belonged to the old one — their phone,
                // their channel, their language — must not follow the step to
                // someone else: a WhatsApp invitation would go to the previous
                // recipient's number. Nor may the old one's "optional": a
                // step the owner never marked must never be skipped.
                $step = array_replace($step, [
                    'assignment_mode' => $recipient['mode'],
                    'assigned_email' => $recipient['email'],
                    'assigned_field_id' => $recipient['field_id'],
                    'assigned_name' => $name,
                    'assigned_locale' => null,
                    'delivery_channel' => FormSigningStep::CHANNEL_EMAIL,
                    'assigned_phone' => null,
                    'assigned_phone_field_id' => null,
                    'is_optional' => false,
                ]);
            } elseif ($name !== null) {
                $step['assigned_name'] = $name;
            }
            $label = self::clean($raw['label'] ?? null);
            if ($label !== null) {
                $step['label'] = $label;
            }

            $steps[] = $step;
        }

        $enabled = $steps !== [] && $operation['enabled'];
        if ($operation['enabled'] && ! self::hasActionable($steps)) {
            return ['reason' => self::NEEDS_ACTIONABLE];
        }
        $signs = in_array(FormSigningStep::ACTION_SIGN, array_column($steps, 'action'), true);
        if (! $context['document_supported'] && ($enabled || $signs)) {
            return ['reason' => self::DOCUMENT_UNSUPPORTED];
        }

        if ($enabled === $context['enabled'] && self::comparable($steps) === self::comparable($current)) {
            return ['reason' => self::UNCHANGED, 'status' => 'no_change'];
        }

        $display = self::displayContext($blocksByRef, $saved, $context['owner_email']);

        return ['proposal' => [
            'action' => self::ACTION,
            'form_id' => $context['form_id'],
            // The round this was prepared against. The owner's confirmation
            // writes only if the round is still exactly this, so a round
            // changed in the builder meanwhile is never overwritten.
            'basis' => [
                'revision' => $context['revision'],
                'enabled' => $context['enabled'],
                'notify_respondent' => $context['notify_respondent'],
                'start_conditions' => $context['start_conditions'],
                'steps' => $current,
            ],
            'enabled' => $enabled,
            'notify_respondent' => $context['notify_respondent'],
            'start_conditions' => $context['start_conditions'],
            'steps' => array_map(
                static fn (array $step): array => array_replace(
                    array_intersect_key($step, array_flip(self::STEP_KEYS)),
                    ['display' => self::display($step, $display)],
                ),
                $steps,
            ),
            'removed' => array_values(array_map(
                static fn (array $step): array => self::display($step, $display),
                array_filter($byKey, static fn (string $key): bool => ! isset($kept[$key]), ARRAY_FILTER_USE_KEY),
            )),
            // Whether a response routed through this round becomes a signed
            // document, which is what the plan's quota counts.
            'metered' => $enabled && $signs,
        ]];
    }

    /**
     * Who one step goes to: the person it already has, the owner, an address
     * the owner wrote, or the answer to a saved email question.
     *
     * @return array{changed: bool, mode?: string, email?: ?string, field_id?: ?string}|array{reason: string, field?: ?string, value?: ?string}
     */
    private static function recipient(
        array $raw,
        ?array $previous,
        array $context,
        FormChatOwnerWords $owner,
        array $known,
        array $blocksByRef,
        array $saved,
        array $added,
        array $operations,
    ): array {
        $me = ($raw['me'] ?? false) === true;
        $email = is_string($raw['email'] ?? null) ? trim($raw['email']) : '';
        $fieldRef = is_scalar($raw['email_field'] ?? null) ? ltrim(trim((string) $raw['email_field']), '@') : '';

        if ((int) $me + (int) ($email !== '') + (int) ($fieldRef !== '') > 1) {
            return ['reason' => 'invalid_operation'];
        }

        if ($me) {
            $email = (string) ($context['owner_email'] ?? '');
            if ($email === '') {
                return ['reason' => self::NO_RECIPIENT];
            }
        }

        if ($email !== '') {
            if (mb_strlen($email) > 255 || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
                return ['reason' => self::INVALID_EMAIL, 'value' => mb_substr($email, 0, 200)];
            }
            if (! $me && ! isset($known[mb_strtolower($email)]) && ! $owner->wroteEmail($email)) {
                return ['reason' => self::UNVOUCHED, 'value' => mb_substr($email, 0, 200)];
            }
            $unchanged = $previous !== null
                && ($previous['assignment_mode'] ?? null) === FormSigningStep::ASSIGNMENT_FIXED
                && mb_strtolower((string) ($previous['assigned_email'] ?? '')) === mb_strtolower($email);

            return $unchanged
                ? ['changed' => false]
                : ['changed' => true, 'mode' => FormSigningStep::ASSIGNMENT_FIXED, 'email' => $email, 'field_id' => null];
        }

        if ($fieldRef !== '') {
            $block = $blocksByRef[$fieldRef] ?? null;
            if ($block === null) {
                return isset($added[$fieldRef])
                    ? ['reason' => self::FIELD_NOT_SAVED, 'field' => $added[$fieldRef]]
                    : ['reason' => self::UNKNOWN_FIELD];
            }

            $id = (string) $block['id'];
            $name = self::fieldName($block);
            $savedBlock = $saved[$id] ?? null;
            if (($savedBlock['type'] ?? null) !== 'email') {
                $becomesEmail = ($block['type'] ?? null) === 'email' || self::updatesToEmail($operations, $fieldRef);

                return ['reason' => $becomesEmail ? self::FIELD_NOT_SAVED : self::FIELD_NOT_EMAIL, 'field' => $name];
            }

            $unchanged = $previous !== null
                && ($previous['assignment_mode'] ?? null) === FormSigningStep::ASSIGNMENT_FROM_FIELD
                && (string) ($previous['assigned_field_id'] ?? '') === $id;

            return $unchanged
                ? ['changed' => false]
                : ['changed' => true, 'mode' => FormSigningStep::ASSIGNMENT_FROM_FIELD, 'email' => null, 'field_id' => $id];
        }

        // Nobody named: a kept step keeps its person, a new one has none.
        return $previous !== null ? ['changed' => false] : ['reason' => self::NO_RECIPIENT];
    }

    /**
     * The params' round, with every key the rest of this class reads.
     *
     * @return array<string, mixed>
     */
    private static function contextFrom(array $params): array
    {
        $context = is_array($params[self::PARAM_CONTEXT] ?? null) ? $params[self::PARAM_CONTEXT] : [];
        $saved = ($context['saved'] ?? false) === true && is_int($context['form_id'] ?? null);

        return [
            'saved' => $saved,
            'form_id' => $saved ? $context['form_id'] : null,
            'revision' => is_int($context['revision'] ?? null) ? $context['revision'] : 1,
            'enabled' => ($context['enabled'] ?? false) === true,
            'notify_respondent' => ($context['notify_respondent'] ?? true) === true,
            'start_conditions' => is_array($context['start_conditions'] ?? null) ? $context['start_conditions'] : null,
            'steps' => array_values(array_filter(
                is_array($context['steps'] ?? null) ? $context['steps'] : [],
                'is_array',
            )),
            'max_steps' => is_int($context['max_steps'] ?? null) ? $context['max_steps'] : null,
            'upgrade_caps' => array_values(array_filter(
                is_array($context['upgrade_caps'] ?? null) ? $context['upgrade_caps'] : [],
                static fn (mixed $entry): bool => is_array($entry) && is_string($entry['tier'] ?? null),
            )),
            'document_supported' => ($context['document_supported'] ?? true) !== false,
            'owner_email' => is_string($context['owner_email'] ?? null) && $context['owner_email'] !== '' ? $context['owner_email'] : null,
        ];
    }

    /**
     * The plans above `$tier`, in order, with the participants each allows
     * in one round (null for no cap of its own).
     *
     * @return list<array{tier: string, cap: ?int}>
     */
    public static function upgradeCaps(string $tier): array
    {
        $order = (array) config('plans.tier_order', []);
        $above = array_slice($order, (int) array_search($tier, $order, true) + 1);

        return array_values(array_map(static function (string $next): array {
            $cap = config("plans.tiers.{$next}.limits.max_signing_steps");

            return ['tier' => $next, 'cap' => $cap === null ? null : (int) $cap];
        }, array_filter($above, 'is_string')));
    }

    /** The first plan that allows `$count` participants, or null when none is known. */
    private static function tierFor(int $count, array $caps): ?string
    {
        foreach ($caps as $entry) {
            if ($entry['cap'] === null || $count <= $entry['cap']) {
                return $entry['tier'];
            }
        }

        return null;
    }

    /** A new step, as the builder's "הוספת שלב" makes one. */
    private static function blankStep(): array
    {
        return [
            'id' => null,
            'routing_order' => 1,
            'action' => FormSigningStep::ACTION_APPROVE,
            'assignment_mode' => FormSigningStep::ASSIGNMENT_FIXED,
            'assigned_email' => null,
            'assigned_name' => null,
            'assigned_field_id' => null,
            'assigned_locale' => null,
            'delivery_channel' => FormSigningStep::CHANNEL_EMAIL,
            'assigned_phone' => null,
            'assigned_phone_field_id' => null,
            'label' => null,
            'can_request_changes' => true,
            'require_identity_verification' => false,
            'is_optional' => false,
            'stamp' => SignatureStamps::MODE_OFF,
            'reminder_after_hours' => null,
            'expires_after_hours' => null,
        ];
    }

    /** The stamp a step asks for: only a sign step asks for one. */
    private static function stampOf(array $step): string
    {
        return ($step['action'] ?? null) === FormSigningStep::ACTION_SIGN
            ? SignatureStamps::normalizeMode($step['stamp'] ?? null)
            : SignatureStamps::MODE_OFF;
    }

    /** Addresses that need no vouching: the round's own, and the owner's. */
    private static function knownAddresses(array $steps, ?string $ownerEmail): array
    {
        $known = [];
        foreach ($steps as $step) {
            if (is_string($step['assigned_email'] ?? null) && $step['assigned_email'] !== '') {
                $known[mb_strtolower($step['assigned_email'])] = true;
            }
        }
        if ($ownerEmail !== null) {
            $known[mb_strtolower($ownerEmail)] = true;
        }

        return $known;
    }

    /** The key of an unkept current step that goes to the same person, if any. */
    private static function sameRecipient(array $byKey, array $kept, array $recipient): ?string
    {
        foreach ($byKey as $key => $step) {
            if (isset($kept[$key]) || ($step['assignment_mode'] ?? null) !== $recipient['mode']) {
                continue;
            }
            $same = $recipient['mode'] === FormSigningStep::ASSIGNMENT_FROM_FIELD
                ? (string) ($step['assigned_field_id'] ?? '') === (string) $recipient['field_id']
                : mb_strtolower((string) ($step['assigned_email'] ?? '')) === mb_strtolower((string) $recipient['email']);
            if ($same) {
                return $key;
            }
        }

        return null;
    }

    private static function hasActionable(array $steps): bool
    {
        foreach ($steps as $step) {
            if ($step['action'] !== FormSigningStep::ACTION_CC) {
                return true;
            }
        }

        return false;
    }

    /**
     * The round reduced to what the owner could tell apart: an empty name is
     * no name, and an address differs from another only in its letters.
     */
    private static function comparable(array $steps): array
    {
        return array_map(static function (array $step): array {
            $row = [];
            // Compared in order, not by number: a round stored as 1, 3 is the
            // same round as 1, 2.
            foreach (array_diff(self::STEP_KEYS, ['routing_order']) as $key) {
                $value = $step[$key] ?? null;
                $row[$key] = $value === '' ? null : $value;
            }
            $row['assigned_email'] = is_string($row['assigned_email']) ? mb_strtolower($row['assigned_email']) : null;
            $row['can_request_changes'] = (bool) $row['can_request_changes'];
            $row['require_identity_verification'] = (bool) $row['require_identity_verification'];
            $row['is_optional'] = (bool) $row['is_optional']
                && $row['assignment_mode'] === FormSigningStep::ASSIGNMENT_FROM_FIELD;
            $row['stamp'] = self::stampOf($step);

            return $row;
        }, array_values($steps));
    }

    /** @return array{fields: array<string, string>, owner: ?string} */
    private static function displayContext(array $blocksByRef, array $saved, ?string $ownerEmail): array
    {
        $fields = [];
        foreach ($saved as $id => $block) {
            $fields[$id] = self::fieldName($block);
        }
        foreach ($blocksByRef as $block) {
            if (is_scalar($block['id'] ?? null) && ! isset($fields[(string) $block['id']])) {
                $fields[(string) $block['id']] = self::fieldName($block);
            }
        }

        return ['fields' => $fields, 'owner' => $ownerEmail !== null ? mb_strtolower($ownerEmail) : null];
    }

    /**
     * What the card shows for one step: who, never more than the owner
     * already knows — an address they wrote, a question in their form.
     *
     * @return array{action: string, label: ?string, name: ?string, email: ?string, field: ?string, me: bool, respondent: bool, optional: bool, stamp: bool}
     */
    private static function display(array $step, array $context): array
    {
        $fromField = ($step['assignment_mode'] ?? null) === FormSigningStep::ASSIGNMENT_FROM_FIELD;
        $email = ! $fromField && is_string($step['assigned_email'] ?? null) && $step['assigned_email'] !== ''
            ? $step['assigned_email']
            : null;

        return [
            'action' => (string) $step['action'],
            'label' => self::clean($step['label'] ?? null),
            'name' => self::clean($step['assigned_name'] ?? null),
            'email' => $email,
            'field' => $fromField ? ($context['fields'][(string) ($step['assigned_field_id'] ?? '')] ?? '') : null,
            'me' => $email !== null && $context['owner'] !== null && mb_strtolower($email) === $context['owner'],
            'respondent' => ($step['assignment_mode'] ?? null) === FormSigningStep::ASSIGNMENT_RECIPIENT,
            'optional' => $fromField && ($step['is_optional'] ?? false) === true,
            'stamp' => self::stampOf($step) !== SignatureStamps::MODE_OFF,
        ];
    }

    private static function describeRecipient(array $step, array $context, array $refById): string
    {
        $mode = $step['assignment_mode'] ?? null;
        $name = self::clean($step['assigned_name'] ?? null);
        $named = $name !== null ? $name . ' ' : '';

        if ($mode === FormSigningStep::ASSIGNMENT_FROM_FIELD) {
            $id = (string) ($step['assigned_field_id'] ?? '');

            return $named . 'the address answered in ' . (isset($refById[$id]) ? $refById[$id] : 'a question no longer in the form');
        }
        if ($mode === FormSigningStep::ASSIGNMENT_RECIPIENT) {
            return 'whoever the form was sent to';
        }

        $email = (string) ($step['assigned_email'] ?? '');
        $own = $context['owner_email'] !== null && mb_strtolower($email) === mb_strtolower($context['owner_email']);

        return $named . '<' . $email . '>' . ($own ? ' (the owner\'s own address)' : '')
            . (in_array($step['delivery_channel'] ?? null, FormSigningStep::PHONE_CHANNELS, true) ? ', by ' . $step['delivery_channel'] . ' too' : '');
    }

    private static function stepKey(mixed $value): ?string
    {
        if (! is_scalar($value)) {
            return null;
        }
        $key = mb_strtolower(ltrim(trim((string) $value), '@'));

        return $key === '' ? null : $key;
    }

    /** @return array<string, string> ref => name, for the blocks this turn adds */
    private static function addedRefs(array $operations): array
    {
        $added = [];
        foreach ($operations as $operation) {
            if (! is_array($operation) || ($operation['action'] ?? null) !== FormChatOperationSchemas::ACTION_ADD
                || ! is_array($operation['block'] ?? null)) {
                continue;
            }
            $core = is_array($operation['block']['core'] ?? null) ? $operation['block']['core'] : $operation['block'];
            $ref = is_scalar($core['ref'] ?? null) ? ltrim(trim((string) $core['ref']), '@') : '';
            if ($ref !== '') {
                $added[$ref] = self::fieldName($core);
            }
        }

        return $added;
    }

    private static function updatesToEmail(array $operations, string $ref): bool
    {
        foreach ($operations as $operation) {
            if (is_array($operation) && ($operation['action'] ?? null) === FormChatOperationSchemas::ACTION_UPDATE
                && ltrim((string) ($operation['ref'] ?? ''), '@') === $ref
                && ($operation['block']['type'] ?? null) === 'email') {
                return true;
            }
        }

        return false;
    }

    /** @return array<string, array<string, mixed>> */
    private static function fieldsById(mixed $properties): array
    {
        $byId = [];
        foreach (is_array($properties) ? $properties : [] as $property) {
            if (is_array($property) && is_scalar($property['id'] ?? null) && (string) $property['id'] !== '') {
                $byId[(string) $property['id']] = $property;
            }
        }

        return $byId;
    }

    private static function fieldName(array $block): string
    {
        return self::clean($block['name'] ?? null) ?? '';
    }

    private static function clean(mixed $value): ?string
    {
        if (! is_string($value)) {
            return null;
        }
        $value = preg_replace('/[\p{Cc}\p{Cf}]+/u', ' ', $value) ?? '';
        $value = trim(preg_replace('/\s+/u', ' ', $value) ?? '');

        return $value === '' ? null : mb_substr($value, 0, self::TEXT_LIMIT);
    }

    private static function outcome(int $index, string $status, ?string $reason, ?string $field = null, ?string $value = null): array
    {
        return array_filter([
            'operation_index' => $index,
            'action' => self::ACTION,
            'ref' => null,
            'status' => $status,
            'reason' => $reason,
            'id' => null,
            'name' => '',
            'changed_keys' => [],
            'field' => $field,
            'value' => $value,
        ], static fn (mixed $item, string $key): bool => ! in_array($key, ['field', 'value'], true) || $item !== null, ARRAY_FILTER_USE_BOTH);
    }
}
