<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioDocumentVersion;
use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunItem;
use Illuminate\Support\Facades\DB;

/**
 * The version numbers people see. A document's numbered versions are the
 * ones that reached its library: the file it came as, every version a
 * person approved (one approved and later undone too: it was the library's
 * for a while) and whichever is current - numbered 1, 2, 3… in the order
 * they reached it, so an approval always takes the next number and none
 * moves. A run's result nobody approved (waiting for review, rejected, or
 * undone before it was approved) is a proposal: it takes no number. A run
 * hidden from the lists (`hidden_at`, studio:prune-history) hides what it
 * made, unless that is current.
 *
 * The stored `number` names a file's place in storage and stays inside.
 */
final class StudioVersionNumbers
{
    public const PENDING = 'pending';

    public const NOT_APPROVED = 'not_approved';

    /**
     * @param  list<string>  $documentIds
     * @return array<string, array{numbers: array<string, int>, undone: array<string, true>, proposals: array<string, array{state: string, run_id: string}>}>
     */
    public static function of(array $documentIds): array
    {
        $out = [];
        foreach (array_chunk(array_values(array_unique(array_map('strval', $documentIds))), 500) as $chunk) {
            $rows = DB::table('studio_document_versions as v')
                ->join('studio_documents as d', 'd.id', '=', 'v.document_id')
                ->leftJoin('studio_run_items as i', static function ($join) {
                    $join->on('i.result_version_id', '=', 'v.id')->where('i.is_preview', false);
                })
                ->leftJoin('studio_runs as r', 'r.id', '=', 'v.run_id')
                ->whereIn('v.document_id', $chunk)
                ->get(['v.id', 'v.document_id', 'v.run_id', 'v.number', 'v.created_at', 'd.current_version_id', 'i.status', 'i.reviewed_at', 'r.hidden_at', 'r.status as run_status']);

            $byDocument = [];
            foreach ($rows as $row) {
                $byDocument[(string) $row->document_id][] = $row;
            }
            foreach ($byDocument as $documentId => $versions) {
                $out[$documentId] = self::numbered($versions);
            }
        }
        foreach ($documentIds as $documentId) {
            $out[(string) $documentId] ??= ['numbers' => [], 'undone' => [], 'proposals' => []];
        }

        return $out;
    }

    /**
     * One document's numbers, set on its loaded versions and current version
     * (`displayNumber`, `undone`), and its count of numbered versions as
     * `versions_count`.
     *
     * @param  iterable<StudioDocument>  $documents
     */
    public static function apply(iterable $documents): void
    {
        $documents = collect($documents);
        $all = self::of($documents->pluck('id')->all());

        foreach ($documents as $document) {
            $numbers = $all[(string) $document->id];
            $versions = $document->relationLoaded('versions') ? $document->versions->all() : [];
            if ($document->relationLoaded('currentVersion') && $document->currentVersion !== null) {
                $versions[] = $document->currentVersion;
            }
            foreach ($versions as $version) {
                self::mark($version, $numbers);
            }
            $document->setAttribute('versions_count', count($numbers['numbers']));
        }
    }

    /**
     * @param  array{numbers: array<string, int>, undone: array<string, true>}  $numbers
     */
    public static function mark(StudioDocumentVersion $version, array $numbers): void
    {
        $version->displayNumber = $numbers['numbers'][(string) $version->id] ?? null;
        $version->undone = isset($numbers['undone'][(string) $version->id]);
    }

    /**
     * @param  list<object>  $versions
     * @return array{numbers: array<string, int>, undone: array<string, true>, proposals: array<string, array{state: string, run_id: string}>}
     */
    private static function numbered(array $versions): array
    {
        $applied = [];
        $undone = [];
        $proposals = [];

        foreach ($versions as $row) {
            $id = (string) $row->id;
            $current = (string) $row->current_version_id === $id;
            $approved = $row->status === StudioRunItem::STATUS_APPROVED
                || ($row->status === StudioRunItem::STATUS_ROLLED_BACK && $row->reviewed_at !== null);

            if ($row->run_id !== null && $row->hidden_at !== null && ! $current) {
                continue;
            }
            if ($row->run_id === null || $approved || $current) {
                $at = $row->run_id === null ? $row->created_at : ($row->reviewed_at ?? $row->created_at);
                $applied[] = [
                    'id' => $id,
                    'at' => (int) strtotime((string) $at),
                    'created' => (int) strtotime((string) $row->created_at),
                    'number' => (int) $row->number,
                ];
                if ($approved && $row->status === StudioRunItem::STATUS_ROLLED_BACK) {
                    $undone[$id] = true;
                }

                continue;
            }

            $waiting = ($row->status === null || in_array($row->status, StudioRunItem::REVIEWABLE_STATUSES, true))
                && $row->run_status !== StudioRun::STATUS_ROLLED_BACK;
            $proposals[$id] = ['state' => $waiting ? self::PENDING : self::NOT_APPROVED, 'run_id' => (string) $row->run_id];
        }

        usort($applied, static fn (array $a, array $b) => [$a['at'], $a['created'], $a['number']] <=> [$b['at'], $b['created'], $b['number']]);
        $numbers = [];
        foreach ($applied as $index => $version) {
            $numbers[$version['id']] = $index + 1;
        }

        return ['numbers' => $numbers, 'undone' => $undone, 'proposals' => $proposals];
    }
}
