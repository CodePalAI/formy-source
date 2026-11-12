<?php

namespace Tests\Helpers;

use App\Service\Mcp\Schemas\JsonValue;
use stdClass;

final class McpDraftLogic
{
    public static function rule(?array $conditions = null, ?array $actions = null): array
    {
        return [
            'conditions' => $conditions ?? [
                'kind' => 'number', 'field_id' => 'amount', 'operator' => 'greater_than', 'value' => 10,
            ],
            'actions' => $actions ?? [['kind' => 'hide-block']],
        ];
    }

    public static function arguments(array $fixture, ?array $logic = null, array $fieldIds = ['name']): stdClass
    {
        $arguments = McpAuthoring::arguments($fixture, ['field_ids' => $fieldIds]);
        $arguments->logic = json_decode(json_encode($logic ?? self::rule(), JsonValue::FLAGS), false, 32, JSON_THROW_ON_ERROR);

        return $arguments;
    }
}
