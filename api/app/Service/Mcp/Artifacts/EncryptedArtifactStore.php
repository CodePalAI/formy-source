<?php

namespace App\Service\Mcp\Artifacts;

use App\Service\Mcp\Exports\ExportLimits;
use App\Service\Mcp\Exports\RenderedExport;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Contracts\Encryption\Encrypter;
use Illuminate\Contracts\Filesystem\Filesystem;
use Illuminate\Filesystem\FilesystemAdapter;
use League\Flysystem\Local\LocalFilesystemAdapter;
use League\Flysystem\FilesystemException;
use RuntimeException;

final readonly class EncryptedArtifactStore
{
    public function __construct(
        private Filesystem $disk,
        private Encrypter $encryption,
        private ExportLimits $limits = new ExportLimits(),
    ) {
    }

    public function limits(): ExportLimits
    {
        return $this->limits;
    }

    public function qualified(): bool
    {
        if (! $this->disk instanceof FilesystemAdapter || ! $this->disk->getAdapter() instanceof LocalFilesystemAdapter) {
            return false;
        }
        $config = $this->disk->getConfig();

        return ($config['visibility'] ?? null) === 'private'
            && ($config['serve'] ?? false) === false && ($config['url'] ?? null) === null
            && ($config['throw'] ?? false) === true;
    }

    public function put(string $artifactId, RenderedExport $document): void
    {
        $key = $this->key($artifactId);
        if ($document->bytes > $this->limits->fileBytes) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }
        if ($this->disk->exists($key)) {
            $this->read($artifactId, $document->bytes, $document->digest);

            return;
        }
        $ciphertext = $this->encryption->encrypt($document->content, serialize: false);
        if (strlen($ciphertext) > $this->limits->ciphertextBytes()) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }
        try {
            if (! $this->disk->put($key, $ciphertext, ['visibility' => 'private'])) {
                throw new ArtifactWriteUncertain();
            }
            $this->read($artifactId, $document->bytes, $document->digest);
        } catch (FilesystemException) {
            throw new ArtifactWriteUncertain();
        }
    }

    public function read(string $artifactId, int $bytes, string $digest): string
    {
        if ($bytes < 1 || $bytes > $this->limits->fileBytes || ! preg_match('/\A[a-f0-9]{64}\z/', $digest)) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }
        $stream = $this->disk->readStream($this->key($artifactId));
        if (! is_resource($stream)) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }
        try {
            $ciphertext = stream_get_contents($stream, $this->limits->ciphertextBytes() + 1);
            if ($ciphertext === false || strlen($ciphertext) > $this->limits->ciphertextBytes()) {
                throw new OperationException(OperationFailure::PayloadUnavailable);
            }
        } finally {
            fclose($stream);
        }
        try {
            $plaintext = $this->encryption->decrypt($ciphertext, unserialize: false);
        } catch (DecryptException) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }
        if (! is_string($plaintext) || strlen($plaintext) !== $bytes || ! hash_equals($digest, hash('sha256', $plaintext))) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }

        return $plaintext;
    }

    public function delete(string $artifactId): void
    {
        if (! $this->disk->delete($this->key($artifactId))) {
            throw new RuntimeException('Private artifact storage did not acknowledge deletion.');
        }
    }

    private function key(string $artifactId): string
    {
        (new SchemaValidator())->validate(Scalars::uuid(), $artifactId);

        return 'exports/v1/'.substr($artifactId, 0, 2).'/'.$artifactId.'.enc';
    }
}
