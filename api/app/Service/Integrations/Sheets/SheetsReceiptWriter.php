<?php

namespace App\Service\Integrations\Sheets;

use App\Integrations\Google\Google;
use App\Integrations\Google\Sheets\SheetsMetadataClient;
use App\Integrations\Google\Sheets\SheetsPreparationFailed;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsMetadataReservation;
use App\Models\Integration\SheetsSubmissionDelivery;
use Google\Service\Exception as GoogleServiceException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class SheetsReceiptWriter
{
    public function client(FormIntegration $integration): SheetsMetadataClient
    {
        return new SheetsMetadataClient($integration);
    }

    public function write(SheetsSubmissionDelivery $delivery): SheetsDeliveryOutcome
    {
        $receipt = null;
        try {
            $integration = $delivery->formIntegration()->with('form', 'provider')->first();
            $this->assertIntegration($integration);
            if (!$delivery->claim_token || $delivery->state !== SheetsSubmissionDelivery::STATE_PROCESSING) {
                throw new SheetsPreparationFailed('This sender no longer holds the delivery claim.', 'sender_fenced');
            }
            if ($delivery->protocol_version !== SheetsProtocol::VERSION
                || !in_array($delivery->payload['version'] ?? null, [
                    SheetsSubmissionDelivery::RECEIPT_PAYLOAD_VERSION, SheetsSubmissionDelivery::ATTACHMENT_PAYLOAD_VERSION,
                ], true)
                || $delivery->layout_generation !== (int) $integration->data->layout_generation
                || $delivery->destination_spreadsheet_id !== $integration->data->spreadsheet_id
                || $delivery->destination_sheet_id !== (int) $integration->data->sheet_id) {
                throw new SheetsPreparationFailed('This response needs an explicit compatible layout projection.', 'delivery_projection_required');
            }
            if (($delivery->payload['version'] ?? null) === SheetsSubmissionDelivery::ATTACHMENT_PAYLOAD_VERSION
                && !is_array($delivery->payload['attachments'] ?? null)) {
                throw new SheetsPreparationFailed('The attachment policy is missing. No fallback links were sent.', 'sheets_drive_projection_invalid');
            }
            app(SheetsAttachmentProjection::class)->assertSendable($delivery, $integration);

            $client = $this->client($integration);
            $snapshot = $client->snapshot($integration->data->spreadsheet_id, (int) $integration->data->sheet_id);
            $frozen = (new Google($integration))->sheets()->frozenRows($delivery);
            if (count($frozen['rows']) !== $delivery->expected_rows) {
                throw new SheetsPreparationFailed('The saved row count does not match its schema. Nothing was sent.', 'payload_unreadable');
            }
            [$receipt, $requests] = $this->prepare($integration, $snapshot, $frozen, $delivery);
            $this->revalidate($client, $snapshot);
            $this->send($integration, $client, $receipt, $requests, $delivery);

            return SheetsDeliveryOutcome::succeeded($delivery->expected_rows);
        } catch (\Throwable $error) {
            return $this->failure($receipt, $error);
        }
    }

    public function syncLayout(FormIntegration $integration): void
    {
        $receipt = null;
        try {
            $this->assertIntegration($integration, true);
            $client = $this->client($integration);
            $snapshot = $client->snapshot($integration->data->spreadsheet_id, (int) $integration->data->sheet_id);
            $columns = (new Google($integration))->sheets()->currentColumns();
            [$receipt, $requests] = $this->prepare($integration, $snapshot, ['columns' => $columns, 'rows' => []]);
            $this->revalidate($client, $snapshot);
            $this->send($integration, $client, $receipt, $requests);
        } catch (\Throwable $error) {
            $outcome = $this->failure($receipt, $error);
            throw new SheetsPreparationFailed(
                $outcome->message ?? 'Column changes need a read-only recheck before delivery can continue.',
                $outcome->errorCode ?? 'receipt_unconfirmed',
                $error
            );
        }
    }

    private function assertIntegration(?FormIntegration $integration, bool $layoutOnly = false, ?int $allowedReceipt = null): void
    {
        if (!$integration || $integration->trashed() || !$integration->form) {
            throw new SheetsPreparationFailed('The connection or form was removed.', 'connection_removed');
        }
        SheetsProtocol::assertWriter($integration);
        if (!SheetsProtocol::isV2($integration) || (!$layoutOnly && $integration->status !== FormIntegration::STATUS_ACTIVE)) {
            throw new SheetsPreparationFailed('This connection is paused.', 'connection_paused');
        }
        if (!$integration->oauth_id) {
            throw new SheetsPreparationFailed('Reconnect the saved Google account.', 'google_disconnected');
        }
        if (!$layoutOnly && ($integration->data->protocol_setup_state ?? 'ready') !== 'ready') {
            throw new SheetsPreparationFailed('Column ownership is still being prepared.', 'destination_not_ready');
        }
        $activeReceipt = $integration->data->active_sender_receipt_id ?? null;
        if ($allowedReceipt !== null && $activeReceipt !== $allowedReceipt) {
            throw new SheetsPreparationFailed('This preparation no longer owns the connection fence.', 'sender_fenced');
        }
        if ($activeReceipt !== null && $activeReceipt !== $allowedReceipt) {
            throw new SheetsPreparationFailed('An earlier write needs confirmation before another can start.', 'sheets_sender_busy');
        }
    }

    private function prepare(FormIntegration $integration, array $snapshot, array $frozen, ?SheetsSubmissionDelivery $delivery = null): array
    {
        return DB::transaction(function () use ($integration, $snapshot, $frozen, $delivery): array {
            $current = FormIntegration::query()->whereKey($integration->id)->lockForUpdate()->firstOrFail();
            $this->assertIntegration($current, $delivery === null);
            if ($delivery) {
                $claimed = SheetsSubmissionDelivery::query()->whereKey($delivery->id)->lockForUpdate()->firstOrFail();
                if ($claimed->claim_token !== $delivery->claim_token || $claimed->state !== SheetsSubmissionDelivery::STATE_PROCESSING) {
                    throw new SheetsPreparationFailed('The delivery claim was revoked before dispatch.', 'sender_fenced');
                }
                if ($claimed->receipt_id) {
                    $prior = SheetsMetadataReservation::findOrFail($claimed->receipt_id);
                    if ($prior->state !== 'rejected') {
                        throw new SheetsPreparationFailed('This attempt already has a sender reservation.', 'sender_fenced');
                    }
                }
            }
            $plan = app(SheetsOwnedColumns::class)->plan($current, $snapshot, $frozen['columns'], $frozen['rows']);
            $receipt = SheetsProtocol::reserve($current, $delivery ? 'delivery' : 'layout', (int) $current->data->layout_generation, $delivery?->id);
            $requests = $plan['requests'];
            if ($plan['rows'] !== []) {
                $requests[] = SheetsMetadataClient::append($snapshot['sheet_id'], $plan['rows']);
            }
            $requests[] = ['createDeveloperMetadata' => ['developerMetadata' => $receipt->metadata()]];
            SheetsProtocol::assertCapacity($snapshot['spreadsheet_id'], $snapshot['metadata']);
            $receipt->update([
                'request_hash' => hash('sha256', json_encode($requests)),
                'projection' => [
                    'columns' => $plan['columns'],
                    'column_ownership' => $plan['column_ownership'],
                    'created_columns' => $plan['created_columns'],
                    'expected_rows' => count($plan['rows']),
                    'spreadsheet_name' => $snapshot['spreadsheet_name'],
                    'sheet_name' => $snapshot['sheet_name'],
                    'item_header_style' => $current->data->item_header_style ?? 'qualified',
                    'show_technical_columns' => $current->data->show_technical_columns ?? true,
                    'technical_columns_hidden' => $plan['technical_columns_hidden'] ?? $current->data->technical_columns_hidden ?? null,
                ],
            ]);
            if ($delivery) {
                SheetsSubmissionDelivery::query()->whereKey($delivery->id)->update([
                    'receipt_id' => $receipt->id,
                    'request_hash' => $receipt->request_hash,
                ]);
                $delivery->receipt_id = $receipt->id;
            }
            // Reserve the connection before releasing preparation, not just
            // before HTTP. Two prepared snapshots must never take turns
            // sending stale column plans after each other's commits.
            $current->update(['data' => array_merge((array) $current->data, ['active_sender_receipt_id' => $receipt->id])]);

            return [$receipt, $requests];
        });
    }

    private function revalidate(SheetsMetadataClient $client, array $snapshot): void
    {
        $latest = $client->snapshot($snapshot['spreadsheet_id'], $snapshot['sheet_id']);
        if ($latest['structure_hash'] !== $snapshot['structure_hash']) {
            throw new SheetsPreparationFailed('The spreadsheet structure changed while preparing the write. Try again after editing stops.', 'sheet_structure_changed');
        }
    }

    private function send(FormIntegration $integration, SheetsMetadataClient $client, SheetsMetadataReservation $receipt, array $requests, ?SheetsSubmissionDelivery $delivery = null): void
    {
        $senderToken = (string) Str::uuid();
        DB::transaction(function () use ($integration, $receipt, $delivery, $senderToken): void {
            $current = FormIntegration::query()->whereKey($integration->id)->lockForUpdate()->firstOrFail();
            $this->assertIntegration($current, $delivery === null, $receipt->id);
            if ((int) $current->oauth_id !== (int) $integration->oauth_id
                || (int) $current->data->layout_generation !== $receipt->layout_generation
                || ($current->data->item_header_style ?? 'qualified') !== $receipt->projection['item_header_style']
                || ($current->data->show_technical_columns ?? true) !== $receipt->projection['show_technical_columns']) {
                throw new SheetsPreparationFailed('The connection changed before dispatch.', 'sender_fenced');
            }
            if ($delivery) {
                $held = SheetsSubmissionDelivery::query()
                    ->whereKey($delivery->id)
                    ->where('state', SheetsSubmissionDelivery::STATE_PROCESSING)
                    ->where('claim_token', $delivery->claim_token)
                    ->where('receipt_id', $receipt->id)
                    ->lockForUpdate()->first();
                if (!$held) {
                    throw new SheetsPreparationFailed('The sender lost its durable claim.', 'sender_fenced');
                }
                app(SheetsAttachmentProjection::class)->assertSendable($held, $current);
            }
            if (SheetsMetadataReservation::query()->whereKey($receipt->id)->where('state', 'reserved')->whereNull('sent_at')
                ->update(['state' => 'sending', 'sender_token' => $senderToken, 'sent_at' => now()]) !== 1) {
                throw new SheetsPreparationFailed('This send permission was already consumed.', 'sender_fenced');
            }
            $current->update(['data' => array_merge((array) $current->data, ['active_sender_receipt_id' => $receipt->id])]);
        });
        $receipt->refresh();

        // No loop, queue retry, fallback, or metadata-after-append call. The
        // one-shot CAS above is durable before this one HTTP invocation.
        $client->batch($receipt->spreadsheet_id, $requests);
        $this->confirm($receipt);
    }

    /** Called only on a returned 2xx or an exact, sheet-scoped marker match. */
    public function confirm(SheetsMetadataReservation $receipt): void
    {
        DB::transaction(function () use ($receipt): void {
            $integration = FormIntegration::query()->whereKey($receipt->form_integration_id)->lockForUpdate()->firstOrFail();
            $current = SheetsMetadataReservation::query()->whereKey($receipt->id)->lockForUpdate()->firstOrFail();
            if ($current->state === 'committed' || $current->state === 'cleaned') {
                return;
            }
            if ($current->state !== 'sending' || !$current->sender_token || !$current->sent_at
                || ($integration->data->active_sender_receipt_id ?? null) !== $current->id
                || $current->layout_generation !== (int) ($integration->data->layout_generation ?? 1)) {
                throw new \RuntimeException('Receipt confirmation did not match the durable sender fence.');
            }
            $projection = $current->projection;
            $samePreferences = ($integration->data->item_header_style ?? 'qualified') === $projection['item_header_style']
                && ($integration->data->show_technical_columns ?? true) === $projection['show_technical_columns'];
            $integration->update(['data' => array_merge((array) $integration->data, [
                'columns' => $projection['columns'],
                'column_ownership' => $projection['column_ownership'],
                'protocol_setup_state' => 'ready',
                'protocol_destination_state' => 'ready',
                'protocol_new_tab' => false,
                'technical_columns_hidden' => $projection['technical_columns_hidden'] ?? null,
                'spreadsheet_name' => $projection['spreadsheet_name'],
                'sheet_name' => $projection['sheet_name'],
                'active_sender_receipt_id' => null,
                'setup_status' => $samePreferences ? 'ready' : ($integration->data->setup_status ?? 'pending'),
                'setup_error' => $samePreferences ? null : ($integration->data->setup_error ?? null),
            ])]);
            SheetsMetadataReservation::query()->whereIn('id', $projection['created_columns'])->update([
                'state' => 'committed', 'confirmed_at' => now(),
            ]);
            $current->update(['state' => 'committed', 'confirmed_at' => now()]);
        });
    }

    public function revokeUnsentLayout(SheetsMetadataReservation $receipt): bool
    {
        return DB::transaction(function () use ($receipt): bool {
            FormIntegration::query()->whereKey($receipt->form_integration_id)->lockForUpdate()->firstOrFail();
            $current = SheetsMetadataReservation::query()->whereKey($receipt->id)->lockForUpdate()->firstOrFail();
            if ($current->kind !== 'layout' || $current->state !== 'reserved' || $current->sent_at !== null) {
                return false;
            }
            $this->reject($current);

            return true;
        });
    }

    public function reject(SheetsMetadataReservation $receipt): void
    {
        DB::transaction(function () use ($receipt): void {
            $integration = FormIntegration::query()->whereKey($receipt->form_integration_id)->lockForUpdate()->first();
            $current = SheetsMetadataReservation::query()->whereKey($receipt->id)->lockForUpdate()->firstOrFail();
            if (!in_array($current->state, ['reserved', 'sending'], true)) {
                return;
            }
            $current->update(['state' => 'rejected']);
            SheetsMetadataReservation::query()->whereIn('id', $current->projection['created_columns'] ?? [])
                ->where('state', 'reserved')->update(['state' => 'rejected']);
            if ($integration && ($integration->data->active_sender_receipt_id ?? null) === $current->id) {
                $integration->update(['data' => array_merge((array) $integration->data, ['active_sender_receipt_id' => null])]);
            }
        });
    }

    private function failure(?SheetsMetadataReservation $receipt, \Throwable $error): SheetsDeliveryOutcome
    {
        $receipt?->refresh();
        $dispatched = $receipt?->sent_at !== null;
        $definiteRejection = $error instanceof GoogleServiceException
            && in_array((int) $error->getCode(), [400, 401, 403, 404, 429], true);
        if ($receipt && (!$dispatched || $definiteRejection)) {
            $this->reject($receipt);
        }
        if ($dispatched && !$definiteRejection) {
            return SheetsDeliveryOutcome::uncertain('receipt_unconfirmed', 'Google may have committed this batch. Only a read-only recheck is allowed.');
        }
        if ($error instanceof SheetsPreparationFailed) {
            return SheetsDeliveryOutcome::blocked($error->reasonCode, $error->getMessage());
        }

        return SheetsDeliveryOutcome::blocked(match ((int) $error->getCode()) {
            401 => 'google_disconnected',
            403 => 'google_permission_denied',
            404 => 'destination_missing',
            429 => 'google_rate_limited',
            400 => 'rejected_by_google',
            default => 'google_preparation_unavailable',
        }, 'Google did not accept this attempt. No automatic resend was made.');
    }
}
