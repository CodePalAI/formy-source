<?php

namespace App\Service\Studio;

use App\Models\AdminAuditLog;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioTemplate;
use App\Models\Workspace;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Str;

/**
 * The studio's audit trail as a workspace admin reads it: who uploaded,
 * downloaded, asked, approved and changed what, from the rows
 * {@see StudioAudit} writes.
 *
 * A narrow projection, like the workspace activity log's
 * ({@see \App\Http\Resources\Workspace\ActivityLogResource}): it names the
 * fields it emits. A member is named, Formy staff are a role and never a
 * person, and nobody's email or request context leaves. A question's text is
 * never in the trail, so it is never here either: only that it was asked,
 * where, and how long it was.
 */
class StudioAuditLog
{
    /** What the quote promises the log holds, and the rest of what the studio records. */
    public const GROUPS = [
        'uploads' => [StudioAudit::UPLOADED],
        'downloads' => [StudioAudit::DOWNLOADED, StudioAudit::EXPORTED],
        'requests' => [StudioAudit::CHAT_ASKED, StudioAudit::RUN_CREATED],
        'approvals' => [StudioAudit::RUN_APPROVED, StudioAudit::ITEM_APPROVED, StudioAudit::ITEM_REJECTED],
        'changes' => [
            StudioAudit::RUN_EXECUTED,
            StudioAudit::RUN_ROLLED_BACK,
            StudioAudit::DOCUMENT_ROLLED_BACK,
            StudioAudit::DELETED,
            StudioAudit::IMPORTED_AS_FORM,
            StudioAudit::LIBRARY_CLONED,
            StudioAudit::HISTORY_HIDDEN,
        ],
        'settings' => [StudioAudit::TEMPLATE_SAVED, StudioAudit::TEMPLATE_DELETED, StudioAudit::CHECK_CREATED, StudioAudit::CHECK_REMOVED, StudioAudit::PROFILE_UPDATED],
    ];

    /**
     * Meta a workspace admin may read. Each describes the object acted on or
     * the size of what was done, never a person and never what was asked.
     */
    public const VISIBLE_DETAILS = [
        'documents',
        'count',
        'written',
        'include',
        'part',
        'parts',
        'kind',
        'surface',
        'length',
        'format',
        'size',
        'sha256',
        'version',
        'to_version',
        'restored',
        'conflicts',
        'approved',
        'bulk',
        'status',
        'counts',
        'from',
        'change',
        'fields',
    ];

    private const TARGETS = [
        StudioDocument::class => 'document',
        StudioRun::class => 'run',
        StudioTemplate::class => 'template',
        \App\Models\Studio\StudioCheck::class => 'check',
        \App\Models\Studio\StudioChatMessage::class => 'turn',
        \App\Models\Studio\StudioGeneratedForm::class => 'generated_form',
    ];

    private const RUN_LABEL_LENGTH = 140;

    /** @return list<string> */
    public static function actions(): array
    {
        return array_merge(...array_values(self::GROUPS));
    }

    public static function groupOf(string $action): ?string
    {
        foreach (self::GROUPS as $group => $actions) {
            if (in_array($action, $actions, true)) {
                return $group;
            }
        }

        return null;
    }

    /**
     * The studio's rows of this workspace, newest first.
     *
     * @param  array{group?: string|null, actor_id?: int|null, from?: string|null, to?: string|null}  $filters  dates as Y-m-d, read in the studio's timezone
     */
    public function query(Workspace $workspace, array $filters = []): Builder
    {
        $group = $filters['group'] ?? null;
        $query = AdminAuditLog::query()
            ->forWorkspace($workspace->id)
            ->whereIn('action', $group !== null && isset(self::GROUPS[$group]) ? self::GROUPS[$group] : self::actions());

        if (! empty($filters['actor_id'])) {
            $query->where('actor_id', (int) $filters['actor_id']);
        }

        $timezone = (string) config('studio.timezone', 'Asia/Jerusalem');
        if (! empty($filters['from'])) {
            $query->where('created_at', '>=', CarbonImmutable::parse($filters['from'], $timezone)->startOfDay()->utc());
        }
        if (! empty($filters['to'])) {
            $query->where('created_at', '<', CarbonImmutable::parse($filters['to'], $timezone)->addDay()->startOfDay()->utc());
        }

        // `id` breaks ties, so a page boundary never drops or repeats a row.
        return $query->orderByDesc('created_at')->orderByDesc('id');
    }

    /**
     * @param  Collection<int, AdminAuditLog>  $logs
     * @return list<array<string, mixed>>
     */
    public function rows(Collection $logs): array
    {
        $labels = $this->labels($logs);

        return $logs->map(fn (AdminAuditLog $log) => [
            'id' => (string) $log->id,
            'action' => $log->action,
            'group' => self::groupOf((string) $log->action),
            'actor' => self::actor($log),
            'target' => $this->target($log, $labels),
            'details' => self::details($log),
            'occurred_at' => $log->created_at?->toIso8601String(),
        ])->values()->all();
    }

