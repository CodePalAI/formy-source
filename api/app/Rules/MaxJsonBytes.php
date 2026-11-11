<?php

namespace App\Rules;

use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

final class MaxJsonBytes implements ValidationRule
{
    public function __construct(private readonly int $maxBytes)
    {
    }

    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (! is_array($value)) {
            return;
        }

        $encoded = json_encode($value);

        if ($encoded === false || strlen($encoded) > $this->maxBytes) {
            $fail('The :attribute payload is too large.');
        }
    }
}
