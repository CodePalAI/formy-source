<?php

use App\Console\Commands\CleanTemporaryExports;
use App\Jobs\Form\ExportFormSubmissionsJob;
use App\Service\Forms\ExternalSubmissionFileLinkPolicy;
use App\Service\Forms\FormExportService;
use App\Service\Forms\SubmissionExportWorkDirectory;
use Carbon\Carbon;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use League\Flysystem\DirectoryListing;
use League\Flysystem\FileAttributes;
use League\Flysystem\FilesystemOperator;

beforeEach(function () {
    config(['filesystems.default' => 'local']);
    Storage::fake('local');
    $this->exportWorkRoot = Storage::fake('export-work-tests')->path('generation');
    $this->exportWork = new SubmissionExportWorkDirectory($this->exportWorkRoot);
    app()->instance(SubmissionExportWorkDirectory::class, $this->exportWork);
    Cache::flush();
    Carbon::setTestNow('2026-09-05 12:00:00');
});

afterEach(function () {
    Carbon::setTestNow();
});

function putTemporaryExportWithAge(string $path, int $seconds): void
{
    Storage::put($path, 'export bytes');
    touch(Storage::path($path), now()->subSeconds($seconds)->getTimestamp());
    clearstatcache(true, Storage::path($path));
}

function ageExportWorkDirectory(string $directory, int $seconds): void
{
    $marker = $directory . '/' . SubmissionExportWorkDirectory::OWNER_FILE;
    $owner = json_decode(file_get_contents($marker), true, 512, JSON_THROW_ON_ERROR);
    $owner['created_at'] = now()->subSeconds($seconds)->getTimestamp();
    file_put_contents($marker, json_encode($owner, JSON_THROW_ON_ERROR));
    touch($marker, $owner['created_at']);
    touch($directory, $owner['created_at']);
    clearstatcache();
}

it('keeps UUID artifacts while their export cache entry is live', function (string $status) {
    $paths = [];
    foreach (['csv', 'xlsx', 'json', 'zip'] as $extension) {
        $jobId = (string) Str::uuid();
        $paths[] = $path = FormExportService::EXPORT_FILE_PATH . $jobId . '.' . $extension;
        putTemporaryExportWithAge($path, 800 * 3600);
        Cache::put(app(FormExportService::class)->getCacheKey($jobId), ['status' => $status], now()->addHour());
    }

    $this->artisan('forms:exports-cleanup')->expectsOutputToContain('Deleted 0')->assertSuccessful();

    Storage::assertExists($paths);
})->with(['queued', 'processing', 'completed', 'failed']);

it('protects uncached new files for the complete export timeout plus margin', function () {
    $grace = ExportFormSubmissionsJob::TIMEOUT_SECONDS + CleanTemporaryExports::IN_FLIGHT_MARGIN_SECONDS;
    expect($grace)->toBeGreaterThan(ExportFormSubmissionsJob::TIMEOUT_SECONDS);
    $paths = [];
    foreach ([0, ExportFormSubmissionsJob::TIMEOUT_SECONDS, $grace - 1, $grace] as $age) {
        $paths[] = $path = FormExportService::EXPORT_FILE_PATH . Str::uuid() . '.zip';
        putTemporaryExportWithAge($path, $age);
    }

    $this->artisan('forms:exports-cleanup')->expectsOutputToContain('Deleted 0')->assertSuccessful();

    Storage::assertExists($paths);
});

it('removes old UUID artifacts after their job cache expires', function () {
    $jobId = (string) Str::uuid();
    $path = FormExportService::EXPORT_FILE_PATH . $jobId . '.zip';
    putTemporaryExportWithAge($path, 7200);
    Cache::put(app(FormExportService::class)->getCacheKey($jobId), ['status' => 'completed'], now()->addMinute());
    $this->artisan('forms:exports-cleanup')->assertSuccessful();
    Storage::assertExists($path);

    Carbon::setTestNow(now()->addSeconds(61));
    $this->artisan('forms:exports-cleanup')->expectsOutputToContain('Deleted 1')->assertSuccessful();

    Storage::assertMissing($path);
});

