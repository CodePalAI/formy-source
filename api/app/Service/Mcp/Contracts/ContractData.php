<?php

namespace App\Service\Mcp\Contracts;

use InvalidArgumentException;

final class ContractData
{
    public static function object(mixed $value, string $context, bool $allowEmpty = false): array
    {
        if (! is_array($value) || ($value === [] ? ! $allowEmpty : array_is_list($value))) {
            throw new InvalidArgumentException("{$context}: expected a ".($allowEmpty ? '' : 'non-empty ')."object.");
        }

        return $value;
    }

    public static function list(mixed $value, string $context, bool $allowEmpty = false): array
    {
        if (! is_array($value) || ! array_is_list($value) || (! $allowEmpty && $value === [])) {
            throw new InvalidArgumentException("{$context}: expected a ".($allowEmpty ? '' : 'non-empty ')."list.");
        }

        return $value;
    }

    public static function keys(array $data, array $required, array $optional, string $context): void
    {
        $missing = array_diff($required, array_keys($data));
        $unknown = array_diff(array_keys($data), $required, $optional);
        if ($missing !== [] || $unknown !== []) {
            throw new InvalidArgumentException(
                "{$context}: missing keys [".implode(', ', $missing).']; unknown keys ['.implode(', ', $unknown).'].'
            );
        }
    }

    public static function text(mixed $value, string $context): string
    {
        if (! is_string($value) || trim($value) === '') {
            throw new InvalidArgumentException("{$context}: expected non-empty text.");
        }

        return $value;
    }

    /** @return list<string> */
    public static function strings(mixed $value, string $context, bool $allowEmpty = false): array
    {
        self::list($value, $context, $allowEmpty);
        foreach ($value as $item) {
            self::text($item, $context);
        }
        if (count(array_unique($value)) !== count($value)) {
            throw new InvalidArgumentException("{$context}: duplicate values.");
        }

        return $value;
    }

    public static function path(mixed $value, string $context): string
    {
        $path = self::text($value, $context);
        if (! preg_match('#^(?:api|client|docs)/[A-Za-z0-9_./-]+$#D', $path)
            || in_array('..', explode('/', $path), true) || str_contains($path, '//')) {
            throw new InvalidArgumentException("{$context}: expected a repository-relative source path without traversal.");
        }

        return $path;
    }

    /** @return list<string> */
    public static function paths(mixed $value, string $context): array
    {
        return array_map(fn (string $path) => self::path($path, $context), self::strings($value, $context));
    }

    public static function choice(mixed $value, array $choices, string $context): string
    {
        if (! is_string($value) || ! in_array($value, $choices, true)) {
            throw new InvalidArgumentException("{$context}: expected one of [".implode(', ', $choices).'].');
        }

        return $value;
    }

    public static function boolean(mixed $value, string $context): bool
    {
        if (! is_bool($value)) {
            throw new InvalidArgumentException("{$context}: expected a boolean.");
        }

        return $value;
    }
}
