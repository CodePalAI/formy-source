<?php

namespace App\Service\Integrations\Sheets;

use App\Integrations\Data\SpreadsheetData;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsSubmissionDelivery;
use App\Service\Forms\FormLogicConditionChecker;
use App\Service\Forms\SubmissionRowExpander;
use Illuminate\Support\Facades\Log;

/**
 * Records the intent to write a response's line items to a spreadsheet.
 *
 * Runs inside the transaction that accepts the response, and nowhere else.
 * That placement is the whole design: the decision to deliver has to be
 * durable and unique *before* anything reaches Google, and it has to be made
 * at the one moment the system knows this is a first completion rather than an
 * edit. A listener running later can only look at a row that may already have
 * been changed, and would happily deliver an edited response as if it were new.
 *
 * Nothing here talks to Google, reads a spreadsheet, or takes a lock. It is a
 * few small inserts on the way to a commit that was going to happen anyway.
 */
class SheetsDeliveryRegistrar
{
    public const INTEGRATION_ID = 'google_sheets';

    /**
     * A response with no entries still becomes one row.
     *
     * Writing nothing would make the response invisible in the only place its
     * owner is looking. They would not discover the gap until a total came out
     * short, and by then they have no way to tell which response is missing.
     */
    private const MINIMUM_ROWS = 1;

    /**
     * @param  array<string, mixed>  $answers
     * @param  array<string, mixed>|null  $meta
     * @return array<int, int>  Delivery ids to dispatch once the transaction commits.
     */
    public function register(
        Form $form,
        array $answers,
        ?int $submissionId,
        bool $wasAlreadyCompleted,
        bool $isPartial,
        ?array $meta = null,
    ): array {
        // A partial has not been completed and an already-completed row is
        // being edited. Neither is a first completion, and only a first
        // completion is delivered.
        if ($isPartial || $wasAlreadyCompleted || !$submissionId) {
            return [];
        }

        // Deliberately not gated on the repeatable-groups deployment flag. A
        // connection can only be set to item rows while that flag is on, and
        // once it is set, turning the flag off must not quietly stop recording
        // its responses — the generic listener skips these connections for the
        // same reason, so a gap here would mean the response reaches neither
        // path and disappears without a trace.
        $integrations = $form->integrations()
            ->where('status', FormIntegration::STATUS_ACTIVE)
            ->whereIn('integration_id', SheetsProtocol::INTEGRATION_IDS)
            ->get();

        $dispatch = [];

        foreach ($integrations as $integration) {
            $id = $this->recordOne($form, $integration, $answers, $submissionId, $meta);

            if ($id !== null) {
                $dispatch[] = $id;
            }
        }

        return $dispatch;
    }

    /**
     * @param  array<string, mixed>  $answers
     * @param  array<string, mixed>|null  $meta
     */
    private function recordOne(
        Form $form,
        FormIntegration $integration,
        array $answers,
        int $submissionId,
        ?array $meta,
    ): ?int {
        $integration = FormIntegration::query()->whereKey($integration->id)->lockForUpdate()->first();
        if (!$integration || $integration->status !== FormIntegration::STATUS_ACTIVE) {
            return null;
        }
        $settings = $this->settings($integration);

        if (!$settings || (!$settings->writesItemRows() && !SheetsProtocol::isV2($integration)
            && !SheetsAttachmentLinks::usesDrive($integration->data))) {
            // A per-response connection is still delivered by the generic
            // listener, exactly as it always was.
            return null;
        }

        $passesLogic = $this->logicPasses($integration, $answers);

        $delivery = $this->createRow(
            $form,
            $integration,
            $settings,
            $answers,
            $submissionId,
            $meta,
            $passesLogic,
        );

        if ($delivery === null || $delivery->state !== SheetsSubmissionDelivery::STATE_PENDING) {
            return null;
        }

        return (int) $delivery->getKey();
    }