    /**
     * The members whose actions are in the studio's trail, for the filter.
     *
     * @return list<array{id: int, name: string}>
     */
    public function actors(Workspace $workspace): array
    {
        return $workspace->users()
            ->orderBy('users.name')
            ->get(['users.id', 'users.name'])
            ->map(fn ($user) => ['id' => (int) $user->id, 'name' => (string) $user->name])
            ->all();
    }

    /**
     * One row of the CSV, in the requested language. Each cell is written as
     * the export's report writes its own ({@see StudioExporter::cell()}): a
     * name or a title a member typed is never read by Excel as a formula.
     *
     * @param  array<string, mixed>  $row  from {@see rows()}
     * @return list<string>
     */
    public function csvRow(array $row, string $locale): array
    {
        $timezone = (string) config('studio.timezone', 'Asia/Jerusalem');
        $actor = $row['actor'];

        return array_map(StudioExporter::cell(...), [
            $row['occurred_at'] ? CarbonImmutable::parse($row['occurred_at'])->setTimezone($timezone)->format('Y-m-d H:i:s') : '',
            $row['group'] ? trans('studio.audit_log.groups.' . $row['group'], [], $locale) : '',
            trans('studio.audit_log.actions.' . str_replace('.', '_', (string) $row['action']), [], $locale),
            $actor['type'] === 'member' ? (string) ($actor['name'] ?? '') : trans('studio.audit_log.actor.' . $actor['type'], [], $locale),
            (string) ($row['target']['label'] ?? ''),
            (string) ($row['target']['id'] ?? ''),
            implode(' · ', $this->detailLines((array) $row['details'], (string) $row['action'], $locale)),
        ]);
    }

    /** @return list<string> */
    public function csvHeader(string $locale): array
    {
        return array_map(
            static fn (string $column) => trans('studio.audit_log.columns.' . $column, [], $locale),
            ['occurred_at', 'group', 'action', 'actor', 'target', 'target_id', 'details'],
        );
    }

    /**
     * What was done, said briefly, for the CSV (the page says the same in
     * the reader's language).
     *
     * @param  array<string, mixed>  $details
     * @return list<string>
     */
    private function detailLines(array $details, string $action, string $locale): array
    {
        $say = static fn (string $key, array $replace = [], ?int $count = null) => $count === null
            ? trans('studio.audit_log.details.' . $key, $replace, $locale)
            : trans_choice('studio.audit_log.details.' . $key, $count, $replace, $locale);
        $lines = [];

        if ($action === StudioAudit::EXPORTED && ($details['kind'] ?? null) === 'list') {
            $lines[] = $say('list');
        }
        foreach (['documents', 'count'] as $key) {
            if (isset($details[$key])) {
                $lines[] = $say('forms', ['count' => number_format((int) $details[$key])], (int) $details[$key]);
            }
        }
        if (isset($details['part'], $details['parts'])) {
            $lines[] = $say('part', ['part' => (int) $details['part'], 'parts' => (int) $details['parts']]);
        }
        if (in_array($details['include'] ?? null, ['current', 'original'], true)) {
            $lines[] = $say('include_' . $details['include']);
        }
        if (in_array($details['surface'] ?? null, ['library', 'template_describe', 'new_form'], true)) {
            $lines[] = $say('surface_' . $details['surface']);
        }
        if (isset($details['length'])) {
            $lines[] = $say('length', ['count' => number_format((int) $details['length'])], (int) $details['length']);
        }
        if (isset($details['format'])) {
            $lines[] = Str::upper((string) $details['format']);
        }
        if (isset($details['size'])) {
            $lines[] = self::bytes((int) $details['size']);
        }
        foreach (['version', 'to_version'] as $key) {
            if (isset($details[$key])) {
                $lines[] = $say('version', ['number' => (int) $details[$key]]);
            }
        }
        if (($details['bulk'] ?? null) === 'green') {
            $lines[] = $say('bulk_green');
        }
        if (isset($details['approved'])) {
            $lines[] = $say('approved', ['count' => number_format((int) $details['approved'])], (int) $details['approved']);
        }
        if (isset($details['restored'])) {
            $lines[] = $say('restored', ['count' => number_format((int) $details['restored'])], (int) $details['restored']);
        }
        if (! empty($details['conflicts'])) {
            $lines[] = $say('conflicts', ['count' => number_format((int) $details['conflicts'])], (int) $details['conflicts']);
        }
        if (is_array($details['counts'] ?? null)) {
            foreach (['green', 'yellow', 'red', 'unchanged'] as $grade) {
                if (! empty($details['counts'][$grade])) {
                    $lines[] = $say('grade_' . $grade, ['count' => number_format((int) $details['counts'][$grade])], (int) $details['counts'][$grade]);
                }
            }
        }
        if (isset($details['sha256'])) {
            $lines[] = 'SHA-256 ' . $details['sha256'];
        }
        foreach (StudioProfile::KEYS as $field) {
            if (in_array($field, (array) ($details['fields'] ?? []), true)) {
                $lines[] = $say('field_' . $field);
            }
        }

        return $lines;
    }

