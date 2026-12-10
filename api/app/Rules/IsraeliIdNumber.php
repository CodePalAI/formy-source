<?php

namespace App\Rules;

use App\Service\Employees\IsraeliId;
use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

/**
 * An Israeli ID number (מספר זהות): up to nine digits (dashes and spaces are
 * ignored) whose check digit is right.
 */
class IsraeliIdNumber implements ValidationRule
{
    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (! is_scalar($value) || ! IsraeliId::isValid((string) $value)) {
            $fail(trans('employees.validation.id_number'));
        }
    }
}
