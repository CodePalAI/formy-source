<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Http\Requests\FormSummaryBreakdownRequest;
use App\Http\Requests\FormSummaryRequest;
use App\Http\Requests\FormStatsRequest;
use App\Models\Forms\FormSubmission;
use App\Models\Workspace;
use App\Service\Forms\FormSummaryService;
use App\Service\Plans\PlanPolicy;
use Carbon\Carbon;
use Carbon\CarbonPeriod;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use App\Models\Forms\Form;
use Illuminate\Support\Facades\DB;

class FormStatsController extends Controller
{
    private const UNKNOWN_META_VALUE = '__unknown__';
    private const DIRECT_META_VALUE = '__direct__';

    /**
     * Sentinel / legacy literal → translation key for meta-stat labels.
     */
    private const META_LABEL_MAP = [
        '__unknown__' => 'messages.form_stats.unknown',
        '__direct__' => 'messages.form_stats.direct',
        // Legacy rows still stored with the human label.
        'Unknown' => 'messages.form_stats.unknown',
        'Direct' => 'messages.form_stats.direct',
    ];

    public function __construct()
    {
        $this->middleware('auth');
    }

    public function getFormStats(FormStatsRequest $request, Workspace $workspace, Form $form)
    {
        $this->ensureFormBelongsToWorkspace($form, $workspace);
        $this->authorize('view', $form);
        PlanPolicy::assertCanViewAnalytics($workspace);

        $formStats = $form->statistics()->whereBetween('date', [$request->date_from, $request->date_to])->get();
        $periodStats = ['views' => [], 'submissions' => [], 'partial_submissions' => []];
        $dateRange = [
            Carbon::parse($request->date_from)->startOfDay(),
            Carbon::parse($request->date_to)->endOfDay(),
        ];

        // Live rows can span multiple days when the daily rollup has not run yet.
        $viewCounts = $form->views()
            ->whereBetween('created_at', $dateRange)
            ->selectRaw('DATE(created_at) as view_date, COUNT(*) as aggregate')
            ->groupByRaw('DATE(created_at)')
            ->pluck('aggregate', 'view_date');

        // One grouped COUNT for the whole window instead of two queries per day.
        // FormStatsRequest caps the range at three months, so the previous
        // per-day loop issued up to ~184 queries per request — the same N+1
        // shape Sentry flagged on the dashboard list endpoint, which
        // `FormController::attachTrends` already batches this way.
        $submissionCounts = $form->submissions()
            ->whereBetween('created_at', $dateRange)
            ->whereIn('status', [FormSubmission::STATUS_COMPLETED, FormSubmission::STATUS_PARTIAL])
            ->selectRaw('DATE(created_at) as submission_date, status, COUNT(*) as aggregate')
            ->groupBy(DB::raw('DATE(created_at)'), 'status')
            ->get();

        // submission_date (Y-m-d) => [status => count]
        $countsByDate = [];
        foreach ($submissionCounts as $row) {
            $countsByDate[(string) $row->submission_date][(string) $row->status] = (int) $row->aggregate;
        }

        foreach (CarbonPeriod::create($request->date_from, $request->date_to) as $dateObj) {
            $date = $dateObj->format('d-m-Y');
            $dbDate = $dateObj->format('Y-m-d');

            $statisticData = $formStats->where('date', $dbDate)->first();
            $periodStats['views'][$date] = (int) ($statisticData->data['views'] ?? 0)
                + (int) ($viewCounts[$dbDate] ?? 0);
            $periodStats['submissions'][$date] = $countsByDate[$dbDate][FormSubmission::STATUS_COMPLETED] ?? 0;
            $periodStats['partial_submissions'][$date] = $countsByDate[$dbDate][FormSubmission::STATUS_PARTIAL] ?? 0;
        }

        return $periodStats;
    }