it('expires orphaned UUID artifacts in every supported export extension', function () {
    $paths = [];
    foreach (['csv', 'xlsx', 'json', 'zip'] as $extension) {
        $paths[] = $path = FormExportService::EXPORT_FILE_PATH . Str::uuid() . '.' . $extension;
        putTemporaryExportWithAge($path, ExportFormSubmissionsJob::TIMEOUT_SECONDS + CleanTemporaryExports::IN_FLIGHT_MARGIN_SECONDS + 1);
    }

    $this->artisan('forms:exports-cleanup')->expectsOutputToContain('Deleted 4')->assertSuccessful();

    Storage::assertMissing($paths);
});

it('retains legacy CSVs through the maximum link lifetime and a full grace period', function () {
    $maxLifetime = max(ExternalSubmissionFileLinkPolicy::ALLOWED_EXPIRATION_HOURS) * 3600;
    $grace = CleanTemporaryExports::LEGACY_GRACE_HOURS * 3600;
    $retained = [];
    foreach ([$maxLifetime - 1, $maxLifetime, $maxLifetime + $grace] as $index => $age) {
        $retained[] = $path = FormExportService::EXPORT_FILE_PATH . "legacy-form-submissions-{$index}.csv";
        putTemporaryExportWithAge($path, $age);
    }
    $expired = FormExportService::EXPORT_FILE_PATH . 'legacy-expired-submissions.csv';
    putTemporaryExportWithAge($expired, $maxLifetime + $grace + 1);

    $this->artisan('forms:exports-cleanup')->expectsOutputToContain('Deleted 1')->assertSuccessful();

    Storage::assertExists($retained);
    Storage::assertMissing($expired);
});

it('preserves unrelated files directories submission uploads and canonical PDFs', function () {
    $uuid = (string) Str::uuid();
    $paths = [
        "exports/temporary/{$uuid}.zip",
        "exports/temp-other/{$uuid}.zip",
        "exports/{$uuid}.csv",
        "exports/temp/nested/{$uuid}.zip",
        'exports/temp/readme.txt',
        'exports/temp/unknown-archive.zip',
        "exports/temp/{$uuid}.pdf",
        'forms/1/submissions/upload.pdf',
        'forms/1/submissions/2/render.pdf',
        'forms/1/submissions/2/stages/r0-s1.pdf',
    ];
    foreach ($paths as $path) {
        putTemporaryExportWithAge($path, 365 * 86400);
    }

    $this->artisan('forms:exports-cleanup')->expectsOutputToContain('Deleted 0')->assertSuccessful();

    Storage::assertExists($paths);
});

it('stops safely rather than treating an unavailable cache as expired jobs', function () {
    $jobId = (string) Str::uuid();
    $path = FormExportService::EXPORT_FILE_PATH . $jobId . '.zip';
    putTemporaryExportWithAge($path, 7200);
    $cacheStore = Cache::store();
    Cache::shouldReceive('driver')->andReturn($cacheStore);
    Cache::shouldReceive('has')->with(app(FormExportService::class)->getCacheKey($jobId))
        ->once()->andThrow(new RuntimeException('Cache unavailable'));

    $this->artisan('forms:exports-cleanup')->expectsOutputToContain('remaining files were retained')->assertFailed();

    Storage::assertExists($path);
});

it('enumerates only the exact prefix lazily and rechecks stale listing timestamps', function () {
    $disk = Storage::disk('local');
    $expired = FormExportService::EXPORT_FILE_PATH . Str::uuid() . '.zip';
    $rewritten = FormExportService::EXPORT_FILE_PATH . Str::uuid() . '.zip';
    $unrelated = 'forms/1/submissions/upload.csv';
    putTemporaryExportWithAge($expired, 7200);
    putTemporaryExportWithAge($rewritten, 0);
    putTemporaryExportWithAge($unrelated, 365 * 86400);
    $oldTimestamp = now()->subHours(2)->getTimestamp();
    $listing = (function () use ($disk, $expired, $rewritten, $unrelated, $oldTimestamp) {
        yield new FileAttributes($expired, lastModified: $oldTimestamp);
        expect($disk->exists($expired))->toBeFalse();
        yield new FileAttributes($rewritten, lastModified: $oldTimestamp);
        yield new FileAttributes($unrelated, lastModified: now()->subYear()->getTimestamp());
    })();
    $driver = Mockery::mock(FilesystemOperator::class);
    $driver->shouldReceive('listContents')->once()->with('exports/temp', false)->andReturn(new DirectoryListing($listing));
    $proxy = Mockery::mock($disk);
    $proxy->shouldReceive('getDriver')->once()->andReturn($driver);
    Storage::shouldReceive('disk')->once()->with('local')->andReturn($proxy);

    $this->artisan('forms:exports-cleanup')->expectsOutputToContain('Deleted 1')->assertSuccessful();

    expect($disk->exists($expired))->toBeFalse()
        ->and($disk->exists($rewritten))->toBeTrue()
        ->and($disk->exists($unrelated))->toBeTrue();
});

