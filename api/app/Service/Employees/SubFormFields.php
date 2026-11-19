<?php

namespace App\Service\Employees;

use App\Services\Messaging\PhoneNumber;
use Carbon\CarbonImmutable;
use Throwable;

/**
 * The sub-form field subset (contract §5): what a `fill` document type may
 * hold, how the portal shows it, and how a hire's answers are checked and
 * kept. Fields use Formy's property schema, cut down to:
 *
 *   text (multi_lines), number, date, email, phone_number, select
 *   (select.options, multiple), checkbox (a declaration), nf-text (a static
 *   block of simple HTML) and repeater (repeater.fields of the same subset,
 *   minus repeater and nf-text), with `visible_when: {field, equals}`.
 *
 * A field imported from elsewhere degrades rather than fails: a signature is
 * dropped (the type's signature mode signs), file inputs are dropped, a
 * multi_select becomes a multiple select and anything else becomes text.
 * A hidden field is never required, and its answer is dropped.
 */
final class SubFormFields
{
    public const TYPES = ['text', 'number', 'date', 'email', 'phone_number', 'select', 'checkbox', 'nf-text', 'repeater'];

    private const DROPPED = ['signature', 'files', 'file', 'payment', 'nf-image', 'nf-code', 'nf-page-break', 'nf-divider', 'nf-video', 'nf-qr-code', 'barcode'];

    private const ALLOWED_TAGS = '<p><strong><em><ul><ol><li><br>';

    public const MAX_FIELDS = 60;

    public const MAX_OPTIONS = 100;

    /** @return list<array<string, mixed>> */
    public static function normalize(?array $fields, bool $nested = false): array
    {
        $out = [];
        $ids = [];

        foreach (array_values($fields ?? []) as $index => $field) {
            if (! is_array($field) || count($out) >= self::MAX_FIELDS) {
                continue;
            }

            $type = self::type($field);
            if ($type === null || ($nested && in_array($type, ['repeater', 'nf-text'], true))) {
                continue;
            }

            $id = self::fieldId($field['id'] ?? null, $index, $ids);
            $ids[] = $id;
            $name = self::string($field['name'] ?? ($field['label'] ?? ''), 500);

            $clean = ['id' => $id, 'name' => $name, 'type' => $type];

            if ($type === 'nf-text') {
                $clean['content'] = self::sanitizeHtml((string) ($field['content'] ?? ($field['text'] ?? '')));
            } else {
                $clean['required'] = (bool) ($field['required'] ?? false);
                foreach (['help', 'placeholder'] as $key) {
                    $value = self::string($field[$key] ?? '', 1000);
                    if ($value !== '') {
                        $clean[$key] = $value;
                    }
                }
            }

            if ($type === 'text' && ! empty($field['multi_lines'])) {
                $clean['multi_lines'] = true;
            }

            if ($type === 'select') {
                $clean['select'] = ['options' => self::options($field)];
                if (! empty($field['multiple']) || ($field['type'] ?? null) === 'multi_select') {
                    $clean['multiple'] = true;
                }
            }

            if ($type === 'repeater') {
                $source = is_array($field['repeater'] ?? null) ? $field['repeater'] : [];
                $repeater = ['fields' => self::normalize(is_array($source['fields'] ?? null) ? $source['fields'] : [], true)];
                foreach (['min_entries', 'max_entries'] as $key) {
                    if (isset($source[$key]) && is_numeric($source[$key])) {
                        $repeater[$key] = max(0, min(50, (int) $source[$key]));
                    }
                }
                foreach (['add_label', 'item_label'] as $key) {
                    $value = self::string($source[$key] ?? '', 120);
                    if ($value !== '') {
                        $repeater[$key] = $value;
                    }
                }
                $clean['repeater'] = $repeater;
            }

            $when = $field['visible_when'] ?? null;
            if (is_array($when) && is_string($when['field'] ?? null) && $when['field'] !== '' && array_key_exists('equals', $when)
                && (is_scalar($when['equals']) || $when['equals'] === null)) {
                $clean['visible_when'] = ['field' => (string) $when['field'], 'equals' => $when['equals']];
            }

            $out[] = $clean;
        }

        return $out;
    }