    /**
     * @param  array<string, mixed>  $answers
     * @param  array<string, mixed>|null  $meta
     */
    private function createRow(
        Form $form,
        FormIntegration $integration,
        SpreadsheetData $settings,
        array $answers,
        int $submissionId,
        ?array $meta,
        bool $passesLogic,
    ): ?SheetsSubmissionDelivery {
        $existing = SheetsSubmissionDelivery::query()
            ->where('form_integration_id', $integration->id)
            ->where('form_submission_id', $submissionId)
            ->first();

        if ($existing) {
            // Registered by an earlier delivery of the same response. Whatever
            // became of it is that row's business.
            return $existing;
        }

        $expected = $settings->writesItemRows()
            ? $this->expectedRows($answers, $settings->repeater_field_id) : self::MINIMUM_ROWS;

        $attributes = [
            'form_integration_id' => $integration->id,
            'form_submission_id' => $submissionId,
            'workspace_id' => $form->workspace_id,
            'response_ref' => SheetsSubmissionDelivery::referenceFor($submissionId),
            'expected_rows' => $expected,
            'config_version' => hash('sha256', json_encode($form->properties)),
            'protocol_version' => SheetsProtocol::isV2($integration) ? SheetsProtocol::VERSION : 1,
            'layout_generation' => (int) ($integration->data->layout_generation ?? 1),
            'destination_spreadsheet_id' => $settings->spreadsheet_id ?: null,
            'destination_sheet_id' => $settings->sheet_id,
        ];

        if ($passesLogic) {
            $attributes['state'] = SheetsSubmissionDelivery::STATE_PENDING;
            $attributes['payload'] = $this->freeze($answers, $submissionId, $meta, $form, $integration);
        } else {
            // Kept rather than dropped: an owner who cannot find a response in
            // their sheet deserves an answer better than silence, and the row
            // also occupies the unique key so a replay cannot decide
            // differently later.
            $attributes['state'] = SheetsSubmissionDelivery::STATE_SKIPPED;
            $attributes['error_code'] = 'conditions_not_met';
        }

        // Eloquent uses a savepoint for the unique-key race. Catching every
        // QueryException here hid real database failures and left PostgreSQL's
        // surrounding submission transaction aborted after a duplicate insert.
        $delivery = SheetsSubmissionDelivery::firstOrCreate([
            'form_integration_id' => $integration->id,
            'form_submission_id' => $submissionId,
        ], $attributes);

        if (!$delivery->wasRecentlyCreated) {
            Log::info('sheets.delivery.duplicate_suppressed', [
                'form_integration_id' => $integration->id,
                'form_submission_id' => $submissionId,
            ]);
        }

        return $delivery;
    }

    /**
     * The response exactly as it was first completed, with the schema that
     * shaped it.
     *
     * Frozen because a retry must send the same numbers as the original
     * attempt. Without this, a respondent editing their answer between a
     * failure and its retry would silently change what lands in the sheet, and
     * a child field removed from the form would quietly drop a column out of
     * a row that was supposed to be an exact record of what was submitted.
     *
     * File answers are stored references, not links. Signed links expire, so
     * generating one here would produce a payload that stops working precisely
     * when a delayed retry needs it.
     *
     * @param  array<string, mixed>  $answers
     * @param  array<string, mixed>|null  $meta
     * @return array<string, mixed>
     */
    private function freeze(array $answers, int $submissionId, ?array $meta, Form $form, FormIntegration $integration): array
    {
        $attachments = app(SheetsAttachmentLinks::class)->snapshot($form, $integration, $answers, $submissionId);
        $answers['submission_id'] = $submissionId;

        return [
            'version' => $attachments !== null
                ? SheetsSubmissionDelivery::ATTACHMENT_PAYLOAD_VERSION
                : (SheetsProtocol::isV2($integration)
                    ? SheetsSubmissionDelivery::RECEIPT_PAYLOAD_VERSION
                    : SheetsSubmissionDelivery::PAYLOAD_VERSION),
            'answers' => $answers,
            'meta' => $meta ?: null,
            'schema' => [
                'properties' => $form->properties,
                'removed_properties' => $form->removed_properties ?? [],
                'language' => $form->language,
            ],
            ...($attachments !== null ? ['attachments' => $attachments] : []),
        ];
    }

    /**
     * @param  array<string, mixed>  $answers
     */
    private function expectedRows(array $answers, ?string $groupId): int
    {
        // Deliberately the same call the export uses. If the two ever
        // disagreed, a reconciliation would report a delivery short by a row
        // that was never owed.
        return max(self::MINIMUM_ROWS, SubmissionRowExpander::rowCount($answers, $groupId));
    }

    private function settings(FormIntegration $integration): ?SpreadsheetData
    {
        try {
            return SpreadsheetData::from((array) $integration->data);
        } catch (\Throwable $e) {
            Log::warning('sheets.delivery.unreadable_settings', [
                'form_integration_id' => $integration->id,
                'message' => $e->getMessage(),
            ]);

            return null;
        }
    }

    /**
     * @param  array<string, mixed>  $answers
     */
    private function logicPasses(FormIntegration $integration, array $answers): bool
    {
        $logic = $integration->logic;

        if (!$logic || empty((array) $logic)) {
            return true;
        }

        return FormLogicConditionChecker::conditionsMet(
            json_decode(json_encode($logic), true),
            $answers,
        );
    }
}
