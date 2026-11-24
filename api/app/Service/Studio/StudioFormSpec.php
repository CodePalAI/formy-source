<?php

namespace App\Service\Studio;

/**
 * A generated form's spec, changed by ops rather than written again.
 *
 * Sections and fields carry stable ids ("s1", "f1") from the first turn on;
 * a spec without them (stored before) gets them when it is loaded. A
 * follow-up turn becomes a list of ops on those ids, and code applies them:
 * whatever no op names stays exactly as it was. What was done is said in
 * Hebrew by code, from the ops that applied.
 */
class StudioFormSpec
{
    public const OPS = ['add_section', 'remove_section', 'update_section', 'move_section', 'add_field', 'remove_field', 'update_field', 'move_field', 'set', 'set_signatures', 'set_signer'];

    public const SETTABLE = ['title', 'to', 'from', 'intro', 'declaration', 'form_code', 'version_label'];

    /** The field keys an update may change. */
    private const FIELD_KEYS = ['label', 'type', 'options', 'width', 'check_digit'];

    /** The longest id a section or field keeps: the generate response's `sections` say no longer one. */
    public const MAX_ID = 100;

    /**
     * Every section and field with an id, each its own; the ones it already
     * has are kept. One that is not short text (over {@see MAX_ID}), or that
     * an earlier section, or field, already has, is given a fresh one: an id
     * names one thing, for an op and for where the engine drew it.
     *
     * @param  array<string, mixed>  $spec
     * @return array<string, mixed>
     */
    public static function withIds(array $spec): array
    {
        $sections = array_values(array_filter((array) ($spec['sections'] ?? []), 'is_array'));
        $own = static fn (mixed $id) => is_string($id) && $id !== '' && mb_strlen($id) <= self::MAX_ID;
        $used = ['s' => [], 'f' => []];
        foreach ($sections as $section) {
            if ($own($section['id'] ?? null)) {
                $used['s'][$section['id']] = true;
            }
            foreach ((array) ($section['rows'] ?? []) as $row) {
                foreach ((array) $row as $field) {
                    if (is_array($field) && $own($field['id'] ?? null)) {
                        $used['f'][$field['id']] = true;
                    }
                }
            }
        }

        $next = static function (string $prefix) use (&$used): string {
            $n = 1;
            while (isset($used[$prefix]["{$prefix}{$n}"])) {
                $n++;
            }
            $used[$prefix]["{$prefix}{$n}"] = true;

            return "{$prefix}{$n}";
        };
        // The ids given so far: the first to have one keeps it.
        $given = ['s' => [], 'f' => []];
        $id = static function (string $prefix, mixed $id) use ($own, $next, &$given): string {
            $id = $own($id) && ! isset($given[$prefix][$id]) ? $id : $next($prefix);
            $given[$prefix][$id] = true;

            return $id;
        };

        foreach ($sections as $s => $section) {
            $sections[$s] = ['id' => $id('s', $section['id'] ?? null)] + $section;
            foreach (array_values((array) ($section['rows'] ?? [])) as $r => $row) {
                foreach (array_values((array) $row) as $f => $field) {
                    if (is_array($field)) {
                        $sections[$s]['rows'][$r][$f] = ['id' => $id('f', $field['id'] ?? null)] + $field;
                    }
                }
            }
        }

        $spec['sections'] = $sections;

        return $spec;
    }

    /**
     * The ops applied in order to the spec. An op that names nothing there,
     * or would leave the form without what it needs, is skipped and said.
     *
     * @param  array<string, mixed>  $spec  with ids
     * @param  list<array<string, mixed>>  $ops
     * @return array{spec: array<string, mixed>, done: list<string>, skipped: list<string>}
     */
    public static function apply(array $spec, array $ops): array
    {
        $done = [];
        $skipped = [];

        foreach (array_slice($ops, 0, 20) as $op) {
            if (! is_array($op) || ! in_array($op['op'] ?? null, self::OPS, true)) {
                continue;
            }

            [$spec, $said, $missing] = self::one($spec, $op);
            // Each op sees the sections in the order they print.
            $spec['sections'] = self::signersLast((array) ($spec['sections'] ?? []));
            if ($said !== null) {
                $done[] = $said;
            }
            if ($missing !== null) {
                $skipped[] = $missing;
            }
        }

        $spec = self::withIds($spec);
        foreach ($spec['sections'] as $index => $section) {
            $spec['sections'][$index]['n'] = $index + 1;
        }

        return ['spec' => $spec, 'done' => $done, 'skipped' => $skipped];
    }