    /**
     * Who acted, as coarsely as is still useful: a member by name, Formy
     * staff (and anyone acting through a support session) as a role, a
     * scheduled job as the system.
     *
     * @return array{type: string, name: string|null, id: int|null}
     */
    private static function actor(AdminAuditLog $log): array
    {
        if ($log->actor_role !== null || $log->impersonator_id !== null) {
            return ['type' => 'staff', 'name' => null, 'id' => null];
        }

        if ($log->actor_id !== null || $log->actor_name !== null) {
            return ['type' => 'member', 'name' => $log->actor_name, 'id' => $log->actor_id !== null ? (int) $log->actor_id : null];
        }

        return ['type' => 'system', 'name' => null, 'id' => null];
    }

    /**
     * @param  array<string, array<string, string>>  $labels
     * @return array{type: string|null, id: string|null, label: string|null}
     */
    private function target(AdminAuditLog $log, array $labels): array
    {
        $type = self::TARGETS[(string) $log->target_type] ?? null;
        $id = $log->target_id !== null ? (string) $log->target_id : null;
        $meta = (array) $log->meta;

        // A deleted form or template keeps its name in the row that removed it.
        $label = $type !== null && $id !== null ? ($labels[$type][$id] ?? null) : null;
        $label ??= match ($log->action) {
            StudioAudit::DELETED => isset($meta['title']) ? (string) $meta['title'] : null,
            StudioAudit::TEMPLATE_DELETED => isset($meta['name']) ? (string) $meta['name'] : null,
            default => null,
        };

        // A question and a draft new form are their asker's own: shown as
        // asked, never by what they said.
        if (in_array($type, ['turn', 'generated_form', 'check'], true)) {
            return ['type' => $type, 'id' => null, 'label' => null];
        }

        return ['type' => $type, 'id' => $id, 'label' => $label];
    }

    /** @return array<string, mixed> */
    private static function details(AdminAuditLog $log): array
    {
        $meta = array_intersect_key((array) $log->meta, array_flip(self::VISIBLE_DETAILS));

        if (array_key_exists('fields', $meta)) {
            $meta['fields'] = array_values(array_intersect(StudioProfile::KEYS, (array) $meta['fields']));
        }

        if (isset($meta['counts']) && is_array($meta['counts'])) {
            $meta['counts'] = array_map('intval', array_intersect_key($meta['counts'], array_flip(['green', 'yellow', 'red', 'unchanged', 'failed', 'skipped', 'total', 'done'])));
        }

        return array_filter($meta, static fn ($value) => $value !== null && (is_scalar($value) || is_array($value)));
    }

    /**
     * The names of the forms, requests and templates on these rows, read in
     * one query each. A deleted form is still named.
     *
     * @param  Collection<int, AdminAuditLog>  $logs
     * @return array<string, array<string, string>>
     */
    private function labels(Collection $logs): array
    {
        $ids = static fn (string $class) => $logs->where('target_type', $class)->pluck('target_id')->filter()->unique()->values()->all();
        $labels = ['document' => [], 'run' => [], 'template' => []];

        if ($documents = $ids(StudioDocument::class)) {
            $labels['document'] = StudioDocument::withTrashed()->whereIn('id', $documents)->pluck('title', 'id')
                ->map(fn ($title) => (string) $title)->all();
        }
        if ($runs = $ids(StudioRun::class)) {
            $labels['run'] = StudioRun::query()->whereIn('id', $runs)->pluck('instruction', 'id')
                ->map(fn ($instruction) => Str::limit(trim(preg_replace('/\s+/u', ' ', (string) $instruction) ?? ''), self::RUN_LABEL_LENGTH))->all();
        }
        if ($templates = $ids(StudioTemplate::class)) {
            $labels['template'] = StudioTemplate::query()->whereIn('id', $templates)->pluck('name', 'id')
                ->map(fn ($name) => (string) $name)->all();
        }

        return $labels;
    }

    private static function bytes(int $bytes): string
    {
        if ($bytes >= 1024 * 1024) {
            return round($bytes / 1024 / 1024, 1) . ' MB';
        }

        return max(1, (int) round($bytes / 1024)) . ' KB';
    }
}
