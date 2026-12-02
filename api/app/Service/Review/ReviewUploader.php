<?php

namespace App\Service\Review;

use App\Jobs\Review\RunProposalReview;
use App\Models\Review\ReviewDocument;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Str;
use Throwable;

/**
 * Takes a dropped proposal in: checks it is a PDF of a size the review can
 * read, stores it privately, creates its document row and queues the check.
 *
 * The same file dropped again in the same workspace (same bytes) is not
 * checked twice: the earlier result is returned and marked a duplicate, so
 * a second drop of a batch costs nothing and shows the answer at once. A
 * failed or deleted earlier check does not count.
 */
class ReviewUploader
{
    public function __construct(private ReviewStorage $storage)
    {
    }

    /**
     * @return array{document?: ReviewDocument, duplicate?: bool, code?: string, message?: string}
     */
    public function store(Workspace $workspace, User $user, UploadedFile $file, ?ReviewDocument $previous = null): array
    {
        $name = ReviewStorage::displayName((string) $file->getClientOriginalName());
        $maxBytes = max(1, (int) config('review.limits.max_file_mb', 25)) * 1024 * 1024;
        if ($file->getSize() > $maxBytes) {
            return ['code' => 'too_large', 'message' => trans('review.upload.too_large', ['size' => (int) config('review.limits.max_file_mb', 25)])];
        }
        $contents = (string) file_get_contents($file->getRealPath());
        if (! str_starts_with(ltrim(substr($contents, 0, 1024)), '%PDF-')) {
            return ['code' => 'not_pdf', 'message' => trans('review.upload.not_pdf')];
        }
        if ($this->overDailyLimit($workspace)) {
            return ['code' => 'daily_limit', 'message' => trans('review.upload.daily_limit', ['count' => (int) config('review.limits.daily_documents', 400)])];
        }

        $sha = hash('sha256', $contents);
        if ($previous === null) {
            $existing = ReviewDocument::query()
                ->forWorkspace($workspace)
                ->where('sha256', $sha)
                ->whereIn('status', [ReviewDocument::STATUS_QUEUED, ReviewDocument::STATUS_PROCESSING, ReviewDocument::STATUS_DONE])
                ->latest()
                ->first();
            if ($existing !== null) {
                return ['document' => $existing, 'duplicate' => true];
            }
        }

        $document = new ReviewDocument([
            'workspace_id' => $workspace->id,
            'user_id' => $user->id,
            'status' => ReviewDocument::STATUS_QUEUED,
            'filename' => Str::limit($name, 250, ''),
            'size' => strlen($contents),
            'sha256' => $sha,
            'version' => $previous === null ? 1 : $previous->version + 1,
            'previous_id' => $previous?->id,
            'progress' => ['pages_total' => null, 'pages_done' => 0],
            'expires_at' => now()->addDays(max(1, (int) config('review.retention_days', 30))),
        ]);
        $document->id = (string) Str::uuid();

        try {
            $path = $this->storage->originalPath($document);
            $this->storage->put($path, $contents);
            $document->storage_path = $path;
            $document->save();
        } catch (Throwable $exception) {
            report($exception);

            return ['code' => 'failed', 'message' => trans('review.upload.failed')];
        }

        RunProposalReview::dispatch($document->id);

        return ['document' => $document, 'duplicate' => false];
    }

    private function overDailyLimit(Workspace $workspace): bool
    {
        $limit = (int) config('review.limits.daily_documents', 400);

        return $limit > 0 && ReviewDocument::withTrashed()
            ->forWorkspace($workspace)
            ->where('created_at', '>=', now()->subDay())
            ->count() >= $limit;
    }
}
