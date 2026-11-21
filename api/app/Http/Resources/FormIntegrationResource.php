<?php

namespace App\Http\Resources;

use App\Models\Morning\MorningDocumentIssuance;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @property \App\Models\Integration\FormIntegration $resource
 */
class FormIntegrationResource extends JsonResource
{
    public function toArray($request)
    {
        return [
            ...parent::toArray($request),
            'provider' => OAuthProviderResource::make($this->resource->provider),
            // Absent when the relation was not loaded, `null` when the
            // integration has never run: the list distinguishes "we don't know
            // yet" from "it has never done anything".
            'last_event' => $this->whenLoaded(
                'latestEvent',
                fn () => $this->resource->latestEvent
                    ? FormIntegrationLastEventResource::make($this->resource->latestEvent)
                    : null,
            ),
            ...($this->resource->integration_id === 'google_sheets' ? [
                'sheets_capabilities' => [
                    'column_removal' => \App\Service\Integrations\Sheets\SheetsProtocol::removalAvailable(),
                    'drive_links' => \App\Service\Integrations\Sheets\SheetsAttachmentLinks::available(),
                    'configure_copy' => \App\Service\Integrations\Sheets\SheetsAttachmentLinks::canConfigureCopy($this->resource),
                ],
                'sheets_delivery_summary' => $this->sheetsDeliverySummary(),
            ] : []),
            // Morning issuances keep their own ledger rather than integration
            // events, so the list reads its health from there.
            ...($this->resource->integration_id === 'morning' ? [
                'morning_issuance_summary' => $this->morningIssuanceSummary(),
            ] : []),
        ];
    }

    /**
     * @return array{succeeded: int, in_progress: int, attention: int, last_status: ?string}
     */
    private function morningIssuanceSummary(): array
    {
        $counts = MorningDocumentIssuance::query()
            ->where('form_integration_id', $this->resource->id)
            ->selectRaw('state, COUNT(*) AS total')
            ->groupBy('state')
            ->pluck('total', 'state');

        $sum = fn (array $states) => (int) collect($states)->sum(fn (string $state) => (int) ($counts[$state] ?? 0));

        return [
            'succeeded' => $sum([MorningDocumentIssuance::STATE_SUCCEEDED]),
            'in_progress' => $sum([MorningDocumentIssuance::STATE_PENDING, MorningDocumentIssuance::STATE_PROCESSING]),
            'attention' => $sum([
                MorningDocumentIssuance::STATE_FAILED_SAFE,
                MorningDocumentIssuance::STATE_UNCERTAIN,
                MorningDocumentIssuance::STATE_REVIEW_REQUIRED,
                MorningDocumentIssuance::STATE_SKIPPED_PLAN,
            ]),
            'last_status' => MorningDocumentIssuance::query()
                ->where('form_integration_id', $this->resource->id)
                ->latest('id')
                ->value('state'),
        ];
    }

    private function sheetsDeliverySummary(): array
    {
        $rows = \App\Models\Integration\SheetsSubmissionDelivery::query()
            ->where('form_integration_id', $this->resource->id)
            ->whereIn('state', ['pending', 'processing', 'uncertain', 'blocked', 'failed_safe'])
            ->selectRaw('state, error_code, COUNT(*) AS total')->groupBy('state', 'error_code')->get();
        $summary = [];
        foreach ($rows as $row) {
            $key = $row->state;
            if ($row->state === 'blocked' && $row->error_code === 'sheets_drive_waiting') {
                $key = 'drive_waiting';
            } elseif ($row->state === 'blocked' && $row->error_code === 'sheets_drive_disabled') {
                $key = 'drive_disabled';
            }
            $summary[$key] = ($summary[$key] ?? 0) + (int) $row->total;
            if ($key === 'blocked' && str_starts_with((string) $row->error_code, 'sheets_drive_')) {
                $summary['drive_unavailable'] = ($summary['drive_unavailable'] ?? 0) + (int) $row->total;
            }
        }

        return $summary;
    }
}
