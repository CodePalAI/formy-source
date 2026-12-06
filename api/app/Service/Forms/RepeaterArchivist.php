<?php

namespace App\Service\Forms;

/**
 * Keeps a group's removed child fields readable after they are gone.
 *
 * A form already archives whole questions: when an owner deletes a field, the
 * definition moves to `removed_properties` so that a submission collected
 * yesterday still renders "Company name: Acme" rather than an orphaned id.
 * Removing a *column* from a repeatable group is the same act one level down,
 * but it is invisible to that mechanism - the group property is still there,
 * so nothing is archived, and every historical entry keyed by the deleted
 * child id silently loses its label.
 *
 * For a group that records money against budget lines that is not cosmetic.
 * The owner drops a column they stopped using in March, and every response
 * from January onwards reports amounts against a blank heading.
 *
 * So removed children are archived inside the group that owned them, under
 * `repeater.removed_fields`. Keeping them local to the group (rather than
 * promoting them to the form's `removed_properties`) means child ids stay
 * parent-scoped: two groups may both have a child called `amount` without
 * either one inheriting the other's archived definition.
 *
 * This list is computed from what was previously stored, never from the
 * request. An author's payload cannot add to it, and cannot empty it.
 */
class RepeaterArchivist
{
    public const ARCHIVE_KEY = 'removed_fields';

    /**
     * A ceiling on how much history one group carries.
     *
     * Without it, an owner who reworks a group weekly for a year accumulates
     * hundreds of dead definitions in a column that is loaded on every form
     * read. The oldest entries are the least likely to still have answers
     * pointing at them, so they are the ones that go.
     */
    public const MAX_ARCHIVED_FIELDS = 60;

    /**
     * Carry archived children forward onto the properties about to be stored.
     *
     * @param  array<int, mixed>  $previousProperties  the form's stored definition
     * @param  array<int, mixed>  $nextProperties  the definition about to replace it
     * @return array<int, mixed>
     */
    public static function retainRemovedFields(array $previousProperties, array $nextProperties): array
    {
        $previousById = [];
        foreach ($previousProperties as $property) {
            if (RepeaterSchema::isRepeater($property) && filled($property['id'] ?? null)) {
                $previousById[(string) $property['id']] = $property;
            }
        }

        foreach ($nextProperties as $index => $property) {
            if (!RepeaterSchema::isRepeater($property)) {
                continue;
            }

            $id = filled($property['id'] ?? null) ? (string) $property['id'] : null;
            $previous = $id !== null ? ($previousById[$id] ?? null) : null;

            $archived = self::nextArchive($previous, $property);

            if ($archived === []) {
                unset($nextProperties[$index]['repeater'][self::ARCHIVE_KEY]);
                continue;
            }

            $nextProperties[$index]['repeater'][self::ARCHIVE_KEY] = $archived;
        }

        return $nextProperties;
    }

    /**
     * Active children first, then archived ones, de-duplicated by id.
     *
     * The order matters: a child that was removed and later re-added under the
     * same id must resolve to its *current* definition, not the archived one.
     *
     * @return array<int, array<string, mixed>>
     */
    public static function allFields(array $property): array
    {
        $fields = RepeaterSchema::childFields($property);
        $seen = [];
        foreach ($fields as $field) {
            if (filled($field['id'] ?? null)) {
                $seen[(string) $field['id']] = true;
            }
        }

        foreach (self::archivedFields($property) as $field) {
            $id = filled($field['id'] ?? null) ? (string) $field['id'] : null;
            if ($id === null || isset($seen[$id])) {
                continue;
            }
            $seen[$id] = true;
            $fields[] = $field;
        }

        return $fields;
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    public static function archivedFields(array $property): array
    {
        $archived = $property['repeater'][self::ARCHIVE_KEY] ?? [];
        if (!is_array($archived)) {
            return [];
        }

        return array_values(array_filter($archived, fn ($field) => is_array($field) && filled($field['id'] ?? null)));
    }

    /**
     * Ids a group no longer collects but can still explain.
     *
     * @return array<int, string>
     */
    public static function archivedIds(array $property): array
    {
        return array_map(
            fn (array $field) => (string) $field['id'],
            self::archivedFields($property)
        );
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private static function nextArchive(?array $previous, array $next): array
    {
        if ($previous === null) {
            // A brand-new group, or one the author re-created under a fresh
            // id. Either way it has no history to inherit, and accepting an
            // archive from the request would let a caller write arbitrary
            // labels into a field that is meant to be server-computed.
            return [];
        }

        $liveIds = [];
        foreach (RepeaterSchema::childFields($next) as $field) {
            if (filled($field['id'] ?? null)) {
                $liveIds[(string) $field['id']] = true;
            }
        }

        $archived = [];
        $seen = [];

        // Previously archived definitions stay archived, unless the id came
        // back - a re-added child is answered by its live definition again.
        foreach (self::archivedFields($previous) as $field) {
            $id = (string) $field['id'];
            if (isset($liveIds[$id]) || isset($seen[$id])) {
                continue;
            }
            $seen[$id] = true;
            $archived[] = $field;
        }

        foreach (RepeaterSchema::childFields($previous) as $field) {
            $id = filled($field['id'] ?? null) ? (string) $field['id'] : null;
            if ($id === null || isset($liveIds[$id]) || isset($seen[$id])) {
                continue;
            }
            $seen[$id] = true;
            $archived[] = self::compact($field);
        }

        if (count($archived) > self::MAX_ARCHIVED_FIELDS) {
            $archived = array_slice($archived, -self::MAX_ARCHIVED_FIELDS);
        }

        return $archived;
    }

    /**
     * Reduce a child definition to what a reader needs to label an answer.
     *
     * An archived child is never rendered as an input again, so its validation
     * settings, placeholders and help text are dead weight in a column read on
     * every form load. Its options are kept because a stored answer may be an
     * option id that only that catalog can turn back into a name.
     *
     * @return array<string, mixed>
     */
    private static function compact(array $field): array
    {
        $keep = ['id', 'name', 'type', 'select', 'multi_select', 'decimal_places', 'date_format', 'with_time',
            'hidden', 'mode', 'output_format', 'duration_style', 'hide_zero_units', 'negative_behavior', 'negative_text',
            'empty_text', 'display_template', 'display_style'];

        $compact = [];
        foreach ($keep as $key) {
            if (array_key_exists($key, $field)) {
                $compact[$key] = $field[$key];
            }
        }

        $compact['archived'] = true;

        return $compact;
    }
}