it('reports a failed object deletion instead of claiming successful cleanup', function () {
    $disk = Storage::disk('local');
    $path = FormExportService::EXPORT_FILE_PATH . Str::uuid() . '.zip';
    putTemporaryExportWithAge($path, 7200);
    $proxy = Mockery::mock($disk);
    $proxy->shouldReceive('delete')->once()->with($path)->andReturn(false);
    Storage::shouldReceive('disk')->once()->with('local')->andReturn($proxy);

    $this->artisan('forms:exports-cleanup')->expectsOutputToContain('remaining files were retained')->assertFailed();

    expect($disk->exists($path))->toBeTrue();
});

it('schedules temporary export cleanup hourly without overlapping', function () {
    $event = collect(app(Schedule::class)->events())
        ->first(fn ($event) => str_contains($event->command ?? '', 'forms:exports-cleanup'));

    expect($event)->not->toBeNull()
        ->and($event->expression)->toBe('0 * * * *')
        ->and($event->withoutOverlapping)->toBeTrue();
});

it('reclaims timeout-style generation leftovers after their job cache expires', function () {
    $jobId = (string) Str::uuid();
    $directory = $this->exportWork->create($jobId);
    File::ensureDirectoryExists($directory . '/cells/nested');
    File::put($directory . '/cells/nested/cached-cell', 'cell value');
    File::put($directory . '/object-1', 'copied private upload');
    File::put($directory . '/export.zip', 'incomplete ZIP');
    ageExportWorkDirectory($directory, 7200);
    Cache::put(FormExportService::CACHE_KEY_PREFIX . ':' . $jobId, ['status' => 'processing'], now()->addMinute());

    $this->artisan('forms:exports-cleanup')->assertSuccessful();
    expect(File::exists($directory . '/object-1'))->toBeTrue();
    Carbon::setTestNow(now()->addSeconds(61));
    $this->artisan('forms:exports-cleanup')->expectsOutputToContain('Deleted 1 abandoned export work directories')->assertSuccessful();

    expect(File::exists($directory))->toBeFalse();
});

it('reclaims owned synchronous or failed-job orphans without a live cache entry', function () {
    $synchronous = $this->exportWork->create();
    $failed = $this->exportWork->create((string) Str::uuid());
    foreach ([$synchronous, $failed] as $directory) {
        File::put($directory . '/export.json', 'partial export');
        ageExportWorkDirectory($directory, 7200);
    }

    $this->artisan('forms:exports-cleanup')->expectsOutputToContain('Deleted 2 abandoned export work directories')->assertSuccessful();

    expect(File::exists($synchronous))->toBeFalse()->and(File::exists($failed))->toBeFalse();
});

it('keeps fresh work directories for the entire timeout and grace window', function () {
    $directories = [];
    $grace = ExportFormSubmissionsJob::TIMEOUT_SECONDS + SubmissionExportWorkDirectory::GRACE_SECONDS;
    foreach ([0, ExportFormSubmissionsJob::TIMEOUT_SECONDS, $grace] as $age) {
        $directories[] = $directory = $this->exportWork->create();
        ageExportWorkDirectory($directory, $age);
    }
    $this->artisan('forms:exports-cleanup')->expectsOutputToContain('Deleted 0 abandoned export work directories')->assertSuccessful();
    foreach ($directories as $directory) {
        expect(File::exists($directory))->toBeTrue();
    }
});

it('keeps unmarked malformed and unrelated working directories', function () {
    File::ensureDirectoryExists($this->exportWorkRoot);
    $unmarked = $this->exportWorkRoot . '/' . Str::uuid();
    $unrelated = $this->exportWorkRoot . '/other-project';
    foreach ([$unmarked, $unrelated] as $directory) {
        File::ensureDirectoryExists($directory);
        File::put($directory . '/important.txt', 'keep');
        touch($directory, now()->subYear()->getTimestamp());
    }
    $invalid = $this->exportWork->create();
    ageExportWorkDirectory($invalid, 7200);
    $marker = $invalid . '/' . SubmissionExportWorkDirectory::OWNER_FILE;
    File::put($marker, '{"version":1,"directory_id":"wrong"}');
    touch($marker, now()->subYear()->getTimestamp());
    touch($invalid, now()->subYear()->getTimestamp());

    $this->artisan('forms:exports-cleanup')->expectsOutputToContain('Deleted 0 abandoned export work directories')->assertSuccessful();

    expect(File::exists($unmarked . '/important.txt'))->toBeTrue()
        ->and(File::exists($unrelated . '/important.txt'))->toBeTrue()
        ->and(File::exists($invalid))->toBeTrue();
});

