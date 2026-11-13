<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunItem;
use App\Service\Storage\ContentDispositionBuilder;
use Carbon\CarbonInterface;
use Illuminate\Contracts\Filesystem\Filesystem;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use InvalidArgumentException;
use RuntimeException;

/**
 * Where studio files live and how a browser is allowed to fetch one.
 *
 * Everything sits on the same private disk as other uploads, under
 * `studio/{workspace}/…`:
 *
 *   studio/{ws}/{document}/v{n}/{filename}          a version, never overwritten
 *   studio/{ws}/{document}/v{n}/thumbnail.png       its first-page thumbnail
 *   studio/{ws}/runs/{run}/{item}/before-p{page}.png / after-p{page}.png
 *   studio/{ws}/runs/{run}/{item}/{filename}         an engine output awaiting a version
 *   studio/{ws}/exports/{uuid}.zip
 *   studio/{ws}/generated/{form}/{filename}
 *   studio/assets/{filename}                         an emblem a workspace profile names
 *
 * Nothing else on that disk is the studio's, so nothing else is read or
 * linked here, whoever handed over the key ({@see isStudioKey()}).
 *
 * A browser never sees a storage path. It gets a short-lived link: a presigned
 * S3 URL in production, or a signed route that streams the file on any other
 * disk (local development, tests).
 */
class StudioStorage
{
    public function diskName(): string
    {
        return (string) (config('studio.disk') ?: config('filesystems.default'));
    }

    public function disk(): Filesystem
    {
        return Storage::disk($this->diskName());
    }

    public function versionPath(StudioDocument $document, int $number, string $filename): string
    {
        return sprintf('studio/%d/%s/v%d/%s', $document->workspace_id, $document->id, $number, $filename);
    }

    public function thumbnailPath(StudioDocument $document, int $number): string
    {
        return sprintf('studio/%d/%s/v%d/thumbnail.png', $document->workspace_id, $document->id, $number);
    }

    public function previewPath(StudioRun $run, StudioRunItem $item, string $kind, int $page): string
    {
        return sprintf('studio/%d/runs/%s/%s/%s-p%d.png', $run->workspace_id, $run->id, $item->id, $kind, $page);
    }

    public function outputPath(StudioRun $run, StudioRunItem $item, string $filename): string
    {
        return sprintf('studio/%d/runs/%s/%s/%s', $run->workspace_id, $run->id, $item->id, $filename);
    }

    /** A file that belongs to the run as a whole, such as the old-logo crop. */
    public function runAssetPath(StudioRun $run, string $filename): string
    {
        return sprintf('studio/%d/runs/%s/%s', $run->workspace_id, $run->id, $filename);
    }

    public function exportPath(int $workspaceId, string $exportId): string
    {
        return sprintf('studio/%d/exports/%s.zip', $workspaceId, $exportId);
    }

    /** An answer's forms as a sheet ("ייצוא רשימה ל-Excel"). */
    public function listExportPath(int $workspaceId, string $exportId): string
    {
        return sprintf('studio/%d/exports/lists/%s.xlsx', $workspaceId, $exportId);
    }

    public function generatedPath(int $workspaceId, string $formId, string $filename): string
    {
        return sprintf('studio/%d/generated/%s/%s', $workspaceId, $formId, $filename);
    }

    public function templatePath(int $workspaceId, string $templateId, string $filename): string
    {
        return sprintf('studio/%d/templates/%s/%s', $workspaceId, $templateId, $filename);
    }

    /** A file a header or footer is taken from, and what was read from it. */
    public function templateImportPath(int $workspaceId, string $sourceId, string $filename): string
    {
        return sprintf('studio/%d/templates/imports/%s/%s', $workspaceId, $sourceId, $filename);
    }

    /**
     * @param  string|resource  $contents
     *
     * @throws InvalidArgumentException for a key that is not the studio's own: it never writes over another upload
     */
    public function put(string $path, $contents): void
    {
        self::assertStudioKey($path);
        if (! $this->disk()->put($path, $contents, ['visibility' => 'private'])) {
            throw new RuntimeException('Could not store studio file.');
        }
    }

    /** @throws InvalidArgumentException for a key that is not the studio's own */
    public function get(string $path): string
    {
        self::assertStudioKey($path);
        $contents = $this->disk()->get($path);

        if (! is_string($contents)) {
            throw new RuntimeException('Studio file is missing from storage.');
        }

        return $contents;
    }

