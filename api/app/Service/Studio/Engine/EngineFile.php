<?php

namespace App\Service\Studio\Engine;

use App\Models\Studio\StudioDocumentVersion;
use App\Service\Studio\StudioStorage;
use Closure;

/**
 * A file on its way to the docs engine: its name, and either its bytes or a
 * presigned URL the engine fetches itself. Bytes are read only when the
 * request is built, so a file sent by URL is never loaded into the worker.
 * Either way the key is the studio's own: {@see StudioStorage::get()} and
 * {@see StudioStorage::temporaryUrl()} refuse any other, and a file made
 * from a path is refused as it is made.
 */
final class EngineFile
{
    private ?string $contents = null;

    private function __construct(
        public readonly string $filename,
        private readonly ?Closure $loader = null,
        private readonly ?Closure $urlMaker = null,
    ) {
    }

    public static function fromContents(string $filename, string $contents): self
    {
        $file = new self($filename);
        $file->contents = $contents;

        return $file;
    }

    public static function fromVersion(StudioDocumentVersion $version, ?string $filename = null): self
    {
        $storage = app(StudioStorage::class);
        $path = (string) $version->storage_path;

        return new self(
            $filename ?? basename($path),
            static fn () => $storage->get($path),
            static fn () => $storage->temporaryUrl($path, null, 30)['url'],
        );
    }

    /** @throws \InvalidArgumentException for a key that is not the studio's own ({@see StudioStorage::isStudioKey()}) */
    public static function fromPath(string $path, ?string $filename = null): self
    {
        StudioStorage::assertStudioKey($path);
        $storage = app(StudioStorage::class);

        return new self(
            $filename ?? basename($path),
            static fn () => $storage->get($path),
            static fn () => $storage->temporaryUrl($path, null, 30)['url'],
        );
    }

    public function contents(): string
    {
        if ($this->contents === null) {
            $this->contents = ($this->loader)();
        }

        return $this->contents;
    }

    public function canSendByUrl(): bool
    {
        return $this->urlMaker !== null;
    }

    /**
     * The `input_*` half of an engine request. A file sent once ($keep
     * false) is read for the request without being kept: a batch then holds
     * each file's base64 only, not its bytes as well.
     *
     * @return array<string, string>
     */
    public function payload(string $transport, string $prefix = 'input', bool $keep = true): array
    {
        if ($transport === 'url' && $this->canSendByUrl()) {
            return [$prefix . '_url' => ($this->urlMaker)(), 'filename' => $this->filename];
        }

        $contents = $keep || $this->contents !== null ? $this->contents() : ($this->loader)();

        return [$prefix . '_b64' => base64_encode($contents), 'filename' => $this->filename];
    }
}
