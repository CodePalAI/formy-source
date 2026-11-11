<?php

namespace App\Service\Forms;

use App\Rules\InputMaskRule;
use App\Rules\NoPaymentCardNumberRule;
use App\Rules\ValidUrl;
use App\Service\Integrations\Sms\SmsIntegrationSettings;
use Carbon\CarbonImmutable;
use libphonenumber\NumberParseException;
use libphonenumber\PhoneNumberFormat;
use libphonenumber\PhoneNumberUtil;

/**
 * One field's value for a personal prefill link: read against the saved field
 * the way the public form will read it and the server will accept it, or
 * refused with the reason.
 *
 * A link is a promise that the form opens with this answer in place and can
 * then be sent. A value the field cannot hold breaks that promise in the worst
 * place — in front of the client: a choice the field does not offer stays in
 * the field and blocks submission, a number written as "13,000 ₪" fails the
 * numeric rule, a phone number without its country is read as nothing at all.
 * So every value is coerced into the exact shape the share tab would have
 * produced for it, and anything that cannot be coerced unambiguously is
 * refused rather than guessed. A refusal costs the owner one sentence; a wrong
 * link costs them a client who could not sign.
 *
 * The URL shapes are the ones `docs/features/prefill-and-field-ids.mdx`
 * documents: the value itself for text, numbers, email and phone; the option's
 * exact label for a choice; `<id>[]` repeated for several choices; `true` or
 * `false` for a checkbox; `YYYY-MM-DD` for a date and the date, time and offset
 * together for a date with a time.
 */
final class PrefillLinkValue
{
    /** The product's own calendar. A date the owner names is a date in Israel. */
    public const TIMEZONE = 'Asia/Jerusalem';

    public const UNSUPPORTED = 'link_unsupported_field';

    public const INVALID_VALUE = 'link_invalid_value';

    public const INVALID_OPTION = 'link_invalid_option';

    public const AMBIGUOUS_OPTION = 'link_ambiguous_option';

    public const CARD_NUMBER = 'link_card_number';

    /**
     * The longest free answer a choice field that accepts typing will take.
     * Mirrors `SubmissionAnswerValidator::FREE_CHOICE_ANSWER_MAX`.
     */
    private const FREE_CHOICE_MAX = 255;

    /** Field types a link can carry a value for. */
    private const SUPPORTED_TYPES = [
        'text', 'rich_text', 'number', 'email', 'phone_number', 'url', 'checkbox',
        'select', 'multi_select', 'date', 'rating', 'scale', 'slider',
    ];

    /**
     * Field names that announce a value nobody should be reading off a link.
     *
     * A link is pasted into chats and forwarded; an identity number in it is
     * readable by everyone it passes through. This does not refuse the value —
     * the owner may have every reason to send it — it makes sure they are told.
     */
    private const SENSITIVE_NAME = '/((?<!\p{L})ת\s*["״׳\'.]?\s*ז(?!\p{L})|תעודת\s*זהות|מספר\s*זהות|דרכון|סיסמ|חשבון\s*בנק|מספר\s*חשבון|iban|passport|password|id\s*number)/iu';

