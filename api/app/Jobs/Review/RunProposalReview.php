<?php

namespace App\Jobs\Review;

use App\Jobs\Concerns\WaitsForStudioEngine;
use App\Jobs\Middleware\StudioEngineGate;
use App\Models\Review\ReviewDocument;
use App\Service\Review\Model\ReviewModel;
use App\Service\Review\ReviewFailure;
use App\Service\Review\ReviewPersister;
use App\Service\Review\ReviewPipeline;
use App\Service\Review\ReviewStorage;
use App\Service\Studio\Engine\EngineFile;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Checks one proposal: the whole pipeline, its progress written as it goes,
 * its answer — or a failure that says what failed — at the end.
 *
 * About a minute of model calls, run concurrently inside the job; the
 * timeout leaves room for a slow provider. Never retried by the queue: a
 * person sees the failure and retries with one click, which costs them
 * nothing they did not ask for. Nothing about the document's content is
 * logged — only its id and how it ended.
 */
class RunProposalReview implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;
    use WaitsForStudioEngine;

    public $timeout = 280;

    public $tries = 1;

    public function __construct(public string $documentId)
    {
        $this->onQueue(config('review.queue', 'default'));
    }

    /**
     * @return list<object>
     */
    public function middleware(): array
    {
        return [new StudioEngineGate()];
    }

    public function handle(ReviewPipeline $pipeline, ReviewPersister $persister, ReviewStorage $storage, ReviewModel $model): void
    {
        $document = ReviewDocument::query()->find($this->documentId);
        if ($document === null || $document->trashed() || $document->status === ReviewDocument::STATUS_DONE) {
            return;
        }

        $persister->started($document);
        $started = microtime(true);

        try {
            $contents = $storage->get((string) $document->storage_path);
            $result = $pipeline->run(
                EngineFile::fromContents($document->filename, $contents),
                $model,
                [],
                $persister->progressFor($document),
            );
            unset($result['debug']);
            $persister->finished($document, $result);
            Log::info('Proposal review finished', [
                'document_id' => $document->id,
                'workspace_id' => $document->workspace_id,
                'pages' => $result['page_count'] ?? null,
                'verdict' => $result['verdict'] ?? null,
                'findings' => count((array) ($result['findings'] ?? [])),
                'seconds' => round(microtime(true) - $started, 1),
                'cost_usd' => $result['usage']['cost_usd'] ?? null,
            ]);
        } catch (ReviewFailure $failure) {
            $persister->failed($document, $failure->errorCode, $failure->messageHe());
            Log::warning('Proposal review failed', ['document_id' => $document->id, 'code' => $failure->errorCode]);
        } catch (Throwable $exception) {
            $persister->failed($document, 'failed', ReviewFailure::MESSAGES['failed']);
            Log::error('Proposal review crashed', ['document_id' => $document->id, 'exception' => $exception::class]);
            report($exception);
        }
    }

    /** The worker gave up on the job (a timeout): say so on the document. */
    public function failed(Throwable $exception): void
    {
        $document = ReviewDocument::query()->find($this->documentId);
        if ($document !== null && ! $document->isFinished()) {
            app(ReviewPersister::class)->failed($document, 'timeout', ReviewFailure::MESSAGES['timeout']);
        }
        Log::error('Proposal review job failed', ['document_id' => $this->documentId, 'exception' => $exception::class]);
    }
}