    /** The reply for a follow-up turn, from what applied. */
    public static function reply(array $done, array $skipped): string
    {
        $lines = $done;
        foreach ($skipped as $missing) {
            $lines[] = $missing;
        }

        if ($done === []) {
            return trim(implode(' ', [...$skipped, trans('studio.generate.nothing_changed', [], 'he')]));
        }

        return trim(implode(' ', [...$lines, trans('studio.generate.rest_unchanged', [], 'he')]));
    }

    /**
     * The spec as the model sees it on a follow-up: ids, titles, fields.
     *
     * @param  array<string, mixed>  $spec
     */
    public static function describe(array $spec): string
    {
        return (string) json_encode([
            'title' => $spec['title'] ?? null,
            'to' => $spec['to'] ?? null,
            'from' => $spec['from'] ?? null,
            'intro' => $spec['intro'] ?? null,
            'sections' => array_map(static fn (array $section) => [
                'id' => $section['id'],
                'title' => $section['title'] ?? '',
                // Who signs this section at its end; null: it is signed with the rest.
                'signer' => $section['signer'] ?? null,
                'rows' => array_map(static fn (array $row) => array_map(static fn (array $field) => array_intersect_key($field, array_flip(['id', 'type', 'label', 'options', 'width'])), $row), (array) ($section['rows'] ?? [])),
            ], (array) ($spec['sections'] ?? [])),
            'declaration' => $spec['declaration'] ?? null,
            'signatures' => array_column((array) ($spec['signatures'] ?? []), 'role'),
            'form_code' => $spec['form_code'] ?? null,
            'version_label' => $spec['version_label'] ?? null,
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }

    /**
     * @return array{0: array<string, mixed>, 1: ?string, 2: ?string}  the spec, what was done, what was not found
     */
    private static function one(array $spec, array $op): array
    {
        $he = static fn (string $key, array $replace = []) => StudioHebrew::trans('studio.generate.' . $key, $replace);
        $sections = array_values((array) ($spec['sections'] ?? []));

        switch ($op['op']) {
            case 'add_section':
                $section = ['title' => self::text($op['title'] ?? null, 120) ?? '', 'rows' => self::rows($op['rows'] ?? [])];
                if (($signer = self::text($op['signer'] ?? null, 60)) !== null) {
                    $section = ['title' => $section['title'], 'signer' => $signer, 'rows' => $section['rows']];
                }
                $at = self::sectionAfter($sections, $op['after'] ?? null);
                array_splice($sections, $at, 0, [$section]);
                $fields = array_sum(array_map('count', $section['rows']));
                $n = self::landing($sections)[$at] + 1;

                return [array_replace($spec, ['sections' => self::signersLast($sections)]), StudioHebrew::trans('studio.generate.added_section', ['n' => $n, 'title' => $section['title'], 'count' => $fields], $fields), null];

            case 'remove_section':
                $index = self::sectionIndex($sections, $op['section'] ?? null);
                if ($index === null) {
                    return [array_replace($spec, ['sections' => array_values($sections)]), null, $he('section_not_found')];
                }
                $title = (string) ($sections[$index]['title'] ?? '');
                array_splice($sections, $index, 1);

                return [array_replace($spec, ['sections' => array_values($sections)]), $he('removed_section', ['title' => $title]), null];

            case 'update_section':
                $index = self::sectionIndex($sections, $op['section'] ?? null);
                $title = self::text($op['title'] ?? null, 120);
                if ($index === null || $title === null) {
                    return [array_replace($spec, ['sections' => array_values($sections)]), null, $he('section_not_found')];
                }
                $old = (string) ($sections[$index]['title'] ?? '');
                $sections[$index]['title'] = $title;

                return [array_replace($spec, ['sections' => array_values($sections)]), $he('renamed_section', ['old' => $old, 'new' => $title]), null];

            case 'move_section':
                $index = self::sectionIndex($sections, $op['section'] ?? null);
                if ($index === null) {
                    return [array_replace($spec, ['sections' => array_values($sections)]), null, $he('section_not_found')];
                }
                [$moved] = array_splice($sections, $index, 1);
                $at = self::sectionAfter($sections, $op['after'] ?? null, first: true);
                array_splice($sections, $at, 0, [$moved]);
                $n = self::landing($sections)[$at] + 1;

                return [array_replace($spec, ['sections' => self::signersLast($sections)]), $he('moved_section', ['title' => (string) ($moved['title'] ?? ''), 'n' => $n]), null];

            case 'add_field':
                $field = self::field(is_array($op['new_field'] ?? null) ? $op['new_field'] : []);
                $index = self::sectionIndex($sections, $op['section'] ?? null) ?? self::sectionOfField($sections, $op['after'] ?? null);
                if ($field === null || $index === null) {
                    return [array_replace($spec, ['sections' => array_values($sections)]), null, $he('section_not_found')];
                }
                $sections[$index]['rows'] = self::place((array) ($sections[$index]['rows'] ?? []), $field, $op['after'] ?? null, (bool) ($op['same_row'] ?? false));

                return [array_replace($spec, ['sections' => array_values($sections)]), $he('added_field', ['label' => $field['label'], 'section' => (string) ($sections[$index]['title'] ?? '')]), null];

            case 'remove_field':
                [$s, $r, $f] = self::fieldAt($sections, $op['field'] ?? null) ?? [null, null, null];
                if ($s === null) {
                    return [array_replace($spec, ['sections' => array_values($sections)]), null, $he('field_not_found')];
                }
                $label = (string) $sections[$s]['rows'][$r][$f]['label'];
                array_splice($sections[$s]['rows'][$r], $f, 1);
                $sections[$s]['rows'] = array_values(array_filter($sections[$s]['rows'], static fn (array $row) => $row !== []));

                return [array_replace($spec, ['sections' => array_values($sections)]), $he('removed_field', ['label' => $label, 'section' => (string) ($sections[$s]['title'] ?? '')]), null];

            case 'update_field':
                [$s, $r, $f] = self::fieldAt($sections, $op['field'] ?? null) ?? [null, null, null];
                $changes = is_array($op['changes'] ?? null) ? array_filter(array_intersect_key($op['changes'], array_flip(self::FIELD_KEYS)), static fn ($value) => $value !== null) : [];
                if ($s === null || $changes === []) {
                    return [array_replace($spec, ['sections' => array_values($sections)]), null, $he('field_not_found')];
                }
                $old = $sections[$s]['rows'][$r][$f];
                $updated = self::field(array_merge($old, $changes));
                if ($updated === null) {
                    return [array_replace($spec, ['sections' => array_values($sections)]), null, $he('field_not_found')];
                }
                $sections[$s]['rows'][$r][$f] = ['id' => $old['id']] + $updated;

                return [array_replace($spec, ['sections' => array_values($sections)]), $updated['label'] !== $old['label']
                    ? $he('renamed_field', ['old' => $old['label'], 'new' => $updated['label']])
                    : $he('updated_field', ['label' => $updated['label']]), null];

            case 'move_field':
                [$s, $r, $f] = self::fieldAt($sections, $op['field'] ?? null) ?? [null, null, null];
                if ($s === null) {
                    return [array_replace($spec, ['sections' => array_values($sections)]), null, $he('field_not_found')];
                }
                [$moved] = array_splice($sections[$s]['rows'][$r], $f, 1);
                $sections[$s]['rows'] = array_values(array_filter($sections[$s]['rows'], static fn (array $row) => $row !== []));
                $target = self::sectionIndex($sections, $op['section'] ?? null) ?? self::sectionOfField($sections, $op['after'] ?? null) ?? $s;
                $sections[$target]['rows'] = self::place((array) ($sections[$target]['rows'] ?? []), $moved, $op['after'] ?? null, (bool) ($op['same_row'] ?? false));

                return [array_replace($spec, ['sections' => array_values($sections)]), $he('moved_field', ['label' => (string) $moved['label'], 'section' => (string) ($sections[$target]['title'] ?? '')]), null];

            case 'set':
                $key = in_array($op['key'] ?? null, self::SETTABLE, true) ? $op['key'] : null;
                if ($key === null) {
                    return [array_replace($spec, ['sections' => array_values($sections)]), null, null];
                }
                $spec[$key] = self::text($op['value'] ?? null, $key === 'intro' ? 1000 : ($key === 'declaration' ? 2000 : 200));

                return [array_replace($spec, ['sections' => array_values($sections)]), $he('set_' . $key, ['value' => (string) ($spec[$key] ?? '')]), null];

            case 'set_signer':
                $index = self::sectionIndex($sections, $op['section'] ?? null);
                if ($index === null) {
                    return [array_replace($spec, ['sections' => array_values($sections)]), null, $he('section_not_found')];
                }
                $title = (string) ($sections[$index]['title'] ?? '');
                $signer = self::text($op['signer'] ?? null, 60);
                if ($signer === null) {
                    unset($sections[$index]['signer']);

                    return [array_replace($spec, ['sections' => array_values($sections)]), $he('cleared_signer', ['title' => $title]), null];
                }
                $sections[$index] = self::withSigner($sections[$index], $signer);

                return [array_replace($spec, ['sections' => array_values($sections)]), $he('set_signer', ['title' => $title, 'signer' => $signer]), null];

            default:
                $roles = array_values(array_slice(array_filter(array_map(static fn ($role) => self::text($role, 60), (array) ($op['roles'] ?? []))), 0, 4));
                $spec['signatures'] = array_map(static fn (string $role) => ['role' => $role], $roles);

                return [array_replace($spec, ['sections' => array_values($sections)]), $he('set_signatures', ['roles' => implode(', ', $roles)]), null];
        }
    }

    /**
     * The sections in the order the engine prints them: a section its own
     * signer signs (an approval) prints after the declaration and the
     * applicant's signatures, so every approval goes after every other
     * section, each group keeping its order. The engine keeps the number it
     * is given, and a form numbered in any other order would print its
     * sections out of order.
     *
     * @param  array<int, mixed>  $sections
     * @return list<array<string, mixed>>
     */
    public static function signersLast(array $sections): array
    {
        $sections = array_values(array_filter($sections, 'is_array'));
        $out = [];
        foreach (self::landing($sections) as $index => $at) {
            $out[$at] = $sections[$index];
        }
        ksort($out);

        return array_values($out);
    }

    /** @param  array<string, mixed>  $section */
    public static function isSigned(array $section): bool
    {
        return is_string($section['signer'] ?? null) && trim($section['signer']) !== '';
    }

    /**
     * Where each section lands once the approvals go last, by its place now.
     *
     * @param  list<array<string, mixed>>  $sections
     * @return array<int, int>
     */
    private static function landing(array $sections): array
    {
        $sections = array_values($sections);
        $unsigned = count(array_filter($sections, static fn (array $section) => ! self::isSigned($section)));
        [$plain, $signed, $at] = [0, 0, []];
        foreach ($sections as $index => $section) {
            $at[$index] = self::isSigned($section) ? $unsigned + $signed++ : $plain++;
        }

        return $at;
    }

    /**
     * A section with its signer, the key after its title as the spec keeps it.
     *
     * @param  array<string, mixed>  $section
     * @return array<string, mixed>
     */
    public static function withSigner(array $section, ?string $signer): array
    {
        $out = [];
        foreach ($section as $key => $value) {
            if ($key === 'signer') {
                continue;
            }
            $out[$key] = $value;
            if ($key === 'title' && $signer !== null) {
                $out['signer'] = $signer;
            }
        }

        return $out;
    }

    /**
     * The spec as an engine without a section's own signer row draws it:
     * every signer back on the closing signatures, in the order the
     * sections come, after the ones there are; the sections without the key.
     *
     * @param  array<string, mixed>  $spec
     * @return array<string, mixed>
     */
    public static function withSignersAtTheEnd(array $spec): array
    {
        $roles = array_values(array_filter(array_map(static fn ($signature) => is_array($signature) ? ($signature['role'] ?? null) : null, (array) ($spec['signatures'] ?? [])), 'is_string'));
        foreach ((array) ($spec['sections'] ?? []) as $index => $section) {
            if (! is_array($section)) {
                continue;
            }
            $signer = is_string($section['signer'] ?? null) ? trim($section['signer']) : '';
            if ($signer !== '' && ! in_array($signer, $roles, true)) {
                $roles[] = $signer;
            }
            unset($spec['sections'][$index]['signer']);
        }
        $spec['signatures'] = array_map(static fn (string $role) => ['role' => $role], $roles);

        return $spec;
    }

    /**
     * A field placed after another (in its row, or in a new row after it),
     * else at the end of the section in a row of its own.
     *
     * @param  list<list<array<string, mixed>>>  $rows
     * @return list<list<array<string, mixed>>>
     */
    private static function place(array $rows, array $field, mixed $after, bool $sameRow): array
    {
        foreach ($rows as $r => $row) {
            foreach ($row as $f => $existing) {
                if (($existing['id'] ?? null) === $after && is_string($after)) {
                    if ($sameRow && count($row) < 4) {
                        array_splice($rows[$r], $f + 1, 0, [$field]);
                    } else {
                        array_splice($rows, $r + 1, 0, [[$field]]);
                    }

                    return array_values($rows);
                }
            }
        }

        $rows[] = [$field];

        return array_values($rows);
    }

    /** The position after the section named, else the end (or the start, when `first`). */
    private static function sectionAfter(array $sections, mixed $after, bool $first = false): int
    {
        $index = self::sectionIndex($sections, $after);

        return $index === null ? ($first && $after === null ? 0 : count($sections)) : $index + 1;
    }

    private static function sectionIndex(array $sections, mixed $id): ?int
    {
        foreach ($sections as $index => $section) {
            if (is_string($id) && ($section['id'] ?? null) === $id) {
                return $index;
            }
        }

        return null;
    }

    private static function sectionOfField(array $sections, mixed $id): ?int
    {
        return (self::fieldAt($sections, $id) ?? [null])[0];
    }

    /** @return array{0: int, 1: int, 2: int}|null */
    private static function fieldAt(array $sections, mixed $id): ?array
    {
        if (! is_string($id)) {
            return null;
        }
        foreach ($sections as $s => $section) {
            foreach ((array) ($section['rows'] ?? []) as $r => $row) {
                foreach ((array) $row as $f => $field) {
                    if (($field['id'] ?? null) === $id) {
                        return [$s, $r, $f];
                    }
                }
            }
        }

        return null;
    }

    /** @return list<list<array<string, mixed>>> */
    private static function rows(mixed $rows): array
    {
        $out = [];
        foreach (array_slice(array_values(array_filter((array) $rows, 'is_array')), 0, 30) as $row) {
            $fields = array_values(array_filter(array_map(static fn ($field) => is_array($field) ? self::field($field) : null, array_slice(array_values($row), 0, 4))));
            if ($fields !== []) {
                $out[] = $fields;
            }
        }

        return $out;
    }

    /** @return array<string, mixed>|null a field as the generator keeps it, without its id */
    private static function field(array $field): ?array
    {
        $label = self::text($field['label'] ?? null, 120);
        if ($label === null) {
            return null;
        }

        return StudioFormGenerator::field(['label' => $label] + $field);
    }

    private static function text(mixed $value, int $limit): ?string
    {
        return is_string($value) && trim($value) !== '' ? mb_substr(trim($value), 0, $limit) : null;
    }
}
