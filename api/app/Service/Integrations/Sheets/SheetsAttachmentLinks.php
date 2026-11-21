<?php

namespace App\Service\Integrations\Sheets;

use App\Integrations\Data\SpreadsheetData;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsSubmissionDelivery;
use App\Service\Forms\SubmissionFilePathService;
use App\Service\Integrations\Drive\DriveDeliveryGuard;
use App\Service\Integrations\Drive\DriveDeliveryRegistrar;
use Illuminate\Validation\ValidationException;

final class SheetsAttachmentLinks
{
    public const FORMY = 'formy';
    public const DRIVE_FILE = 'drive_file';
    public const DRIVE_FOLDER = 'drive_folder';
    public const MODES = [self::FORMY, self::DRIVE_FILE, self::DRIVE_FOLDER];

    public static function mode(mixed $data): string
    {
        return (string) (((array) $data)['attachment_link_mode'] ?? self::FORMY);
    }

    public static function usesDrive(mixed $data): bool
    {
        return in_array(self::mode($data), [self::DRIVE_FILE, self::DRIVE_FOLDER], true);
    }

    public static function available(): bool
    {
        return (bool) config('sheets.drive_links_enabled', false)
            && (bool) config('sheets.receipts_enabled', false)
            && (bool) config('sheets.compatible_workers', false)
            && DriveDeliveryGuard::enabled();
    }

    /** A server-owned capability and same-form source inventory, never a file receipt API. */
    public function options(Form $form): array
    {
        $sources = $form->integrations()->where('integration_id', 'google_drive')
            ->with('provider')->orderBy('id')->get()->map(function (FormIntegration $source) use ($form): array {
                $reason = app(DriveDeliveryGuard::class)->integrationError($form, $source);
                $folder = collect([
                    $source->data->root_folder_resolved_name ?? null,
                    $source->data->root_folder_name ?? null,
                    $form->title,
                ])->first(fn ($value) => is_string($value) && trim($value) !== '');

                return [
                    'id' => (int) $source->id,
                    'account_label' => $source->provider?->email,
                    'folder_label' => html_entity_decode(strip_tags((string) $folder), ENT_QUOTES, 'UTF-8'),
                    'folder_path' => is_string($source->data->folder_path ?? null)
                        ? html_entity_decode(strip_tags($source->data->folder_path), ENT_QUOTES, 'UTF-8') : null,
                    'has_conditions' => !empty((array) $source->logic),
                    'eligible' => $reason === null,
                    'reason' => $reason,
                ];
            })->all();

        return ['available' => self::available(), 'sources' => $sources];
    }

