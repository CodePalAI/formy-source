<?php

namespace App\Service\Forms;

use App\Rules\NoPaymentCardNumberRule;
use App\Rules\ValidUrl;
use Illuminate\Support\Facades\Validator;

/** The same scalar contract is used for input validation and dependency reads. */
class RepeaterCell
{
    public static function isBlank(mixed $value): bool
    {
        return $value === null || $value === '' || (is_string($value) && trim($value) === '');
    }

    public static function selectValue(array $field, mixed $value): mixed
    {
        foreach ($field['select']['options'] ?? [] as $option) {
            if (is_array($option) && array_key_exists('name', $option)
                && (($option['name'] === $value) || (array_key_exists('id', $option) && $option['id'] === $value))) {
                return $option['name'];
            }
        }
        return $value;
    }

    public static function conditionValue(array $field, mixed $value): mixed
    {
        if (($field['type'] ?? null) === 'select') {
            return self::selectValue($field, $value);
        }
        return PhoneInputValue::normalize($field, $value);
    }

    public static function isUsable(array $field, mixed $value): bool
    {
        if (self::isBlank($value)) {
            return true;
        }
        return Validator::make(['value' => $value], ['value' => self::rules($field)])->passes();
    }

    public static function rules(array $field, bool $required = false, bool $formTakesPayments = false): array
    {
        return ['bail', ...match ($field['type'] ?? null) {
            'number', 'rating', 'scale', 'slider', 'computed' => array_values(array_filter([
                'numeric',
                function ($attribute, $value, $fail) {
                    if (!is_finite((float) $value)) {
                        $fail(trans('validation.numeric', ['attribute' => $attribute]));
                    }
                },
                ($field['type'] ?? null) === 'number' ? new NoPaymentCardNumberRule($formTakesPayments) : null,
                isset($field['min_value']) && is_numeric($field['min_value']) ? 'min:' . $field['min_value'] : null,
                isset($field['max_value']) && is_numeric($field['max_value']) ? 'max:' . $field['max_value'] : null,
            ])),
            'email' => ['string', 'email:filter'],
            'url' => ['string', new ValidUrl()],
            'date' => !empty($field['time_only'])
                ? ['string', 'regex:/^(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/']
                : ['string', 'date'],
            'checkbox' => $required ? ['accepted'] : ['boolean'],
            'phone_number' => ['string', 'max:50'],
            'select' => self::selectRules($field, $formTakesPayments),
            'text' => [
                'string',
                new NoPaymentCardNumberRule($formTakesPayments),
                'max:' . (isset($field['max_char_limit']) && is_numeric($field['max_char_limit']) ? (int) $field['max_char_limit'] : 2000),
            ],
            default => [],
        }];
    }

    private static function selectRules(array $field, bool $formTakesPayments = false): array
    {
        $creation = RepeaterSchema::flag($field['allow_creation'] ?? false);
        return [
            function ($attribute, $value, $fail) use ($field, $creation) {
                if (!is_scalar($value) || (is_float($value) && !is_finite($value))) {
                    $fail(trans('validation.string', ['attribute' => $attribute]));
                    return;
                }
                foreach ($field['select']['options'] ?? [] as $option) {
                    if (is_array($option) && (($option['name'] ?? null) === $value || ($option['id'] ?? null) === $value)) {
                        return;
                    }
                }
                if (!$creation) {
                    $fail(trans('validation.in'));
                }
            },
            function ($attribute, $value, $fail) use ($creation) {
                if ($creation && is_scalar($value) && mb_strlen((string) $value) > RepeaterSchema::FREE_CHOICE_MAX_LENGTH) {
                    $fail(trans('validation.max.string', ['attribute' => $attribute, 'max' => RepeaterSchema::FREE_CHOICE_MAX_LENGTH]));
                }
            },
            ...($creation ? [new NoPaymentCardNumberRule($formTakesPayments)] : []),
        ];
    }
}
