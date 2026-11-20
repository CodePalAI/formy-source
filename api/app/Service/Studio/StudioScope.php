<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioRun;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;

/**
 * Which documents a run covers.
 *
 * A run is created from an explicit selection or from a library filter, and
 * is resolved to explicit ids once, at creation: the plan is reviewed
 * against a concrete set, and a filter re-evaluated at start time could
 * quietly run it over documents nobody looked at.
 */
class StudioScope
{
    public function __construct(private StudioLibrary $library)
    {
    }

    /**
     * A request's kept selection said back as `POST /chat`'s own `scope`, so
     * it can be asked again over the same forms: null is the whole library,
     * asked of it on purpose; else the filter it was asked under, or the
     * forms it named.
     *
     * @param  array<string, mixed>|null  $selection  as a turn keeps it: {document_ids, total, filter}
     * @return array{document_ids: list<string>}|array{filter: array<string, mixed>}|null
     */
    public static function asRequest(?array $selection): ?array
    {
        if ($selection === null) {
            return null;
        }
        if (is_array($selection['filter'] ?? null) && $selection['filter'] !== []) {
            return ['filter' => $selection['filter']];
        }

        return ['document_ids' => array_values(array_map('strval', (array) ($selection['document_ids'] ?? [])))];
    }

    /**
     * @param  list<string>|null  $documentIds
     * @param  array<string, mixed>|null  $filter
     * @return array{document_ids: list<string>, filter: ?array, total: int}
     */
    public function resolve(Workspace $workspace, ?array $documentIds, ?array $filter): array
    {
        if ($documentIds !== null) {
            $ids = StudioDocument::forWorkspace($workspace)
                ->whereIn('id', array_values(array_unique($documentIds)))
                ->whereNotNull('current_version_id')
                ->orderBy('created_at')
                ->orderBy('id')
                ->pluck('id')
                ->map(fn ($id) => (string) $id)
                ->all();

            return ['document_ids' => $ids, 'filter' => null, 'total' => count($ids)];
        }

        $filter = array_filter((array) $filter, static fn ($value) => $value !== null && $value !== '');
        $ids = $this->library->query($workspace, $filter)
            ->whereNotNull('current_version_id')
            ->reorder()
            ->orderBy('created_at')
            ->orderBy('id')
            ->limit((int) config('studio.runs.max_documents', 2000) + 1)
            ->pluck('id')
            ->map(fn ($id) => (string) $id)
            ->all();

        return ['document_ids' => $ids, 'filter' => $filter === [] ? null : $filter, 'total' => count($ids)];
    }

    public function documents(StudioRun $run): Builder
    {
        return StudioDocument::forWorkspace($run->workspace_id)
            ->whereIn('id', $run->scopedDocumentIds())
            ->whereNotNull('current_version_id');
    }

    /**
     * Current text of every scoped document, for counting.
     *
     * @return array<string, string>  document id => text
     */
    public function texts(StudioRun $run): array
    {
        $texts = [];

        $this->documents($run)
            ->with('currentVersion:id,document_id,text_excerpt')
            ->select(['id', 'current_version_id', 'workspace_id'])
            ->chunkById(200, function (Collection $documents) use (&$texts) {
                foreach ($documents as $document) {
                    $texts[(string) $document->id] = (string) ($document->currentVersion?->text_excerpt ?? '');
                }
            });

        return $texts;
    }
}
