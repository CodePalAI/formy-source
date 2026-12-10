<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunItem;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Reading the library: filtering, the KPI strip, and the folder list.
 *
 * The KPI strip is one aggregate over the denormalised health flags, so it
 * costs the same for six documents as for six hundred.
 */
class StudioLibrary
{
    public const SORTS = ['created_at', '-created_at', 'title', '-title', 'form_code', '-form_code', 'updated_at', '-updated_at'];

    /**
     * The whole library's KPI strip ignores the filter: `stats()` is always
     * over every document.
     *
     * @param  array{search?: ?string, format?: ?string, language?: ?string, health?: ?string, folder?: ?string, check?: ?string, sort?: ?string}  $filters
     */
    public function query(Workspace $workspace, array $filters = []): Builder
    {
        $query = StudioDocument::forWorkspace($workspace);

        if (($search = trim((string) ($filters['search'] ?? ''))) !== '') {
            $like = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $search) . '%';
            $query->where(function (Builder $query) use ($like) {
                $query->where('title', 'like', $like)
                    ->orWhere('original_filename', 'like', $like)
                    ->orWhere('form_code', 'like', $like)
                    ->orWhere('version_label', 'like', $like)
                    ->orWhereHas('currentVersion', fn (Builder $version) => $version->where('text_excerpt', 'like', $like));
            });
        }

        if (in_array($filters['format'] ?? null, StudioDocument::FORMATS, true)) {
            $query->where('format', $filters['format']);
        }

        if (in_array($filters['language'] ?? null, StudioDocument::LANGUAGES, true)) {
            $query->whereIn('language', StudioDocument::languagesFor($filters['language']));
        }

        if (in_array($filters['health'] ?? null, StudioDocument::HEALTH_FILTERS, true)) {
            $query->withHealth($filters['health']);
        }

        if (is_string($filters['check'] ?? null) && $filters['check'] !== '') {
            $check = app(StudioChecks::class)->find($workspace->id, $filters['check']);
            $ids = $check === null ? [] : app(StudioChecks::class)->ids($check);
            $query->whereIn('id', $ids);
        }

        if (($folder = StudioUploader::normalizeFolder($filters['folder'] ?? null)) !== null) {
            $query->where(fn (Builder $query) => $query->where('folder', $folder)->orWhere('folder', 'like', $folder . '/%'));
        }

