<?php

namespace App\Service\Integrations\Sheets;

use App\Jobs\Integrations\DeliverSheetsItemRowsJob;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\DriveSubmissionDelivery;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsSubmissionDelivery;
use Illuminate\Support\Facades\DB;

/**
 * Puts rows back in line once whatever stopped them has been fixed.
 *
 * Without this, everything the delivery lifecycle blocks stays blocked
 * forever. A connection paused for a week, an expired Google authorization, a
 * tab someone deleted and recreated — each of those parks responses that are
 * perfectly deliverable, and the owner who fixes the cause reasonably expects
 * the waiting rows to arrive. Finding out later that a fortnight of invoices
 * silently never made it is the single most expensive way this feature can
 * fail, because it destroys the only thing it sells: that the sheet is
 * complete.
 *
 * It is safe because it never decides anything itself. `requeue()` accepts
 * only the two states that carry evidence nothing was written and only while
 * the frozen answers still exist, so an ambiguous delivery cannot be resent
 * and a response cannot be re-derived after it changed. This class chooses
 * *when* to ask; the model still decides whether the answer is yes.
 */
class SheetsDeliveryResumer
{
    public const MAX_AUTO_ATTEMPTS = 5;

    /**
     * Causes that clear on their own with no human involved.
     *
     * The destination is prepared by a queued job, so a response that arrives
     * in that window is early rather than broken. A refused connection or a
     * name that would not resolve is a network blip. Quota windows and failed
     * pre-append reads also clear without changing the connection. Other causes
     * wait for someone to actually fix them, since
     * retrying a revoked token on a timer just burns quota and teaches nobody
     * anything.
     */
    public const SELF_HEALING_CAUSES = [
        'destination_not_ready',
        'network_unreachable',
        'google_rate_limited',
        'google_preparation_unavailable',
        'sheets_sender_busy',
        'metadata_capacity',
        'column_migration_pending',
        'sender_fenced',
        'sheets_protocol_unavailable',
        'sheets_drive_waiting',
        'sheets_drive_disabled',
        'sheets_drive_files_unavailable',
        'sheets_drive_source_unavailable',
        'sheets_drive_account_changed',
    ];

    /**
     * Wake only the frozen dependency that just settled, not the connection's
     * historical failures. Unavailable Drive outcomes also advance the cause:
     * the normal attachment preparation blocks them before any sender claim.
     */
    public function resumeForDriveDelivery(int $driveDeliveryId): int
    {
        if (SheetsDeliverySuspension::active() || !SheetsAttachmentLinks::available()) {
            return 0;
        }
        $drive = DriveSubmissionDelivery::find($driveDeliveryId);
        if (!$drive || $drive->isWaiting() || !$drive->form_submission_id) {
            return 0;
        }

        $waiting = SheetsSubmissionDelivery::query()
            ->where('state', SheetsSubmissionDelivery::STATE_BLOCKED)
            ->where('error_code', SheetsAttachmentProjection::WAITING)
            ->where('attempts', '<', self::MAX_AUTO_ATTEMPTS)
            ->where('workspace_id', $drive->workspace_id)
            ->where('form_submission_id', $drive->form_submission_id)
            ->where('payload->attachments->delivery_id', $drive->id)
            ->where('payload->attachments->integration_id', $drive->form_integration_id)
            ->where('payload->attachments->source_hash', $drive->source_hash)
            ->where('payload->attachments->oauth_id', $drive->oauth_id)
            ->where('payload->attachments->account_hash', $drive->account_hash)
            ->whereHas('formIntegration', fn ($query) => $query
                ->where('form_id', $drive->form_id)
                ->whereIn('integration_id', SheetsProtocol::INTEGRATION_IDS))
            ->whereHas('submission', fn ($query) => $query
                ->where('form_id', $drive->form_id)
                ->where('status', FormSubmission::STATUS_COMPLETED));

        $resumed = 0;
        foreach ((clone $waiting)->orderBy('id')->get(['id', 'form_integration_id']) as $candidate) {
            $resumed += DB::transaction(function () use ($candidate, $waiting, $drive): int {
                // Match the sender/requeue lock order, then recheck the exact
                // cause under lock so a stale candidate cannot replay a new failure.
                $integration = FormIntegration::query()->whereKey($candidate->form_integration_id)
                    ->with('form')->lockForUpdate()->first();
                if (!$integration || $integration->status !== FormIntegration::STATUS_ACTIVE
                    || !$integration->form || (int) $integration->form->workspace_id !== (int) $drive->workspace_id
                    || SheetsProtocol::fenced($integration)
                    || SheetsDeliverySuspension::active() || !SheetsAttachmentLinks::available()) {
                    return 0;
                }
                $current = (clone $waiting)->whereKey($candidate->id)
                    ->where('form_integration_id', $integration->id)->lockForUpdate()->first();
                if (!$current) {
                    return 0;
                }

                return $this->redispatch(collect([$current]), SheetsDeliveryTelemetry::SELF_HEALED);
            });
        }

        return $resumed;
    }

