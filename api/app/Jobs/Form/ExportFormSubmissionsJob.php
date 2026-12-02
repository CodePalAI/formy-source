<?php

namespace App\Jobs\Form;

use App\Models\Forms\Form;
use App\Service\Forms\FormExportService;
use App\Service\Forms\SubmissionArchiveWriter;
use App\Service\Forms\SubmissionExportWriter;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;

class ExportFormSubmissionsJob implements ShouldBeEncrypted, ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public const TIMEOUT_SECONDS = 900;

    // A ZIP of PDFs renders each PDF through the browser renderer, a few
    // seconds apiece, so a large form outlives one worker timeout
    // (FORMY-PHP-5M). A pass stops short of the timeout and the next pass
    // carries on: the PDFs already rendered are stored and fresh, so it moves
    // through them quickly and spends its time on the rest.
    public const PASS_BUDGET_SECONDS = 780;
    public const MAX_PASSES = 8;

    public $timeout = self::TIMEOUT_SECONDS;
    public $tries = 1;

    public function __construct(
        public Form $form,
        public array $columns,
        public array $submissionIds,
        public string $jobId,
        public int $userId,
        public string $format = 'csv',
        public ?string $search = null,
        public string $status = 'all',
        public ?string $locale = null,
        // Frozen with the job, so a group deleted while it queues cannot
        // change the shape of a file halfway through writing it.
        public ?string $itemGroupId = null,
        // Formy batch fill: how the files in a ZIP of PDFs are named.
        public ?string $pdfNames = null,
        // Where each response's payment stands; a job queued before payments
        // existed exports every response, as it did then.
        public ?string $paymentStatus = null,
        public int $pass = 1
    ) {
    }

    public function handle(FormExportService $exportService): void
    {
        $previousLocale = app()->getLocale();
        app()->setLocale($this->locale ?? $previousLocale);
        $artifact = null;
        $filePath = null;
        $diskName = config('filesystems.default');
        $startedAt = now()->getTimestamp();
        try {
            if ($this->currentPass() === 1) {
                $this->updateJobStatus('processing', 0);
            }
            $user = User::findOrFail($this->userId);
            $this->form->refresh();
            Gate::forUser($user)->authorize('view', $this->form);
            $artifact = app(SubmissionExportWriter::class)->write(
                $this->form,
                $this->columns,
                $this->submissionIds,
                $this->format,
                $this->search,
                $this->status,
                fn ($processed, $total) => $this->reportProgress($processed, $total, $startedAt),
                $this->jobId,
                $this->itemGroupId,
                // A job queued before this field existed names files as before.
                $this->pdfNames ?? SubmissionArchiveWriter::PDF_NAMES_REFERENCE,
                $this->paymentStatus ?? 'all',
                ['pass' => $this->currentPass()]
            );
            Gate::forUser($user->fresh())->authorize('view', $this->form->fresh());
            $extension = SubmissionExportWriter::FORMATS[$this->format][0];
            $fileName = $this->form->slug . '-' . trans('messages.form_submission.async_export_filename_suffix') . '.' . $extension;
            $filePath = FormExportService::EXPORT_FILE_PATH . $this->jobId . '.' . $extension;
            $stream = fopen($artifact['path'], 'rb');
            try {
                if (!Storage::disk($diskName)->put($filePath, $stream, ['visibility' => 'private'])) {
                    throw new \RuntimeException('Cannot store export.');
                }
            } finally {
                fclose($stream);
            }
            $expiresAt = $artifact['expiresAt'];
            $fileUrl = URL::temporaryPublicSignedRoute('open.forms.submissions.export.download', $expiresAt, ['form' => $this->form->id, 'jobId' => $this->jobId]);
            $this->updateJobStatus(
                'completed',
                100,
                null,
                $artifact['total'],
                $artifact['total'],
                $fileUrl,
                $expiresAt,
                [
                    'file_path' => $filePath,
                    'file_name' => $fileName,
                    'disk' => $diskName,
                    'format' => $this->format,
                ]
            );
        } catch (ExportPassTimeBudgetExceeded) {
            $this->continueInNextPass();
        } catch (\Throwable $exception) {
            if ($filePath !== null) {
                Storage::disk($diskName)->delete($filePath);
            }
            $this->failed($exception);
            throw $exception;
        } finally {
            if ($artifact !== null) {
                File::deleteDirectory($artifact['directory']);
            }
            app()->setLocale($previousLocale);
        }
    }

    // A job queued before passes existed unserializes without `pass`, which
    // leaves the typed property uninitialized; it is that export's first pass.
    private function currentPass(): int
    {
        return $this->pass ?? 1;
    }

    private function reportProgress(int $processed, int $total, int $startedAt): void
    {
        $this->updateJobStatus('processing', (int) min(90, $processed / $total * 90), null, $processed, $total);

        // The last pass runs to the end or to the worker timeout, as every
        // pass did before, so an export that cannot finish still fails.
        if ($this->format === 'pdf_zip'
            && $processed < $total
            && $this->currentPass() < self::MAX_PASSES
            && now()->getTimestamp() - $startedAt >= self::PASS_BUDGET_SECONDS) {
            throw new ExportPassTimeBudgetExceeded("Export job {$this->jobId} pass {$this->currentPass()} used its time budget.");
        }
    }

    private function continueInNextPass(): void
    {
        Log::info("Export job {$this->jobId} continues in pass " . ($this->currentPass() + 1), [
            'form_id' => $this->form->id,
        ]);

        static::dispatch(
            $this->form,
            $this->columns,
            $this->submissionIds,
            $this->jobId,
            $this->userId,
            $this->format,
            $this->search,
            $this->status,
            $this->locale,
            $this->itemGroupId,
            $this->pdfNames,
            $this->paymentStatus,
            $this->currentPass() + 1,
        )->onConnection($this->connection)->onQueue($this->queue);
    }

    public function failed(\Throwable $exception): void
    {
        $message = $exception instanceof \Illuminate\Validation\ValidationException
            ? collect($exception->errors())->flatten()->first()
            : trans('messages.form_submission.export_failed', [], $this->locale);
        $this->updateJobStatus('failed', 0, $message);

        Log::error("Export job {$this->jobId} failed in failed() method", [
            'form_id' => $this->form->id,
            'error' => $exception->getMessage()
        ]);
    }

    private function updateJobStatus(
        string $status,
        int $progress,
        ?string $errorMessage = null,
        ?int $processedSubmissions = null,
        ?int $totalSubmissions = null,
        ?string $fileUrl = null,
        ?Carbon $fileExpiresAt = null,
        array $downloadMetadata = []
    ): void {
        $exportService = app(FormExportService::class);
        $cacheKey = $exportService->getCacheKey($this->jobId);

        // Get existing data to preserve created_at
        $existingData = Cache::get($cacheKey, []);

        $data = array_merge($existingData, $downloadMetadata, [
            'status' => $status,
            'progress' => $progress,
            'form_id' => $this->form->id,
            'user_id' => $this->userId,
            'created_at' => $existingData['created_at'] ?? now()->toISOString(),
            'updated_at' => now()->toISOString(),
            'error_message' => $errorMessage,
        ]);

        if ($errorMessage) {
            $data['error_message'] = $errorMessage;
        }

        if ($processedSubmissions !== null) {
            $data['processed_submissions'] = $processedSubmissions;
        }

        if ($totalSubmissions !== null) {
            $data['total_submissions'] = $totalSubmissions;
        }

        if ($fileUrl) {
            $data['file_url'] = $fileUrl;
            $data['expires_at'] = ($fileExpiresAt ?? now()->addDay())->toISOString();
        }

        Cache::put($cacheKey, $data, $fileExpiresAt ?? now()->addHours(2));
    }
}
