<?php

namespace App\Service\AI\FormChat;

use App\Service\AI\Prompts\Form\FormChatOperationSchemas;
use App\Service\AI\Prompts\Form\FormFieldSchemas;

/**
 * The field settings only the chat editor writes, checked the way the field
 * editor and the save validator check them.
 *
 * `FormFieldSchemas::FIELD_SETTINGS` offers them to the model, as the
 * `set_field_settings` operation; this is where an answer that uses them is
 * turned into an ordinary update of what the editor stores, and refused with a
 * reason when it cannot be stored. Each refusal names the actual
 * problem, because the alternative is the save validator rejecting the whole
 * form a turn later with nothing to say which setting did it:
 *
 *   - a field that remembers its value must stay visible, editable and single
 *     line (`RememberOnDevicePropertyValidator`), and a change that breaks one
 *     of those has to turn remembering off in the same update — the field
 *     editor does that by itself (`invalidRememberOnDevice`), the chat says so;
 *   - an input mask is a pattern of 9, a, * and ? (`InputMaskOptions.vue`,
 *     `TypePropertyValidator`), on a single-line field without hidden input;
 *   - a phone field's countries are the selector's ISO codes, and "only
 *     Israel" arrives as `allowed_countries` and is stored as everything else.
 */
final class FormChatFieldSettings
{
    public const REMEMBER_NOT_ELIGIBLE = 'remember_not_eligible';

    public const INVALID_INPUT_MASK = 'invalid_input_mask';

    public const NOT_APPLICABLE = 'field_setting_not_applicable';

    /** The zone the field editor stamps when a time is first asked for. */
    public const DEFAULT_TIMEZONE = 'Asia/Jerusalem';

    /** `InputMaskOptions.vue`'s allowed characters, and the save validator's. */
    private const MASK_PATTERN = '/^[9a*().\s\-?]*$/';

    private const MASK_MAX_LENGTH = 255;

    private const REMEMBERABLE_TYPES = ['text', 'email', 'phone_number', 'select'];

    private static ?array $countryCodes = null;

    /**
     * Turn each `set_field_settings` operation into the update it means, so
     * the one path that applies updates — refs, locks, sanitizing, final
     * validation — applies these too.
     *
     * A setting the owner did not ask about is null in the operation and is
     * left out; one they asked to clear arrives as "" or [] and is passed on
     * for `normalizeRequest()` to clear. When the same answer also updates
     * that field — turning hidden input off so a mask can go on — the two are
     * one update, which is what lets a change and the change it depends on
     * land together.
     *
     * @param  array<int, mixed>  $operations
     * @param  array<string, array>  $blocksByRef
     * @return array<int, mixed>
     */
    public static function foldIntoUpdates(array $operations, array $blocksByRef): array
    {
        // The operation each field's settings land in: an update or add the
        // answer already has for it, or the first settings operation for it.
        $target = [];
        foreach ($operations as $index => $operation) {
            if (! is_array($operation)) {
                continue;
            }
            if (($operation['action'] ?? null) === FormChatOperationSchemas::ACTION_UPDATE
                && is_string($operation['ref'] ?? null) && ! isset($target[$operation['ref']])) {
                $target[$operation['ref']] = $index;
            }
            // A field added in the same answer is addressed by the ref the
            // answer gave it, which is how "add a phone field, Israeli numbers
            // only" is one turn rather than two.
            $addedRef = $operation['block']['core']['ref'] ?? $operation['block']['ref'] ?? null;
            if (($operation['action'] ?? null) === FormChatOperationSchemas::ACTION_ADD && is_string($addedRef)
                && $addedRef !== '' && ! isset($blocksByRef[$addedRef]) && ! isset($target[$addedRef])) {
                $target[$addedRef] = $index;
            }
        }

        // Keys are kept, gaps and all: every later step reads an outcome's
        // `operation_index` against the answer's own list, and renumbering
        // here would hand an imported question's receipt to its neighbour.
        foreach (array_keys($operations) as $index) {
            $operation = $operations[$index] ?? null;
            if (! is_array($operation) || ($operation['action'] ?? null) !== FormChatOperationSchemas::ACTION_SET_FIELD_SETTINGS) {
                continue;
            }

            $ref = is_string($operation['ref'] ?? null) ? $operation['ref'] : '';
            $settings = [];
            foreach (array_keys(FormFieldSchemas::FIELD_SETTINGS) as $key) {
                if (array_key_exists($key, $operation) && $operation[$key] !== null) {
                    $settings[$key] = $operation[$key];
                }
            }

            $into = $target[$ref] ?? null;
            if ($into !== null && $into !== $index && is_array($operations[$into]['block'] ?? null)) {
                $operations[$into]['block'] = array_replace($operations[$into]['block'], $settings);
                if (($operations[$into]['action'] ?? null) === FormChatOperationSchemas::ACTION_UPDATE) {
                    $operations[$into]['changed_keys'] = array_values(array_unique(array_merge(
                        is_array($operations[$into]['changed_keys'] ?? null) ? $operations[$into]['changed_keys'] : [],
                        array_keys($settings),
                    )));
                }
                unset($operations[$index]);

                continue;
            }

            $operations[$index] = [
                'action' => FormChatOperationSchemas::ACTION_UPDATE,
                'ref' => $ref,
                'changed_keys' => array_keys($settings),
                'block' => ['type' => $blocksByRef[$ref]['type'] ?? null] + $settings,
            ];
            // A second settings operation for the same field lands here too,
            // rather than standing beside this one as a conflicting update.
            $target[$ref] = $index;
        }

        return $operations;
    }

