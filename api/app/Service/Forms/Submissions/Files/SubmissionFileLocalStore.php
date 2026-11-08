<?php

namespace App\Service\Forms\Submissions\Files;

use FilesystemIterator;
use Illuminate\Filesystem\FilesystemAdapter;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use League\Flysystem\Local\LocalFilesystemAdapter;
use League\Flysystem\FilesystemException;
use Throwable;

final class SubmissionFileLocalStore
{
    private readonly FilesystemAdapter $disk;
    private readonly string $root;
    private readonly array $rootStat;
    private readonly array $lockDirectoryStat;
    private readonly array $stripeStats;
    private readonly array $initializationStat;
    private readonly bool $coordinationOnly;
    public readonly string $binding;

    public function __construct(
        SubmissionFileConfiguration $configuration,
        ?SubmissionFileBackendIdentity $existing = null,
    ) {
        SubmissionFileStripes::assertEntry();
        $this->coordinationOnly = $existing !== null;
        if ($existing !== null) {
            $this->openExistingBackend($configuration, SubmissionFileBackendIdentity::fromRecord($existing->record()));

            return;
        }
        $ancestor = $configuration->root;
        while (!is_dir($ancestor) && dirname($ancestor) !== $ancestor) {
            $ancestor = dirname($ancestor);
        }
        $canonicalAncestor = realpath($ancestor);
        if ($canonicalAncestor === false) {
            throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
        }
        (new SubmissionFileLocalMount())->assertLocal($canonicalAncestor);
        if (!is_dir($configuration->root) && !@mkdir($configuration->root, 0700, true) && !is_dir($configuration->root)) {
            throw new SubmissionFileException(SubmissionFileFailure::IoFailed);
        }
        $root = realpath($configuration->root);
        if (!is_string($root) || is_link($configuration->root) || !is_dir($root)) {
            throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
        }
        foreach ([public_path(), config('filesystems.disks.public.root')] as $publicRoot) {
            $publicRoot = is_string($publicRoot) ? realpath($publicRoot) : false;
            if ($publicRoot !== false && ($root === $publicRoot || str_starts_with($root, $publicRoot.'/'))) {
                throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
            }
        }
        foreach (new FilesystemIterator($root, FilesystemIterator::SKIP_DOTS) as $entry) {
            if (!in_array($entry->getFilename(), ['locks', 'objects'], true)) {
                throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
            }
        }
        if (!@chmod($root, 0700)) {
            throw new SubmissionFileException(SubmissionFileFailure::IoFailed);
        }
        (new SubmissionFileLocalMount())->assertLocal($root);
        $this->root = $root;
        $this->rootStat = $this->identity($root);
        $this->disk = Storage::build([
            'driver' => 'local', 'root' => $root, 'visibility' => 'private',
            'directory_visibility' => 'private', 'serve' => false, 'throw' => true,
            'permissions' => ['file' => ['private' => 0600], 'dir' => ['private' => 0700]],
        ]);
        if (get_class($this->disk->getAdapter()) !== LocalFilesystemAdapter::class) {
            throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
        }
        $this->stripeStats = $this->initializeStripes();
        $this->lockDirectoryStat = $this->identity($root.'/locks');
        $this->initializationStat = $this->identity($root.'/locks/initialized');
        $this->binding = $this->backendBinding($configuration);
    }

    public static function openExisting(
        SubmissionFileConfiguration $configuration,
        SubmissionFileBackendIdentity $expected,
    ): self {
        return new self($configuration, $expected);
    }

    public function coordinationOnly(): bool
    {
        return $this->coordinationOnly;
    }

