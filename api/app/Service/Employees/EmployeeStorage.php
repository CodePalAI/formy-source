<?php

namespace App\Service\Employees;

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeFile;
use Illuminate\Contracts\Filesystem\Filesystem;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use InvalidArgumentException;
use RuntimeException;
use Throwable;

/**
 * Where employee-onboarding files live: the private disk, under
 * `employees/{workspace id}/…` only. Links are short-lived: S3 presigns them;
 * a disk that cannot (local development, tests) gets a signed route that
 * streams the file (`employees.files.show`).
 */
class EmployeeStorage
{
    public function diskName(): string
    {
        return (string) (config('employees.disk') ?: config('filesystems.default'));
    }

    public function disk(): Filesystem
    {
        return Storage::disk($this->diskName());
    }

    public function casePrefix(EmployeeCase $case): string
    {
        return sprintf('employees/%d/cases/%d', $case->workspace_id, $case->id);
    }

    public function filePrefix(EmployeeFile $file): string
    {
        return sprintf('employees/%d/cases/%d/files/%s', $file->workspace_id, $file->case_id, $file->id);
    }

    public function workspacePrefix(int $workspaceId): string
    {
        return sprintf('employees/%d', $workspaceId);
    }

    /** @param string|resource $contents */
    public function put(string $path, $contents): void
    {
        self::assertKey($path);
        if (! $this->disk()->put($path, $contents, ['visibility' => 'private'])) {
            throw new RuntimeException('Could not store employee file.');
        }
    }

    public function get(string $path): string
    {
        self::assertKey($path);
        $contents = $this->disk()->get($path);
        if (! is_string($contents)) {
            throw new RuntimeException('Employee file is missing from storage.');
        }

        return $contents;
    }

    public function exists(?string $path): bool
    {
        return is_string($path) && self::isKey($path) && $this->disk()->exists($path);
    }

    public function delete(string $path): void
    {
        self::assertKey($path);
        $this->disk()->delete($path);
    }

    public function deleteDirectory(string $prefix): void
    {
        self::assertKey($prefix);
        $this->disk()->deleteDirectory($prefix);
    }

    /** A local copy of a stored file, for tools that need a path (qpdf, ZipArchive). The caller deletes it. */
    public function toTemporaryFile(string $path, string $suffix = ''): string
    {
        $local = tempnam(sys_get_temp_dir(), 'emp') . $suffix;
        file_put_contents($local, $this->get($path));

        return $local;
    }

    /** A short-lived link to one file; with a download name it is served as an attachment. */
    public function temporaryUrl(string $path, ?string $downloadName = null, ?int $minutes = null): string
    {
        self::assertKey($path);
        $expiresAt = now()->addMinutes($minutes ?? (int) config('employees.link_ttl_minutes', 10));

        // S3 names the download itself; any other disk goes through Formy's own
        // signed route, which is the one that can name it (a local disk's
        // temporary URL serves the stored key's name).
        if (config('filesystems.disks.' . $this->diskName() . '.driver') === 's3') {
            try {
                $options = $downloadName === null ? [] : [
                    'ResponseContentDisposition' => self::contentDisposition($downloadName),
                ];

                return $this->disk()->temporaryUrl($path, $expiresAt, $options);
            } catch (Throwable) {
                // Falls through to the signed route.
            }
        }

        return URL::temporarySignedRoute('employees.files.show', $expiresAt, array_filter([
            'path' => $path,
            'name' => $downloadName,
        ], fn ($v) => $v !== null));
    }

    public function urlOrNull(?string $path, ?int $minutes = null): ?string
    {
        return is_string($path) && $path !== '' && self::isKey($path) ? $this->temporaryUrl($path, null, $minutes) : null;
    }

    /** `attachment` with an ASCII fallback and the UTF-8 name (RFC 6266 / 5987), for Hebrew file names. */
    public static function contentDisposition(string $name, string $type = 'attachment'): string
    {
        $fallback = preg_replace('/[^A-Za-z0-9._-]+/', '_', $name) ?: 'file';
        $fallback = trim($fallback, '_') !== '' ? $fallback : 'file' . (str_contains($name, '.') ? strrchr($name, '.') : '');

        return sprintf('%s; filename="%s"; filename*=UTF-8\'\'%s', $type, $fallback, rawurlencode($name));
    }

    public static function isKey(string $path): bool
    {
        if (! str_starts_with($path, 'employees/') || str_contains($path, '\\')) {
            return false;
        }
        $segments = explode('/', $path);
        if (! isset($segments[1]) || ! ctype_digit($segments[1])) {
            return false;
        }
        foreach ($segments as $segment) {
            if ($segment === '' || $segment === '.' || $segment === '..') {
                return false;
            }
        }

        return true;
    }

    private static function assertKey(string $path): void
    {
        if (! self::isKey($path)) {
            throw new InvalidArgumentException('Not an employee-onboarding storage key.');
        }
    }
}