    /**
     * Turn the model's request into the keys the editor stores, before the
     * payload is sanitized, so what is compared afterwards is like for like.
     *
     * @param  array<string, mixed>  $payload  a flattened block payload
     * @param  list<string>|null  $keys  the update's `changed_keys`, or null for an add
     * @return array{payload: array<string, mixed>, keys: list<string>|null, reason: ?string}
     */
    public static function normalizeRequest(array $payload, ?array $keys): array
    {
        $type = is_string($payload['type'] ?? null) ? $payload['type'] : '';
        // An add carries every key, null where the model had nothing to say;
        // an update means only the keys it names.
        $wants = static fn (string $key): bool => array_key_exists($key, $payload)
            && ($keys === null ? $payload[$key] !== null : in_array($key, $keys, true));
        $reason = null;

        if ($type === 'phone_number' && $wants('allowed_countries')) {
            if ($keys !== null && in_array('unavailable_countries', $keys, true)) {
                $reason = 'invalid_setting';
            }

            $allowed = self::codes($payload['allowed_countries']);
            if ($allowed === null) {
                $reason = 'invalid_setting';
            } else {
                $payload['unavailable_countries'] = $allowed === []
                    ? null
                    : array_values(array_diff(self::countryCodes(), $allowed));
            }

            if ($keys !== null) {
                $keys = array_values(array_unique(array_map(
                    static fn (string $key): string => $key === 'allowed_countries' ? 'unavailable_countries' : $key,
                    $keys,
                )));
            }
        } elseif ($type === 'phone_number' && $wants('unavailable_countries')) {
            $excluded = self::codes($payload['unavailable_countries']);
            if ($excluded === null) {
                $reason = 'invalid_setting';
            } else {
                $payload['unavailable_countries'] = $excluded === [] ? null : $excluded;
            }
        }
        // Never stored, whichever form the answer took.
        unset($payload['allowed_countries']);

        if ($type === 'text' && $wants('input_mask') && is_string($payload['input_mask'])
            && trim($payload['input_mask']) === '') {
            $payload['input_mask'] = null;
        }

        return ['payload' => $payload, 'keys' => $keys, 'reason' => $reason];
    }

    /**
     * Why the block the turn would leave behind cannot be stored, or null.
     *
     * Judged on the finished block, so a remembered field the same update
     * hides is caught as surely as a remember switched on for a hidden one.
     * Only problems this update introduced count: a block that was already
     * out of step is the owner's to fix, not a reason to refuse an unrelated
     * edit to it.
     *
     * @param  array<string, mixed>  $block  the block as it would be stored
     * @param  array<string, mixed>|null  $existing  the block before the turn, null for an add
     * @param  list<string>|null  $keys  the update's `changed_keys`, or null for an add
     */
    public static function rejection(array $block, ?array $existing, ?array $keys): ?string
    {
        $touched = static fn (string $key): bool => $keys === null || in_array($key, $keys, true);

        $mask = $block['input_mask'] ?? null;
        if ($mask !== null && $touched('input_mask')) {
            if (! self::validMask($mask) || ($block['type'] ?? null) !== 'text') {
                return self::INVALID_INPUT_MASK;
            }
            if (! self::masksEnabled()) {
                return 'capability_unavailable';
            }
        }

        // Stored but inert: the country list belongs to the selector a plain
        // text box does not have, and a time format to a field with no time.
        // The field editor hides both controls in those states, so reporting
        // either as applied would describe a change the respondent never sees.
        if ($touched('unavailable_countries') && ($block['type'] ?? null) === 'phone_number'
            && ! empty($block['unavailable_countries']) && ! empty($block['use_simple_text_input'])) {
            return self::NOT_APPLICABLE;
        }
        if ($touched('time_format') && ($block['type'] ?? null) === 'date' && ($block['time_format'] ?? null) !== null
            && empty($block['with_time']) && empty($block['time_only'])) {
            return self::NOT_APPLICABLE;
        }

        if (($block['remember_on_device'] ?? false) === true && ! self::canRemember($block)
            && ($existing === null || ($existing['remember_on_device'] ?? false) !== true || self::canRemember($existing))) {
            return self::REMEMBER_NOT_ELIGIBLE;
        }

        return null;
    }