    /**
     * @param  array<string, mixed>  $field  the saved field definition
     * @param  list<mixed>  $values  what the owner asked to put in it
     * @return array{ok: true, params: list<array{0: string, 1: string}>, display: string, sensitive: bool}
     *       |array{ok: false, reason: string, value: ?string, options: list<string>}
     */
    public static function resolve(array $field, array $values, ?CarbonImmutable $today = null): array
    {
        $type = is_string($field['type'] ?? null) ? $field['type'] : '';

        if (self::unsupported($field)) {
            return self::refuse(self::UNSUPPORTED);
        }

        $multiline = $type === 'text' && ! empty($field['multi_lines']);
        $values = array_values(array_filter(
            array_map(static fn (mixed $value): string => self::clean($value, $multiline), $values),
            static fn (string $value): bool => $value !== '',
        ));

        if ($values === []) {
            return self::refuse(self::INVALID_VALUE);
        }

        // Before anything is shaped: a card number must never be written into
        // an address, whatever field it was meant for. The form would refuse
        // it at submission anyway, through `NoPaymentCardNumberRule`.
        foreach ($values as $value) {
            if (NoPaymentCardNumberRule::contains($value)) {
                return self::refuse(self::CARD_NUMBER);
            }
        }

        if (! self::takesSeveral($field)) {
            $distinct = array_values(array_unique($values));
            if (count($distinct) > 1) {
                return self::refuse(self::INVALID_VALUE, implode(', ', $distinct));
            }
            $values = $distinct;
        }

        $resolved = match ($type) {
            'text', 'rich_text' => self::text($field, $values[0]),
            'number' => self::number($field, $values[0]),
            'rating' => self::onScale($field, $values[0], 1, self::numberSetting($field, 'rating_max_value', 5), 1),
            'scale' => self::onScale(
                $field,
                $values[0],
                self::numberSetting($field, 'scale_min_value', 1),
                self::numberSetting($field, 'scale_max_value', 5),
                self::numberSetting($field, 'scale_step_value', 1),
            ),
            'slider' => self::onScale(
                $field,
                $values[0],
                self::numberSetting($field, 'slider_min_value', 0),
                self::numberSetting($field, 'slider_max_value', 50),
                self::numberSetting($field, 'slider_step_value', 5),
            ),
            'email' => self::email($field, $values[0]),
            'url' => self::url($field, $values[0]),
            'phone_number' => self::phone($field, $values[0]),
            'checkbox' => self::checkbox($field, $values[0]),
            'select' => self::choice($field, $values, false),
            'multi_select' => self::choice($field, $values, true),
            'date' => self::date($field, $values, $today ?? CarbonImmutable::now(self::TIMEZONE)),
            default => self::refuse(self::UNSUPPORTED),
        };

        if ($resolved['ok']) {
            $resolved['sensitive'] = ! empty($field['secret_input'])
                || preg_match(self::SENSITIVE_NAME, (string) ($field['name'] ?? '')) === 1
                || self::looksLikeIsraeliId($values);
        }

        return $resolved;
    }

    /**
     * Fields no link can fill, whatever value is offered.
     *
     * Each of these either holds something a query string cannot carry — a
     * signature, an upload, a table, a list of items — or produces its own
     * value: a calculation, a generated number, a payment. A field shown only
     * on the PDF is never rendered on the page a link opens, and an SMS consent
     * box is cleared on every load because a link is not the respondent saying
     * yes.
     *
     * @param  array<string, mixed>  $field
     */
    public static function unsupported(array $field): bool
    {
        $type = is_string($field['type'] ?? null) ? $field['type'] : '';

        if (! in_array($type, self::SUPPORTED_TYPES, true)
            || ($field['pdf_display_mode'] ?? null) === 'pdf_only'
            || ($type === 'text' && (! empty($field['generates_uuid']) || ! empty($field['generates_auto_increment_id'])))
            || ($type === 'url' && ! empty($field['file_upload']))) {
            return true;
        }

        return $type === 'checkbox' && self::isSmsConsent($field);
    }

    private static function isSmsConsent(array $field): bool
    {
        // The approved consent labels are read from the application's resource
        // path, which a bare unit test does not have. Outside an application
        // there is no SMS integration to protect either.
        try {
            return SmsIntegrationSettings::isConsentField($field);
        } catch (\Throwable) {
            return false;
        }
    }

    /** Several values only where the field itself holds a list. */
    private static function takesSeveral(array $field): bool
    {
        $type = $field['type'] ?? null;

        return $type === 'multi_select'
            || ($type === 'date' && ! empty($field['date_range']) && empty($field['time_only']));
    }

    private static function clean(mixed $value, bool $multiline): string
    {
        if (! is_scalar($value)) {
            return '';
        }

        $value = (string) $value;

        // Directional marks travel with Hebrew copied out of a chat and are
        // invisible, so a value would otherwise fail to match an option it
        // reads identically to.
        $value = str_replace(["\u{200E}", "\u{200F}", "\u{202A}", "\u{202B}", "\u{202C}", "\u{FEFF}"], '', $value);

        return $multiline
            ? trim(str_replace("\r\n", "\n", $value))
            : trim(preg_replace('/\s+/u', ' ', $value) ?? '');
    }

