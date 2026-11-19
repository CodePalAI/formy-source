<?php

namespace App\Http\Controllers\Studio;

use App\Models\Workspace;
use App\Service\Studio\StudioAuditLog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * The studio's audit trail for the workspace's admins: uploads, downloads,
 * requests (chat questions included, never their text) and approvals, as
 * the contract promises, with the rest of what the studio records.
 *
 * Two gates, as for the workspace activity log: the caller administers this
 * workspace, and the workspace is entitled to an activity log (an
 * enterprise contract's `activity_log` feature, or the account flag).
 */
class StudioAuditController extends StudioController
{
    private const PER_PAGE = 50;

    private const MAX_PER_PAGE = 100;

    /** A CSV is the whole filtered log, up to this many rows. */
    private const MAX_EXPORT_ROWS = 100_000;

    public function index(Request $request, Workspace $workspace, StudioAuditLog $log): JsonResponse
    {
        $filters = $this->filters($request, $workspace);
        $page = $log->query($workspace, $filters)->paginate(min(self::MAX_PER_PAGE, (int) $request->integer('per_page', self::PER_PAGE)));

        return response()->json([
            'data' => $log->rows($page->getCollection()),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'per_page' => $page->perPage(),
                'total' => $page->total(),
            ],
            'groups' => array_keys(StudioAuditLog::GROUPS),
            'actors' => $log->actors($workspace),
        ]);
    }

    public function export(Request $request, Workspace $workspace, StudioAuditLog $log): StreamedResponse
    {
        $filters = $this->filters($request, $workspace);
        $locale = in_array($request->query('locale'), ['he', 'en'], true) ? (string) $request->query('locale') : app()->getLocale();
        $name = trans('studio.audit_log.file_name', [], $locale) . '-' . now((string) config('studio.timezone', 'Asia/Jerusalem'))->format('Y-m-d') . '.csv';
        // Oldest first, by id: a stable walk while new entries keep arriving.
        $query = $log->query($workspace, $filters)->reorder();

        return response()->streamDownload(function () use ($log, $query, $locale) {
            $out = fopen('php://output', 'w');
            // A BOM, so Excel opens the Hebrew as Hebrew.
            fwrite($out, "\xEF\xBB\xBF");
            // No escape character, as in the export's report: after a backslash a
            // quote would end the cell for Excel, and what follows start a new one.
            fputcsv($out, $log->csvHeader($locale), escape: '');
            foreach ($query->lazyById(500)->take(self::MAX_EXPORT_ROWS)->chunk(500) as $chunk) {
                foreach ($log->rows(collect($chunk->all())) as $row) {
                    fputcsv($out, $log->csvRow($row, $locale), escape: '');
                }
            }
            fclose($out);
        }, $name, ['Content-Type' => 'text/csv; charset=UTF-8']);
    }

    /**
     * @return array{group: string|null, actor_id: int|null, from: string|null, to: string|null}
     */
    private function filters(Request $request, Workspace $workspace): array
    {
        $user = $this->user($request);
        abort_unless(Gate::forUser($user)->allows('adminAction', $workspace), 403, trans('studio.audit_log.not_available'));
        abort_unless($workspace->hasFeature('activity_log'), 403, trans('studio.audit_log.not_available'));

        $data = $request->validate([
            'group' => ['nullable', Rule::in(array_keys(StudioAuditLog::GROUPS))],
            'actor_id' => ['nullable', 'integer', 'min:1'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:' . self::MAX_PER_PAGE],
            'locale' => ['nullable', Rule::in(['he', 'en'])],
        ]);

        return [
            'group' => $data['group'] ?? null,
            'actor_id' => isset($data['actor_id']) ? (int) $data['actor_id'] : null,
            'from' => $data['from'] ?? null,
            'to' => $data['to'] ?? null,
        ];
    }
}