    /** Whether a field shows, given the answers so far. */
    public static function visible(array $field, array $answers): bool
    {
        $when = $field['visible_when'] ?? null;
        if (! is_array($when) || ! isset($when['field'])) {
            return true;
        }

        $value = $answers[$when['field']] ?? null;
        $expected = $when['equals'] ?? null;

        if (is_array($value)) {
            return in_array((string) $expected, array_map('strval', $value), true);
        }
        if (is_bool($expected) || is_bool($value)) {
            return (bool) $value === (bool) $expected;
        }

        return (string) $value === (string) $expected;
    }

    /**
     * Problems with the answers, keyed by field id (a repeater's child as
     * `{repeater}.{n}.{child}`), each a Hebrew sentence.
     *
     * @return array<string, list<string>>
     */
    public static function validate(array $fields, array $answers): array
    {
        $errors = [];

        foreach ($fields as $field) {
            $type = $field['type'] ?? null;
            if ($type === 'nf-text' || ! self::visible($field, $answers)) {
                continue;
            }

            $id = (string) $field['id'];
            $label = (string) ($field['name'] ?? '');
            $value = $answers[$id] ?? null;

            if ($type === 'repeater') {
                $entries = is_array($value) ? array_values($value) : [];
                $min = (int) ($field['repeater']['min_entries'] ?? 0);
                $max = (int) ($field['repeater']['max_entries'] ?? 50);
                if (($field['required'] ?? false) && $entries === []) {
                    $errors[$id][] = trans('employees.fields.required', ['field' => $label]);
                } elseif ($entries !== [] && count($entries) < $min) {
                    $errors[$id][] = trans('employees.fields.min_entries', ['field' => $label, 'min' => $min]);
                } elseif (count($entries) > max(1, $max)) {
                    $errors[$id][] = trans('employees.fields.max_entries', ['field' => $label, 'max' => $max]);
                }
                foreach ($entries as $n => $entry) {
                    $entry = is_array($entry) ? $entry : [];
                    foreach (self::validate($field['repeater']['fields'] ?? [], $entry) as $childId => $messages) {
                        $errors[$id . '.' . $n . '.' . $childId] = $messages;
                    }
                }

                continue;
            }

            if (self::isEmpty($type, $value)) {
                if ($field['required'] ?? false) {
                    $errors[$id][] = trans($type === 'checkbox' ? 'employees.fields.must_confirm' : 'employees.fields.required', ['field' => $label]);
                }

                continue;
            }

            $problem = self::problem($field, $value);
            if ($problem !== null) {
                $errors[$id][] = $problem;
            }
        }

        return $errors;
    }

    /**
     * The answers to keep: visible fields only, each in its §5 shape (strings,
     * an option name or a list of them, a bool, a list of entries).
     */
    public static function clean(array $fields, array $answers): array
    {
        $out = [];

        foreach ($fields as $field) {
            $type = $field['type'] ?? null;
            $id = (string) ($field['id'] ?? '');
            if ($id === '' || $type === 'nf-text' || ! self::visible($field, $answers) || ! array_key_exists($id, $answers)) {
                continue;
            }
            $value = $answers[$id];

            $out[$id] = match ($type) {
                'checkbox' => filter_var($value, FILTER_VALIDATE_BOOLEAN),
                'repeater' => array_values(array_map(
                    fn ($entry) => self::clean($field['repeater']['fields'] ?? [], is_array($entry) ? $entry : []),
                    is_array($value) ? $value : [],
                )),
                'select' => ! empty($field['multiple'])
                    ? array_values(array_map(fn ($v) => self::string($v, 500), is_array($value) ? $value : [$value]))
                    : (is_array($value) ? self::string($value[0] ?? '', 500) : self::string($value, 500)),
                'phone_number' => PhoneNumber::parse(is_scalar($value) ? (string) $value : '')?->e164 ?? self::string($value, 40),
                default => self::string($value, 5000),
            };
        }

        return $out;
    }

