<?php

namespace App\Http\Resources\Studio;

use App\Models\Studio\StudioRun;
use App\Service\Studio\StudioAssets;
use App\Service\Studio\StudioForecaster;
use App\Service\Studio\StudioOccurrences;
use App\Service\Studio\StudioReasonCodes;
use App\Service\Studio\StudioRunService;
use App\Service\Studio\StudioStorage;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * A run. The list omits the plan; `GET /runs/{id}` includes it with the
 * preview and the occurrence-review summary (`withDetail()`).
 *
 * @mixin StudioRun
 */
class StudioRunResource extends JsonResource
{
    private bool $detail = false;

    public function withDetail(): static
    {
        $this->detail = true;

        return $this;
    }

    public function toArray(Request $request): array
    {
        /** @var StudioRun $run */
        $run = $this->resource;
        $runs = app(StudioRunService::class);
        $counts = in_array($run->status, [StudioRun::STATUS_RUNNING, ...StudioRun::FINISHED_STATUSES], true)
            ? $runs->counts($run)
            : array_merge(
                ['total' => (int) (($run->counts ?? [])['total'] ?? 0)],
                array_fill_keys(['done', 'green', 'yellow', 'red', 'unchanged', 'approved', 'rejected'], 0),
                ['reasons' => array_fill_keys(StudioReasonCodes::BUCKETS, 0)],
            );
        $editable = $run->isEditable() || ($run->status === StudioRun::STATUS_PREVIEWING && $run->plan_status === StudioRun::PLAN_READY);

        $data = [
            'id' => $run->id,
            'instruction' => $run->instruction,
            'status' => $run->status,
            'plan_status' => $run->plan_status,
            'plan_error' => $run->plan_error,
            'plan_hash' => $run->plan_hash,
            'approved_plan_hash' => $run->approved_plan_hash,
            'scope' => [
                'document_count' => (int) (($run->scope ?? [])['total'] ?? count($run->scopedDocumentIds())),
                'filter' => ($run->scope ?? [])['filter'] ?? null,
            ],
            'options' => [
                'notify_email' => (bool) $run->option('notify_email', false),
                'auto_approve_green' => (bool) $run->option('auto_approve_green', false),
            ],
            'counts' => $counts,
            // The engine's dry run on a sample, for the current plan only; null until ready.
            'forecast' => self::forecast($run),
            'forecast_status' => StudioForecaster::current($run)['status'] ?? null,
            'eta_seconds' => $runs->eta($run, $counts),
            'model' => $run->model,
            'created_by' => $run->relationLoaded('creator') && $run->creator ? ['id' => $run->creator->id, 'name' => $run->creator->name] : null,
            'created_at' => optional($run->created_at)->toIso8601String(),
            'started_at' => optional($run->started_at)->toIso8601String(),
            'finished_at' => optional($run->finished_at)->toIso8601String(),
            'rolled_back_at' => optional($run->rolled_back_at)->toIso8601String(),
            'can' => [
                'edit_plan' => $editable,
                'preview' => $editable,
                'start' => $editable,
                'cancel' => in_array($run->status, [StudioRun::STATUS_RUNNING, StudioRun::STATUS_PREVIEWING], true),
                'review' => in_array($run->status, [StudioRun::STATUS_RUNNING, StudioRun::STATUS_COMPLETED, StudioRun::STATUS_COMPLETED_WITH_ISSUES, StudioRun::STATUS_CANCELLED], true),
                'rollback' => in_array($run->status, [StudioRun::STATUS_COMPLETED, StudioRun::STATUS_COMPLETED_WITH_ISSUES, StudioRun::STATUS_CANCELLED], true),
            ],
        ];

        if (! $this->detail) {
            return $data;
        }

        $previewItems = $run->items()->preview()->with('document.currentVersion')->orderBy('created_at')->get();

        // What to send back as `scope` to plan the request again (`POST /chat`): null is the whole library.
        $data['scope']['request'] = $runs->requestScope($run);

        return $data + [
            'plan' => $this->plan($run),
            'preview' => [
                'status' => $run->preview_status ?? 'idle',
                'items' => StudioRunItemResource::collection($previewItems)->resolve($request),
            ],
            'occurrences' => [
                'status' => $run->occurrences_status,
                'summary' => app(StudioOccurrences::class)->summary($run),
            ],
        ];
    }

    /**
     * @return array{sample: int, documents: int, exact: bool, green: int, yellow: int, red: int, unchanged: int, error: int, reasons: object}|null
     */
    private static function forecast(StudioRun $run): ?array
    {
        $forecast = StudioForecaster::current($run);
        if (($forecast['status'] ?? null) !== StudioForecaster::READY) {
            return null;
        }

        return [
            'sample' => (int) ($forecast['sample'] ?? 0),
            'documents' => (int) ($forecast['documents'] ?? 0),
            'exact' => (bool) ($forecast['exact'] ?? false),
            ...array_map('intval', array_intersect_key($forecast, array_flip(StudioForecaster::GRADES)) + array_fill_keys(StudioForecaster::GRADES, 0)),
            'reasons' => (object) array_map('intval', (array) ($forecast['reasons'] ?? [])),
        ];
    }

    /**
     * The stored plan, with the two pictures a logo rule is shown with:
     * `asset_url` (the emblem it puts in) and `before_url` (a crop of the
     * one it takes out). Links are signed per response, never stored.
     *
     * @return array<string, mixed>|null
     */
    private function plan(StudioRun $run): ?array
    {
        $plan = $run->plan;

        if (! is_array($plan)) {
            return $plan;
        }

        $storage = app(StudioStorage::class);
        $before = $storage->urlOrNull(($plan['assets'] ?? [])['old_logo_path'] ?? null);
        $after = null;

        foreach ((array) ($plan['rules'] ?? []) as $index => $rule) {
            if (($rule['type'] ?? null) === 'replace_logo') {
                $after ??= $storage->urlOrNull(app(StudioAssets::class)->newLogoPath($run->workspace_id));
                $plan['rules'][$index] += ['asset_url' => $after, 'before_url' => $before];
            }
        }

        unset($plan['assets']);

        return $plan;
    }
}