    public function getFormStatsDetails(Request $request, Workspace $workspace, Form $form)
    {
        $this->ensureFormBelongsToWorkspace($form, $workspace);
        $this->authorize('view', $form);
        PlanPolicy::assertCanViewAnalytics($workspace);

        $totalViews = $form->views_count;
        $totalSubmissions = $form->submissions_count;

        $averageDuration = Cache::remember('form_stats_average_duration_' . $form->id, 1800, function () use ($form) {
            $submissionsWithDuration = $form->submissions()->whereNotNull('completion_time')->count() ?? 0;
            $totalDuration = $form->submissions()->whereNotNull('completion_time')->sum('completion_time') ?? 0;
            return $submissionsWithDuration > 0 ? round($totalDuration / $submissionsWithDuration) : null;
        });

        // Aggregate metadata from form views using single database query
        $metaStats = Cache::remember('form_stats_metadata_' . $form->id, 3600, function () use ($form) {
            $metadataFields = [
                'source',
                'device',
                'country',
                'browser',
                'os'
            ];

            $unknownValue = self::UNKNOWN_META_VALUE;

            // Determine JSON extraction syntax based on database type
            $isMySQL = config('database.default') === 'mysql';
            $jsonExtractPattern = $isMySQL
                ? "COALESCE(NULLIF(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(meta, '$.%s')), ''), 'null'), '{$unknownValue}')"
                : "COALESCE(NULLIF(NULLIF(meta->>'%s', ''), 'null'), '{$unknownValue}')";

            // Build query with safe field binding
            $query = DB::table('form_views')->where('form_id', $form->id);

            $selectFields = [];
            $groupByFields = [];

            foreach ($metadataFields as $field) {
                $extractExpression = sprintf($jsonExtractPattern, $field);
                $selectFields[] = DB::raw("$extractExpression as $field");
                $groupByFields[] = DB::raw($extractExpression);
            }

            $results = $query
                ->select(array_merge($selectFields, [DB::raw('COUNT(*) as count')]))
                ->groupBy($groupByFields)
                ->orderBy('count', 'desc')
                ->get();

            // Initialize stats arrays
            $stats = [];
            foreach ($metadataFields as $field) {
                $stats[$field] = [];
            }

            // Aggregate results into stats arrays
            foreach ($results as $row) {
                foreach ($metadataFields as $field) {
                    $value = $row->$field;
                    $stats[$field][$value] = ($stats[$field][$value] ?? 0) + $row->count;
                }
            }

            // Sort each field by count (descending)
            foreach ($metadataFields as $field) {
                arsort($stats[$field]);
            }

            return $stats;
        });

        $metaStats = $this->localizeUnknownMetaStats($metaStats);

        return [
            'views' => $totalViews,
            'submissions' => $totalSubmissions,
            'completion_rate' => $totalViews > 0 ? round(($totalSubmissions / $totalViews) * 100, 2) : 0,
            'average_duration' => $averageDuration ? $this->formatDuration($averageDuration) : null,
            'meta_stats' => $metaStats
        ];
    }

    /**
     * Per-field aggregate distributions (text / number / date / rating /
     * matrix / payment / boolean) for the response summary view.
     */
    public function getFormSummary(FormSummaryRequest $request, Workspace $workspace, Form $form, FormSummaryService $summaryService)
    {
        $this->ensureFormBelongsToWorkspace($form, $workspace);
        $this->authorize('view', $form);
        PlanPolicy::assertCanViewResponseSummary($workspace);

        return $summaryService->generateSummary(
            $form,
            $request->getDateFrom(),
            $request->getDateTo(),
            $request->getStatus(),
            $request->getTimezone()
        );
    }

    /**
     * Paginated raw values for a single text-style field ("load more").
     */
    public function getFieldValues(FormSummaryRequest $request, Workspace $workspace, Form $form, string $fieldId, FormSummaryService $summaryService)
    {
        $this->ensureFormBelongsToWorkspace($form, $workspace);
        $this->authorize('view', $form);
        PlanPolicy::assertCanViewResponseSummary($workspace);

        $result = $summaryService->getFieldTextValues(
            $form,
            $fieldId,
            $request->getOffset(),
            $request->getDateFrom(),
            $request->getDateTo(),
            $request->getStatus(),
            $request->getTimezone()
        );

        if ($result === null) {
            abort(404, trans('messages.form.not_found'));
        }

        return $result;
    }

    public function getFieldBreakdown(FormSummaryBreakdownRequest $request, Workspace $workspace, Form $form, string $fieldId, FormSummaryService $summaryService)
    {
        $this->ensureFormBelongsToWorkspace($form, $workspace);
        $this->authorize('view', $form);
        PlanPolicy::assertCanViewResponseSummary($workspace);

        $result = $summaryService->getFieldBreakdown(
            $form,
            $fieldId,
            $request->getBy(),
            $request->getDateFrom(),
            $request->getDateTo(),
            $request->getStatus(),
            $request->getTimezone()
        );

        if ($result === null) {
            abort(404, trans('messages.form.not_found'));
        }

        return $result;
    }

    private function formatDuration(int $seconds): string
    {
        $hours = floor($seconds / 3600);
        $minutes = floor(($seconds % 3600) / 60);
        $remainingSeconds = $seconds % 60;

        $parts = [];

        if ($hours > 0) {
            $parts[] = trans_choice('messages.form_stats.hours', $hours, ['count' => $hours]);
        }

        if ($minutes > 0) {
            $parts[] = trans_choice('messages.form_stats.minutes', $minutes, ['count' => $minutes]);
        }

        if ($remainingSeconds > 0 || empty($parts)) {
            $parts[] = trans_choice('messages.form_stats.seconds', $remainingSeconds, ['count' => $remainingSeconds]);
        }

        return implode(' ', $parts);
    }

    private function localizeUnknownMetaStats(array $metaStats): array
    {
        $localizedStats = [];

        foreach ($metaStats as $field => $values) {
            $localizedStats[$field] = [];

            foreach ($values as $value => $count) {
                $label = isset(self::META_LABEL_MAP[$value])
                    ? trans(self::META_LABEL_MAP[$value])
                    : $value;

                $localizedStats[$field][$label] = ($localizedStats[$field][$label] ?? 0) + $count;
            }
        }

        return $localizedStats;
    }

    private function ensureFormBelongsToWorkspace(Form $form, Workspace $workspace): void
    {
        if ($form->workspace_id !== $workspace->id) {
            abort(404, trans('messages.form.not_found'));
        }
    }
}
