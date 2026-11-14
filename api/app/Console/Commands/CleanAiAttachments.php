<?php

namespace App\Console\Commands;

use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\AiAttachmentStore;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Storage;
use Throwable;

/**
 * Remove staged AI attachments nobody came back for and retained ones past
 * their support window.
 *
 * Claimed files have a completion-scoped support expiry. Staging also holds
 * uploads that never reached a job, such as scans picked before closing the
 * tab. Both need cleanup independently of whether generation succeeded.
 *
 * They are also the files least defensible to keep — the reason someone
 * attaches a document to a form builder is that the document is the form, so
 * staging holds payslips, lease agreements and photographs of ID cards.
 */
class CleanAiAttachments extends Command
{
    /**
     * How long an unclaimed attachment is kept.
     *
     * Long enough that it cannot expire underneath somebody still using it:
     * attachments upload on pick and are claimed when the author presses
     * generate, with only the writing of a prompt in between, but a prompt
     * interrupted by the end of a working day is a real session. A day covers
     * it with room to spare.
     */
    public const RETENTION_HOURS = 24;

    protected $signature = 'forms:ai-attachments-cleanup';

    protected $description = 'Remove unclaimed AI uploads and expired support attachments';

    public function handle(AiAttachmentStore $store): int
    {
        try {
            $removed = $store->prune(now()->subHours(self::RETENTION_HOURS)->getTimestamp());
            $purged = $this->purgeExpiredRetainedAttachments();
        } catch (Throwable $exception) {
            report($exception);
            $this->error('AI attachment cleanup failed; files were retained.');

            return Command::FAILURE;
        }

        $this->info("Deleted {$removed} unclaimed AI attachment(s).");
        $this->info("Deleted {$purged} retained AI attachment completion(s).");

        return Command::SUCCESS;
    }

    private function purgeExpiredRetainedAttachments(): int
    {
        $purged = 0;

        AiFormCompletion::query()
            ->whereNotNull('attachments_expire_at')
            ->where('attachments_expire_at', '<=', now())
            ->orderBy('id')
            ->chunkById(100, function ($completions) use (&$purged): void {
                foreach ($completions as $completion) {
                    $context = $completion->context ?? [];

                    foreach ($this->attachmentPaths($context) as $path) {
                        if (AiAttachmentStore::isRetainedPath($path)) {
                            if (! Storage::deleteDirectory(dirname($path))) {
                                throw new \RuntimeException("AI attachment deletion failed for completion {$completion->id}.");
                            }
                        }
                    }

                    $context['attachments_purged_at'] = now()->toIso8601String();
                    $completion->forceFill([
                        'context' => $context,
                        'attachments_expire_at' => null,
                    ])->save();

                    $purged++;
                }
            });

        return $purged;
    }

    /**
     * @return list<string>
     */
    private function attachmentPaths(array $context): array
    {
        $paths = [];

        foreach (is_array($context['attachments'] ?? null) ? $context['attachments'] : [] as $attachment) {
            if (is_array($attachment) && is_string($attachment['path'] ?? null)) {
                $paths[] = $attachment['path'];
            }
        }

        if (is_string($context['file_path'] ?? null)) {
            $paths[] = $context['file_path'];
        }

        return $paths;
    }
}
