<?php

namespace App\Service\Forms;

class PhoneInputValue
{
    public static function normalize(array $field, mixed $value): mixed
    {
        // Strip picker metadata once; malformed partial drafts must stay intact.
        if (($field['type'] ?? null) === 'phone_number' && empty($field['use_simple_text_input'])
            && is_string($value) && preg_match('/^[a-z]{2}(?![a-z])/i', $value)) {
            return substr($value, 2);
        }
        return $value;
    }
}
