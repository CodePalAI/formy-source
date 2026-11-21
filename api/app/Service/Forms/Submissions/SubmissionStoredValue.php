<?php

namespace App\Service\Forms\Submissions;

use App\Service\Mcp\Projections\FieldDefinition;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\FieldConstraints;
use App\Service\Mcp\Schemas\ScalarValue;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Schemas\ValueSchema;
use App\Service\Mcp\Schemas\ViolationCode;
use Brick\Math\BigDecimal;
use DateTimeImmutable;
use DateTimeZone;
use JsonException;
use stdClass;

final class SubmissionStoredValue
{
    public static function atom(stdClass $atom, FieldDefinition $field): mixed
    {
        if (! is_string($atom->text ?? null)) {
            throw self::unsupported();
        }
        $text = $atom->text;
        $validator = new SchemaValidator();
        if ($field->uploads) {
            // Presence is all a redacted artifact cell discloses.
            return $text;
        }
        if (in_array($field->type, FieldConstraints::NUMERIC_TYPES, true)) {
            if (! in_array($atom->kind, ['number', 'string'], true)
                || ! preg_match('/^-?(?:0|[1-9][0-9]{0,17})(?:[.][0-9]{1,100})?$/D', $text)) {
                throw self::unsupported();
            }
            $value = (string) BigDecimal::of($text)->strippedOfTrailingZeros();

            return $validator->validate(Scalars::decimal(), $value, ErrorCode::UnsupportedContract);
        }
        if (in_array($field->type, ['checkbox', 'toggle_switch'], true)) {
            if ($atom->kind !== 'boolean' || ! in_array($text, ['true', 'false'], true)) {
                throw self::unsupported();
            }

            return $text === 'true';
        }
        if ($field->type === 'date') {
            if ($atom->kind !== 'string') {
                throw self::unsupported();
            }

            return strlen($text) === 10
                ? $validator->validate(Scalars::date(), $text, ErrorCode::UnsupportedContract)
                : self::timestamp($text);
        }
        if ($field->type === 'multi_select') {
            if ($atom->kind !== 'array') {
                throw self::unsupported();
            }

            try {
                $values = json_decode($text, false, 8, JSON_THROW_ON_ERROR);
            } catch (JsonException) {
                throw self::unsupported();
            }

            return $validator->validate(
                ValueSchema::list(ValueSchema::text(500), 100),
                $values,
                ErrorCode::UnsupportedContract,
            );
        }
        FieldConstraints::scalar($field, 'text', ErrorCode::UnsupportedContract, '$.fields');
        if ($atom->kind !== 'string') {
            throw self::unsupported();
        }

        return $validator->validate(ValueSchema::text(4096), $text, ErrorCode::UnsupportedContract);
    }

    public static function scalar(string $kind, ?string $value): stdClass
    {
        $scalar = in_array($kind, ['missing', 'null'], true)
            ? (object) ['kind' => $kind]
            : (object) ['kind' => $kind, 'value' => $kind === 'boolean' ? match ($value) {
                'true' => true,
                'false' => false,
                default => throw self::unsupported(),
            } : $value];

        return (new SchemaValidator())->validate(ScalarValue::schema(), $scalar, ErrorCode::UnsupportedContract);
    }

    public static function timestamp(string $value, ?string $databaseTimezone = null): string
    {
        if ($databaseTimezone !== null) {
            $format = '!Y-m-d H:i:s';
            $date = DateTimeImmutable::createFromFormat($format, $value, new DateTimeZone($databaseTimezone));
            $original = $value;
            $comparison = 'Y-m-d H:i:s';
        } else {
            if (! preg_match('/^([0-9]{4}-[0-9]{2}-[0-9]{2}T(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9])(?:[.]0{1,6})?(Z|[+-](?:0[0-9]|1[0-3]):[0-5][0-9]|[+-]14:00)$/D', $value, $parts)) {
                throw self::unsupported();
            }
            $original = $parts[1].($parts[2] === 'Z' ? '+00:00' : $parts[2]);
            $date = DateTimeImmutable::createFromFormat('!Y-m-d\TH:i:sP', $original);
            $comparison = 'Y-m-d\TH:i:sP';
        }
        if ($date === false || DateTimeImmutable::getLastErrors() !== false || $date->format($comparison) !== $original) {
            throw self::unsupported();
        }

        return (new SchemaValidator())->validate(
            Scalars::timestamp(),
            $date->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s\Z'),
            ErrorCode::UnsupportedContract,
        );
    }

    private static function unsupported(): ContractViolation
    {
        return ContractViolation::at(ErrorCode::UnsupportedContract, '$.fields', ViolationCode::Unsupported);
    }
}
