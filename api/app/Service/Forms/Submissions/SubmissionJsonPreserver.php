<?php

namespace App\Service\Forms\Submissions;

use Brick\Math\BigDecimal;
use Illuminate\Database\Connection;
use Illuminate\Validation\ValidationException;
use LogicException;
use PDO;
use stdClass;

/**
 * Apply only changed leaves to stored JSON. Array casts must not round-trip
 * untouched large numbers, historical cells or empty JSON objects.
 */
final class SubmissionJsonPreserver
{
    /** @var array<string, bool> */
    private static array $escapedLabels = [];

    /**
     * SQLite only learned to unescape quoted JSON path labels in 3.46, so older
     * builds cannot address an object key containing a double quote at all.
     * Every other driver can: Postgres takes the path as a text array and MySQL
     * unescapes quoted labels. SQLite is a testing-only driver here.
     */
    public static function addressable(Connection $connection, string $key): bool
    {
        if ($connection->getDriverName() !== 'sqlite' || !str_contains($key, '"')) {
            return true;
        }
        $name = $connection->getName() ?? '';
        self::$escapedLabels[$name] ??= version_compare(
            (string) $connection->getPdo()->getAttribute(PDO::ATTR_SERVER_VERSION),
            '3.46.0',
            '>=',
        );

        return self::$escapedLabels[$name];
    }

    public static function preserve(Connection $connection, ?string $original, ?string $candidate): ?string
    {
        if ($original === null || $candidate === null || $original === $candidate) {
            return $candidate;
        }
        $before = json_decode($original, false, 512, JSON_THROW_ON_ERROR);
        $after = json_decode($candidate, false, 512, JSON_THROW_ON_ERROR);
        if (self::same($before, $after)) {
            return $original;
        }

        return self::merge($connection, $original, $before, $after, []);
    }

    private static function merge(Connection $connection, string $json, mixed $before, mixed $after, array $path): string
    {
        if (self::same($before, $after)) {
            return $json;
        }
        if ((is_int($before) || is_float($before)) && (is_int($after) || is_float($after))
            && (float) $before === (float) $after) {
            if (BigDecimal::of(self::extract($connection, $json, $path))
                ->isEqualTo(BigDecimal::of(self::encode($after)))) {
                return $json;
            }
            throw ValidationException::withMessages([
                'data' => trans('messages.form_submission.precision_conflict'),
            ]);
        }
        $object = $before instanceof stdClass && $after instanceof stdClass;
        if ($object || (is_array($before) && is_array($after))) {
            if (is_array($after)) {
                $parts = [];
                foreach ($after as $position => $value) {
                    if (array_key_exists($position, $before) && self::same($before[$position], $value)) {
                        $parts[] = self::extract($connection, $json, [...$path, $position]);
                        continue;
                    }
                    $sources = [];
                    foreach ($before as $index => $previous) {
                        if (self::same($previous, $value)) {
                            $sources[] = self::extract($connection, $json, [...$path, $index]);
                        }
                    }
                    $sources = array_values(array_unique($sources));
                    if (count($sources) > 1) {
                        throw ValidationException::withMessages([
                            'data' => trans('messages.form_submission.precision_conflict'),
                        ]);
                    }
                    if ($sources === []) {
                        self::assertListOrigin($connection, $json, $before, $position, $value, $path);
                    }
                    $parts[] = $sources[0] ?? (array_key_exists($position, $before)
                        ? self::merge($connection, self::extract($connection, $json, [...$path, $position]), $before[$position], $value, [])
                        : self::encode($value));
                }

                return self::set($connection, $json, $path, '['.implode(',', $parts).']');
            }
            $before = (array) $before;
            $after = (array) $after;
            foreach (array_diff_key($before, $after) as $key => $_) {
                $json = self::remove($connection, $json, [...$path, $object ? (string) $key : $key]);
            }
            foreach ($after as $key => $value) {
                $child = [...$path, $object ? (string) $key : $key];
                $json = array_key_exists($key, $before)
                    ? self::merge($connection, $json, $before[$key], $value, $child)
                    : self::set($connection, $json, $child, self::encode($value));
            }

            return $json;
        }

        return self::set($connection, $json, $path, self::encode($after));
    }

    private static function assertListOrigin(
        Connection $connection,
        string $json,
        array $before,
        int $position,
        mixed $value,
        array $path,
    ): void {
        foreach ($before as $index => $previous) {
            if ($index === $position) {
                continue;
            }
            self::assertMovedNumbers(
                $connection,
                $json,
                $previous,
                $value,
                $before[$position] ?? null,
                [...$path, $index],
                [...$path, $position],
            );
        }
    }

