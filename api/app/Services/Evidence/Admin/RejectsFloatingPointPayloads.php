<?php

declare(strict_types=1);

namespace App\Services\Evidence\Admin;

use Illuminate\Validation\ValidationException;

trait RejectsFloatingPointPayloads
{
    protected function rejectFloats(mixed $value, string $path = 'payload'): void
    {
        if (is_float($value)) {
            throw ValidationException::withMessages([$path => ['Floats are not allowed in evidence admin payloads.']]);
        }

        if (is_array($value)) {
            foreach ($value as $key => $child) {
                $this->rejectFloats($child, $path . '.' . (string) $key);
            }
        }
    }
}
