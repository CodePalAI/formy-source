<?php

namespace App\Service\Mcp\Schemas;

use DateTimeImmutable;
use DateTimeZone;
use stdClass;

final class CreatedAtWindow
{
    public static function schema(): ValueSchema
    {
        return ValueSchema::object([
            'from' => Scalars::offsetTimestamp(), 'before' => Scalars::offsetTimestamp(),
        ], required: [], minProperties: 1);
    }

    public static function normalize(stdClass $window): stdClass
    {
        $validator = new SchemaValidator();
        $result = $validator->validate(self::schema(), $window);
        foreach (get_object_vars($result) as $key => $value) {
            $date = (new DateTimeImmutable($value))->setTimezone(new DateTimeZone('UTC'));
            $fraction = rtrim($date->format('u'), '0');
            $canonical = $date->format('Y-m-d\TH:i:s').($fraction === '' ? '' : '.'.$fraction).'Z';
            $result->{$key} = $validator->validate(Scalars::offsetTimestamp(), $canonical);
        }
        if (isset($result->from, $result->before)
            && new DateTimeImmutable($result->from) >= new DateTimeImmutable($result->before)) {
            throw ContractViolation::at(ErrorCode::InvalidInput, '$.created_at', ViolationCode::Constraint);
        }

        return $result;
    }

    public static function databaseValue(string $canonical): string
    {
        (new SchemaValidator())->validate(Scalars::offsetTimestamp(), $canonical);

        return (new DateTimeImmutable($canonical))->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s.u');
    }

    public static function contains(stdClass $window, string $createdAt): bool
    {
        $created = new DateTimeImmutable($createdAt);

        return (! isset($window->from) || $created >= new DateTimeImmutable($window->from))
            && (! isset($window->before) || $created < new DateTimeImmutable($window->before));
    }
}