    private static function text(array $field, string $value): array
    {
        $limit = $field['max_char_limit'] ?? null;
        if ($field['type'] === 'text' && is_numeric($limit) && (int) $limit > 0 && mb_strlen($value) > (int) $limit) {
            return self::refuse(self::INVALID_VALUE, $value);
        }

        // The same mask the submission is held to, so a link never carries a
        // value the form will then refuse to send.
        $mask = $field['input_mask'] ?? null;
        if ($field['type'] === 'text' && is_string($mask) && $mask !== ''
            && empty($field['multi_lines']) && empty($field['secret_input'])
            && self::masksAreEnforced()) {
            $failed = false;
            (new InputMaskRule($mask))->validate($field['id'] ?? 'value', $value, function () use (&$failed): void {
                $failed = true;
            });
            if ($failed) {
                return self::refuse(self::INVALID_VALUE, $value);
            }
        }

        return self::accept($field, $value, $value);
    }

    private static function masksAreEnforced(): bool
    {
        try {
            return (bool) config('formy.upstream_v2.input_masks', false);
        } catch (\Throwable) {
            return false;
        }
    }

    /**
     * A number written the way people write prices: "13,000", "13,000 ₪",
     * "₪13000". The comma is only ever read as a thousands separator, because
     * that is the only way it is used in Israel.
     */
    private static function number(array $field, string $value): array
    {
        $number = self::plainNumber($value);
        if ($number === null) {
            return self::refuse(self::INVALID_VALUE, $value);
        }

        $min = $field['min_value'] ?? null;
        $max = $field['max_value'] ?? null;
        if ((is_numeric($min) && (float) $number < (float) $min) || (is_numeric($max) && (float) $number > (float) $max)) {
            return self::refuse(self::INVALID_VALUE, $value);
        }

        return self::accept($field, $number, $number);
    }

    private static function plainNumber(string $value): ?string
    {
        $value = preg_replace('/(₪|\$|€|ש["״׳\']?ח|שקלים|שקל|nis|ils)/iu', '', $value) ?? '';
        $value = preg_replace('/[\s\x{00A0}]+/u', '', $value) ?? '';

        if (preg_match('/^-?\d{1,3}(,\d{3})+(\.\d+)?$/', $value) === 1) {
            $value = str_replace(',', '', $value);
        }

        return preg_match('/^-?\d+(\.\d+)?$/', $value) === 1 ? $value : null;
    }

    /** A rating, scale or slider: a number inside its range, on its step. */
    private static function onScale(array $field, string $value, float $min, float $max, float $step): array
    {
        $number = self::plainNumber($value);
        if ($number === null || (float) $number < $min || (float) $number > $max) {
            return self::refuse(self::INVALID_VALUE, $value);
        }

        if ($step > 0) {
            $steps = ((float) $number - $min) / $step;
            if (abs($steps - round($steps)) > 1e-9) {
                return self::refuse(self::INVALID_VALUE, $value);
            }
        }

        return self::accept($field, $number, $number);
    }

    private static function numberSetting(array $field, string $key, float $default): float
    {
        return is_numeric($field[$key] ?? null) ? (float) $field[$key] : $default;
    }

    private static function email(array $field, string $value): array
    {
        return filter_var($value, FILTER_VALIDATE_EMAIL) === false
            ? self::refuse(self::INVALID_VALUE, $value)
            : self::accept($field, $value, $value);
    }

    private static function url(array $field, string $value): array
    {
        return (new ValidUrl())->passes($field['id'] ?? 'url', $value)
            ? self::accept($field, $value, $value)
            : self::refuse(self::INVALID_VALUE, $value);
    }

