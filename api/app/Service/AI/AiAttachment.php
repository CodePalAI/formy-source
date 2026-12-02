<?php

namespace App\Service\AI;

use Illuminate\Support\Facades\Storage;

/**
 * One file an author attached to an AI request.
 *
 * Deliberately not a model. Metadata rides on the completion that needs the
 * file: before the job starts the bytes live in staging, and when configured
 * for retention the job moves them to a completion-scoped path with an expiry.
 *
 * Identity is the storage path, and ownership is the path's shape: an
 * attachment lives under its uploader's id, so a caller naming somebody else's
 * id simply names a path that does not exist for them. See
 * {@see AiAttachmentStore::resolve()}.
 */
final readonly class AiAttachment
{
    public function __construct(
        public string $id,
        public string $name,
        public string $mimeType,
        public int $size,
        public string $path,
    ) {
    }

    /**
     * The bytes, read from storage at the moment they are needed.
     *
     * Never held on the object: a request may carry several of these, and a
     * queue job that serialised five 15MB payloads into its own arguments would
     * put the whole upload through the queue backend twice.
     */
    public function contents(): string
    {
        return (string) Storage::get($this->path);
    }

    public function exists(): bool
    {
        return Storage::exists($this->path);
    }

    /**
     * The form this attachment takes inside a completion's `context`.
     *
     * Metadata only. The file stays in storage and the completion row carries
     * only the path needed by the worker/admin file gate, never a copy of the
     * document bytes.
     *
     * @return array{id: string, name: string, mime_type: string, size: int, path: string}
     */
    public function toArray(): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'mime_type' => $this->mimeType,
            'size' => $this->size,
            'path' => $this->path,
        ];
    }

    public static function fromArray(array $data): self
    {
        return new self(
            id: (string) ($data['id'] ?? ''),
            name: (string) ($data['name'] ?? 'document'),
            mimeType: (string) ($data['mime_type'] ?? 'application/octet-stream'),
            size: (int) ($data['size'] ?? 0),
            path: (string) ($data['path'] ?? ''),
        );
    }

    /**
     * What the client is told about an accepted upload.
     *
     * The storage path is not in it. A client that could name a path could name
     * another one, and the id is all it needs to refer to this file again.
     *
     * @return array{id: string, name: string, mime_type: string, size: int}
     */
    public function toClientArray(): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'mime_type' => $this->mimeType,
            'size' => $this->size,
        ];
    }
}
