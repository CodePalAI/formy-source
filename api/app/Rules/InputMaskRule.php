<?php

namespace App\Rules;

use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

class InputMaskRule implements ValidationRule
{
    public function __construct(private string $mask)
    {
    }

    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (! preg_match('/^[9a*().\s\-?]*$/', $this->mask)) {
            $fail($this->message('validation.input_mask.invalid_pattern', 'Invalid mask pattern.'));

            return;
        }

        if ($value && ! $this->validateValueAgainstMask((string) $value)) {
            $mask = htmlspecialchars($this->mask, ENT_QUOTES, 'UTF-8');
            $fail($this->message(
                'validation.input_mask.format_mismatch',
                'Does not match the required format: ' . $mask,
                ['mask' => $mask],
            ));
        }
    }

    private function message(string $key, string $fallback, array $replace = []): string
    {
        if (! app()->bound('translator')) {
            return $fallback;
        }

        return trans($key, $replace);
    }

    private function validateValueAgainstMask(string $value): bool
    {
        $maskTokens = $this->parseMask();
        $valueIndex = 0;
        $maskIndex = 0;

        while ($maskIndex < count($maskTokens)) {
            $maskToken = $maskTokens[$maskIndex];

            if ($valueIndex >= strlen($value)) {
                for ($index = $maskIndex; $index < count($maskTokens); $index++) {
                    if (! $maskTokens[$index]['optional']) {
                        return false;
                    }
                }

                return true;
            }

            $character = $value[$valueIndex];
            if ($maskToken['literal']) {
                if ($character !== $maskToken['char']) {
                    return false;
                }
                $valueIndex++;
                $maskIndex++;

                continue;
            }

            if (! preg_match($maskToken['regex'], $character)) {
                if ($maskToken['optional']) {
                    $maskIndex++;

                    continue;
                }

                return false;
            }

            if ($maskToken['optional']) {
                $remainingRequired = 0;
                $remainingLiterals = 0;
                for ($index = $maskIndex + 1; $index < count($maskTokens); $index++) {
                    if ($maskTokens[$index]['literal']) {
                        $remainingLiterals++;
                    } elseif (! $maskTokens[$index]['optional']) {
                        $remainingRequired++;
                    }
                }

                if (strlen($value) - $valueIndex <= $remainingRequired + $remainingLiterals) {
                    $maskIndex++;

                    continue;
                }
            }

            $valueIndex++;
            $maskIndex++;
        }

        return $valueIndex === strlen($value);
    }

    private function parseMask(): array
    {
        $tokens = [];
        $patterns = [
            '9' => '/[0-9]/',
            'a' => '/[a-zA-Z]/',
            '*' => '/[a-zA-Z0-9]/',
        ];

        for ($index = 0; $index < strlen($this->mask); $index++) {
            $character = $this->mask[$index];
            if ($character === '?') {
                if ($tokens !== []) {
                    $tokens[array_key_last($tokens)]['optional'] = true;
                }

                continue;
            }

            $tokens[] = [
                'char' => $character,
                'regex' => $patterns[$character] ?? null,
                'literal' => ! isset($patterns[$character]),
                'optional' => false,
            ];
        }

        return $tokens;
    }
}