    /**
     * A phone number in the shape the phone input stores it: the country's
     * code and the international number, `IL+972501234567`.
     *
     * A local number written the way an Israeli writes it, `050-1234567`,
     * reaches the form as something its country picker cannot read, renders as
     * an empty field, and fails the submission rule. Read as Israeli unless it
     * says otherwise. A field set to plain text input stores what was typed.
     */
    private static function phone(array $field, string $value): array
    {
        if (! empty($field['use_simple_text_input'])) {
            return self::accept($field, $value, $value);
        }

        $util = PhoneNumberUtil::getInstance();

        try {
            $number = $util->parse($value, 'IL');
        } catch (NumberParseException) {
            return self::refuse(self::INVALID_VALUE, $value);
        }

        if (! $util->isPossibleNumber($number)) {
            return self::refuse(self::INVALID_VALUE, $value);
        }

        $region = $util->getRegionCodeForNumber($number);
        $international = $util->format($number, PhoneNumberFormat::E164);
        $stored = is_string($region) && preg_match('/^[A-Z]{2}$/', $region) === 1 && $region !== 'ZZ'
            ? $region . $international
            : $international;

        return self::accept($field, $stored, $util->format(
            $number,
            $region === 'IL' ? PhoneNumberFormat::NATIONAL : PhoneNumberFormat::INTERNATIONAL,
        ));
    }

    private static function checkbox(array $field, string $value): array
    {
        $normalized = mb_strtolower($value);

        $checked = match (true) {
            in_array($normalized, ['true', '1', 'yes', 'y', 'on', 'checked', 'v', '✓', '✔', 'כן', 'מסומן', 'מאושר'], true) => true,
            in_array($normalized, ['false', '0', 'no', 'n', 'off', 'unchecked', 'לא', 'לא מסומן', 'לא מאושר'], true) => false,
            default => null,
        };

        if ($checked === null) {
            return self::refuse(self::INVALID_VALUE, $value);
        }

        $stored = $checked ? 'true' : 'false';

        return self::accept($field, $stored, $stored);
    }

    /**
     * A choice: the option's exact label, which is what the form compares an
     * answer against.
     *
     * The owner rarely types the label exactly — "2" for "חבילה 2", "פרימיום"
     * for "חבילת פרימיום" — so a value that points at one option and only one
     * is read as that option. One that points at none is refused with the
     * options listed; one that points at several is refused with those. A field
     * that takes free typing as well accepts a value that matches nothing, as
     * its own answer, because the form does.
     *
     * @param  list<string>  $values
     */
    private static function choice(array $field, array $values, bool $multiple): array
    {
        $type = $field['type'];
        $options = [];
        foreach (is_array($field[$type]['options'] ?? null) ? $field[$type]['options'] : [] as $option) {
            if (is_array($option) && is_scalar($option['name'] ?? null) && trim((string) $option['name']) !== '') {
                $options[] = ['id' => is_scalar($option['id'] ?? null) ? (string) $option['id'] : '', 'name' => (string) $option['name']];
            }
        }

        $names = array_values(array_unique(array_column($options, 'name')));
        $creation = ! empty($field['allow_creation']);
        $other = ! empty($field['allow_other']);

        $chosen = [];
        $unlisted = 0;
        foreach ($values as $value) {
            $match = self::matchOption($options, $value);

            if ($match['status'] === 'ambiguous') {
                return self::refuse(self::AMBIGUOUS_OPTION, $value, $match['candidates']);
            }

            if ($match['status'] === 'none') {
                if (! $creation && ! $other) {
                    return self::refuse(self::INVALID_OPTION, $value, $names);
                }
                if (mb_strlen($value) > self::FREE_CHOICE_MAX) {
                    return self::refuse(self::INVALID_VALUE, $value);
                }
                $unlisted++;
                $chosen[] = $value;

                continue;
            }

            $chosen[] = $match['name'];
        }

        $chosen = array_values(array_unique($chosen));
        $id = (string) ($field['id'] ?? '');

        if (! $multiple) {
            return self::accept($field, $chosen[0], $chosen[0]);
        }

        // The "other" box offers a single free-text answer, and the server
        // refuses a second; creation without "other" has no such cap.
        $max = $field['max_selection'] ?? null;
        if ((is_numeric($max) && (int) $max > 0 && count($chosen) > (int) $max) || ($other && ! $creation && $unlisted > 1)) {
            return self::refuse(self::INVALID_VALUE, implode(', ', $chosen));
        }

        return [
            'ok' => true,
            'params' => array_map(static fn (string $name): array => [$id . '[]', $name], $chosen),
            'display' => implode(', ', $chosen),
            'sensitive' => false,
        ];
    }

