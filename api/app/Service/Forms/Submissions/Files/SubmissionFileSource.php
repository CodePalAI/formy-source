<?php

namespace App\Service\Forms\Submissions\Files;

use Illuminate\Http\UploadedFile;
use Illuminate\Support\Str;
use LogicException;
use JsonSerializable;

final readonly class SubmissionFileSource implements JsonSerializable
{
    private function __construct(
        public SubmissionFileSourceKind $kind,
        public ?UploadedFile $upload = null,
        public ?string $uuid = null,
        public ?string $name = null,
        private ?string $secret = null,
        public ?string $asset = null,
    ) {
    }

    public static function upload(UploadedFile $file): self
    {
        return new self(SubmissionFileSourceKind::Upload, upload: $file);
    }

    public static function temporary(string $uuid, string $name, string $token): self
    {
        if (!Str::isUuid($uuid) || strlen($token) > 4096 || $token === '') {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidSource);
        }

        return new self(SubmissionFileSourceKind::Temporary, uuid: strtolower($uuid), name: $name, secret: $token);
    }

    public static function signature(string $dataUrl): self
    {
        return new self(SubmissionFileSourceKind::Signature, name: 'signature.png', secret: $dataUrl);
    }

    public static function formLogo(): self
    {
        return new self(SubmissionFileSourceKind::FormAsset, asset: 'logo_picture');
    }

    public static function formCover(): self
    {
        return new self(SubmissionFileSourceKind::FormAsset, asset: 'cover_picture');
    }

    /** Internal ephemeral material. Never persist this object or its token/bytes. */
    public function material(): string
    {
        return $this->secret ?? throw new SubmissionFileException(SubmissionFileFailure::InvalidSource);
    }

    public function __serialize(): array
    {
        throw new LogicException('Native file sources cannot be serialized.');
    }

    public function __debugInfo(): array
    {
        return ['kind' => $this->kind->value];
    }

    public function jsonSerialize(): never
    {
        throw new LogicException('Native file sources cannot be serialized.');
    }
}