    private static function assertMovedNumbers(
        Connection $connection,
        string $json,
        mixed $source,
        mixed $after,
        mixed $current,
        array $sourcePath,
        array $currentPath,
    ): void {
        if ((is_int($source) || is_float($source)) && (is_int($after) || is_float($after)) && $source == $after) {
            $exact = BigDecimal::of(self::extract($connection, $json, $sourcePath));
            if ($exact->isEqualTo(BigDecimal::of(self::encode($source)))) {
                return;
            }
            if ((is_int($current) || is_float($current))
                && $exact->isEqualTo(BigDecimal::of(self::extract($connection, $json, $currentPath)))) {
                return;
            }

            // A moved and edited row has no stable cell identity. Reusing its
            // rounded cast would manufacture a new number; review the move first.
            throw ValidationException::withMessages([
                'data' => trans('messages.form_submission.precision_conflict'),
            ]);
        }
        if ((is_array($source) || $source instanceof stdClass)
            && (is_array($after) || $after instanceof stdClass)) {
            $object = $source instanceof stdClass;
            $after = (array) $after;
            $current = is_array($current) || $current instanceof stdClass ? (array) $current : [];
            foreach ((array) $source as $key => $child) {
                if (array_key_exists($key, $after)) {
                    $part = $object ? (string) $key : $key;
                    self::assertMovedNumbers(
                        $connection,
                        $json,
                        $child,
                        $after[$key],
                        $current[$key] ?? null,
                        [...$sourcePath, $part],
                        [...$currentPath, $part],
                    );
                }
            }
        }
    }

    private static function same(mixed $before, mixed $after): bool
    {
        return self::comparable($before) === self::comparable($after);
    }

    private static function comparable(mixed $value): mixed
    {
        if ($value instanceof stdClass) {
            $value = get_object_vars($value);
        }
        if (!is_array($value)) {
            return $value;
        }
        if (!array_is_list($value)) {
            ksort($value);
        }

        return array_map(self::comparable(...), $value);
    }

    private static function set(Connection $connection, string $json, array $path, string $value): string
    {
        if ($path === []) {
            return $value;
        }
        [$sql, $bindings] = match ($connection->getDriverName()) {
            'pgsql' => [
                "SELECT jsonb_set(?::jsonb, ARRAY(SELECT jsonb_array_elements_text(?::jsonb)), ?::jsonb, true)::text AS value",
                [$json, self::encode(array_map('strval', $path)), $value],
            ],
            'sqlite' => ['SELECT json_set(?, ?, json(?)) AS value', [$json, self::sqlitePath($connection, $path), $value]],
            'mysql', 'mariadb' => ['SELECT JSON_SET(?, ?, JSON_EXTRACT(?, ?)) AS value', [$json, self::path($path), $value, '$']],
            default => throw new LogicException('Unsupported response JSON storage driver.'),
        };

        return $connection->selectOne($sql, $bindings)->value;
    }

    private static function remove(Connection $connection, string $json, array $path): string
    {
        [$sql, $bindings] = match ($connection->getDriverName()) {
            'pgsql' => ['SELECT (?::jsonb #- ARRAY(SELECT jsonb_array_elements_text(?::jsonb)))::text AS value', [$json, self::encode(array_map('strval', $path))]],
            'sqlite' => ['SELECT json_remove(?, ?) AS value', [$json, self::sqlitePath($connection, $path)]],
            'mysql', 'mariadb' => ['SELECT JSON_REMOVE(?, ?) AS value', [$json, self::path($path)]],
            default => throw new LogicException('Unsupported response JSON storage driver.'),
        };

        return $connection->selectOne($sql, $bindings)->value;
    }

    private static function extract(Connection $connection, string $json, array $path): string
    {
        [$sql, $bindings] = match ($connection->getDriverName()) {
            'pgsql' => ['SELECT (?::jsonb #> ARRAY(SELECT jsonb_array_elements_text(?::jsonb)))::text AS value', [$json, self::encode(array_map('strval', $path))]],
            'sqlite' => ['SELECT ? -> ? AS value', [$json, self::sqlitePath($connection, $path)]],
            'mysql', 'mariadb' => ['SELECT JSON_EXTRACT(?, ?) AS value', [$json, self::path($path)]],
            default => throw new LogicException('Unsupported response JSON storage driver.'),
        };

        return $connection->selectOne($sql, $bindings)->value;
    }

    private static function path(array $path): string
    {
        return '$'.implode('', array_map(
            fn (string|int $part): string => is_int($part) ? '['.$part.']' : '.'.self::encode($part),
            $path,
        ));
    }

    private static function sqlitePath(Connection $connection, array $path): string
    {
        foreach ($path as $part) {
            if (is_string($part) && !self::addressable($connection, $part)) {
                throw new LogicException(
                    'This SQLite build cannot address a JSON object key containing a double quote; 3.46 or later is required.',
                );
            }
        }

        return self::path($path);
    }

    private static function encode(mixed $value): string
    {
        return json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION);
    }
}
