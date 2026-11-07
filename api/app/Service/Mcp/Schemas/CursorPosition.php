<?php

namespace App\Service\Mcp\Schemas;

use stdClass;

/** A bounded keyset position, not SQL, an offset, a provider token, or arbitrary JSON. */
final readonly class CursorPosition
{
    /** @param list<stdClass> $keys Scalar values in the validated query's stable order. */
    public function __construct(public int $rowId, public array $keys)
    {
        (new SchemaValidator())->validate(self::schema(), $this->toObject());
    }

    public function toObject(): stdClass
    {
        return (object) ['row_id' => $this->rowId, 'keys' => $this->keys];
    }

    public static function schema(): ValueSchema
    {
        return ValueSchema::object([
            'row_id' => Scalars::id(),
            'keys' => ValueSchema::list(ScalarValue::schema(textLimit: 256), 3),
        ]);
    }
}
