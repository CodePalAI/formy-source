<?php

namespace App\Console\Commands\Formy;

use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Forms\AI\AiGuestSession;
use App\Service\AI\Guest\GuestAiBudget;
use App\Service\AI\Guest\GuestAiConversions;
use App\Service\AI\GuestAiAvailability;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Storage;
use Throwable;

/**
 * What a guest conversion leaves behind, cleared on schedule.
 *
 * - Uploads still staged after the preview window: a job normally deletes its
 *   upload the moment it has read it, so these are the ones a worker never
 *   reached or died holding.
 * - Conversions still waiting long after nobody could read them: failed, so
 *   they stop holding a reservation against the day's budget.
 * - Sessions whose claim window has closed: the capability row - with the
 *   hashed IP and device - is deleted, and a result nobody claimed is wiped
 *   from its completion. What remains is that a guest conversion happened,
 *   how it ended, and (in the usage log) what it cost.
 * - That remainder, once `record_retention_days` have passed: the completion
 *   row is deleted. A claimed conversion belongs to its account and is kept
 *   with it; the usage log keeps the cost under its own retention.
 *
 * Also raises the budget alert once a day when guests have spent it.
 */
class MaintainGuestAi extends Command
{
    protected $signature = 'formy:guest-ai-maintain';

    protected $description = 'Delete guest AI uploads and results past their windows, and report a spent guest budget';

    public function handle(GuestAiBudget $budget): int
    {
        try {
            $uploads = $this->deleteStaleUploads();
            $stalled = $this->failStalled();
            [$sessions, $scrubbed] = $this->closeSessions();
            $pruned = $this->pruneRecords();
        } catch (Throwable $exception) {
            report($exception);
            $this->error('Guest AI maintenance failed; it runs again in five minutes.');

            return self::FAILURE;
        }

        if (GuestAiAvailability::deploymentEnabled() && $budget->exhaustedNow()) {
            $budget->alertOnce();
        }

        $this->info("Deleted {$uploads} stale guest upload(s); failed {$stalled} stalled conversion(s); closed {$sessions} session(s), wiping {$scrubbed} unclaimed result(s); deleted {$pruned} record(s) past retention.");

        return self::SUCCESS;
    }

    private function deleteStaleUploads(): int
    {
        $before = now()->subMinutes($this->previewMinutes() + 10)->getTimestamp();
        $deleted = 0;

        foreach (Storage::directories(GuestAiConversions::STAGING) as $directory) {
            $files = Storage::files($directory);
            $lastTouched = 0;

            foreach ($files as $file) {
                $lastTouched = max($lastTouched, Storage::lastModified($file));
            }

            if ($files !== [] && $lastTouched >= $before) {
                continue;
            }

            Storage::deleteDirectory($directory);
            $deleted++;
        }

        return $deleted;
    }

    private function failStalled(): int
    {
        $failed = 0;
        $conversions = app(GuestAiConversions::class);

        AiFormCompletion::query()
            ->where('guest', true)
            ->whereIn('status', [AiFormCompletion::STATUS_PENDING, AiFormCompletion::STATUS_PROCESSING])
            ->where('created_at', '<', now()->subMinutes($this->previewMinutes() + 15))
            ->orderBy('id')
            ->chunkById(100, function ($completions) use (&$failed, $conversions): void {
                foreach ($completions as $completion) {
                    $completion->update([
                        'status' => AiFormCompletion::STATUS_FAILED,
                        'error' => trans('messages.guest_ai.expired'),
                        'error_code' => 'guest_expired',
                    ]);
                    // Never reached a worker: our failure, not the guest's day.
                    $conversions->refundFailed($completion);
                    $failed++;
                }
            });

        return $failed;
    }

    /**
     * @return array{int, int}
     */
    private function closeSessions(): array
    {
        $closed = 0;
        $scrubbed = 0;

        AiGuestSession::query()
            ->where('claimable_until', '<=', now())
            ->orderBy('id')
            ->chunkById(100, function ($sessions) use (&$closed, &$scrubbed): void {
                foreach ($sessions as $session) {
                    if ($session->claimed_at === null && ($completion = $session->completion) !== null) {
                        $completion->forceFill([
                            'result' => null,
                            'context' => null,
                            'generation_params' => null,
                            'form_prompt' => '',
                            'ip' => '',
                        ])->save();
                        $scrubbed++;
                    }

                    $session->delete();
                    $closed++;
                }
            });

        return [$closed, $scrubbed];
    }

    private function pruneRecords(): int
    {
        $days = max(1, (int) config('formy.guest_ai.record_retention_days', 395));

        return AiFormCompletion::query()
            ->where('guest', true)
            ->whereNull('user_id')
            ->where('created_at', '<', now()->subDays($days))
            ->whereDoesntHave('guestSession')
            ->delete();
    }

    private function previewMinutes(): int
    {
        return max(1, (int) config('formy.guest_ai.preview_minutes', 30));
    }
}