    /** Called under the connection lock on updates; only an explicit owner choice adopts v2. */
    public function protectSave(Form $form, array $attributes, ?FormIntegration $existing = null): array
    {
        if (!in_array($attributes['integration_id'] ?? null, SheetsProtocol::INTEGRATION_IDS, true)) {
            return $attributes;
        }
        if ($existing && SheetsProtocol::isV2($existing)) {
            $attributes['integration_id'] = SheetsProtocol::INTEGRATION_ID;
        }

        $data = (array) ($attributes['data'] ?? []);
        $mode = self::mode($data);
        if (!in_array($mode, self::MODES, true)) {
            $this->invalid('attachment_link_mode', 'mode_invalid');
        }
        if ($mode === self::FORMY) {
            $data['drive_integration_id'] = null;
            $data['drive_source_needs_configuration'] = false;
            $attributes['data'] = $data;

            return $attributes;
        }

        $sourceId = filter_var($data['drive_integration_id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
        $source = $sourceId ? $form->integrations()->where('integration_id', 'google_drive')
            ->with('provider')->find($sourceId) : null;
        if (!$source || app(DriveDeliveryGuard::class)->integrationError($form, $source) !== null) {
            $this->invalid('drive_integration_id', 'source_required');
        }
        $changed = !$existing || self::mode($existing->data) !== $mode
            || (int) ($existing->data->drive_integration_id ?? 0) !== $sourceId
            || !SheetsProtocol::isV2($existing);
        if ($changed && !self::available()) {
            $this->invalid('attachment_link_mode', 'disabled');
        }
        if ($changed && $existing && (SheetsProtocol::fenced($existing) || ($existing->data->active_sender_receipt_id ?? false))) {
            $this->invalid('attachment_link_mode', 'sender_busy');
        }
        if ($existing && !SheetsProtocol::isV2($existing)) {
            if (!SpreadsheetData::isReady($existing->data) || !isset($existing->data->sheet_id)) {
                $this->invalid('attachment_link_mode', 'destination_pending');
            }
            $unsettled = SheetsSubmissionDelivery::query()->where('form_integration_id', $existing->id)
                ->whereIn('state', ['processing', 'uncertain'])->exists();
            $incompatible = SheetsSubmissionDelivery::query()->where('form_integration_id', $existing->id)
                ->whereIn('state', ['pending', 'blocked', 'failed_safe'])->whereNotNull('payload')->get()
                ->contains(fn ($delivery) => !is_array($delivery->payload['schema']['properties'] ?? null));
            if ($unsettled || $incompatible) {
                $this->invalid('attachment_link_mode', 'legacy_deferred');
            }
        }

        $data['attachment_link_mode'] = $mode;
        $data['drive_integration_id'] = $sourceId;
        $data['drive_source_needs_configuration'] = false;
        if (!$existing || !SheetsProtocol::isV2($existing)) {
            $data['delivery_protocol'] = SheetsProtocol::VERSION;
            $data['layout_generation'] = (int) ($data['layout_generation'] ?? 1);
            $data['protocol_setup_state'] = 'pending';
            $data['setup_status'] = 'pending';
            $data['setup_error'] = null;
            $data['column_ownership'] = [];
        }
        $attributes['integration_id'] = SheetsProtocol::INTEGRATION_ID;
        $attributes['data'] = $data;

        return $attributes;
    }

    /** Read before the settings transaction, so Google cannot hold submission-acceptance locks. */
    public function assertAdoptionCompatible(FormIntegration $integration): void
    {
        try {
            $snapshot = app(SheetsReceiptWriter::class)->client($integration)
                ->snapshot($integration->data->spreadsheet_id, (int) $integration->data->sheet_id);
        } catch (\Throwable) {
            $this->invalid('attachment_link_mode', 'preflight_failed');
        }
        if ($snapshot['sheet_type'] !== 'GRID' || $snapshot['tables'] !== []) {
            $this->invalid('attachment_link_mode', 'unsupported_layout');
        }
        $columns = json_decode(json_encode($integration->data->columns ?? []), true);
        if (array_slice($snapshot['headers'], 0, count($columns)) !== array_column($columns, 'name')) {
            $this->invalid('attachment_link_mode', 'preflight_failed');
        }
    }

    /** Pin the selected receipt against original answers, before any file URL formatting. */
    public function snapshot(Form $form, FormIntegration $integration, array $answers, int $submissionId): ?array
    {
        if (!self::usesDrive($integration->data)) {
            return null;
        }
        $sourceId = (int) ($integration->data->drive_integration_id ?? 0);
        $source = $form->integrations()->where('integration_id', 'google_drive')->with('provider')->find($sourceId);
        $delivery = $source ? app(DriveDeliveryRegistrar::class)
            ->findForSnapshot($form, $answers, $submissionId, $sourceId) : null;

        return [
            'version' => 1,
            'mode' => self::mode($integration->data),
            'integration_id' => $sourceId ?: null,
            'delivery_id' => $delivery?->id,
            'oauth_id' => $delivery?->oauth_id ?? $source?->oauth_id,
            'account_hash' => $delivery?->account_hash
                ?? ($source?->provider ? DriveDeliveryGuard::accountHash($source->provider) : null),
            'source_hash' => DriveDeliveryRegistrar::sourceHash($answers),
            'needs_configuration' => !$source || ($integration->data->drive_source_needs_configuration ?? false),
            'file_sources' => self::fileSources($form, $answers),
        ];
    }

    /** Storage identities and positions only; this never opens or uploads a file. */
    public static function fileSources(Form $form, array $answers): array
    {
        $paths = app(SubmissionFilePathService::class);
        $sources = [];
        foreach ($form->properties as $property) {
            if (!SubmissionFilePathService::carriesUploads($property)) {
                continue;
            }
            $fieldId = (string) $property['id'];
            $sources[$fieldId] = [];
            $value = $answers[$fieldId] ?? [];
            foreach (is_array($value) ? array_values($value) : [$value] as $index => $reference) {
                if (!is_string($reference)) {
                    continue;
                }
                foreach ($paths->descriptorsFromData($form, [$fieldId => $reference]) as $descriptor) {
                    $sources[$fieldId][] = [
                        'index' => $index,
                        'key' => hash('sha256', $descriptor['disk'] . "\0" . $descriptor['path']),
                    ];
                }
            }
        }

        return $sources;
    }

    public function copyData(FormIntegration $source): array
    {
        $data = array_intersect_key((array) $source->data, array_flip([
            'row_mode', 'repeater_field_id', 'item_header_style', 'show_technical_columns', 'attachment_link_mode',
        ]));

        return array_merge($data, [
            'mode' => 'new',
            'drive_integration_id' => null,
            'drive_source_needs_configuration' => true,
            'delivery_protocol' => SheetsProtocol::VERSION,
            'layout_generation' => 1,
            'protocol_setup_state' => 'pending',
            'setup_status' => 'failed',
            'setup_error' => trans('integrations.sheets_links.source_required'),
        ]);
    }

    public static function canConfigureCopy(FormIntegration $integration): bool
    {
        $data = (array) ($integration->data ?? []);
        if (!SheetsProtocol::isV2($integration)
            || $integration->status !== FormIntegration::STATUS_INACTIVE
            || empty($data['drive_source_needs_configuration'])
            || !empty($data['spreadsheet_id']) || isset($data['sheet_id'])
            || !empty($data['protocol_destination_state']) || !empty($data['active_sender_receipt_id'])) {
            return false;
        }

        return !SheetsSubmissionDelivery::where('form_integration_id', $integration->id)->exists()
            && !\App\Models\Integration\SheetsMetadataReservation::where('form_integration_id', $integration->id)->exists()
            && !\App\Models\Integration\SheetsColumnMigration::where('form_integration_id', $integration->id)->exists();
    }

    private function invalid(string $field, string $reason): never
    {
        throw ValidationException::withMessages([
            'data.' . $field => trans('integrations.sheets_links.' . $reason),
        ]);
    }
}