    public function backendIdentity(): SubmissionFileBackendIdentity
    {
        SubmissionFileStripes::assertOutside();
        $this->assertRoot();
        foreach (new FilesystemIterator($this->root, FilesystemIterator::SKIP_DOTS) as $entry) {
            if (!in_array($entry->getFilename(), ['locks', 'objects'], true) || !$entry->isDir() || $entry->isLink()) {
                throw new SubmissionFileException(SubmissionFileFailure::Tampered);
            }
        }
        $root = $this->nodeIdentity($this->root);
        $locks = $this->nodeIdentity($this->root.'/locks');
        $initialized = $this->nodeIdentity($this->root.'/locks/initialized');
        if (array_slice($initialized, 0, 2) !== $this->initializationStat) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
        $entries = 0;
        foreach (new FilesystemIterator($this->root.'/locks', FilesystemIterator::SKIP_DOTS) as $entry) {
            $name = $entry->getFilename();
            if ($name !== 'initialized'
                && (!preg_match('/\A(?:0|[1-9][0-9]?)\z/', $name)
                    || (int) $name >= SubmissionFileConfiguration::STRIPES)) {
                throw new SubmissionFileException(SubmissionFileFailure::Tampered);
            }
            $entries++;
        }
        if ($entries !== SubmissionFileConfiguration::STRIPES + 1) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
        $stripes = [];
        for ($stripe = 0; $stripe < SubmissionFileConfiguration::STRIPES; $stripe++) {
            $node = $this->nodeIdentity($this->root.'/locks/'.$stripe);
            if (array_slice($node, 0, 2) !== $this->stripeStats[$stripe]) {
                throw new SubmissionFileException(SubmissionFileFailure::Tampered);
            }
            $stripes[] = $node;
        }
        $this->assertRoot();
        if ($root !== $this->nodeIdentity($this->root)
            || $locks !== $this->nodeIdentity($this->root.'/locks')
            || $initialized !== $this->nodeIdentity($this->root.'/locks/initialized')) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }

