<?php

namespace App\Service\Mcp\Schemas;

final class Scalars
{
    public static function id(): ValueSchema
    {
        return ValueSchema::integer(1);
    }

    public static function reference(): ValueSchema
    {
        return ValueSchema::text(100, 1, '^[A-Za-z0-9][A-Za-z0-9_-]*$');
    }

    public static function field(): ValueSchema
    {
        return ValueSchema::text(202, 1, '^[A-Za-z0-9][A-Za-z0-9_-]{0,99}(?:::[A-Za-z0-9][A-Za-z0-9_-]{0,99})?$');
    }

    public static function uuid(): ValueSchema
    {
        return ValueSchema::text(36, 36, '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$');
    }

    public static function date(): ValueSchema
    {
        return ValueSchema::text(10, 10, '^(?!0000)[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])$', 'date');
    }

    public static function timestamp(): ValueSchema
    {
        return ValueSchema::text(20, 20, '^(?!0000)[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])T(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]Z$', 'date-time');
    }

    public static function offsetTimestamp(): ValueSchema
    {
        return ValueSchema::text(32, 20, '^(?!0000)[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])T(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](?:\.[0-9]{1,6})?(?!-00:00)(?:Z|[+-](?:0[0-9]|1[0-3]):[0-5][0-9]|[+-]14:00)$', 'date-time');
    }

    public static function decimal(int $integerDigits = 18): ValueSchema
    {
        if ($integerDigits < 1 || $integerDigits > 22) {
            throw new \InvalidArgumentException('Decimal integer precision must be between 1 and 22 digits.');
        }

        return ValueSchema::text($integerDigits + 8, 1, '^-?(?:0|[1-9][0-9]{0,'.($integerDigits - 1).'})(?:\.[0-9]{1,6})?$');
    }

    public static function cursor(): ValueSchema
    {
        return ValueSchema::text(4096, 1, '^v1\.[A-Za-z0-9+/=]+$');
    }
}