it('does not traverse directory marker or nested symlinks while reclaiming work', function () {
    $outside = Storage::disk('export-work-tests')->path('outside');
    File::ensureDirectoryExists($outside);
    File::put($outside . '/private.txt', 'untouched');
    $owned = $this->exportWork->create();
    symlink($outside, $owned . '/linked-upload');
    $linkedDirectory = $this->exportWorkRoot . '/' . Str::uuid();
    symlink($outside, $linkedDirectory);
    $linkedMarker = $this->exportWork->create();
    $marker = $linkedMarker . '/' . SubmissionExportWorkDirectory::OWNER_FILE;
    File::copy($marker, $outside . '/owner.json');
    unlink($marker);
    symlink($outside . '/owner.json', $marker);
    touch($linkedMarker, now()->subYear()->getTimestamp());
    ageExportWorkDirectory($owned, 7200);

    $this->artisan('forms:exports-cleanup')->expectsOutputToContain('Deleted 1 abandoned export work directories')->assertSuccessful();

    expect(File::exists($owned))->toBeFalse()
        ->and(is_link($linkedDirectory))->toBeTrue()
        ->and(is_link($marker))->toBeTrue()
        ->and(File::get($outside . '/private.txt'))->toBe('untouched')
        ->and(File::exists($outside . '/owner.json'))->toBeTrue();
});

it('does not reclaim local work when its job cache cannot be checked', function () {
    $jobId = (string) Str::uuid();
    $directory = $this->exportWork->create($jobId);
    File::put($directory . '/object-1', 'keep private upload');
    ageExportWorkDirectory($directory, 7200);
    $cacheStore = Cache::store();
    Cache::shouldReceive('driver')->andReturn($cacheStore);
    Cache::shouldReceive('has')->with(FormExportService::CACHE_KEY_PREFIX . ':' . $jobId)
        ->once()->andThrow(new RuntimeException('Cache unavailable'));

    $this->artisan('forms:exports-cleanup')->expectsOutputToContain('remaining files were retained')->assertFailed();

    expect(File::get($directory . '/object-1'))->toBe('keep private upload');
});

it('refuses to create or reclaim work through a symlinked root', function () {
    $outside = Storage::disk('export-work-tests')->path('outside');
    File::ensureDirectoryExists($outside);
    File::put($outside . '/private.txt', 'untouched');
    symlink($outside, $this->exportWorkRoot);

    expect(fn () => $this->exportWork->create())->toThrow(RuntimeException::class);
    $this->artisan('forms:exports-cleanup')->assertSuccessful();
    expect(File::get($outside . '/private.txt'))->toBe('untouched');
});

it('reclaims worker-local orphans when the next export starts', function () {
    $orphan = $this->exportWork->create();
    File::put($orphan . '/object-1', 'abandoned copied file');
    ageExportWorkDirectory($orphan, 7200);

    $new = $this->exportWork->create((string) Str::uuid());

    expect(File::exists($orphan))->toBeFalse()
        ->and(File::exists($new . '/' . SubmissionExportWorkDirectory::OWNER_FILE))->toBeTrue();
});

it('does not compete with another cleanup holding the ownership marker lock', function () {
    $directory = $this->exportWork->create();
    ageExportWorkDirectory($directory, 7200);
    $lease = fopen($directory . '/' . SubmissionExportWorkDirectory::OWNER_FILE, 'rb');
    flock($lease, LOCK_EX);
    try {
        $this->artisan('forms:exports-cleanup')->assertSuccessful();
        expect(File::exists($directory))->toBeTrue();
    } finally {
        flock($lease, LOCK_UN);
        fclose($lease);
    }
    $this->artisan('forms:exports-cleanup')->assertSuccessful();
    expect(File::exists($directory))->toBeFalse();
});
