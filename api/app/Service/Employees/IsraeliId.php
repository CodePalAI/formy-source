<?php

namespace App\Service\Employees;

/** Israeli ID number (מספר זהות): normalisation and the check digit. */
final class IsraeliId
{
    /** Digits only, left-padded to nine; null when it cannot be an ID number. */
    public static function normalize(?string $value): ?string
    {
        $digits = preg_replace('/\D+/', '', (string) $value) ?? '';
        if ($digits === '' || strlen($digits) > 9) {
            return null;
        }

        return str_pad($digits, 9, '0', STR_PAD_LEFT);
    }

    public static function isValid(?string $value): bool
    {
        $id = self::normalize($value);
        if ($id === null || $id === '000000000') {
            return false;
        }

        $sum = 0;
        for ($i = 0; $i < 9; $i++) {
            $digit = (int) $id[$i] * (($i % 2) + 1);
            $sum += $digit > 9 ? $digit - 9 : $digit;
        }

        return $sum % 10 === 0;
    }
}
