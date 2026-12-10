<?php

namespace App\Service\AI\FormChat;

use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;
use App\Service\AI\Prompts\Form\SignerVerificationPreference;

/**
 * Applies the form-level settings a chat turn asked to change.
 *
 * The block editor next door answers a hard question — how to change a list of
 * questions without disturbing the answers already keyed to it. This class
 * answers an easier one, and its whole job is to answer it strictly: a settings
 * value is either a legal member of a small declared domain or it is refused
 * and reported. Nothing is coerced into range, because a colour quietly
 * rounded to the nearest legal value is a change the owner did not ask for and
 * will not think to look for.
 *
 * It produces a *patch*, never a saved form. The client merges it into the form
 * on screen inside the same undo step as the turn's block edits, so one click
 * puts back everything a message changed — the questions and the branding
 * together, which is the only version of undo an owner can reason about.
 *
 * Refusals are loud on purpose. A turn that asked for five settings and could
 * keep four reports the fifth by name, with a reason, rather than applying what
 * it could and describing the rest as done.
 */
final class FormChatSettingsEditor
{
    /**
     * The two clearing values, re-exported so every existing reader of this
     * class keeps working. Their reasoning lives with the coercer that acts on
     * them.
     */
    public const CLEAR_TEXT = FormChatValueCoercer::CLEAR_TEXT;

    public const CLEAR_NUMBER = FormChatValueCoercer::CLEAR_NUMBER;

    /** A link setting holding an address the owner never wrote in this conversation. */
    public const UNVOUCHED_URL = 'unvouched_url';

    /**
     * Resolve a turn's settings operations against the form as it stands.
     *
     * @param  array<string, mixed> $current    the form's settings now, as the editor holds them
     * @param  mixed                $operations the answer's `settings_operations`
     * @param  array<string, mixed> $params     generation params, carrying the plan entitlements
     * @return array{settings: array<string, mixed>, changes: array<int, array>, outcomes: array<int, array>}
     */
    public function apply(array $current, mixed $operations, array $params = []): array
    {
        if (! is_array($operations) || $operations === []) {
            return ['settings' => [], 'changes' => [], 'outcomes' => []];
        }

        $capabilities = GeneratedFormCapabilities::fromParams($params);
        $patch = [];
        $changes = [];
        $outcomes = [];

        foreach (array_values($operations) as $index => $operation) {
            foreach ($this->applyOne($operation, $index, $current, $patch, $capabilities, $params['author_prompt'] ?? '', FormChatOwnerWords::fromParams($params)) as $outcome) {
                $outcomes[] = $outcome;

                if ($outcome['status'] === 'applied') {
                    $changes[] = [
                        'type' => FormChatEditor::CHANGE_SETTINGS,
                        'id' => null,
                        'name' => $outcome['action'],
                        'field_type' => null,
                        'changed_keys' => $outcome['changed_keys'],
                    ];
                }
            }
        }

        return ['settings' => $patch, 'changes' => $changes, 'outcomes' => $outcomes];
    }

    /**
     * One operation, as a list of outcomes.
     *
     * A list rather than a single entry because an operation can half-succeed:
     * "make it gold, hide the credit line" on an account without the paid
     * branding feature changes the colour and cannot hide the credit. Folding
     * that into one `applied` outcome would report the refusal nowhere the
     * status contract can see it, and the turn would be summarised as a clean
     * success. Two outcomes make it `partial`, which is what it is.
     *
     * @param  array<string, mixed> $patch accumulated across operations, by reference
     * @return array<int, array>
     */
    private function applyOne(
        mixed $operation,
        int $index,
        array $current,
        array &$patch,
        GeneratedFormCapabilities $capabilities,
        string $authorPrompt,
        FormChatOwnerWords $ownerWords,
    ): array {
        if (! is_array($operation)) {
            return [self::outcome($index, '', 'rejected', 'invalid_operation')];
        }

        $action = is_string($operation['action'] ?? null) ? $operation['action'] : '';
        $descriptors = FormSettingsCatalog::spec()[$action] ?? null;

        if ($descriptors === null) {
            return [self::outcome($index, $action, 'rejected', 'unknown_action')];
        }

        $applied = [];
        $refused = [];

        foreach ($descriptors as $key => $descriptor) {
            // Absent and null are the same instruction: leave this setting as
            // the owner set it. The schema makes every key present, so absence
            // only happens on a hand-written operation.
            if (! array_key_exists($key, $operation) || $operation[$key] === null) {
                continue;
            }

            if (isset($descriptor['feature']) && ! $capabilities->allowsFeature($descriptor['feature'])) {
                $refused['capability_unavailable'][] = $key;

                continue;
            }

            $value = self::coerce($operation[$key], $descriptor);

            if ($value === false) {
                $refused['invalid_setting'][] = $key;

                continue;
            }

            [$container, $target] = FormSettingsCatalog::target($key, $descriptor);
            $resolved = $value[0];

            // A respondent is sent to this address after submitting, so it
            // must be one the owner typed. A scanned document or a pasted page
            // can ask the model for anything; it cannot make the owner type it.
            if (($descriptor['owner_words'] ?? false) && is_string($resolved)
                && ! $ownerWords->wroteUrl($resolved)) {
                $refused[self::UNVOUCHED_URL][] = $key;

                continue;
            }

            if ($key === SignerVerificationPreference::SETTING
                && SignerVerificationPreference::requested($authorPrompt) !== $resolved) {
                $refused['otp_explicit_request_required'][] = $key;

                continue;
            }

            if (self::alreadyHolds($current, $patch, $container, $target, $resolved)) {
                continue;
            }

            if ($container === null) {
                $patch[$target] = $resolved;
            } else {
                $patch[$container] = array_merge($patch[$container] ?? [], [$target => $resolved]);
            }

            $applied[] = $key;
        }

        $outcomes = [];

        if ($applied !== []) {
            $outcomes[] = array_replace(
                self::outcome($index, $action, 'applied', null),
                ['changed_keys' => $applied],
            );
        }

        foreach ($refused as $reason => $keys) {
            $outcomes[] = array_replace(
                self::outcome($index, $action, 'rejected', $reason),
                ['changed_keys' => $keys],
            );
        }

        return $outcomes === []
            ? [self::outcome($index, $action, 'no_change', null)]
            : $outcomes;
    }

    /**
     * Whether the form already holds this value, counting anything an earlier
     * operation in the same turn has already put in the patch.
     *
     * Re-sending a value the form already has is not an edit. Counting it as
     * one would register an undo step that restores the state it is already in,
     * and report a change the owner cannot see anywhere on their form.
     */
    private static function alreadyHolds(array $current, array $patch, ?string $container, string $target, mixed $value): bool
    {
        $existing = $container === null
            ? ($patch[$target] ?? $current[$target] ?? null)
            : ($patch[$container][$target] ?? $current[$container][$target] ?? null);

        return FormChatResult::same($existing, $value);
    }

    /**
     * Validate one value against its descriptor.
     *
     * @return array{0: mixed}|false
     */
    private static function coerce(mixed $value, array $descriptor): array|false
    {
        return FormChatValueCoercer::coerce($value, $descriptor);
    }

    private static function outcome(int $index, string $action, string $status, ?string $reason): array
    {
        return [
            'operation_index' => $index,
            'action' => $action,
            'ref' => null,
            'status' => $status,
            'reason' => $reason,
            'id' => null,
            'name' => $action,
            'changed_keys' => [],
        ];
    }
}
