<?php

namespace App\Service\Forms;

/**
 * A compact record of how a group looked when a response was collected.
 *
 * Every other answer on a form is a scalar the owner can still read years
 * later even if the question was reworded. A group answer is not: it is a list
 * of objects keyed by child ids, and those ids mean nothing without the
 * definition that named them. Read it against today's definition and a
 * response from March is relabelled by a column the owner added in July.
 *
 * That matters most exactly where this feature is used. A response that split
 * an invoice across three budget lines is an accounting record. If the owner
 * later renames "סעיף א" the historical row must keep saying what it said when
 * the money was allocated, not what the same slot is called now.
 *
 * So the definition travels with the response, in submission `meta`, captured
 * from the *stored* form rather than the request. It is deliberately small -
 * ids, labels, types, and the settings a reader needs to format a value - and
 * it is written only for forms that actually use a group. Nothing else on the
 * platform pays for it.
 *
 * `meta.computed` is the existing precedent for this shape, including the
 * version marker that lets a later reader recognise an older layout instead of
 * guessing.
 */
class RepeaterSnapshot
{
    public const META_KEY = 'repeaters';

    /**
     * Bump when the stored layout changes in a way a reader must notice.
     */
    public const VERSION = 1;

    /**
     * Build the snapshot for a form, or null when it has no groups.
     *
     * @param  iterable<mixed>  $properties  trusted, stored form properties
     * @return array{version: int, groups: array<string, array<string, mixed>>}|null
     */
    public static function capture(iterable $properties): ?array
    {
        $groups = [];

        foreach ($properties as $property) {
            if (!RepeaterSchema::isRepeater($property) || !filled($property['id'] ?? null)) {
                continue;
            }

            $config = RepeaterSchema::config($property);

            $groups[(string) $property['id']] = [
                'name' => $property['name'] ?? null,
                'entry_label' => $config['entry_label'],
                'total_field' => $config['total_field'],
                'total_label' => $config['total_label'],
                'fields' => array_values(array_map(
                    fn (array $field) => self::field($field),
                    RepeaterArchivist::allFields($property)
                )),
            ];
        }

        if ($groups === []) {
            return null;
        }

        return ['version' => self::VERSION, 'groups' => $groups];
    }

    /**
     * The child definitions to read a stored answer with.
     *
     * Falls back to the live form definition when a response predates the
     * snapshot, which is the honest answer for historical rows: today's labels
     * are a guess, but they are a better guess than a bare id.
     *
     * @param  array<string, mixed>|null  $meta  submission meta
     * @param  array<string, mixed>|null  $property  the live group definition
     * @return array<int, array<string, mixed>>
     */
    public static function fieldsFor(?array $meta, string $groupId, ?array $property = null): array
    {
        $snapshot = self::groupIn($meta, $groupId);

        if ($snapshot !== null && is_array($snapshot['fields'] ?? null) && $snapshot['fields'] !== []) {
            return array_values(array_filter($snapshot['fields'], fn ($field) => is_array($field) && filled($field['id'] ?? null)));
        }

        return $property === null ? [] : RepeaterArchivist::allFields($property);
    }

    /**
     * The label to show for a group, preferring what the respondent saw.
     */
    public static function nameFor(?array $meta, string $groupId, ?array $property = null): ?string
    {
        $snapshot = self::groupIn($meta, $groupId);
        $name = $snapshot['name'] ?? null;

        if (is_string($name) && trim($name) !== '') {
            return $name;
        }

        $live = $property['name'] ?? null;

        return is_string($live) && trim($live) !== '' ? $live : null;
    }

    /**
     * @return array<string, mixed>|null
     */
    public static function groupIn(?array $meta, string $groupId): ?array
    {
        $snapshot = $meta[self::META_KEY] ?? null;
        if (!is_array($snapshot)) {
            return null;
        }

        $group = $snapshot['groups'][$groupId] ?? null;

        return is_array($group) ? $group : null;
    }

    /**
     * @return array<string, mixed>
     */
    private static function field(array $field): array
    {
        $keep = ['id', 'name', 'type', 'select', 'multi_select', 'decimal_places', 'date_format', 'with_time', 'archived',
            'hidden', 'mode', 'output_format', 'duration_style', 'hide_zero_units', 'negative_behavior', 'negative_text',
            'empty_text', 'display_template', 'display_style'];

        $compact = [];
        foreach ($keep as $key) {
            if (array_key_exists($key, $field)) {
                $compact[$key] = $field[$key];
            }
        }

        return $compact;
    }
}