    /**
     * The one option a value can mean, or why there is not one.
     *
     * Two tiers. The label as written — exactly, then differently spelled — is
     * an answer on its own. Anything looser is gathered together and has to
     * agree: the option whose id the value is (an id is what a mapping from
     * another system carries, and what the assistant was shown beside each
     * label), the one that carries a bare number ("2" for "חבילה 2"), the one
     * the value is a whole word of ("פרימיום" for "חבילת פרימיום"). One option
     * among all of them is a match; two different ones is a question for the
     * owner, never a pick. A value longer than an option — "פרימיום פלוס" — is
     * not read as that option: it says something the option does not.
     *
     * @param  list<array{id: string, name: string}>  $options
     * @return array{status: 'match', name: string}|array{status: 'none'}|array{status: 'ambiguous', candidates: list<string>}
     */
    public static function matchOption(array $options, string $value): array
    {
        foreach ($options as $option) {
            if ($option['name'] === $value) {
                return ['status' => 'match', 'name' => $option['name']];
            }
        }

        $wanted = self::normalizeLabel($value);
        if ($wanted === '') {
            return ['status' => 'none'];
        }

        $spelled = [];
        foreach ($options as $option) {
            if (self::normalizeLabel($option['name']) === $wanted) {
                $spelled[$option['name']] = true;
            }
        }
        if ($spelled !== []) {
            return self::decide($spelled);
        }

        $number = preg_match('/^\d+(\.\d+)?$/', $wanted) === 1;
        $loose = [];
        foreach ($options as $option) {
            $label = self::normalizeLabel($option['name']);
            if ($label === '') {
                continue;
            }

            if (($option['id'] !== '' && $option['id'] === $value)
                || ($number && preg_match('/(^|[^\d.])' . preg_quote($wanted, '/') . '($|[^\d.])/u', $label) === 1)
                || preg_match('/(^| )' . preg_quote($wanted, '/') . '( |$)/u', $label) === 1) {
                $loose[$option['name']] = true;
            }
        }

        return $loose === [] ? ['status' => 'none'] : self::decide($loose);
    }

    /**
     * @param  array<string, true>  $found  option label => true
     * @return array{status: 'match', name: string}|array{status: 'ambiguous', candidates: list<string>}
     */
    private static function decide(array $found): array
    {
        return count($found) === 1
            ? ['status' => 'match', 'name' => (string) array_key_first($found)]
            : ['status' => 'ambiguous', 'candidates' => array_map('strval', array_keys($found))];
    }

    private static function normalizeLabel(string $value): string
    {
        $value = mb_strtolower(str_replace(["\u{200E}", "\u{200F}"], '', $value));
        $value = preg_replace('/(\d),(\d{3})/u', '$1$2', $value) ?? $value;
        $value = preg_replace('/["״׳\'`’‘“”.,:;!?()\[\]{}\-–—_\/\\\\₪]/u', ' ', $value) ?? $value;

        return trim(preg_replace('/\s+/u', ' ', $value) ?? '');
    }