    /**
     * The file at one studio key copied to another, on the disk itself (S3
     * copies it server-side, nothing passes through the worker).
     *
     * @throws InvalidArgumentException for a key that is not the studio's own
     */
    public function copy(string $from, string $to): bool
    {
        self::assertStudioKey($from);
        self::assertStudioKey($to);

        return $this->disk()->copy($from, $to);
    }

    /** Whether a studio file is there; never asked of a key that is not the studio's own. */
    public function exists(?string $path): bool
    {
        return is_string($path) && $path !== '' && self::isStudioKey($path) && $this->disk()->exists($path);
    }

    /**
     * A link a browser can follow to fetch one stored file.
     *
     * @return array{url: string, expires_at: string}
     *
     * @throws InvalidArgumentException for a key that is not the studio's own
     */
    public function temporaryUrl(string $path, ?string $downloadName = null, ?int $minutes = null): array
    {
        self::assertStudioKey($path);
        $expiresAt = now()->addMinutes($minutes ?? (int) config('studio.downloads.link_ttl_minutes', 15));

        return [
            'url' => $this->linkFor($path, $downloadName, $expiresAt),
            'expires_at' => $expiresAt->toISOString(),
        ];
    }

    /** Same as `temporaryUrl()`, the URL alone; null when there is no file, or it is not the studio's. */
    public function urlOrNull(?string $path, ?int $minutes = null): ?string
    {
        if (! is_string($path) || $path === '') {
            return null;
        }

        if (! self::isStudioKey($path)) {
            Log::warning('Studio link refused: the key is not a studio file', ['first_segment' => self::firstSegment($path)]);

            return null;
        }

        return $this->temporaryUrl($path, null, $minutes)['url'];
    }

    /**
     * Whether a key is the studio's own: under `studio/{workspace id}/` or
     * `studio/assets/`, with no empty, `.` or `..` segment, no leading slash
     * and no backslash. The disk reads `studio/../forms/…`, or the same with
     * backslashes, as `forms/…`: an upload that is not the studio's.
     */
    public static function isStudioKey(string $path): bool
    {
        $segments = explode('/', $path);

        if (count($segments) < 3 || $segments[0] !== 'studio' || str_contains($path, '\\')
            || ! (ctype_digit($segments[1]) || $segments[1] === 'assets')) {
            return false;
        }

        foreach ($segments as $segment) {
            if (in_array($segment, ['', '.', '..'], true)) {
                return false;
            }
        }

        return true;
    }

    /** @throws InvalidArgumentException for a key that is not the studio's own ({@see isStudioKey()}) */
    public static function assertStudioKey(string $path): void
    {
        if (! self::isStudioKey($path)) {
            throw new InvalidArgumentException('Refused a storage key that is not a studio file (first segment: "' . self::firstSegment($path) . '").');
        }
    }

    /** What a refusal says of a key: its first segment, never the rest of it. */
    private static function firstSegment(string $path): string
    {
        return Str::limit((string) (preg_split('#[/\\\\]#', $path, 2)[0] ?? ''), 40);
    }

    /**
     * A presigned URL where the disk can make one. Decided by driver rather
     * than by asking the adapter: a local disk can answer "yes" through a
     * route this API host may not serve, and the signed route below works
     * for every driver.
     */
    private function linkFor(string $path, ?string $downloadName, CarbonInterface $expiresAt): string
    {
        if (config('filesystems.disks.' . $this->diskName() . '.driver') === 's3') {
            $options = $downloadName === null ? [] : [
                'ResponseContentDisposition' => ContentDispositionBuilder::attachment($downloadName),
            ];

            return $this->disk()->temporaryUrl($path, $expiresAt, $options);
        }

        return URL::temporaryPublicSignedRoute('studio.files.show', $expiresAt, array_filter([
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

        return is_string($decoded) && self::isStudioKey($decoded) ? $decoded : null;
    }

    /**
     * A storage-safe file name that keeps the Hebrew a user recognises and
     * always ends in the format that was detected, not the one claimed.
     */
    public static function safeFilename(string $name, string $format): string
    {
        $base = pathinfo($name, PATHINFO_FILENAME);
        $base = (string) preg_replace('/[\/\\\\:*?"<>|\x00-\x1F\x7F]+/u', ' ', $base);
        $base = trim((string) preg_replace('/\s+/u', ' ', $base), " .\t\n\r");
        $base = Str::limit($base, 120, '');

        return ($base === '' ? 'document' : $base) . '.' . $format;
    }
}
