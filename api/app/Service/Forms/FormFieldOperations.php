<?php

namespace App\Service\Forms;

use InvalidArgumentException;

final class FormFieldOperations
{
    public static function indexOf(array $fields, string $id): int
    {
        foreach ($fields as $index => $field) {
            if ($id !== '' && ($field['id'] ?? null) === $id) {
                return $index;
            }
        }

        return -1;
    }

    public static function insert(array $fields, array $field, ?string $anchorId, bool $before): array
    {
        $anchor = $anchorId === null ? null : self::indexOf($fields, $anchorId);
        if ($anchor === -1) {
            throw new InvalidArgumentException('Unknown field anchor.');
        }
        $position = $anchor === null ? ($before ? count($fields) : 0) : $anchor + ($before ? 0 : 1);
        array_splice($fields, $position, 0, [$field]);

        return $fields;
    }

    public static function move(array $fields, string $id, ?string $anchorId, bool $before): array
    {
        $index = self::indexOf($fields, $id);
        if ($index === -1) {
            throw new InvalidArgumentException('Unknown field.');
        }
        if ($id === $anchorId) {
            return $fields;
        }
        $field = $fields[$index];
        array_splice($fields, $index, 1);

        return self::insert($fields, $field, $anchorId, $before);
    }
}
