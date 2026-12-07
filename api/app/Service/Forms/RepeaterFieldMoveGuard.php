<?php

namespace App\Service\Forms;

/**
 * A schema move changes an answer path, not just its visual position. Run this
 * against the raw proposed definition and the persisted integration inventory.
 * It does not rewrite definitions, mappings, archives or submission answers.
 */
class RepeaterFieldMoveGuard
{
    private const FIELD_KEYS = [
        'field', 'field_id', 'fieldId', 'source_field', 'source_field_id',
        'from_field', 'to_field', 'date_field', 'total_must_equal',
        'email_field_id', 'phone_field_id', 'currency_field_id', 'rate_field_id',
    ];

    /**
     * @return array<string, array{code: string, field: string, consumer: string}>
     */
    public function violations(
        array $previousProperties,
        array $properties,
        array $formSettings = [],
        iterable $integrations = [],
    ): array {
        $before = array_column($previousProperties, null, 'id');
        $after = array_column($properties, null, 'id');
        $integrations = is_array($integrations) ? $integrations : iterator_to_array($integrations, false);
        $moves = [];
        foreach ($properties as $groupIndex => $group) {
            if (!is_array($group) || ($group['type'] ?? null) !== 'repeater' || empty($group['id'])) {
                continue;
            }
            $previousChildren = array_column(RepeaterSchema::childFields($before[$group['id']] ?? []), null, 'id');
            foreach (RepeaterSchema::childFields($group) as $childIndex => $child) {
                $id = $child['id'] ?? '';
                if (!isset($before[$id]) || isset($after[$id]) || isset($previousChildren[$id])) {
                    continue;
                }
                $moves[$id][] = [
                    'group' => $group,
                    'child' => $child,
                    'path' => "properties.{$groupIndex}.repeater.fields.{$childIndex}",
                ];
            }
        }

        $errors = [];
        foreach ($moves as $sourceId => $destinations) {
            $sourceId = (string) $sourceId;
            $source = $before[$sourceId];
            foreach ($destinations as $destination) {
                $group = $destination['group'];
                $path = $destination['path'];
                $add = function (string $code, string $consumer) use (&$errors, $path, $source): void {
                    $errors[$path] ??= [
                        'code' => $code,
                        'field' => (string) ($source['name'] ?? ''),
                        'consumer' => $consumer,
                    ];
                };

                if (count($destinations) !== 1) {
                    $add('ambiguous_destination', (string) ($group['name'] ?? ''));
                }
                foreach ($properties as $property) {
                    if (!is_array($property)) {
                        continue;
                    }
                    $top = $property;
                    unset($top['repeater']);
                    foreach ($this->references($top) as $reference) {
                        if ($reference['id'] === $sourceId) {
                            $add('scalar_consumer', (string) ($property['name'] ?? ''));
                        }
                    }
                    if (($property['type'] ?? null) !== 'repeater') {
                        continue;
                    }
                    $children = RepeaterSchema::childFields($property);
                    $hasSibling = in_array($sourceId, array_column($children, 'id'), true);
                    foreach ($children as $child) {
                        if ($property['id'] === $group['id'] && $child['id'] === $sourceId) {
                            continue;
                        }
                        foreach ($this->references($child) as $reference) {
                            if ($reference['id'] !== $sourceId || $reference['scope'] === 'item') {
                                continue;
                            }
                            if ($reference['scope'] === null && $hasSibling) {
                                continue;
                            }
                            // Explicit form references must have been remapped
                            // to item scope by the move, not left dangling.
                            $add('scalar_consumer', (string) ($child['name'] ?? ''));
                        }
                    }
                }

                $settings = array_diff_key($formSettings, array_flip(['properties', 'removed_properties', 'integrations', 'workspace']));
                foreach ($this->references($settings) as $reference) {
                    if ($reference['id'] === $sourceId) {
                        $add('form_setting', (string) ($formSettings['title'] ?? ''));
                    }
                }
                if (is_string($settings['custom_code'] ?? null) && str_contains($settings['custom_code'], $sourceId)) {
                    $add('form_setting', (string) ($formSettings['title'] ?? ''));
                }
                foreach ($integrations as $integration) {
                    $data = $integration['data'] ?? [];
                    if (is_array($data) && in_array($integration['integration_id'] ?? null, ['google_sheets', 'google_sheets_v2'], true)) {
                        // Exported column identities are history, not scalar mappings.
                        $data = array_diff_key($data, ['columns' => true, 'column_ownership' => true, 'columns_signature' => true]);
                    }
                    // Only configuration and delivery logic are live, never frozen receipts.
                    $logicReferences = array_column($this->references($integration['logic'] ?? []), 'id');
                    if ($this->integrationUses($data, $sourceId) || in_array($sourceId, $logicReferences, true)) {
                        $add('integration_consumer', (string) ($integration['name'] ?? $integration['integration_id'] ?? ''));
                    }
                }

                $siblingIds = array_column(RepeaterSchema::childFields($group), 'id');
                foreach ($this->references($destination['child']) as $reference) {
                    $id = $reference['id'];
                    if ($reference['scope'] !== null || $id === $sourceId) {
                        continue;
                    }
                    if (isset($before[$id]) && in_array($id, $siblingIds, true)) {
                        $add('ambiguous_reference', (string) ($before[$id]['name'] ?? ''));
                    }
                }
            }
        }

        return $errors;
    }

    private function integrationUses(mixed $value, string $id, int $depth = 0): bool
    {
        if ($depth > 32) {
            return true;
        }
        if (is_string($value)) {
            if ($value === $id) {
                return true;
            }
            foreach ($this->references($value) as $reference) {
                if ($reference['id'] === $id) {
                    return true;
                }
            }
        }
        if (!is_array($value)) {
            return false;
        }
        foreach ($value as $key => $child) {
            if ((string) $key === $id || $this->integrationUses($child, $id, $depth + 1)) {
                return true;
            }
        }

        return false;
    }

    /**
     * @return array<int, array{id: string, scope: ?string}>
     */
    private function references(mixed $value, array $path = [], int $depth = 0): array
    {
        if ($depth > 32) {
            return [];
        }
        $references = [];
        if (is_string($value)) {
            preg_match_all('/\{([a-zA-Z0-9_-]+)\}/', $value, $formulas);
            foreach ($formulas[1] as $id) {
                $references[] = ['id' => $id, 'scope' => null];
            }
            preg_match_all('/\bmention-field-id\s*=\s*(["\'])(.*?)\1/i', $value, $mentions);
            foreach ($mentions[2] as $id) {
                $references[] = ['id' => $id, 'scope' => 'form'];
            }
            if (in_array(end($path), self::FIELD_KEYS, true)) {
                $references[] = ['id' => $value, 'scope' => null];
            }

            return $references;
        }
        if (!is_array($value)) {
            return [];
        }
        foreach (['property_meta', 'field_ref'] as $key) {
            if (isset($value[$key]['id'])) {
                $references[] = [
                    'id' => (string) $value[$key]['id'],
                    'scope' => $value[$key]['scope'] ?? 'form',
                ];
            }
        }
        foreach ($value as $key => $child) {
            if (in_array($key, ['id', 'name', 'type', 'label', 'property_meta', 'field_ref'], true)) {
                continue;
            }
            array_push($references, ...$this->references($child, [...$path, $key], $depth + 1));
        }

        return $references;
    }
}
