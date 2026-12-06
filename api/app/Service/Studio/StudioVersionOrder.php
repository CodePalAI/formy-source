<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioDocument;

/**
 * Forms in the order of the version date printed on them ("04.2019"), the
 * only date a form itself carries: "the oldest form" and "the forms updated
 * last" are read by it. Forms that print no date are left out, and counted.
 */
class StudioVersionOrder
{
    /** The most forms "the oldest" names when several print that date. */
    private const MAX_TIED = 10;

    /**
     * The forms a sorted query names: its `limit` first, or for "the oldest"
     * (limit 1) every form that prints that date, up to ten.
     *
     * @param  list<string>  $ids
     * @param  array{order: string, limit: int}  $sort
     * @return array{rows: list<array{id: string, title: string, form_code: ?string, version_label: string}>, tied: int, undated: int}
     */
    public static function top(array $ids, array $sort): array
    {
        $sorted = self::sort($ids, $sort['order']);
        $count = $sort['limit'] === 1 ? min(max(1, $sorted['tied']), self::MAX_TIED) : $sort['limit'];

        return ['rows' => array_slice($sorted['rows'], 0, $count)] + $sorted;
    }

    /**
     * The dated forms among these, oldest or newest first; `tied` is how many
     * share the first one's date.
     *
     * @param  list<string>  $ids
     * @return array{rows: list<array{id: string, title: string, form_code: ?string, version_label: string}>, tied: int, undated: int}
     */
    public static function sort(array $ids, string $order): array
    {
        $rows = [];
        $undated = 0;
        foreach (array_chunk($ids, 1000) as $chunk) {
            foreach (StudioDocument::query()->whereIn('id', $chunk)->get(['id', 'title', 'form_code', 'version_label']) as $document) {
                $key = self::key($document->version_label);
                if ($key === null) {
                    $undated++;

                    continue;
                }
                $rows[] = [
                    'id' => (string) $document->id,
                    'title' => (string) $document->title,
                    'form_code' => $document->form_code,
                    'version_label' => trim((string) $document->version_label),
                    'key' => $key,
                ];
            }
        }

        $direction = $order === 'newest' ? -1 : 1;
        usort($rows, static fn (array $a, array $b) => $direction * ($a['key'] <=> $b['key'])
            ?: strnatcmp((string) $a['form_code'], (string) $b['form_code'])
            ?: strcmp($a['title'], $b['title'])
            // Copies of one form: the original (uploaded first) first, whatever order the rows came in.
            ?: strcmp($a['id'], $b['id']));

        $tied = count(array_filter($rows, static fn (array $row) => $row['key'] === ($rows[0]['key'] ?? null)));

        return [
            'rows' => array_map(static fn (array $row) => array_diff_key($row, ['key' => true]), $rows),
            'tied' => $tied,
            'undated' => $undated,
        ];
    }

    /** Year and month of a printed date, as one number: "04.2019" is 201904; a year alone is month 0. */
    public static function key(?string $label): ?int
    {
        if ($label === null || ! preg_match('/(?:(\d{1,2})\s*[.\/\-]\s*)?((?:19|20)\d{2})\s*$/u', trim($label), $match)) {
            return null;
        }
        $month = (int) ($match[1] ?? 0);

        return (int) $match[2] * 100 + ($month >= 1 && $month <= 12 ? $month : 0);
    }
}
