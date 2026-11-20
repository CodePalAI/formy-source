<?php

namespace App\Services\Evidence\Package;

use Illuminate\Support\Facades\Storage;

final readonly class EvidencePackage
{
    public function __construct(
        public string $disk,
        public string $path,
        public string $filename,
        public int $bytes,
        public string $digest,
    ) {
    }

    public function stream(): mixed
    {
        return Storage::disk($this->disk)->readStream($this->path);
    }
}