    /**
     * Retries every waiting row on one connection.
     *
     * Used when a human has done something that plausibly fixed the cause:
     * resumed the connection, reconnected Google, restored access to the file.
     */
    public function resumeIntegration(FormIntegration $integration): int
    {
        if (SheetsDeliverySuspension::active()) {
            return 0;
        }
        if ($integration->status !== FormIntegration::STATUS_ACTIVE || SheetsProtocol::fenced($integration)) {
            return 0;
        }

        $rows = SheetsSubmissionDelivery::query()
            ->where('form_integration_id', $integration->getKey())
            ->whereIn('state', [
                SheetsSubmissionDelivery::STATE_BLOCKED,
                SheetsSubmissionDelivery::STATE_FAILED_SAFE,
            ])
            ->whereNotNull('payload')
            // Oldest first so the sheet reads in the order the responses were
            // actually received rather than the order they happened to unblock.
            ->orderBy('id')
            ->get();

        return $this->redispatch($rows, SheetsDeliveryTelemetry::RESUMED);
    }

    /**
     * Retries only the rows whose cause needed no one.
     *
     * Run from the recovery sweep. Bounded by `attempts` so a destination that
     * never becomes ready stops re-queueing itself and shows up as a stuck
     * delivery for a person to look at, instead of spinning quietly forever.
     */
    public function resumeSelfHealing(int $maxAttempts = self::MAX_AUTO_ATTEMPTS): int
    {
        if (SheetsDeliverySuspension::active()) {
            return 0;
        }

        $rows = SheetsSubmissionDelivery::query()
            ->whereIn('state', [
                SheetsSubmissionDelivery::STATE_BLOCKED,
                SheetsSubmissionDelivery::STATE_FAILED_SAFE,
            ])
            ->whereIn('error_code', self::SELF_HEALING_CAUSES)
            ->whereNotNull('payload')
            ->where('attempts', '<', $maxAttempts)
            ->orderByRaw('CASE WHEN recovery_checked_at IS NULL THEN 0 ELSE 1 END')
            ->orderBy('recovery_checked_at')
            ->orderBy('id')
            ->limit(200)
            ->get();

        return $this->redispatch($rows, SheetsDeliveryTelemetry::SELF_HEALED, recordRecoveryCheck: true);
    }

    /**
     * @param  \Illuminate\Support\Collection<int, SheetsSubmissionDelivery>  $rows
     */
    private function redispatch(mixed $rows, string $event, bool $recordRecoveryCheck = false): int
    {
        $resumed = 0;

        foreach ($rows as $row) {
            if ($recordRecoveryCheck) {
                // Rotate even rejected rows without changing retention or sender timestamps.
                SheetsSubmissionDelivery::query()->whereKey($row->getKey())->where('state', $row->state)
                    ->toBase()->update(['recovery_checked_at' => now()]);
            }
            if (!app(SheetsAttachmentProjection::class)->canResume($row)) {
                continue;
            }
            // A losing race here means another worker already moved the row on;
            // the update is conditional, so the loser simply does nothing.
            if (! $row->requeue()) {
                continue;
            }

            app(SheetsDeliveryTelemetry::class)->delivery($event, $row->fresh());

            DeliverSheetsItemRowsJob::dispatch((int) $row->getKey())->afterCommit();

            $resumed++;
        }

        return $resumed;
    }
}
