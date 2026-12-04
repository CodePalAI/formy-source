<?php

namespace App\Service\Integrations\Drive;

use App\Jobs\Integrations\DeliverDriveSubmissionJob;
use App\Models\Integration\DriveSubmissionDelivery;
use App\Models\Integration\DriveSubmissionFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class DriveDeliveryRecovery
{
    public function __construct(
        private DriveDeliveryGuard $guard,
        private DriveDeliveryReporter $reporter,
    ) {
    }

    /** No provider requests here. The existing queue and scheduler carry recovery. */
    public function recover(int $limit = 100, bool $dryRun = false): array
    {
        $counts = ['expired' => 0, 'resumed' => 0, 'dispatched' => 0, 'reported' => 0, 'cleared' => 0];
        if (!Schema::hasTable('drive_submission_deliveries')) {
            return $counts;
        }
        $limit = max(1, min(1000, $limit));
        $expired = DriveSubmissionDelivery::query()->where('state', DriveSubmissionDelivery::STATE_PROCESSING)
            ->where('lease_expires_at', '<=', now())->orderBy('id')->limit($limit)->get();
        foreach ($expired as $delivery) {
            if ($dryRun) {
                $counts['expired']++;
                continue;
            }
            $delay = $delivery->retry_count < DriveDeliveryProcessor::maxRetries()
                ? DriveDeliveryProcessor::retryDelay($delivery->retry_count) : null;
            $updated = DriveSubmissionDelivery::query()->whereKey($delivery->id)
                ->where('state', DriveSubmissionDelivery::STATE_PROCESSING)
                ->where('claim_token', $delivery->claim_token)
                ->where('lease_expires_at', '<=', now())
                ->update([
                    'state' => DriveSubmissionDelivery::STATE_UNCERTAIN,
                    'claim_token' => null,
                    'lease_expires_at' => null,
                    'next_attempt_at' => $delay !== null ? now()->addSeconds($delay) : null,
                    'retry_count' => $delivery->retry_count + 1,
                    'error_code' => 'drive_worker_lost',
                    'error_message' => DriveDeliveryReporter::message('drive_worker_lost'),
                    'event_fingerprint' => null,
                    'updated_at' => now(),
                ]);
            $counts['expired'] += $updated;
        }

        if (DriveDeliveryGuard::enabled()) {
            $blocked = DriveSubmissionDelivery::query()->where('state', DriveSubmissionDelivery::STATE_BLOCKED)
                ->orderByRaw('CASE WHEN recovery_checked_at IS NULL THEN 0 ELSE 1 END')
                ->orderBy('recovery_checked_at')
                ->orderBy('id')->limit($limit)->get();
            foreach ($blocked as $delivery) {
                if (!$dryRun) {
                    // Eloquent timestamps would postpone retention for permanently invalid rows.
                    DriveSubmissionDelivery::query()->whereKey($delivery->id)
                        ->where('state', DriveSubmissionDelivery::STATE_BLOCKED)
                        ->toBase()->update(['recovery_checked_at' => now()]);
                }
                if ($this->guard->deliveryError($delivery) !== null) {
                    continue;
                }
                $counts['resumed'] += $dryRun ? 1 : (int) $this->retry($delivery);
            }

            $due = DriveSubmissionDelivery::query()->where(function ($query) {
                $query->where(function ($query) {
                    $query->where('state', DriveSubmissionDelivery::STATE_PENDING)
                        ->where(function ($query) {
                            $query->where('next_attempt_at', '<=', now())
                                ->orWhere(fn ($query) => $query->whereNull('next_attempt_at')->where('created_at', '<=', now()->subMinutes(2)));
                        });
                })->orWhere(function ($query) {
                    $query->where('state', DriveSubmissionDelivery::STATE_UNCERTAIN)
                        ->whereNotNull('next_attempt_at')->where('next_attempt_at', '<=', now());
                });
            })->orderBy('id')->limit($limit)->get();
            foreach ($due as $delivery) {
                $counts['dispatched']++;
                if (!$dryRun) {
                    DeliverDriveSubmissionJob::dispatch((int) $delivery->id)->afterCommit();
                }
            }
        }

        $unreported = DriveSubmissionDelivery::query()->whereNull('event_fingerprint')
            ->whereNotIn('state', [DriveSubmissionDelivery::STATE_PENDING, DriveSubmissionDelivery::STATE_PROCESSING])
            ->whereNull('next_attempt_at')->orderBy('id')->limit($limit)->get();
        foreach ($unreported as $delivery) {
            $counts['reported']++;
            if (!$dryRun) {
                $this->reporter->record($delivery);
            }
        }

        $old = DriveSubmissionDelivery::query()->whereNotNull('payload')->whereNull('next_attempt_at')
            ->whereNotIn('state', [DriveSubmissionDelivery::STATE_PENDING, DriveSubmissionDelivery::STATE_PROCESSING])
            ->where('updated_at', '<', now()->subDays(max(1, (int) config('google_drive.delivery_payload_days', 14))))
            ->orderBy('id')->limit($limit)->get();
        foreach ($old as $delivery) {
            $counts['cleared']++;
            if (!$dryRun) {
                DriveSubmissionDelivery::query()->whereKey($delivery->id)->where('state', $delivery->state)
                    ->whereNull('next_attempt_at')->where('updated_at', $delivery->updated_at)
                    ->update(['payload' => null, 'payload_cleared_at' => now(), 'updated_at' => now()]);
            }
        }

        return $counts;
    }

    /** An explicit repair never discards IDs, changes accounts, or reuploads verified files. */
    public function retry(DriveSubmissionDelivery $delivery): bool
    {
        return DB::transaction(function () use ($delivery): bool {
            $current = DriveSubmissionDelivery::query()->whereKey($delivery->id)->lockForUpdate()->first();
            if (!$current || $current->isWaiting()
                || !in_array($current->state, [
                    DriveSubmissionDelivery::STATE_BLOCKED, DriveSubmissionDelivery::STATE_MISSING_FILES,
                    DriveSubmissionDelivery::STATE_PARTIAL, DriveSubmissionDelivery::STATE_FAILED,
                    DriveSubmissionDelivery::STATE_UNCERTAIN,
                ], true)
                || $this->guard->deliveryError($current) !== null) {
                return false;
            }
            $current->files()->whereIn('state', [DriveSubmissionFile::STATE_FAILED, DriveSubmissionFile::STATE_MISSING])
                ->update(['state' => DriveSubmissionFile::STATE_PENDING]);
            $current->update([
                'state' => DriveSubmissionDelivery::STATE_PENDING,
                'retry_count' => 0,
                'next_attempt_at' => now(),
                'claim_token' => null,
                'lease_expires_at' => null,
                'error_code' => null,
                'error_message' => null,
                'event_fingerprint' => null,
            ]);

            return true;
        });
    }
}