    private static function problem(array $field, mixed $value): ?string
    {
        $label = (string) ($field['name'] ?? '');

        switch ($field['type']) {
            case 'text':
                if (! is_scalar($value)) {
                    return trans('employees.fields.invalid', ['field' => $label]);
                }
                $max = ! empty($field['multi_lines']) ? 5000 : 500;

                return mb_strlen((string) $value) > $max ? trans('employees.fields.too_long', ['field' => $label, 'max' => $max]) : null;
            case 'number':
                return is_numeric($value) ? null : trans('employees.fields.number', ['field' => $label]);
            case 'date':
                if (! is_string($value) || ! preg_match('/^\d{4}-\d{2}-\d{2}$/', $value)) {
                    return trans('employees.fields.date', ['field' => $label]);
                }
                try {
                    $parsed = CarbonImmutable::createFromFormat('!Y-m-d', $value);

                    return $parsed !== false && $parsed->format('Y-m-d') === $value ? null : trans('employees.fields.date', ['field' => $label]);
                } catch (Throwable) {
                    return trans('employees.fields.date', ['field' => $label]);
                }
            case 'email':
                return is_string($value) && filter_var($value, FILTER_VALIDATE_EMAIL) ? null : trans('employees.fields.email', ['field' => $label]);
            case 'phone_number':
                return is_scalar($value) && PhoneNumber::parse((string) $value) !== null ? null : trans('employees.fields.phone', ['field' => $label]);
            case 'checkbox':
                return is_bool($value) || in_array($value, [0, 1, '0', '1', 'true', 'false'], true) ? null : trans('employees.fields.invalid', ['field' => $label]);
            case 'select':
                $names = array_map(fn ($o) => (string) $o['name'], $field['select']['options'] ?? []);
                $values = ! empty($field['multiple']) ? (is_array($value) ? $value : [$value]) : [$value];
                foreach ($values as $v) {
                    if (! is_scalar($v) || ! in_array((string) $v, $names, true)) {
                        return trans('employees.fields.option', ['field' => $label]);
                    }
                }

                return null;
        }

        return null;
    }

    private static function isEmpty(?string $type, mixed $value): bool
    {
        if ($type === 'checkbox') {
            return ! filter_var($value, FILTER_VALIDATE_BOOLEAN);
        }
        if (is_array($value)) {
            return $value === [];
        }

        return $value === null || (is_string($value) && trim($value) === '');
    }

    private static function type(array $field): ?string
    {
        $type = is_string($field['type'] ?? null) ? $field['type'] : 'text';

        return match (true) {
            in_array($type, self::DROPPED, true) => null,
            $type === 'multi_select' => 'select',
            $type === 'phone' => 'phone_number',
            in_array($type, ['textarea', 'url', 'rich_text'], true) => 'text',
            in_array($type, self::TYPES, true) => $type,
            str_starts_with($type, 'nf-') => null,
            default => 'text',
        };
    }

    /** @return list<array{id: string, name: string}> */
    private static function options(array $field): array
    {
        $source = $field['select']['options'] ?? ($field['multi_select']['options'] ?? ($field['options'] ?? []));
        $options = [];
        $seen = [];
        foreach (is_array($source) ? $source : [] as $option) {
            $name = self::string(is_array($option) ? ($option['name'] ?? ($option['id'] ?? '')) : $option, 500);
            if ($name === '' || in_array($name, $seen, true) || count($options) >= self::MAX_OPTIONS) {
                continue;
            }
            $seen[] = $name;
            $id = is_array($option) && is_scalar($option['id'] ?? null) && (string) $option['id'] !== '' ? self::string($option['id'], 120) : $name;
            $options[] = ['id' => $id, 'name' => $name];
        }

        return $options;
    }

    /** @param list<string> $taken */
    private static function fieldId(mixed $id, int $index, array $taken): string
    {
        $id = is_scalar($id) ? preg_replace('/[^A-Za-z0-9_\-]/', '', (string) $id) : '';
        $id = $id === null || $id === '' ? 'field_' . ($index + 1) : substr($id, 0, 64);
        $base = $id;
        $n = 2;
        while (in_array($id, $taken, true)) {
            $id = $base . '_' . $n++;
        }

        return $id;
    }

    private static function string(mixed $value, int $max): string
    {
        if (! is_scalar($value)) {
            return '';
        }

        return mb_substr(trim((string) $value), 0, $max);
    }

    /** Simple HTML only: paragraphs, emphasis, lists and line breaks, with no attributes. */
    public static function sanitizeHtml(string $html): string
    {
        $html = preg_replace('#<(script|style|iframe|object|embed)[^>]*>.*?</\1>#is', '', $html) ?? '';
        $html = strip_tags($html, self::ALLOWED_TAGS);
        $html = preg_replace('#<(p|strong|em|ul|ol|li|br)\b[^>]*?(/?)>#i', '<$1$2>', $html) ?? '';

        return mb_substr(trim($html), 0, 20000);
    }
}
