<?php

namespace App\Jobs\Form;

use App\Models\User;
use App\Models\Workspace;
use App\Service\Forms\BulkFormJobStatus;
use App\Service\Forms\FormPdfArchiveWriter;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Throwable;
use Illuminate\Support\Str;

/**
 * Formy — render many blank forms into one downloadable ZIP.
 *
 * Chromium renders a page at a time and a large form library is measured in
 * hundreds, so this is unambiguously queue work. The result is stored privately
 * and handed back as a short-lived signed URL, matching how submission exports
 * already behave — the browser then downloads it as an ordinary file.
 */
class ExportFormsPdfArchiveJob implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public const ARCHIVE_PATH = 'exports/forms-pdf/';

    /**
     * Long, because the work is one browser render per form. A library of a few
     * hundred forms is the case this exists for.
     */
    public $timeout = 3600;

    /** A retry would re-render every page and re-bill the same work. */
    public $tries = 1;

    private const CHUNK = 25;

    /** How long the finished archive stays downloadable. */
    private const LINK_TTL_HOURS = 6;

    public function __construct(
        public Workspace $workspace,
        public string $jobId,
        public int $userId,
        /** Null means every form in the workspace. */
        public ?array $formIds = null,
        public ?string $locale = null,
    ) {
    }

    public function handle(FormPdfArchiveWriter $writer): void
    {
        $previousLocale = app()->getLocale();
        app()->setLocale($this->locale ?? $previousLocale);

        $directory = null;
        $diskName = config('filesystems.default');
        $storedPath = null;

        try {
            $user = User::findOrFail($this->userId);

            $query = $this->workspace->forms()->getQuery();

            if ($this->formIds !== null) {
                $query->whereIn('id', $this->formIds);
            }

            $total = (clone $query)->count();

            BulkFormJobStatus::progress($this->jobId, 0, $total);

            $directory = storage_path('app/tmp/forms-pdf-' . $this->jobId);
            File::ensureDirectoryExists($directory);
            $archivePath = $directory . '/archive.zip';

            $result = $writer->write(
                $archivePath,
                $this->formsGenerator($query, $user),
                fn (int $processed) => BulkFormJobStatus::progress($this->jobId, $processed, $total)
            );

            $storedPath = self::ARCHIVE_PATH . $this->jobId . '.zip';
            $stream = fopen($archivePath, 'rb');

            try {
                if (! Storage::disk($diskName)->put($storedPath, $stream, ['visibility' => 'private'])) {
                    throw new \RuntimeException('Cannot store form PDF archive.');
                }
            } finally {
                fclose($stream);
            }

            $expiresAt = now()->addHours(self::LINK_TTL_HOURS);

            BulkFormJobStatus::complete($this->jobId, [
                'total' => $total,
                'processed' => $total,
                'written' => $result['written'],
                'failed' => $result['failed'],
                'disk' => $diskName,
                'file_path' => $storedPath,
                'file_name' => $this->archiveFileName(),
                'file_url' => URL::temporaryPublicSignedRoute(
                    'open.forms.bulk-pdf.download',
                    $expiresAt,
                    ['workspace' => $this->workspace->id, 'jobId' => $this->jobId]
                ),
                'expires_at' => $expiresAt->toISOString(),
            ], $expiresAt);
        } catch (Throwable $exception) {
            if ($storedPath !== null) {
                Storage::disk($diskName)->delete($storedPath);
            }

            $this->failed($exception);

            throw $exception;
        } finally {
            if ($directory !== null) {
                File::deleteDirectory($directory);
            }

            app()->setLocale($previousLocale);
        }
    }

    public function failed(Throwable $exception): void
    {
        BulkFormJobStatus::fail($this->jobId, trans('messages.form.bulk_pdf_failed', [], $this->locale));

        Log::error('Bulk form PDF archive job failed', [
            'job_id' => $this->jobId,
            'workspace_id' => $this->workspace->id,
            'error' => $exception->getMessage(),
        ]);
    }

    /**
     * Forms the requesting user is still allowed to read, yielded in chunks.
     *
     * A generator rather than a collection so the writer streams: the archive
     * is built while the query is still walking, and no point in the run holds
     * more than one chunk of models.
     */
    private function formsGenerator($query, User $user): \Generator
    {
        foreach ($query->lazyById(self::CHUNK) as $form) {
            if (Gate::forUser($user)->denies('view', $form)) {
                continue;
            }

            yield $form;
        }
    }

    /**
     * Named for the workspace, sanitised the same way a single form download is
     * — Hebrew workspace names do not transliterate into anything useful.
     */
    private function archiveFileName(): string
    {
        $name = trim((string) ($this->workspace->name ?? ''));
        $name = trim(preg_replace('/\s+/u', ' ', (string) preg_replace('/[\/\\\\:*?"<>|\x00-\x1F]+/u', ' ', $name)));

        if ($name === '') {
            $name = trans('messages.form.bulk_pdf_archive_name', [], $this->locale);
        }

        return Str::limit($name, 60, '') . '.zip';
    }
}
