<?php

namespace App\Service\Mcp\Schemas;

use App\Service\Forms\SubmissionRowExpander;
use App\Service\Mcp\Projections\FieldDefinition;

final class FieldConstraints
{
    public const NUMERIC_TYPES = ['number', 'computed', 'rating', 'scale', 'slider'];

    public static function scalar(FieldDefinition $field, string $kind, ErrorCode $error, string $path): void
    {
        if (in_array($kind, ['missing', 'null'], true)) {
            return;
        }
        $allowed = match (true) {
            $field->uploads => ['artifacts', 'redacted'],
            in_array($field->type, self::NUMERIC_TYPES, true) => ['decimal'],
            in_array($field->type, ['checkbox', 'toggle_switch'], true) => ['boolean'],
            $field->type === 'date' => ['date', 'timestamp'],
            $field->type === 'multi_select' => ['choices'],
            $field->type === 'repeater' => ['repeater'],
            in_array($field->type, ['text', 'rich_text', 'email', 'phone_number', 'url', 'select', 'radio', 'barcode', 'qrcode'], true) => ['text'],
            default => [],
        };
        if (! in_array($kind, $allowed, true)) {
            throw ContractViolation::at($error, $path, ViolationCode::Unsupported);
        }
    }

    public static function aggregate(FieldDefinition $field, string $kind, ErrorCode $error, string $path): void
    {
        self::queryField($field, $error, $path);
        if (in_array($kind, ['sum', 'min', 'max'], true) && ! in_array($field->type, self::NUMERIC_TYPES, true)) {
            throw ContractViolation::at($error, $path, ViolationCode::Unsupported);
        }
    }

    public static function comparable(FieldDefinition $field, ErrorCode $error, string $path): void
    {
        self::queryField($field, $error, $path);
        if ($field->uploads || ! in_array($field->type, [...self::NUMERIC_TYPES, 'text', 'email', 'phone_number', 'url', 'select', 'radio', 'date', 'checkbox', 'toggle_switch'], true)) {
            throw ContractViolation::at($error, $path, ViolationCode::Unsupported);
        }
    }

    public static function queryField(FieldDefinition $field, ErrorCode $error, string $path): void
    {
        // Repeater item query units/quantifiers need a separate explicit contract.
        if (SubmissionRowExpander::splitColumnId($field->id) !== null) {
            throw ContractViolation::at($error, $path, ViolationCode::Unsupported);
        }
    }
}