        return new SubmissionFileBackendIdentity($this->binding, $root, $locks, $initialized, $stripes);
    }

    public function assertBackendIdentity(SubmissionFileBackendIdentity $expected): void
    {
        if (!$expected->matches($this->backendIdentity())) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
    }

    public static function key(string $id, string $generation): string
    {
        if (!Str::isUuid($id) || !Str::isUuid($generation)
            || $id !== strtolower($id) || $generation !== strtolower($generation)) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }

        return 'objects/'.$id.'/'.$generation.'.bin';
    }

    /** @return resource */
    public function openStripe(int $stripe)
    {
        SubmissionFileStripes::assertOutside();
        $this->assertRoot();
        $path = $this->root.'/locks/'.$stripe;
        if ($this->identity($path) !== ($this->stripeStats[$stripe] ?? null)) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
        $handle = @fopen($path, 'r+b');
        if (!is_resource($handle)) {
            throw new SubmissionFileException(SubmissionFileFailure::IoFailed);
        }

        return $handle;
    }

    public function assertStripe(int $stripe, $handle): void
    {
        SubmissionFileStripes::assertOutside();
        $this->assertRoot();
        $stat = fstat($handle);
        if (!is_array($stat) || [$stat['dev'], $stat['ino']] !== $this->stripeStats[$stripe]
            || $this->identity($this->root.'/locks/'.$stripe) !== $this->stripeStats[$stripe]) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
    }

    public function write(SubmissionFileStripes $stripes, string $id, string $generation, string $contents): void
    {
        $this->assertFileAccess();
        $stripes->assertIo($id);
        $key = self::key($id, $generation);
        $this->ensureObjectDirectory($key);
        if ($this->entries($key) !== []) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
        try {
            if (!$this->disk->put($key, $contents, ['visibility' => 'private'])) {
                throw new SubmissionFileException(SubmissionFileFailure::IoFailed);
            }
        } catch (Throwable) {
            throw new SubmissionFileException(SubmissionFileFailure::IoFailed);
        }
        $this->assertDirectories($key);
        $this->regular($key);
    }

    public function inspect(SubmissionFileStripes $stripes, string $id, string $generation, int $maximum): array
    {
        $this->assertFileAccess();
        $stripes->assertIo($id);
        $key = self::key($id, $generation);
        $this->assertDirectories($key);
        $before = $this->regular($key);
        if ($before['size'] > $maximum) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
        try {
            $stream = $this->disk->readStream($key);
            if (!is_resource($stream)) {
                throw new SubmissionFileException(SubmissionFileFailure::IoFailed);
            }
            try {
                $hash = hash_init('sha256');
                $bytes = hash_update_stream($hash, $stream, $maximum + 1);
                $atEnd = feof($stream) || fgetc($stream) === false;
                $descriptor = fstat($stream);
            } finally {
                fclose($stream);
            }
        } catch (Throwable) {
            throw new SubmissionFileException(SubmissionFileFailure::IoFailed);
        }
        $stripes->assertIo($id);
        $this->assertDirectories($key);
        $after = $this->regular($key);
        if (!$atEnd || $bytes !== $before['size'] || !is_array($descriptor)
            || [$before['dev'], $before['ino'], $before['size']] !== [$after['dev'], $after['ino'], $after['size']]
            || [$before['dev'], $before['ino']] !== [$descriptor['dev'], $descriptor['ino']]) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }

        return ['bytes' => $bytes, 'digest' => hash_final($hash)];
    }

    public function read(SubmissionFileStripes $stripes, string $id, string $generation, int $size, string $digest): string
    {
        $this->assertFileAccess();
        $stripes->assertIo($id);
        if ($size < 0 || $size > SubmissionFileConfiguration::MAX_OBJECT_BYTES
            || !preg_match('/\A[a-f0-9]{64}\z/', $digest)) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
        $key = self::key($id, $generation);
        $this->assertDirectories($key);
        $before = $this->regular($key);
        if ($before['size'] !== $size) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
        try {
            $stream = $this->disk->readStream($key);
            if (!is_resource($stream)) {
                throw new SubmissionFileException(SubmissionFileFailure::IoFailed);
            }
            try {
                $contents = stream_get_contents($stream, $size + 1);
                $atEnd = feof($stream) || fgetc($stream) === false;
                $descriptor = fstat($stream);
            } finally {
                fclose($stream);
            }
        } catch (FilesystemException) {
            throw new SubmissionFileException(SubmissionFileFailure::IoFailed);
        }
        $stripes->assertIo($id);
        $this->assertDirectories($key);
        $after = $this->regular($key);
        if (!is_string($contents) || strlen($contents) !== $size || !$atEnd || !is_array($descriptor)
            || [$before['dev'], $before['ino'], $before['size']] !== [$after['dev'], $after['ino'], $after['size']]
            || [$before['dev'], $before['ino'], $before['size']] !== [$descriptor['dev'], $descriptor['ino'], $descriptor['size']]
            || !hash_equals($digest, hash('sha256', $contents))) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }

        return $contents;
    }

    public function erase(SubmissionFileStripes $stripes, string $id, string $generation): void
    {
        $this->assertFileAccess();
        $stripes->assertIo($id);
        $key = self::key($id, $generation);
        // Positive bounded directory inspection, not a negative exists() result.
        $this->ensureObjectDirectory($key);
        if ($this->entries($key) !== []) {
            $this->regular($key);
            try {
                if (!$this->disk->delete($key)) {
                    throw new SubmissionFileException(SubmissionFileFailure::IoFailed);
                }
            } catch (Throwable) {
                throw new SubmissionFileException(SubmissionFileFailure::IoFailed);
            }
        }
        if ($this->entries($key) !== [] || !@rmdir($this->root.'/'.dirname($key))) {
            throw new SubmissionFileException(SubmissionFileFailure::IoFailed);
        }
    }

    private function openExistingBackend(
        SubmissionFileConfiguration $configuration,
        SubmissionFileBackendIdentity $expected,
    ): void {
        $root = realpath($configuration->root);
        if (!is_string($root) || is_link($configuration->root) || !is_dir($root)) {
            throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
        }
        foreach ([public_path(), config('filesystems.disks.public.root')] as $publicRoot) {
            $publicRoot = is_string($publicRoot) ? realpath($publicRoot) : false;
            if ($publicRoot !== false && ($root === $publicRoot || str_starts_with($root, $publicRoot.'/'))) {
                throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
            }
        }
        foreach (new FilesystemIterator($root, FilesystemIterator::SKIP_DOTS) as $entry) {
            if (!in_array($entry->getFilename(), ['locks', 'objects'], true)) {
                throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
            }
        }
        (new SubmissionFileLocalMount())->assertLocal($root);
        $this->root = $root;
        $this->rootStat = $this->identity($root);
        $this->lockDirectoryStat = $this->identity($root.'/locks');
        $this->initializationStat = $this->identity($root.'/locks/initialized');
        $stripes = [];
        for ($stripe = 0; $stripe < SubmissionFileConfiguration::STRIPES; $stripe++) {
            $this->regular('locks/'.$stripe);
            $stripes[$stripe] = $this->identity($root.'/locks/'.$stripe);
        }
        $this->stripeStats = $stripes;
        $this->binding = $this->backendBinding($configuration);
        // No adapter construction: its root-directory initialization would create on a race.
        $this->assertBackendIdentity($expected);
    }

    private function backendBinding(SubmissionFileConfiguration $configuration): string
    {
        return hash('sha256', json_encode([
            'backend' => 'local_posix_single_host_v1', 'host' => $configuration->hostId,
            'hostname' => gethostname(), 'root' => $this->root, 'stat' => $this->rootStat,
            'locks' => $this->stripeStats,
        ], JSON_THROW_ON_ERROR));
    }

    private function nodeIdentity(string $path): array
    {
        clearstatcache(true, $path);
        $stat = @lstat($path);
        if (!is_array($stat) || is_link($path)) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }

        return [$stat['dev'], $stat['ino'], $stat['uid'], $stat['gid'], $stat['mode'], $stat['nlink']];
    }

    private function assertFileAccess(): void
    {
        if ($this->coordinationOnly) {
            throw new SubmissionFileException(SubmissionFileFailure::IoForbidden);
        }
    }

    private function initializeStripes(): array
    {
        $directory = $this->root.'/locks';
        if (!is_dir($directory) && !@mkdir($directory, 0700) && !is_dir($directory)) {
            throw new SubmissionFileException(SubmissionFileFailure::IoFailed);
        }
        if (is_link($directory) || !@chmod($directory, 0700)) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
        $marker = @lstat($directory.'/initialized');
        $initialized = $marker !== false;
        if ($initialized) {
            $this->regular('locks/initialized');
        }
        $stats = [];
        for ($i = 0; $i < SubmissionFileConfiguration::STRIPES; $i++) {
            $path = $directory.'/'.$i;
            clearstatcache(true, $path);
            if (@lstat($path) === false) {
                if ($initialized) {
                    throw new SubmissionFileException(SubmissionFileFailure::Tampered);
                }
                $handle = @fopen($path, 'c+b');
                if (!is_resource($handle)) {
                    throw new SubmissionFileException(SubmissionFileFailure::IoFailed);
                }
                fclose($handle);
            }
            $this->regular('locks/'.$i);
            if (!@chmod($path, 0600)) {
                throw new SubmissionFileException(SubmissionFileFailure::IoFailed);
            }
            $stats[$i] = $this->identity($path);
        }
        if (!$initialized) {
            $handle = @fopen($directory.'/initialized', 'c+b');
            if (!is_resource($handle)) {
                throw new SubmissionFileException(SubmissionFileFailure::IoFailed);
            }
            fclose($handle);
        }
        $this->regular('locks/initialized');
        if (!@chmod($directory.'/initialized', 0600)) {
            throw new SubmissionFileException(SubmissionFileFailure::IoFailed);
        }

        return $stats;
    }

    private function identity(string $path): array
    {
        clearstatcache(true, $path);
        $stat = @lstat($path);
        if (!is_array($stat) || is_link($path)) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }

        return [$stat['dev'], $stat['ino']];
    }

    private function regular(string $key): array
    {
        $path = $this->root.'/'.$key;
        clearstatcache(true, $path);
        $stat = @lstat($path);
        if (!is_array($stat) || ($stat['mode'] & 0170000) !== 0100000 || $stat['nlink'] !== 1) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }

        return $stat;
    }

    private function assertDirectories(string $key): void
    {
        $this->assertRoot();
        $path = $this->root;
        foreach (explode('/', dirname($key)) as $component) {
            $path .= '/'.$component;
            clearstatcache(true, $path);
            $stat = @lstat($path);
            if ($stat === false || ($stat['mode'] & 0170000) !== 0040000
                || !is_readable($path) || !is_executable($path) || ($stat['mode'] & 0077) !== 0) {
                throw new SubmissionFileException(SubmissionFileFailure::Tampered);
            }
        }
    }

    private function assertRoot(): void
    {
        if ($this->identity($this->root) !== $this->rootStat
            || $this->identity($this->root.'/locks') !== $this->lockDirectoryStat
            || !is_readable($this->root) || !is_executable($this->root)) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
    }

    private function ensureObjectDirectory(string $key): void
    {
        $this->assertRoot();
        $path = $this->root;
        foreach (explode('/', dirname($key)) as $component) {
            $path .= '/'.$component;
            clearstatcache(true, $path);
            if (@lstat($path) === false && !@mkdir($path, 0700) && !is_dir($path)) {
                throw new SubmissionFileException(SubmissionFileFailure::IoFailed);
            }
            $stat = @lstat($path);
            if (!is_array($stat) || ($stat['mode'] & 0170000) !== 0040000
                || !is_readable($path) || !is_executable($path) || ($stat['mode'] & 0077) !== 0) {
                throw new SubmissionFileException(SubmissionFileFailure::Tampered);
            }
        }
    }

    private function entries(string $key): array
    {
        $this->assertDirectories($key);
        $entries = [];
        $directory = @opendir($this->root.'/'.dirname($key));
        if (!is_resource($directory)) {
            throw new SubmissionFileException(SubmissionFileFailure::IoFailed);
        }
        try {
            while (($entry = readdir($directory)) !== false) {
                if ($entry === '.' || $entry === '..') {
                    continue;
                }
                if ($entry !== basename($key) || $entries !== []) {
                    throw new SubmissionFileException(SubmissionFileFailure::Tampered);
                }
                $entries[] = $entry;
            }
        } finally {
            closedir($directory);
        }

        return $entries;
    }
}
