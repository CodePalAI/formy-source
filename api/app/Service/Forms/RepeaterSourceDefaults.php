<?php

namespace App\Service\Forms;

class RepeaterSourceDefaults
{
    public static function forProperties(array $properties, array $answers): array
    {
        $scoped = false;
        foreach (RepeaterSchema::repeatersIn($properties) as $group) {
            foreach (RepeaterSchema::childFields($group) as $child) {
                $scoped = $scoped || isset($child['show_when']);
            }
        }
        if (!$scoped) {
            return [];
        }

        $defaults = [];
        foreach ($properties as $field) {
            if (!RepeaterConditions::isSource($field) || ($field['type'] ?? null) === 'computed'
                || !RepeaterSchema::flag($field['hidden'] ?? false)
                || (($field['type'] ?? null) === 'text'
                    && (!empty($field['generates_uuid']) || !empty($field['generates_auto_increment_id'])))) {
                continue;
            }
            $actions = $field['logic']['actions'] ?? [];
            if (isset($field['logic']['conditions']) && is_array($actions)
                && array_intersect($actions, ['show-block', 'hide-block'])) {
                continue;
            }
            $id = $field['id'];
            if (array_key_exists($id, $answers) && !in_array($answers[$id], [null, '', []], true)) {
                continue;
            }
            if ($field['type'] === 'date' && !empty($field['prefill_today'])) {
                $defaults[$id] = now()->format(!empty($field['time_only'])
                    ? 'H:i'
                    : (!empty($field['with_time']) ? 'Y-m-d H:i' : 'Y-m-d'));
            } elseif (isset($field['prefill'])) {
                $defaults[$id] = $field['prefill'];
            }
        }
        return $defaults;
    }
}