    /**
     * @param  list<string>  $values
     */
    private static function date(array $field, array $values, CarbonImmutable $today): array
    {
        $id = (string) ($field['id'] ?? '');

        if (! empty($field['time_only'])) {
            if (preg_match('/^([01]?\d|2[0-3])[:.]([0-5]\d)$/', $values[0], $parts) !== 1) {
                return self::refuse(self::INVALID_VALUE, $values[0]);
            }
            $time = sprintf('%02d:%02d', (int) $parts[1], (int) $parts[2]);

            return self::accept($field, $time, $time);
        }

        $withTime = ! empty($field['with_time']);
        $range = ! empty($field['date_range']);

        if (count($values) !== ($range ? 2 : 1)) {
            return self::refuse(self::INVALID_VALUE, implode(', ', $values));
        }

        $dates = [];
        foreach ($values as $value) {
            $date = self::parseDate($value, $withTime);
            $day = $date?->startOfDay();
            $todayStart = $today->setTimezone(self::TIMEZONE)->startOfDay();

            if ($date === null
                || (! empty($field['disable_past_dates']) && $day->lessThan($todayStart))
                || (! empty($field['disable_future_dates']) && $day->greaterThan($todayStart))) {
                return self::refuse(self::INVALID_VALUE, $value);
            }

            $dates[] = $date;
        }

        if ($range && $dates[0]->greaterThan($dates[1])) {
            return self::refuse(self::INVALID_VALUE, implode(', ', $values));
        }

        $stored = array_map(
            static fn (CarbonImmutable $date): string => $withTime ? $date->format('Y-m-d\TH:i:sP') : $date->format('Y-m-d'),
            $dates,
        );
        $display = implode(' – ', array_map(
            static fn (CarbonImmutable $date): string => $date->format($withTime ? 'd/m/Y H:i' : 'd/m/Y'),
            $dates,
        ));

        return [
            'ok' => true,
            'params' => $range
                ? array_map(static fn (string $value): array => [$id . '[]', $value], $stored)
                : [[$id, $stored[0]]],
            'display' => $display,
            'sensitive' => false,
        ];
    }

    /**
     * ISO first, which is what the assistant is asked for; then the day-first
     * forms Israelis write, with a four-digit year so that "1/9/26" is never
     * guessed at. A time is required exactly when the field holds one.
     */
    private static function parseDate(string $value, bool $withTime): ?CarbonImmutable
    {
        $patterns = [
            '/^(?<y>\d{4})-(?<m>\d{1,2})-(?<d>\d{1,2})(?:[T ](?<h>\d{1,2}):(?<i>\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/',
            '/^(?<d>\d{1,2})[\/.\-](?<m>\d{1,2})[\/.\-](?<y>\d{4})(?:[T ,]+(?<h>\d{1,2}):(?<i>\d{2}))?$/',
        ];

        foreach ($patterns as $pattern) {
            if (preg_match($pattern, $value, $parts) !== 1) {
                continue;
            }

            [$year, $month, $day] = [(int) $parts['y'], (int) $parts['m'], (int) $parts['d']];
            if (! checkdate($month, $day, $year)) {
                return null;
            }

            $hasTime = isset($parts['h']) && $parts['h'] !== '';
            if ($withTime && ! $hasTime) {
                return null;
            }

            $hour = $hasTime ? (int) $parts['h'] : 0;
            $minute = $hasTime ? (int) $parts['i'] : 0;
            if ($hour > 23 || $minute > 59) {
                return null;
            }

            return CarbonImmutable::create($year, $month, $day, $withTime ? $hour : 0, $withTime ? $minute : 0, 0, self::TIMEZONE);
        }

        return null;
    }

    /**
     * A nine-digit Israeli identity number, recognised by its check digit
     * rather than its length alone: a nine-digit price is not an identity.
     *
     * @param  list<string>  $values
     */
    private static function looksLikeIsraeliId(array $values): bool
    {
        foreach ($values as $value) {
            $digits = preg_replace('/[\s\-]/', '', $value) ?? '';
            if (preg_match('/^\d{9}$/', $digits) !== 1) {
                continue;
            }

            $sum = 0;
            foreach (str_split($digits) as $index => $digit) {
                $product = (int) $digit * ($index % 2 + 1);
                $sum += $product > 9 ? $product - 9 : $product;
            }

            if ($sum % 10 === 0) {
                return true;
            }
        }

        return false;
    }

    private static function accept(array $field, string $value, string $display): array
    {
        return [
            'ok' => true,
            'params' => [[(string) ($field['id'] ?? ''), $value]],
            'display' => $display,
            'sensitive' => false,
        ];
    }

    /**
     * @param  list<string>  $options
     */
    private static function refuse(string $reason, ?string $value = null, array $options = []): array
    {
        return ['ok' => false, 'reason' => $reason, 'value' => $value, 'options' => array_values($options)];
    }
}
