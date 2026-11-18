<?php

namespace App\Integrations\Handlers\Events;

use App\Integrations\Data\SpreadsheetTarget;
use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Google\Google;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use App\Service\Integrations\Sheets\SheetsDeliveryResumer;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class GoogleSheetsIntegrationCreated extends AbstractIntegrationCreated
{
    public function handle(): void
    {
        Cache::lock('google-sheets-setup-' . $this->formIntegration->id, 120)
            ->block(15, function (): void {
                // SerializesModels restores soft-deleted rows too. A queued
                // setup belongs to this exact live connection, never its replacement.
                $current = FormIntegration::query()
                    ->whereKey($this->formIntegration->id)
                    ->whereIn('integration_id', \App\Service\Integrations\Sheets\SheetsProtocol::INTEGRATION_IDS)
                    ->with('form', 'provider')
                    ->first();

                if (!$current || !$current->form) {
                    return;
                }

                $this->formIntegration = $current;
                if (\App\Service\Integrations\Sheets\SheetsProtocol::fenced($current)) {
                    return;
                }
                if ($current->data->drive_source_needs_configuration ?? false) {
                    return;
                }

                try {
                    $this->manager()->configure(
                        SpreadsheetTarget::fromIntegrationData((array) $current->data),
                        $current->form
                    );
                } catch (\Throwable $exception) {
                    DB::transaction(function () use ($current, $exception): void {
                        $live = FormIntegration::query()->whereKey($current->id)->lockForUpdate()->first();
                        if (!$live || \App\Service\Integrations\Sheets\SheetsProtocol::fenced($live)
                            || $live->getRawOriginal('integration_id') !== $current->getRawOriginal('integration_id')) {
                            return;
                        }
                        $message = Str::limit($exception->getMessage(), 300, '');
                        $live->update(['data' => array_merge((array) $live->data, [
                            'setup_status' => 'failed',
                            'setup_error' => $message,
                        ])]);
                        $live->events()->create([
                            'status' => FormIntegrationsEvent::STATUS_ERROR,
                            'data' => ['reason' => $message, 'stage' => 'sheets_setup'],
                        ]);
                    });

                    throw $exception;
                }

                $current->refresh();
                if (!$current->trashed() && SpreadsheetData::isReady($current->data)) {
                    if (($current->data->setup_status ?? null) === 'ready') {
                        $current->events()->create([
                            'status' => FormIntegrationsEvent::STATUS_SUCCESS,
                            'data' => ['reason' => 'sheets_setup_ready'],
                        ]);
                    }
                    app(SheetsDeliveryResumer::class)->resumeIntegration($current);
                }
            });
    }

    protected function manager(): SpreadsheetManager
    {
        return (new Google($this->formIntegration))->sheets();
    }
}