    /**
     * What the field editor sets alongside a change, set here too: a field
     * asked to collect a time gets the zone the editor stamps when its own
     * time switch is turned on. Nothing reads the zone at runtime today; it is
     * kept so a time field built in the chat matches one built by hand.
     *
     * @param  array<string, mixed>  $block
     * @return array<string, mixed>
     */
    public static function withEditorDefaults(array $block): array
    {
        if (($block['type'] ?? null) === 'date'
            && (($block['with_time'] ?? false) === true || ($block['time_only'] ?? false) === true)
            && blank($block['timezone'] ?? null)) {
            $block['timezone'] = self::DEFAULT_TIMEZONE;
        }

        return $block;
    }

    /**
     * Whether a block may remember its value on the respondent's device —
     * `RememberOnDevicePropertyValidator`'s rule, and `canRememberField()`'s.
     *
     * @param  array<string, mixed>  $block
     */
    public static function canRemember(array $block): bool
    {
        $type = $block['type'] ?? null;

        return in_array($type, self::REMEMBERABLE_TYPES, true)
            && ($type !== 'text' || empty($block['multi_lines']))
            && empty($block['secret_input'])
            && empty($block['generates_uuid'])
            && empty($block['generates_auto_increment_id'])
            && empty($block['hidden'])
            && empty($block['disabled'])
            && ($block['pdf_display_mode'] ?? null) !== 'pdf_only';
    }

    public static function validMask(mixed $mask): bool
    {
        return is_string($mask)
            && trim($mask) !== ''
            && mb_strlen($mask) <= self::MASK_MAX_LENGTH
            && preg_match(self::MASK_PATTERN, $mask) === 1
            // A pattern of separators alone masks nothing and accepts nothing.
            && preg_match('/[9a*]/', $mask) === 1;
    }

    /**
     * The countries a phone field allows, for the listing: the short way to
     * read a list that excludes almost everything.
     *
     * @param  array<string, mixed>  $block
     * @return array{allowed_countries?: list<string>, unavailable_countries?: list<string>}
     */
    public static function countriesForListing(array $block): array
    {
        $excluded = self::codes($block['unavailable_countries'] ?? null);
        if ($excluded === null || $excluded === []) {
            return [];
        }

        $allowed = array_values(array_diff(self::countryCodes(), $excluded));

        return count($allowed) < count($excluded)
            ? ['allowed_countries' => $allowed]
            : ['unavailable_countries' => $excluded];
    }

    /**
     * Every country the phone selector lists, in its order.
     *
     * @return list<string>
     */
    public static function countryCodes(): array
    {
        if (self::$countryCodes !== null) {
            return self::$countryCodes;
        }

        $path = dirname(__DIR__, 4) . '/resources/data/country_codes.json';
        $decoded = is_file($path) ? json_decode((string) file_get_contents($path), true) : null;
        $codes = [];
        foreach (is_array($decoded) ? $decoded : [] as $country) {
            if (is_array($country) && is_string($country['code'] ?? null)) {
                $codes[] = $country['code'];
            }
        }

        return self::$countryCodes = array_values(array_unique($codes));
    }

    /**
     * A list of known country codes in the selector's order, an empty list for
     * "none", or null when the value is not a list of them.
     *
     * @return list<string>|null
     */
    private static function codes(mixed $value): ?array
    {
        if ($value === null) {
            return [];
        }
        if (! is_array($value) || ! array_is_list($value)) {
            return null;
        }

        $known = array_flip(self::countryCodes());
        $codes = [];
        foreach ($value as $code) {
            $code = is_string($code) ? strtoupper(trim($code)) : null;
            if ($code === null || ! isset($known[$code])) {
                return null;
            }
            $codes[$code] = true;
        }

        return array_values(array_intersect(self::countryCodes(), array_keys($codes)));
    }

    private static function masksEnabled(): bool
    {
        return app()->bound('config') ? (bool) config('formy.upstream_v2.input_masks', false) : true;
    }
}
