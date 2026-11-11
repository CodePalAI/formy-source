<?php

namespace App\Service\Review;

use App\Models\Review\ReviewDocument;
use Carbon\CarbonInterface;
use Illuminate\Contracts\Filesystem\Filesystem;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * Where review files live and how a browser may fetch one.
 *
 * Everything sits on a private disk under `review/{workspace}/{document}/`:
 *
 *   original.pdf          the proposal as uploaded
 *   thumbs/p{n}.jpg       small page thumbnails for the queue and the table
 *
 * Page drawings for the model and the zoomed crops are never stored: they
 * are made in the job and dropped with it. A browser never sees a storage
 * path, only a short-lived link — presigned on S3, a signed route elsewhere.
 * Every file goes when the document is deleted or expires (`review:purge`).
 */
class ReviewStorage
{
    public function diskName(): string
    {
        return (string) (config('review.disk') ?: config('filesystems.default'));
    }

    public function disk(): Filesystem
    {
        return Storage::disk($this->diskName());
    }

    public function directory(ReviewDocument $document): string
    {
        return sprintf('review/%d/%s', $document->workspace_id, $document->id);
    }

    public function originalPath(ReviewDocument $document): string
    {
        return $this->directory($document) . '/original.pdf';
    }

    public function thumbPath(ReviewDocument $document, int $page): string
    {
        return sprintf('%s/thumbs/p%d.jpg', $this->directory($document), $page);
    }

    /** @param string|resource $contents */
    public function put(string $path, $contents): void
    {
        if (! $this->disk()->put($path, $contents, ['visibility' => 'private'])) {
            throw new RuntimeException('Could not store a review file.');
        }
    }

    public function get(string $path): string
    {
        $contents = $this->disk()->get($path);

        if (! is_string($contents)) {
            throw new RuntimeException('A review file is missing from storage.');
        }

        return $contents;
    }

    public function exists(?string $path): bool
    {
        return is_string($path) && $path !== '' && $this->disk()->exists($path);
    }

    /** Every stored file of a document, gone. */
    public function deleteAll(ReviewDocument $document): void
    {
        $this->disk()->deleteDirectory($this->directory($document));
    }

    /** A short-lived link to one stored file; null when there is none. */
    public function url(?string $path, int $minutes = 10, ?string $downloadName = null): ?string
    {
        if (! is_string($path) || $path === '') {
            return null;
        }

        return $this->linkFor($path, now()->addMinutes($minutes), $downloadName);
    }

    private function linkFor(string $path, CarbonInterface $expiresAt, ?string $downloadName): string
    {
        if (config('filesystems.disks.' . $this->diskName() . '.driver') === 's3') {
            $options = $downloadName === null ? [] : [
                'ResponseContentDisposition' => \App\Service\Storage\ContentDispositionBuilder::attachment($downloadName),
            ];

            return $this->disk()->temporaryUrl($path, $expiresAt, $options);
        }

        return URL::temporaryPublicSignedRoute('review.files.show', $expiresAt, array_filter([
            'path' => self::encodePath($path),
            'name' => $downloadName,
        ], static fn ($value) => $value !== null));
    }

    public static function encodePath(string $path): string
    {
        return rtrim(strtr(base64_encode($path), '+/', '-_'), '=');
    }

    public static function decodePath(string $encoded): ?string
    {
        $decoded = base64_decode(strtr($encoded, '-_', '+/'), true);

        return is_string($decoded) && str_starts_with($decoded, 'review/') && ! str_contains($decoded, '..')
            ? $decoded
            : null;
    }

    /** A display-safe file name that keeps the Hebrew a person recognises. */
    public static function displayName(string $name): string
    {
        $base = pathinfo($name, PATHINFO_FILENAME);
        $base = (string) preg_replace('/[\/\\\\:*?"<>|\x00-\x1F\x7F]+/u', ' ', $base);
        $base = trim((string) preg_replace('/\s+/u', ' ', $base), " .\t\n\r");
        $base = Str::limit($base, 160, '');

        return ($base === '' ? 'proposal' : $base) . '.pdf';
    }
}
