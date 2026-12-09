<?php

namespace App\Service\Mcp\Schemas;

final class ScalarValue
{
    public static function schema(int $textLimit = 4096, bool $includeMissing = true): ValueSchema
    {
        $cases = [];
        foreach (['text' => ValueSchema::text($textLimit), 'decimal' => Scalars::decimal(), 'boolean' => ValueSchema::boolean(), 'date' => Scalars::date(), 'timestamp' => Scalars::timestamp()] as $tag => $value) {
            $cases[$tag] = ValueSchema::object(['kind' => ValueSchema::enum([$tag]), 'value' => $value]);
        }
        foreach ($includeMissing ? ['null', 'missing'] : ['null'] as $tag) {
            $cases[$tag] = ValueSchema::object(['kind' => ValueSchema::enum([$tag])]);
        }

        return ValueSchema::variant('kind', $cases);
    }
}
