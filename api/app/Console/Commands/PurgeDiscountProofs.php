<?php

namespace App\Console\Commands;

use App\Models\AdminAuditLog;
use App\Models\Billing\DiscountEligibilityRequest;
use App\Models\User;
use App\Service\Audit\AuditLogger;
use App\Service\Billing\DiscountProofStore;
use Illuminate\Console\Command;

/**
 * Delete the proof behind a nonprofit / student discount request once it has
 * done its job, and close requests nobody decided.
 *
 * A Registrar of Nonprofits confirmation or a student certificate (with the
 * student's ID number on it) is kept only as long as a decision, and a
 * dispute about it, could need it: `formy.discount_requests.proof_retention_days`
 * after the decision. A withdrawn or lapsed request has no decision left to
 * support, so its file goes on the next run. The request row stays, without
 * the file: who decided what, and when, is the audit trail.
 *
 * A file that cannot be deleted is left in place, its row untouched, and the
 * run reports failure so the scheduler watchdog says so; the next run retries.
 */
class PurgeDiscountProofs extends Command
{
    protected $signature = 'billing:purge-discount-proofs';

    protected $description = 'Delete nonprofit/student discount proofs past retention and expire undecided requests';

    public function handle(DiscountProofStore $proofs): int
    {
        $expired = $this->expireUndecided();
        $purged = 0;
        $failed = 0;

        $retentionDays = max(0, (int) config('formy.discount_requests.proof_retention_days', 30));

        DiscountEligibilityRequest::query()
            ->whereNotNull('proof_path')
            ->whereNull('proof_purged_at')
            ->where(fn ($query) => $query
                ->whereIn('status', [
                    DiscountEligibilityRequest::STATUS_WITHDRAWN,
                    DiscountEligibilityRequest::STATUS_EXPIRED,
                ])
                ->orWhere(fn ($decided) => $decided
                    ->whereIn('status', [
                        DiscountEligibilityRequest::STATUS_APPROVED,
                        DiscountEligibilityRequest::STATUS_REJECTED,
                    ])
                    ->whereNotNull('decided_at')
                    ->where('decided_at', '<=', now()->subDays($retentionDays))))
            ->orderBy('id')
            ->chunkById(100, function ($requests) use ($proofs, &$purged, &$failed): void {
                foreach ($requests as $request) {
                    if (! $proofs->purge($request)) {
                        $failed++;

                        continue;
                    }

                    $purged++;
                    AuditLogger::record('billing.discount_request.proof_purged', [
                        'actor' => null,
                        'category' => AdminAuditLog::CATEGORY_BILLING,
                        'target' => User::class,
                        'target_id' => $request->user_id,
                        'summary' => 'Discount request proof deleted under the retention policy',
                        'meta' => ['request_id' => $request->id, 'status' => $request->status],
                    ]);
                }
            });

        $this->info("Expired {$expired} undecided discount request(s).");
        $this->info("Deleted {$purged} discount proof(s).");

        if ($failed > 0) {
            $this->error("{$failed} discount proof(s) could not be deleted; they will be retried.");

            return Command::FAILURE;
        }

        return Command::SUCCESS;
    }

    private function expireUndecided(): int
    {
        $expiryDays = max(1, (int) config('formy.discount_requests.pending_expiry_days', 60));
        $expired = 0;

        DiscountEligibilityRequest::query()
            ->pending()
            ->where('created_at', '<=', now()->subDays($expiryDays))
            ->orderBy('id')
            ->chunkById(100, function ($requests) use (&$expired): void {
                foreach ($requests as $request) {
                    $updated = DiscountEligibilityRequest::query()
                        ->whereKey($request->id)
                        ->pending()
                        ->update([
                            'status' => DiscountEligibilityRequest::STATUS_EXPIRED,
                            'updated_at' => now(),
                        ]);

                    if ($updated === 0) {
                        continue;
                    }

                    $expired++;
                    AuditLogger::record('billing.discount_request.expired', [
                        'actor' => null,
                        'category' => AdminAuditLog::CATEGORY_BILLING,
                        'target' => User::class,
                        'target_id' => $request->user_id,
                        'summary' => 'Discount request expired without a decision',
                        'meta' => ['request_id' => $request->id],
                    ]);
                }
            });

        return $expired;
    }
}