        return $this->sort($query, (string) ($filters['sort'] ?? '-updated_at'));
    }

    /**
     * The library page's rows, with what each row needs and nothing per row
     * that would cost a query.
     */
    public function withListRelations(Builder $query): Builder
    {
        return $query
            // Its count is the versions people number, worked out after (StudioVersionNumbers::apply).
            ->with('currentVersion:id,document_id,number,format,size,sha256,page_count,thumbnail_path,created_at')
            ->withExists(['runItems as pending_review' => fn (Builder $item) => $item
                ->where('is_preview', false)
                ->whereIn('status', StudioRunItem::REVIEWABLE_STATUSES)
                ->whereIn('run_id', StudioRun::query()->whereNull('hidden_at')->select('id'))]);
    }

    /**
     * @return array<string, mixed>
     */
    /**
     * The library's figures as people see them: without what one
     * organisation's library is checked for (studio:stats keeps those).
     *
     * @return array<string, mixed>
     */
    public function publicStats(Workspace $workspace): array
    {
        return array_diff_key($this->stats($workspace), array_flip(['old_name', 'old_name_occurrences', 'old_logo', 'fax_no_whatsapp']));
    }

    public function stats(Workspace $workspace): array
    {
        $base = StudioDocument::forWorkspace($workspace);

        $row = (clone $base)->toBase()->selectRaw(implode(', ', [
            'COUNT(*) AS total',
            "SUM(CASE WHEN inspection_status = 'ready' THEN 1 ELSE 0 END) AS inspected",
            "SUM(CASE WHEN inspection_status = 'pending' THEN 1 ELSE 0 END) AS pending",
            "SUM(CASE WHEN inspection_status = 'failed' THEN 1 ELSE 0 END) AS failed",
            'SUM(CASE WHEN old_name_count > 0 THEN 1 ELSE 0 END) AS old_name',
            'COALESCE(SUM(old_name_count), 0) AS old_name_occurrences',
            'SUM(CASE WHEN has_old_logo THEN 1 ELSE 0 END) AS old_logo',
            'SUM(CASE WHEN has_fax AND NOT has_whatsapp THEN 1 ELSE 0 END) AS fax_no_whatsapp',
            "SUM(CASE WHEN format = 'pdf' AND tagged = " . $this->false() . ' THEN 1 ELSE 0 END) AS untagged',
            'SUM(CASE WHEN outdated_year THEN 1 ELSE 0 END) AS outdated_year',
            "SUM(CASE WHEN format = 'pdf' AND tagged = " . $this->true() . ' THEN 1 ELSE 0 END) AS tagged',
        ]))->first();

        $stats = [];
        foreach (['total', 'inspected', 'pending', 'failed', 'old_name', 'old_name_occurrences', 'old_logo', 'fax_no_whatsapp', 'untagged', 'outdated_year', 'tagged'] as $key) {
            $stats[$key] = (int) ($row->{$key} ?? 0);
        }
        // The client's name for documents still being checked.
        $stats['inspecting'] = $stats['pending'];

        $stats['formats'] = $this->countsBy($base, 'format', StudioDocument::FORMATS);
        $stats['languages'] = $this->countsBy($base, 'language', StudioDocument::LANGUAGES);
        $stats['pending_review'] = StudioRunItem::query()
            ->where('is_preview', false)
            ->whereIn('status', StudioRunItem::REVIEWABLE_STATUSES)
            ->whereIn('run_id', StudioRun::query()->whereNull('hidden_at')->select('id'))
            ->whereIn('document_id', (clone $base)->select('id'))
            ->distinct()
            ->count('document_id');

        return $stats;
    }

    /**
     * Every document of the library in one answer, for the library map:
     * what each cell needs, the latest run grade, and which checks count it
     * as a bitmask (`check_bits`, in the order of GET /checks). The ETag
     * also turns over every ten minutes, so a client that keeps getting 304
     * never holds thumbnail links past their expiry.
     *
     * @return array{etag: string, body: array<string, mixed>}
     */
    public function index(Workspace $workspace): array
    {
        $documents = StudioDocument::forWorkspace($workspace)
            ->with('currentVersion:id,document_id,thumbnail_path')
            ->orderBy('folder')
            ->orderBy('form_code')
            ->orderBy('title')
            ->limit((int) config('studio.runs.max_documents', 2000))
            ->get(['id', 'folder', 'form_code', 'title', 'format', 'page_count', 'version_label', 'inspection_status', 'current_version_id']);

        // The latest grade a run gave the document, from runs still open: none
        // from an item undone or rejected (nothing it did stayed), and none
        // at all, red and unchanged included, from a run that was undone
        // ("ביטול כל הבקשה") or hidden from the lists. The run keeps its
        // numbers; only the map lets go of it.
        $grades = [];
        StudioRunItem::query()
            ->where('is_preview', false)
            ->whereIn('document_id', $documents->modelKeys())
            ->whereNotNull('finished_at')
            ->whereNotIn('status', [StudioRunItem::STATUS_ROLLED_BACK, StudioRunItem::STATUS_REJECTED])
            ->whereIn('run_id', StudioRun::query()
                ->where('workspace_id', $workspace->id)
                ->where('status', '!=', StudioRun::STATUS_ROLLED_BACK)
                ->whereNull('hidden_at')
                ->select('id'))
            ->orderBy('finished_at')
            ->get(['document_id', 'grade', 'status', 'finished_at'])
            ->each(function (StudioRunItem $item) use (&$grades) {
                $grades[$item->document_id] = $item->grade ?? ($item->status === StudioRunItem::STATUS_UNCHANGED ? 'unchanged' : null);
            });

        $bits = [];
        $membership = [];
        // One read of the library for every check, the same GET /checks counts from.
        foreach (app(StudioChecks::class)->list($workspace->id)['checks'] as $position => $entry) {
            if ($position >= 31) {
                break;
            }
            $bit = 1 << $position;
            $bits[$entry['check']->publicId()] = $bit;
            foreach ($entry['ids'] as $id) {
                $membership[$id] = ($membership[$id] ?? 0) | $bit;
            }
        }

        $rows = $documents->map(fn (StudioDocument $document) => [
            'id' => (string) $document->id,
            'title' => $document->title,
            'form_code' => $document->form_code,
            // The version date printed on the form ("10.2026"), or null.
            'version_label' => $document->version_label,
            'folder' => $document->folder,
            'format' => $document->format,
            'page_count' => $document->page_count,
            'status' => match ($document->inspection_status) {
                'pending' => 'inspecting',
                'failed' => 'failed',
                default => 'ready',
            },
            // Its path here; a link below, once the answer is named.
            'thumbnail_url' => $document->currentVersion?->thumbnail_path,
            'checks' => $membership[(string) $document->id] ?? 0,
            'grade' => $grades[$document->id] ?? null,
        ])->values()->all();

        // Named by what it says, not by when each document last changed: that
        // is kept to the second, and a second change within it (an approval
        // after a read) would otherwise keep the answer before it.
        $fingerprint = hash('xxh128', serialize([
            $rows,
            $documents->pluck('current_version_id')->all(),
            $bits,
            intdiv(now()->timestamp, 600),
        ]));

        $storage = app(StudioStorage::class);
        foreach ($rows as &$row) {
            $row['thumbnail_url'] = $storage->urlOrNull($row['thumbnail_url'], 15);
        }
        unset($row);

        return ['etag' => $fingerprint, 'body' => ['documents' => $rows, 'check_bits' => (object) $bits, 'total' => count($rows)]];
    }

    /** @return list<string> */
    public function folders(Workspace $workspace): array
    {
        return StudioDocument::forWorkspace($workspace)
            ->whereNotNull('folder')
            ->distinct()
            ->orderBy('folder')
            ->limit(500)
            ->pluck('folder')
            ->all();
    }

    private function sort(Builder $query, string $sort): Builder
    {
        if (! in_array($sort, self::SORTS, true)) {
            $sort = '-updated_at';
        }

        $column = ltrim($sort, '-');
        $direction = str_starts_with($sort, '-') ? 'desc' : 'asc';

        // `id` breaks ties so a page boundary never drops or repeats a row:
        // a batch upload writes many documents in the same second.
        return $query->orderBy($column, $direction)->orderBy('id', $direction);
    }

    /**
     * @param  list<string>  $known
     * @return array<string, int>
     */
    private function countsBy(Builder $base, string $column, array $known): array
    {
        $counts = array_fill_keys($known, 0);

        (clone $base)->toBase()
            ->select($column, DB::raw('COUNT(*) AS aggregate'))
            ->whereNotNull($column)
            ->groupBy($column)
            ->get()
            ->each(function ($row) use (&$counts, $column) {
                $counts[(string) $row->{$column}] = (int) $row->aggregate;
            });

        return $counts;
    }

    /** Boolean literals both SQLite and PostgreSQL accept. */
    private function false(): string
    {
        return DB::connection()->getDriverName() === 'pgsql' ? 'false' : '0';
    }

    private function true(): string
    {
        return DB::connection()->getDriverName() === 'pgsql' ? 'true' : '1';
    }
}
